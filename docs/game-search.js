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
      if (save) {
        Library.archive(game);
        saved = true;
        saveButton.textContent = 'Saved';
        saveButton.setAttribute('aria-label', 'Saved ' + item.name);
        renderGames();
      } else switchTab('review', game, 0);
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

// Each selected source owns its request, pagination and error state.
class GameResults {
  constructor({ source, label, player, archive, issue }) {
    this.source = source;
    this.player = player;
    this.archive = archive;
    this.issue = issue;
    this.games = [];
    this.page = 0;
    this.section = element('section', 'database-results');
    this.section.id = source + 'Results';
    this.heading = element('div', 'library-heading');
    this.heading.append(element('h3', '', player ? label + ' · ' + player : label));
    this.status = element('p', '');
    this.status.setAttribute('role', 'status');
    this.list = element('div', '');
    this.pages = element('div', 'result-pages');
    this.section.append(this.heading, this.status, this.list, this.pages);
    $('searchResults').append(this.section);
  }

  async load(olderFrom = 0) {
    const filter = $('gameFilter').value;
    this.controller = new AbortController();
    const { signal } = this.controller;
    const timer = setTimeout(() => this.controller.abort(), 30000);
    this.loading = true;
    this.error = '';
    if (this.month) this.month.disabled = true;
    this.render();
    try {
      if (this.source === 'lichess') {
        const batch = await GameDatabase.lichess(this.player, this.until, signal);
        this.games.push(...batch.games);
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
        this.games = await GameDatabase.chesscom(this.player, this.month.value, signal);
      } else if (this.source === 'twic') {
        const results = await this.archive.search(this.player, this.issue, signal);
        this.games = results.games;
        this.heading.firstChild.textContent = results.label;
        if (!this.player)
          this.heading.append(
            button('Download week PGN', async (event) => {
              const btn = event.currentTarget;
              btn.disabled = true;
              try {
                const scores = [];
                for (const game of this.games) scores.push(await game.readPgn());
                downloadGame(scores.join('\n\n'), 'twic-' + (this.issue || this.archive.issues[0]));
              } catch {
                this.status.textContent = 'Could not export the week. Reopen the TWIC file.';
              } finally {
                btn.disabled = false;
              }
            }),
          );
      } else this.games = await GameDatabase.historical(this.player, signal);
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
    const query = GameDatabase.normalize($('gameFilter').value.trim()).split(/\s+/);
    const matches = this.games.filter((g) => query.every((word) => g.search.includes(word)));
    const count = matches.length;
    const perPage = 5;
    if (olderFrom && count > olderFrom) this.page = Math.floor(olderFrom / perPage);
    const first = this.page * perPage;
    const last = Math.min(first + perPage, count);
    this.status.textContent =
      this.error ||
      (this.loading
        ? 'Loading games…'
        : !this.games.length
          ? this.source === 'twic'
            ? 'No games found in that issue.'
            : 'No completed standard games found.'
          : !count
            ? 'No loaded games match this filter.'
            : first + 1 + '–' + last + ' of ' + count + (count === 1 ? ' game' : ' games'));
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
  }
}

function bindGameSearch() {
  const sources = [
    ['lichess', 'Lichess', $('useLichess')],
    ['chesscom', 'Chess.com', $('useChesscom')],
    ['twic', 'The Week in Chess', $('useTwic')],
    ['historical', 'Historical', $('useHistorical')],
  ];
  let groups = [];
  const twic = bindTwic();
  if (new URLSearchParams(location.search).get('source') === 'twic') {
    $('useLichess').checked = false;
    $('useTwic').checked = true;
  }
  for (const name of GameDatabase.collections) $('collections').append(new Option(name, name));
  function updateSources() {
    for (const [source, , box] of sources) $(source + 'Name').disabled = !box.checked;
    $('twicOptions').hidden = $('twicFile').disabled = $('twicIssue').disabled = !$('useTwic').checked;
    $('searchGames').disabled = !sources.some(([, , box]) => box.checked);
  }
  for (const [source, , box] of sources) {
    box.onchange = updateSources;
    const input = $(source + 'Name');
    input.addEventListener('input', () => input.setCustomValidity(''));
  }
  updateSources();
  $('gameSearch').onsubmit = (event) => {
    event.preventDefault();
    const searches = [];
    for (const [source, label, box] of sources) {
      if (!box.checked) continue;
      const input = $(source + 'Name');
      try {
        if (source === 'twic') {
          if (!twic.archive) {
            $('twicFile').focus();
            $('twicStatus').textContent = 'Choose twic.qkdb and wait for the index to open.';
            return;
          }
          searches.push({
            source,
            label,
            player: input.value.trim(),
            archive: twic.archive,
            issue: Number($('twicIssue').value),
          });
          continue;
        }
        const player =
          source === 'historical'
            ? GameDatabase.findCollection(input.value)
            : GameDatabase.username(input.value);
        if (!player) throw Error('Choose a player or event from the list. Try Fischer or Candidates 2022.');
        searches.push({ source, label, player });
      } catch (err) {
        input.setCustomValidity(err.message);
        input.reportValidity();
        return;
      }
    }
    for (const group of groups) group.controller.abort();
    $('importFeedback').textContent = '';
    $('searchResults').replaceChildren();
    $('gameFilter').value = '';
    $('toggleLibrary').hidden = false;
    showLibrary(false);
    groups = searches.map((search) => new GameResults(search));
    for (const group of groups) group.load();
    if (window.innerWidth <= 860) $('gameBrowser').scrollIntoView({ block: 'start' });
  };
  $('gameFilter').oninput = () => {
    for (const group of groups) {
      group.page = 0;
      group.render();
    }
  };
  $('toggleLibrary').onclick = () => {
    showLibrary($('saved-games').hidden);
    if (!$('onlineGames').hidden) for (const group of groups) group.render();
  };
}
