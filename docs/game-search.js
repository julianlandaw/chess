function showLibrary(saved) {
  $('libraryTitle').textContent = saved ? 'Saved games' : 'Search results';
  $('toggleLibrary').textContent = saved ? 'Search results' : 'Saved games';
  $('saved-games').hidden = !saved;
  $('onlineGames').hidden = saved;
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
      if (/^\[Variant "Chess960"\]/im.test(pgn))
        throw Error('This game uses Chess960. Review supports standard chess.');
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

// Each search owns its request, pagination and error state.
class GameResults {
  constructor({ source, label, player, archive, issue, filters }) {
    this.source = source;
    this.player = player;
    this.archive = archive;
    this.issue = issue;
    this.filters = filters;
    this.moveTable = PositionSearch.moveTable(filters.position);
    this.controller = new AbortController();
    this.games = [];
    this.page = 0;
    this.section = element('section', 'database-results');
    this.section.id = source + 'Results';
    this.heading = element('div', 'library-heading');
    this.heading.append(element('h3', '', player ? label + ' · ' + player : label));
    this.status = element('p', '');
    this.status.setAttribute('role', 'status');
    this.summary = element('section', 'game-stats');
    this.summary.setAttribute('aria-label', 'Game summary');
    this.list = element('div', '');
    this.pages = element('div', 'result-pages');
    this.section.append(this.heading, this.summary, this.status, this.list, this.pages);
    $('searchResults').append(this.section);
  }

  async addOnline(games) {
    const { signal } = this.controller;
    signal.throwIfAborted();
    const candidates = games.filter((game) => {
      game.side = GameDatabase.playerSide(game, this.player, this.source);
      return PositionSearch.accepts(game, this.filters);
    });
    if (!candidates.length) return;
    const worker = new Worker('search-worker.js');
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
                this.games.push(game);
              });
            resolve();
          } else if (data.scanned) {
            if (data.scanned % 100 === 0) this.render();
            this.status.textContent = 'Checking positions · ' + data.scanned + ' of ' + candidates.length;
          } else {
            const match = candidates[data.i];
            match.matchPly = data.ply;
            match.nextMove = data.nextMove;
            this.games.push(match);
            if (this.games.length <= 5) this.render();
          }
        };
        worker.onerror = () => reject(Error('Could not scan games. Open the site over HTTP or HTTPS.'));
        worker.postMessage({ games: candidates.map((g) => g.pgn), target: this.filters.position });
      });
    } finally {
      signal.removeEventListener('abort', abort);
      worker.terminate();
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
          this.appendRows(data.rows);
          if (data.keys) {
            this.extraKeys = data.keys;
            // Small unfiltered searches can be refined entirely in memory.
            this.fullScan = Boolean(query.length || data.keys.length);
            resolve();
          } else if (data.rows.length) this.render();
          else this.showStats(this.archiveStats);
        };
        worker.postMessage({
          file: this.archive.file,
          player: this.player,
          issue: this.issue,
          filters: this.filters,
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
    const partial = (this.loading || !!this.error) && !this.extraKeys;
    renderGameStats(
      this.summary,
      stats,
      partial,
      this.source === 'lichess' && !!this.until,
      this.moveTable,
      this.filters.position,
    );
  }

  async load(olderFrom = 0) {
    const filter = $('gameFilter').value;
    if (this.controller.signal.aborted) this.controller = new AbortController();
    const { signal } = this.controller;
    const timer = this.source !== 'twic' && setTimeout(() => this.controller.abort(), 30000);
    this.loading = true;
    this.error = '';
    if (this.month) this.month.disabled = true;
    this.render();
    try {
      if (
        this.filters.side &&
        (!this.player || (this.source === 'historical' && !GameDatabase.isPlayer(this.player)))
      )
        throw Error('Choose a player to filter by color, or select Either color.');
      if (this.source === 'lichess') {
        const batch = await GameDatabase.lichess(this.player, this.until, signal);
        clearTimeout(timer);
        await this.addOnline(batch.games);
        this.until = batch.until;
      } else if (this.source === 'chesscom') {
        if (!this.month) {
          const months = await GameDatabase.months(this.player, signal);
          if (!months.length) return;
          this.month = element('select', '');
          this.month.setAttribute('aria-label', 'Chess.com archive month');
          for (const month of months) {
            const label = new Date(month.replace('/', '-') + '-01T00:00:00').toLocaleDateString(undefined, {
              month: 'short',
              year: 'numeric',
            });
            this.month.append(new Option(label, month));
          }
          this.month.disabled = true;
          this.month.onchange = () => {
            this.page = 0;
            this.games = [];
            this.load();
          };
          this.heading.append(this.month);
        }
        const games = await GameDatabase.chesscom(this.player, this.month.value, signal);
        clearTimeout(timer);
        await this.addOnline(games);
      } else if (this.source === 'twic') {
        const { position, side, white, black, result } = this.filters;
        const rated = white.min || white.max || black.min || black.max;
        if (!this.archive.index.positions && (position || side || rated))
          throw Error(
            'This file lacks position, rating and color data. Rebuild it with python3 tools/update_twic.py and reopen it.',
          );
        if (position || (!this.player && !this.issue && (rated || result))) {
          await this.loadMatches();
          return;
        }
        const results = await this.archive.search(this.player, this.issue, signal);
        this.games = results.games.filter((game) => PositionSearch.accepts(game, this.filters));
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
        const games = await GameDatabase.historical(this.player, signal);
        clearTimeout(timer);
        await this.addOnline(games);
      }
    } catch (err) {
      if (signal.aborted) this.error = 'The request timed out. Try again later.';
      else if (this.source === 'twic') this.error = err.message;
      else if (err instanceof TypeError)
        this.error = 'Could not reach this source. Check your connection or try later.';
      else if (err instanceof SyntaxError) this.error = 'This source returned unreadable game data.';
      else this.error = err.message;
    } finally {
      clearTimeout(timer);
      this.loading = false;
      if (this.month) this.month.disabled = false;
      if (this.section.isConnected) this.render(filter === $('gameFilter').value ? olderFrom : 0);
    }
  }

  render(olderFrom = 0) {
    const query = resultWords();
    const matches =
      this.fullScan || !query.length
        ? this.games
        : this.games.filter((g) => query.every((word) => g.search.includes(word)));
    const count = matches.length;
    this.showStats(this.fullScan && this.archiveStats ? this.archiveStats : new GameStats(matches));
    const perPage = 5;
    if (olderFrom && count > olderFrom) this.page = Math.floor(olderFrom / perPage);
    const first = this.page * perPage;
    const last = Math.min(first + perPage, count);
    this.status.textContent =
      this.error ||
      (this.loading
        ? this.filters.position
          ? 'Searching positions…'
          : 'Loading games…'
        : !this.games.length
          ? 'No matching games found in this selection.'
          : !count
            ? 'No loaded games match this filter.'
            : first +
              1 +
              '–' +
              last +
              ' of ' +
              count +
              (this.extraKeys?.length ? ' loaded games' : count === 1 ? ' game' : ' games'));
    if (this.error && ['lichess', 'chesscom'].includes(this.source)) {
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
    if (this.source === 'twic' && count > perPage) {
      const page = element('input', 'twic-page');
      page.type = 'number';
      page.min = 1;
      page.max = Math.ceil(count / perPage);
      page.value = this.page + 1;
      page.setAttribute('aria-label', 'TWIC results page');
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
    if (this.until && !this.loading) this.pages.append(button('Load older games', () => this.load(count)));
    if (this.extraKeys?.length && !this.loading)
      this.pages.append(button('Load more matches', () => this.load(count)));
  }
}

function bindFilters() {
  const fields = $('gameFilters');
  const fen = $('positionFen');
  const feedback = $('filterFeedback');
  function setBoard(board) {
    if (!board) {
      feedback.textContent = 'Open a game in Review first.';
      return;
    }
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
      return {
        position: fen.value.trim() ? PositionSearch.parse(fen.value) : '',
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
function showFilters({ position, side, result, white, black }) {
  const summary = $('searchSummary');
  summary.replaceChildren();
  const labels = element('div', '');
  if (position) {
    const board = new Chess(position + ' 0 1');
    const preview = element('div', 'position-preview');
    preview.setAttribute('role', 'img');
    preview.setAttribute('aria-label', 'Position · ' + position);
    board
      .board()
      .flat()
      .forEach((piece, i) => {
        const square = element('span', (i + Math.floor(i / 8)) % 2 ? 'dark' : '');
        if (piece) square.append(pieceIcon(piece.type, piece.color));
        preview.append(square);
      });
    summary.append(preview);
    labels.append(element('strong', '', Rules.color(board.turn()) + ' to move'));
  }
  if (side) labels.append(element('div', '', 'Player as ' + Rules.color(side)));
  if (result) labels.append(element('div', '', Rules.label({ result })));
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
  for (const name of GameDatabase.collections) $('collections').append(new Option(name, name));

  function runSearch(search) {
    results?.controller.abort();
    $('searchResults').replaceChildren();
    currentSearch = search;
    results = new GameResults(search);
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
      results.controller.abort();
      results = currentSearch = null;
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
    const search = { source, label: panel.querySelector('summary').textContent, filters };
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
    showFilters(filters);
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
