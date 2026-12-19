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
  function open(save) {
    try {
      const game = new GameSession({ id: item.id, pgn: item.pgn, mode: 'local', imported: true });
      if (!game.moves.length) throw Error('No playable moves.');
      if (save) {
        Library.archive(game);
        saveButton.textContent = 'Saved';
        saveButton.disabled = true;
        renderGames();
      } else switchTab('review', game, 0);
    } catch (err) {
      error.textContent = 'Could not read this game. ' + err.message;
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
  constructor(source, label, player) {
    this.source = source;
    this.player = player;
    this.games = [];
    this.page = 0;
    this.section = element('section', 'database-results');
    this.section.id = source + 'Results';
    this.heading = element('div', 'library-heading');
    this.heading.append(element('h3', '', label + ' · ' + player));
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
      } else this.games = await GameDatabase.historical(this.player, signal);
    } catch (err) {
      if (signal.aborted) this.error = 'The request timed out. Try again later.';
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
          ? 'No completed standard games found.'
          : !count
            ? 'No loaded games match this filter.'
            : first + 1 + '–' + last + ' of ' + count + (count === 1 ? ' game' : ' games'));
    if (this.error && this.source !== 'historical') {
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
    ['historical', 'Historical', $('useHistorical')],
  ];
  let groups = [];
  for (const name of GameDatabase.collections) $('collections').append(new Option(name, name));
  function updateSources() {
    for (const [source, , box] of sources) $(source + 'Name').disabled = !box.checked;
    $('searchGames').disabled = !sources.some(([, , box]) => box.checked);
  }
  for (const [source, , box] of sources) {
    box.onchange = updateSources;
    const input = $(source + 'Name');
    input.oninput = () => input.setCustomValidity('');
  }
  updateSources();
  $('gameSearch').onsubmit = (event) => {
    event.preventDefault();
    const searches = [];
    for (const [source, label, box] of sources) {
      if (!box.checked) continue;
      const input = $(source + 'Name');
      try {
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
    $('searchResults').replaceChildren();
    $('gameFilter').value = '';
    $('toggleLibrary').hidden = false;
    showLibrary(false);
    groups = searches.map(({ source, label, player }) => new GameResults(source, label, player));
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
