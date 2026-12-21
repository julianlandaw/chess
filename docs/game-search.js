function showLibrary(saved) {
  $('libraryTitle').textContent = saved ? 'Saved games' : 'Search results';
  $('toggleLibrary').textContent = saved ? 'Search results' : 'Saved games';
  $('saved-games').hidden = !saved;
  $('libraryTools').hidden = !saved;
  $('onlineGames').hidden = saved;
  if (tab === 'games') refreshLiveAnalysis();
}

function gameResult(item, saved) {
  const card = element('article', 'game-result');
  const info = element('div', '');
  const result = item.result === Rules.draw ? '½–½' : item.result;
  info.append(element('strong', '', item.name), element('small', '', item.details));
  const ratings = [item.whiteElo && 'White ' + item.whiteElo, item.blackElo && 'Black ' + item.blackElo];
  if (ratings.some(Boolean)) info.append(element('small', '', ratings.filter(Boolean).join(' · ')));
  const error = element('small', 'result-error');
  error.setAttribute('role', 'status');
  async function open(save) {
    let pgn;
    try {
      reviewButton.disabled = saveButton.disabled = true;
      pgn = item.readPgn ? await item.readPgn() : item.pgn;
      if (!card.isConnected || tab !== 'games' || $('onlineGames').hidden) return;
      const game = new GameSession({ id: item.id, pgn, mode: 'local', imported: true });
      if (!game.moves.length) throw Error('No playable moves.');
      // Confirm an indexed hit against the full position before opening or saving.
      const ply = item.target
        ? PositionSearch.find(game.startFen, game.moves, item.target)
        : (item.matchPly ?? 0);
      if (ply < 0) throw Error('This game does not contain the requested position.');
      if (save) {
        Library.archive(game);
        saved = true;
        saveButton.textContent = 'Saved';
        saveButton.setAttribute('aria-label', 'Saved ' + item.name);
        renderGames();
      } else switchTab('review', game, ply);
    } catch (err) {
      error.textContent = 'Could not read this game. ' + err.message;
      if (item.readPgn && pgn)
        error.append(
          ' ',
          button('Download original PGN', () => downloadGame(pgn, item.id)),
        );
    } finally {
      reviewButton.disabled = false;
      saveButton.disabled = saved;
    }
  }
  const reviewButton = button('Review', () => open(false));
  reviewButton.setAttribute('aria-label', 'Review ' + item.name);
  const saveButton = button(saved ? 'Saved' : 'Save', () => open(true));
  saveButton.setAttribute('aria-label', 'Save ' + item.name);
  saveButton.disabled = saved;
  card.append(info, element('span', 'game-score', result), reviewButton, saveButton, error);
  return card;
}

function resultWords() {
  const text = GameDatabase.normalize($('gameFilter').value.trim());
  return text ? text.split(/\s+/) : [];
}

// Keep account scores in browser-managed batches. Review and Save only need
// the byte range of the chosen PGN, even for accounts with years of games.
function storeScores(games) {
  if (!games.length) return;
  const encoder = new TextEncoder();
  const scores = games.map((game) => encoder.encode(game.pgn));
  const block = new Blob(scores);
  let offset = 0;
  for (let i = 0; i < games.length; i++) {
    const from = offset;
    const to = from + scores[i].length;
    games[i].pgn = null;
    games[i].readPgn = () => block.slice(from, to).text();
    offset = to;
  }
}

// Each search owns its request, pagination and error state.
class GameResults {
  constructor(search, runSearch) {
    this.explore = search.explore;
    this.cacheKey = search.source + '-' + (search.player || '').toLowerCase();
    this.chess960 = search.filters.variantFilter === 'chess960';
    if (this.chess960) this.cacheKey += '/960';
    this.refresh = search.refresh;
    this.cacheGeneration = cacheGeneration;
    const { source, label, player, archive, issue, filters } = search;
    this.source = source;
    this.player = player;
    this.archive = archive;
    this.issue = issue;
    this.filters = filters;
    this.moveTable = PositionSearch.moveTable(filters.position);
    this.controller = new AbortController();
    this.account = source === 'chesscom' || source === 'lichess';
    this.seen = new Set();
    this.checked = 0;
    this.games = [];
    this.page = 0;
    this.section = element('section', 'database-results');
    this.section.id = source + 'Results';
    this.heading = element('div', 'library-heading');
    this.heading.append(element('h3', '', player ? label + ' · ' + player : label));
    this.month = element('select', '');
    this.month.setAttribute('aria-label', label + ' archive month');
    this.month.add(new Option('All months', ''));
    this.month.hidden = true;
    this.heading.append(this.month);
    this.months = search.months;
    this.yearsOnly = !!search.yearsOnly;
    this.search = search;
    if (this.yearsOnly) this.month.options[0].text = 'All years';
    this.updateMonths();
    this.month.value = search.month || '';
    this.month.onchange = () => {
      search.month = this.month.value;
      search.yearsOnly = this.yearsOnly;
      this.page = 0;
      if (this.fullScan) return runSearch(search);
      if (!this.loading && this.needsMonth()) return this.load();
      if (!this.loading && this.remaining) {
        this.error = '';
        this.stopped = false;
      }
      this.render();
    };
    this.progress = element('div', 'archive-progress');
    this.progressText = element('span', '');
    this.control = button('Stop loading', () => {
      if (this.source === 'twic' && !this.loading) return runSearch(search);
      if (!this.loading) return this.load();
      this.stopped = true;
      this.controller.abort();
    });
    this.progress.append(this.progressText, this.control);
    this.status = element('p', '');
    this.status.setAttribute('role', 'status');
    this.summary = element('section', 'game-stats');
    this.summary.setAttribute('aria-label', 'Game summary');
    this.list = element('div', '');
    this.pages = element('div', 'result-pages');
    this.section.append(this.heading, this.progress, this.summary, this.status, this.list, this.pages);
    $('searchResults').append(this.section);
  }

  updateMonths(dates = []) {
    for (const date of dates) if (date) this.months.add(date);
    if (this.month.options.length === this.months.size + 1) return;
    const selected = this.month.value;
    this.month.options.length = 1;
    const format = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });
    for (const date of [...this.months].sort().reverse()) {
      const label = this.yearsOnly ? date : format.format(new Date(date.replace('/', '-') + '-01T00:00:00'));
      this.month.add(new Option(label, date));
    }
    this.month.value = selected;
    this.month.hidden = !this.months.size;
  }

  // Some historical collections record every date as YYYY.??.??.
  useYears() {
    this.yearsOnly = this.search.yearsOnly = true;
    this.month.setAttribute('aria-label', 'Historical game year');
    this.month.options[0].text = 'All years';
    this.updateMonths(this.games.map((game) => game.year));
  }

  needsMonth() {
    return this.remaining?.length && (!this.month.value || this.remaining.includes(this.month.value));
  }

  async cached(key, load) {
    const id = this.cacheKey + '/' + key;
    const saved = !this.refresh && (await Vault.get('cache', id).catch(() => null));
    if (saved && Date.now() - saved.time < 86400000) {
      this.reused = true;
      return saved.data;
    }
    const data = await load();
    if (this.cacheGeneration === cacheGeneration)
      await Vault.put('cache', id, { time: Date.now(), data }).catch(cacheError);
    return data;
  }
  async loadLichess(signal, activity) {
    const key = this.cacheKey + '/history';
    if (!this.until && !this.refresh) {
      const manifest = await Vault.get('cache', key).catch(() => null);
      if (manifest && Date.now() - manifest.time < 86400000) {
        activity(false);
        this.reused = true;
        for (const part of manifest.parts) {
          signal.throwIfAborted();
          const batch = part instanceof Blob ? JSON.parse(await part.text()) : await Vault.get('cache', part);
          if (!batch) throw Error('Saved download unavailable. Refresh this search.');
          await this.addOnline(batch);
          this.render();
        }
        return;
      }
    }
    this.parts ??= [];
    await GameDatabase.lichess(
      this.player,
      signal,
      async (games, cursor) => {
        activity(false);
        // Stage the unfiltered records before addOnline replaces PGNs with Blob
        // slices. Only publish a complete download, in one IndexedDB transaction.
        const part =
          Vault.available && this.cacheGeneration === cacheGeneration
            ? new Blob([JSON.stringify(games)])
            : null;
        await this.addOnline(games);
        if (part) this.parts.push(part);
        this.until = cursor;
        this.render();
      },
      this.until,
      activity,
      this.chess960,
    );
    signal.throwIfAborted();
    if (Vault.available && this.cacheGeneration === cacheGeneration) {
      const old = await Vault.get('cache', key).catch(() => null);
      signal.throwIfAborted();
      if (this.cacheGeneration !== cacheGeneration) return;
      await Vault.put('cache', key, { time: Date.now(), parts: this.parts })
        .then(() => {
          for (const id of old?.parts || [])
            if (typeof id === 'string') Vault.remove('cache', id).catch(cacheError);
        })
        .catch(cacheError);
    }
    this.parts = [];
  }

  async loadChesscom(signal, activity) {
    if (!this.remaining) {
      this.remaining = await this.cached('months', () => GameDatabase.months(this.player, signal));
      this.updateMonths(this.remaining);
    }
    // Fetch serially. A selected month can jump the queue. Returning to all
    // months reuses completed downloads and continues through the archive.
    while (this.needsMonth()) {
      const month = this.month.value || this.remaining[0];
      this.render();
      activity();
      const games = await this.cached(month, () =>
        GameDatabase.chesscom(this.player, month, signal, this.chess960),
      );
      activity(false);
      const reorder = this.games.at(-1)?.month < month;
      await this.addOnline(games);
      if (reorder) {
        this.games.sort((a, b) => b.month.localeCompare(a.month));
        this.selection = null;
      }
      this.remaining.splice(this.remaining.indexOf(month), 1);
    }
  }

  async addOnline(games) {
    const { signal } = this.controller;
    signal.throwIfAborted();
    const first = this.games.length;
    this.checked += games.length;
    const candidates = games.filter((game) => {
      if (!!game.chess960 !== this.chess960) return false;
      game.side = GameDatabase.playerSide(game, this.player, this.source);
      return (
        PositionSearch.accepts(game, this.filters) &&
        GameDatabase.matches(game, this.filters) &&
        (!(this.filters.minMoves || this.filters.maxMoves) ||
          GameDatabase.lengthMatches(game.pgn, this.filters))
      );
    });
    if (!candidates.length) return;
    this.worker ??= new Worker('search-worker.js');
    const worker = this.worker;
    const append = (game) => {
      if (this.seen.has(game.id)) return;
      this.seen.add(game.id);
      if (game.month) this.months.add(game.month);
      this.games.push(game);
    };
    let abort;
    try {
      await new Promise((resolve, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort);
        worker.onmessage = ({ data }) => {
          if (data.done) {
            if (data.openings)
              candidates.forEach((game, i) => {
                game.nextMove = data.openings[i];
                append(game);
              });
            resolve();
          } else if (data.scanned) {
            if (data.scanned % 100 === 0) this.render();
            this.status.textContent = 'Checking positions · ' + data.scanned + ' of ' + candidates.length;
          } else {
            const match = candidates[data.i];
            match.matchPly = data.ply;
            match.nextMove = data.nextMove;
            append(match);
            if (this.games.length <= 5) this.render();
          }
        };
        worker.onerror = () => reject(Error('Could not scan games. Open the site over HTTP or HTTPS.'));
        worker.postMessage({ games: candidates.map((g) => g.pgn), target: this.filters.position });
      });
    } finally {
      signal.removeEventListener('abort', abort);
      worker.onmessage = worker.onerror = null;
      if (this.account) storeScores(this.games.slice(first));
      this.updateMonths();
    }
  }

  appendRows(rows) {
    for (const row of rows) {
      const game = this.archive.entry(row);
      game.target = this.filters.position;
      this.games.push(game);
    }
  }

  async loadMatches() {
    const batchSize = 500;
    const { signal } = this.controller;
    if (this.extraKeys?.length) {
      const keys = this.extraKeys.subarray(0, batchSize);
      this.appendRows(await this.archive.rowsForKeys(keys, signal));
      this.extraKeys = this.extraKeys.subarray(keys.length);
      return;
    }
    this.heading.firstChild.textContent = ['TWIC', this.issue || 'All issues', this.player]
      .filter(Boolean)
      .join(' · ');
    this.fullScan = true;
    const query = resultWords();
    if (query.length) {
      // Wait for a pause in typing before starting another archive scan.
      await new Promise((resolve) => setTimeout(resolve, 250));
      signal.throwIfAborted();
    }
    const worker = new Worker('twic-worker.js');
    let abort;
    try {
      await new Promise((resolve, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort);
        worker.onerror = () =>
          reject(Error('Could not scan the TWIC archive. Open the site over HTTP or HTTPS.'));
        worker.onmessage = ({ data }) => {
          if (data.error) return reject(Error(data.error));
          this.archiveStats = data.stats;
          this.updateMonths(data.months);
          this.appendRows(data.rows);
          if (data.keys) {
            this.extraKeys = data.keys;
            // Small unfiltered searches can be refined entirely in memory.
            this.fullScan = Boolean(this.month.value || query.length || data.keys.length);
            resolve();
          } else if (data.rows.length) this.render();
          else this.showStats(this.archiveStats);
        };
        worker.postMessage({
          file: this.archive.file,
          player: this.player,
          issue: this.issue,
          filters: this.filters,
          month: this.month.value,
          query,
          batchSize,
        });
      });
    } finally {
      signal.removeEventListener('abort', abort);
      worker.terminate();
    }
  }

  showStats(stats) {
    const partial = (this.loading || !!this.error || this.stopped) && !this.extraKeys;
    renderGameStats(
      this.summary,
      stats,
      partial,
      this.chess960 && !this.filters.position ? null : this.moveTable,
      this.filters.position,
      this.explore,
    );
  }

  async load(olderFrom = 0) {
    const filter = $('gameFilter').value;
    if (this.controller.signal.aborted) this.controller = new AbortController();
    const { signal } = this.controller;
    // Time out a stalled request, never the whole multi-month download.
    let timer;
    const activity = (wait = true) => {
      clearTimeout(timer);
      if (wait) timer = setTimeout(() => this.controller.abort(), 30000);
    };
    if (this.source !== 'twic') activity();
    this.loading = true;
    this.stopped = false;
    this.error = '';
    this.render();
    try {
      if (
        this.filters.side &&
        (!this.player || (this.source === 'historical' && !GameDatabase.isPlayer(this.player)))
      )
        throw Error('Choose a player to filter by color, or select Either color.');
      if (this.source === 'lichess') {
        await this.loadLichess(signal, activity);
      } else if (this.source === 'chesscom') {
        await this.loadChesscom(signal, activity);
      } else if (this.source === 'twic') {
        const { position, side, white, black } = this.filters;
        const rated = white.min || white.max || black.min || black.max;
        if (!this.archive.index.positions && (position || side || rated))
          throw Error(
            'This file lacks position, rating and color data. Rebuild it with python3 tools/update_twic.py and reopen it.',
          );
        if (this.filters.variantFilter && !this.archive.index.chess960)
          throw Error('Rebuild this TWIC file with python3 tools/export_twic.py for variant searches.');
        if (this.chess960 || position || (!this.player && !this.issue)) {
          await this.loadMatches();
          return;
        }
        const results = await this.archive.search(this.player, this.issue, signal);
        this.games = [];
        for (const game of results.games) {
          signal.throwIfAborted();
          if (this.filters.variantFilter === 'standard' && game.chess960) continue;
          if (!PositionSearch.accepts(game, this.filters) || !GameDatabase.matches(game, this.filters))
            continue;
          if (this.filters.minMoves || this.filters.maxMoves) {
            const pgn = game.moveCount ? null : await game.readPgn();
            if (!GameDatabase.lengthMatches(pgn, this.filters, game.moveCount)) continue;
          }
          this.games.push(game);
        }
        this.updateMonths(this.games.map((game) => game.month));
        this.heading.firstChild.textContent = results.label;
        if (!this.player)
          this.heading.append(
            button('Download week PGN', async (event) => {
              const btn = event.currentTarget;
              btn.disabled = true;
              try {
                const scores = [];
                for (const game of results.games) scores.push(await game.readPgn());
                downloadGame(scores.join('\n\n'), 'twic-' + (this.issue || this.archive.issues[0]));
              } catch {
                this.status.textContent = 'Could not export the week. Reopen the TWIC file.';
              } finally {
                btn.disabled = false;
              }
            }),
          );
      } else {
        const games = await this.cached('collection', () => GameDatabase.historical(this.player, signal));
        clearTimeout(timer);
        await this.addOnline(games);
        if (!this.months.size) this.useYears();
      }
    } catch (err) {
      if (this.stopped) return;
      if (signal.aborted) this.error = 'The request timed out. Try again later.';
      else if (this.source === 'twic') this.error = err.message;
      else if (err instanceof TypeError)
        this.error = 'Could not reach this source. Check your connection or try later.';
      else if (err instanceof SyntaxError) this.error = 'This source returned unreadable game data.';
      else this.error = err.message;
    } finally {
      clearTimeout(timer);
      this.loading = false;
      this.worker?.terminate();
      this.worker = null;
      if (this.section.isConnected) this.render(filter === $('gameFilter').value ? olderFrom : 0);
    }
  }

  // Use each arriving game once. Rebuild only when the local filter changes.
  filtered() {
    if (this.fullScan) return { matches: this.games, stats: this.archiveStats || new GameStats() };
    const query = resultWords();
    const month = this.month.value;
    const key = month + ' ' + query.join(' ');
    if (this.selection?.key !== key)
      this.selection = { key, checked: 0, matches: [], stats: new GameStats() };
    const selection = this.selection;
    while (selection.checked < this.games.length) {
      const game = this.games[selection.checked++];
      if (month && (this.yearsOnly ? game.year : game.month) !== month) continue;
      if (!query.every((word) => game.search.includes(word))) continue;
      selection.matches.push(game);
      selection.stats.addGame(game);
    }
    return selection;
  }

  showProgress() {
    if (this.source === 'twic') {
      this.progress.hidden = !(this.loading || this.stopped);
      this.progressText.textContent = this.loading
        ? 'Searching TWIC…'
        : 'Search stopped. Results are incomplete.';
      this.control.textContent = this.loading ? 'Stop search' : 'Restart search';
      return;
    }
    this.progress.hidden = !this.account || !(this.loading || this.stopped || this.error);
    if (this.progress.hidden) return;
    this.control.textContent = this.loading ? 'Stop loading' : 'Resume loading';
    const amount = this.remaining
      ? this.months.size - this.remaining.length + ' of ' + this.months.size + ' months'
      : this.checked.toLocaleString() + ' games checked';
    this.progressText.textContent =
      (this.loading ? 'Loading history' : 'History incomplete') + ' · ' + amount;
  }

  statusText(first, last, count) {
    if (this.error) return this.error;
    if (this.loading && (!this.account || !count))
      return this.filters.position ? 'Searching positions…' : 'Loading games…';
    if (this.stopped && !count) return 'No matching games loaded yet.';
    if (!this.games.length) return 'No matching games found in this selection.';
    if (!count) return 'No loaded games match this filter.';
    const partial = this.extraKeys?.length || this.loading || this.stopped;
    const unit = partial ? ' loaded games' : count === 1 ? ' game' : ' games';
    return first + 1 + '–' + last + ' of ' + count + unit;
  }

  render(olderFrom = 0) {
    const { matches, stats } = this.filtered();
    const count = matches.length;
    this.showStats(stats);
    this.showProgress();
    const perPage = 5;
    if (olderFrom && count > olderFrom) this.page = Math.floor(olderFrom / perPage);
    const first = this.page * perPage;
    const last = Math.min(first + perPage, count);
    this.status.textContent = this.statusText(first, last, count) + (this.reused ? ' · Cached' : '');
    if (this.section.isConnected)
      $('exportResults').disabled = this.loading || this.stopped || !!this.error || !count;
    if (this.error && this.account) {
      const link = element('a', '', 'Open player archive');
      link.href =
        this.source === 'lichess'
          ? 'https://lichess.org/@/' + this.player + '/all'
          : 'https://www.chess.com/games/archive/' + this.player;
      link.target = '_blank';
      link.rel = 'noreferrer';
      this.status.append(' ', link);
    }
    this.list.replaceChildren();
    const saved = new Set(Library.list('games').map((g) => g.id));
    for (const game of matches.slice(first, last)) this.list.append(gameResult(game, saved.has(game.id)));
    this.pages.replaceChildren();
    if (first)
      this.pages.append(
        button('Previous', () => {
          this.page--;
          this.render();
        }),
      );
    if (count > perPage) {
      const page = element('input', 'twic-page');
      page.type = 'number';
      page.min = 1;
      page.max = Math.ceil(count / perPage);
      page.value = this.page + 1;
      page.setAttribute('aria-label', 'Results page');
      page.onchange = () => {
        if (!page.value || !page.validity.valid) {
          page.value = this.page + 1;
          return;
        }
        this.page = page.valueAsNumber - 1;
        this.render();
      };
      this.pages.append(page, element('span', '', 'of ' + page.max));
    }
    if (last < count)
      this.pages.append(
        button('Next', () => {
          this.page++;
          this.render();
        }),
      );
    if (this.extraKeys?.length && !this.loading)
      this.pages.append(button('Load more matches', () => this.load(count)));
  }
}

function bindFilters() {
  const fields = $('gameFilters');
  const fen = $('positionFen');
  const feedback = $('filterFeedback');
  const variant = $('variantFilter');
  variant.oninput = () => {
    const chess960 = variant.value === 'chess960';
    $('filter960').hidden = !chess960;
    $('searchNumber').disabled = !chess960;
  };
  variant.onchange = () => {
    variant.oninput();
    if (variant.value !== 'chess960' && Chess960.fileRights(fen.value.trim())) fen.value = '';
    if (tab === 'games') refreshLiveAnalysis();
  };
  variant.oninput();
  $('useNumber').onclick = () => {
    if (!$('searchNumber').value || !$('searchNumber').reportValidity()) {
      feedback.textContent = 'Enter a number from 0 to 959.';
      return;
    }
    fen.value = Chess960.start($('searchNumber').valueAsNumber);
    fen.dispatchEvent(new Event('input', { bubbles: true }));
  };
  function setBoard(board) {
    if (!board) {
      feedback.textContent = 'Open a game in Review first.';
      return;
    }
    variant.value = (board === session.game ? session : review.source).chess960 ? 'chess960' : '';
    variant.oninput();
    fen.value = board.fen();
    fen.dispatchEvent(new Event('input', { bubbles: true }));
  }
  fields.oninput = () => (feedback.textContent = '');
  $('usePlayBoard').onclick = () => setBoard(session.game);
  $('useReviewBoard').onclick = () => setBoard(review.source && review.game);
  $('findReviewPosition').onclick = () => {
    setBoard(review.game);
    fields.open = true;
    switchTab('games');
    fields.scrollIntoView({ block: 'center' });
  };
  $('clearFilters').onclick = () => {
    for (const input of fields.querySelectorAll('input, select')) input.value = '';
    variant.oninput();
    fen.dispatchEvent(new Event('input', { bubbles: true }));
  };
  function rating(side) {
    const min = Number($(side + 'Min').value);
    const max = Number($(side + 'Max').value);
    if (max && min > max) throw Error('Minimum rating must not exceed maximum rating for ' + side + '.');
    return { min, max };
  }
  return () => {
    feedback.textContent = '';
    try {
      const extra = Object.fromEntries(
        ['dateFrom', 'dateTo', 'whiteName', 'blackName', 'ecoCode', 'eventName', 'minMoves', 'maxMoves'].map(
          (id) => [id, $(id).value.trim()],
        ),
      );
      if (extra.dateFrom && extra.dateTo && extra.dateFrom > extra.dateTo)
        throw Error('From must precede Through.');
      if (extra.minMoves && extra.maxMoves && Number(extra.minMoves) > Number(extra.maxMoves))
        throw Error('Minimum moves exceeds maximum.');
      if (Chess960.fileRights(fen.value.trim().replace(/\s+/g, ' '))) variant.value = 'chess960';
      variant.oninput();
      return {
        ...extra,
        variantFilter: variant.value,
        position: fen.value.trim()
          ? PositionSearch.key(PositionSearch.readBoard(fen.value, variant.value === 'chess960'))
          : '',
        side: $('playerSide').value,
        result: $('gameOutcome').value,
        white: rating('white'),
        black: rating('black'),
      };
    } catch (err) {
      fields.open = true;
      feedback.textContent = err.message;
    }
  };
}

// Keep the submitted board visible even when the form has since been edited.
function showFilters({ position, variantFilter, side, result, white, black, ...extra }) {
  const summary = $('searchSummary');
  summary.replaceChildren();
  const labels = element('div', '');
  if (variantFilter)
    labels.append(element('strong', '', variantFilter === 'chess960' ? 'Chess960 · ' : 'Standard chess · '));
  if (!position && variantFilter === 'chess960') labels.append('All starting layouts');
  else {
    const board = position ? Rules.board(position + ' 0 1') : new Chess();
    summary.append(positionPreview(board));
    labels.append(element('strong', '', Rules.color(board.turn()) + ' to move'));
  }
  if (side) labels.append(element('div', '', 'Player as ' + Rules.color(side)));
  if (result) labels.append(element('div', '', Rules.label({ result })));
  for (const [id, value] of Object.entries(extra))
    if (value) labels.append(element('div', '', $(id).labels[0].textContent + ' · ' + value));
  for (const [color, { min, max }] of [
    ['White', white],
    ['Black', black],
  ]) {
    if (min || max)
      labels.append(
        element(
          'div',
          '',
          color + ' rating · ' + (min && max ? min + '–' + max : min ? min + '+' : 'up to ' + max),
        ),
      );
  }
  summary.hidden = !labels.childElementCount;
  summary.append(labels);
}

function bindGameSearch() {
  const sources = document.querySelectorAll('#gameSearch .database-choice');
  const twic = bindTwic();
  const readFilters = bindFilters();
  let results, currentSearch;
  const resetBook = bindPreparation(() => results);
  let refresh = false;
  bindSearchTools(
    () => results,
    () => {
      refresh = true;
      $('searchGames').click();
      refresh = false;
    },
    updateSource,
  );
  for (const name of GameDatabase.collections) $('collections').append(new Option(name, name));

  function explorer(search) {
    const { trail, index } = search;
    const controls = $('explorer');
    controls.hidden = search.filters.variantFilter === 'chess960' && !search.filters.position;
    function jump(i) {
      search.index = i;
      search.filters = { ...search.filters, position: trail[i].position };
      $('positionFen').value = trail[i].fen;
      $('positionFen').dispatchEvent(new Event('input', { bubbles: true }));
      runSearch(search);
      $('searchSummary').scrollIntoView({ block: 'nearest' });
    }
    function nav(label, i) {
      const btn = button(label, () => jump(i));
      btn.disabled = i < 0 || i >= trail.length || index === i;
      if (i === index) btn.setAttribute('aria-current', 'step');
      return btn;
    }
    controls.replaceChildren(
      nav('← Back', index - 1),
      nav('Forward →', index + 1),
      ...trail.map((p, i) => nav(p.label, i)),
      element('small', '', 'Select a next move below to explore it.'),
    );
    search.explore = (san) => {
      const game = Rules.board(trail[index].fen || Rules.start);
      const label = Rules.number(game.fen(), game.turn()) + san;
      if (!game.move(san)) return;
      trail.splice(index + 1, Infinity, { fen: game.fen(), position: PositionSearch.key(game), label });
      jump(index + 1);
    };
  }
  function runSearch(search) {
    resetBook();
    $('stopExport').click();
    $('exportStatus').textContent = '';
    results?.controller.abort();
    $('searchResults').replaceChildren();
    showFilters(search.filters);
    explorer(search);
    currentSearch = search;
    results = new GameResults(search, runSearch);
    refreshLiveAnalysis();
    search.refresh = false;
    results.load();
  }

  function updateSource(opened) {
    // Also enforce a single open panel in browsers without named details groups.
    for (const panel of sources) {
      if (opened && panel !== opened) panel.open = false;
      for (const field of panel.querySelectorAll('input, select')) field.disabled = !panel.open;
    }
    const active = $('gameSearch').querySelector('.database-choice[open]');
    $('searchGames').disabled = !active;
    if (results && results.source !== active?.dataset.source) {
      $('stopExport').click();
      results.controller.abort();
      results = currentSearch = null;
      resetBook();
      $('searchResults').replaceChildren();
      $('toggleLibrary').hidden = true;
      showLibrary(true);
    }
  }
  for (const panel of sources) {
    panel.ontoggle = () => updateSource(panel.open ? panel : null);
    const input = $(panel.dataset.source + 'Name');
    input.addEventListener('input', () => input.setCustomValidity(''));
  }
  updateSource();
  $('gameSearch').onsubmit = (event) => {
    event.preventDefault();
    const panel = $('gameSearch').querySelector('.database-choice[open]');
    if (!panel) return;
    const filters = readFilters();
    if (!filters) return;
    const source = panel.dataset.source;
    const input = $(source + 'Name');
    const search = {
      source,
      label: panel.querySelector('summary').textContent,
      filters,
      months: new Set(),
      refresh,
    };
    if (source === 'twic') {
      if (!twic.archive) {
        $('twicFile').focus();
        $('twicStatus').textContent = 'Choose twic.qkdb and wait for the index to open.';
        return;
      }
      search.player = input.value.trim();
      search.archive = twic.archive;
      search.issue = Number($('twicIssue').value);
    } else {
      try {
        search.player =
          source === 'historical'
            ? GameDatabase.findCollection(input.value)
            : GameDatabase.username(input.value);
        if (!search.player)
          throw Error('Choose a player or event from the list. Try Fischer or Candidates 2022.');
      } catch (err) {
        input.setCustomValidity(err.message);
        input.reportValidity();
        return;
      }
    }
    $('importFeedback').textContent = '';
    $('gameFilter').value = '';
    $('toggleLibrary').hidden = false;
    showLibrary(false);
    search.index = 0;
    search.trail = [
      {
        label: 'Start',
        position: filters.position,
        fen: filters.position
          ? PositionSearch.readBoard($('positionFen').value, filters.variantFilter === 'chess960').fen()
          : '',
      },
    ];
    runSearch(search);
    if (window.innerWidth <= 860 || $('gameBrowser').getBoundingClientRect().top < 0)
      $('gameBrowser').scrollIntoView({ block: 'start' });
  };
  $('gameFilter').oninput = () => {
    if (!results) return;
    if (results.fullScan) return runSearch(currentSearch);
    results.page = 0;
    results.render();
  };
  $('toggleLibrary').onclick = () => {
    showLibrary($('saved-games').hidden);
    if (!$('onlineGames').hidden) results?.render();
  };
}

let cacheGeneration = 0;
function cacheError() {
  $('queryStatus').textContent = 'Downloads could not be cached on this device.';
}
function bindSearchTools(current, refresh, updateSource) {
  const menu = $('savedSearch'),
    status = $('queryStatus');
  function list() {
    const entries = Library.list('searches');
    menu.replaceChildren(...entries.map((entry, i) => new Option(entry.title, i)));
    $('forgetSearch').disabled = $('reuseSearch').disabled = !entries.length;
  }
  list();
  $('rememberSearch').onclick = () => {
    const source = document.querySelector('.database-choice[open]')?.dataset.source;
    if (!source) {
      status.textContent = 'Open a database first.';
      return;
    }
    const title = $('queryName').value.trim() || $(source + 'Name').value.trim() || source;
    const fields = [...$('gameFilters').querySelectorAll('input,select'), $(source + 'Name')];
    if (source === 'twic') fields.push($('twicIssue'));
    const values = Object.fromEntries(fields.map((el) => [el.id, el.value]));
    const entries = Library.list('searches').filter((e) => e.title !== title);
    Library.write('searches', [{ title, source, values }, ...entries]);
    list();
    status.textContent = 'Saved ' + title + '.';
  };
  $('reuseSearch').onclick = () => {
    const entry = Library.list('searches')[Number(menu.value)];
    if (!entry) return;
    const panel = [...document.querySelectorAll('.database-choice')].find(
      (p) => p.dataset.source === entry.source,
    );
    if (!panel) return;
    panel.open = true;
    updateSource(panel);
    $('clearFilters').click();
    for (const el of $('gameSearch').querySelectorAll('input:not([type=file]),select'))
      if (Object.hasOwn(entry.values, el.id)) {
        el.value = entry.values[el.id];
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    $('queryName').value = entry.title;
    $('gameFilters').open = true;
    const missing = entry.source === 'twic' && $('twicIssue').options.length < 2;
    status.textContent = missing
      ? 'Open the TWIC file and load the filters again.'
      : 'Filters loaded. Choose Search games.';
  };
  $('forgetSearch').onclick = () => {
    Library.write(
      'searches',
      Library.list('searches').filter((_, i) => i !== Number(menu.value)),
    );
    list();
    status.textContent = 'Removed.';
  };
  $('refreshSearch').onclick = refresh;
  $('clearCache').onclick = async () => {
    cacheGeneration++;
    try {
      await Vault.clear('cache');
      status.textContent = 'Cached downloads cleared.';
    } catch {
      cacheError();
    }
  };
  let exporting;
  $('stopExport').onclick = () => exporting?.abort();
  $('exportResults').onclick = async () => {
    const result = current();
    if (!result || exporting) return;
    exporting = new AbortController();
    const { signal } = exporting;
    const output = $('exportStatus');
    $('stopExport').hidden = false;
    $('exportResults').disabled = true;
    let stream;
    try {
      const { matches } = result.filtered();
      const keys = result.extraKeys || [];
      const total = matches.length + keys.length;
      const name = 'quiet-knight-' + result.source + '.pgn';
      if (total > 5000 && window.showSaveFilePicker) {
        const handle = await window.showSaveFilePicker({ suggestedName: name });
        stream = await handle.createWritable();
      }
      let count = 0;
      const chunks = [];
      async function flush(items) {
        const group = [];
        for (const item of items) {
          signal.throwIfAborted();
          group.push((item.readPgn ? await item.readPgn() : item.pgn) + '\n\n');
          count++;
        }
        const chunk = new Blob(group);
        if (stream) await stream.write(chunk);
        else chunks.push(chunk);
        output.textContent = count.toLocaleString() + ' of ' + total.toLocaleString();
        await new Promise((r) => setTimeout(r, 0));
      }
      for (let i = 0; i < matches.length; i += 500) await flush(matches.slice(i, i + 500));
      for (let i = 0; i < keys.length; i += 500) {
        const rows = await result.archive.rowsForKeys(keys.subarray(i, i + 500), signal);
        await flush(rows.map((row) => result.archive.entry(row)));
      }
      signal.throwIfAborted();
      if (stream) await stream.close();
      else {
        const link = element('a', '');
        link.href = URL.createObjectURL(new Blob(chunks, { type: 'application/x-chess-pgn' }));
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
      output.textContent = count.toLocaleString() + ' games exported.';
    } catch (e) {
      if (stream) await stream.abort().catch(() => {});
      if (result === current()) output.textContent = e.name === 'AbortError' ? 'Export canceled.' : e.message;
    } finally {
      exporting = null;
      $('stopExport').hidden = true;
      if (result === current()) $('exportResults').disabled = false;
    }
  };
}
