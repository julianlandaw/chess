function downloadGame(pgn, id) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([pgn + '\n'], { type: 'application/x-chess-pgn' }));
  anchor.download = 'quiet-knight-' + id + '.pgn';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
function renderGames() {
  const list = $('saved-games');
  list.replaceChildren();
  const games = Library.list('games');
  if (!games.length)
    list.append(
      element(
        'p',
        'empty-state',
        'Save a search result, import a PGN or finish a game to see it here. Review keeps your current board intact.',
      ),
    );
  for (const saved of games) {
    const card = element('article', 'saved-game');
    const heading = element('div', 'saved-game-head');
    const actions = element('div', 'saved-actions');
    const tags = saved.imported && GameDatabase.headers(saved.pgn || '');
    const players = tags && GameDatabase.title(tags);
    const label = players
      ? [saved.result, GameDatabase.details(tags)].filter(Boolean).join(' · ')
      : saved.imported
        ? 'PGN'
        : saved.mode === 'computer'
          ? 'vs Stockfish'
          : 'Two players';
    heading.append(
      element('strong', '', players || saved.result),
      element('span', '', new Date(saved.date).toLocaleDateString()),
    );
    card.append(heading, element('span', '', label + ' · ' + saved.plies + ' half-moves'), actions);
    function open(resume) {
      try {
        const game = new GameSession(saved);
        if (resume) replaceGame(game);
        else switchTab('review', game, players ? 0 : undefined);
      } catch (err) {
        $('importFeedback').textContent = err.message;
      }
    }
    actions.append(
      button('Review', () => open(false)),
      button('Resume', () => open(true), 'mini-button resume-game'),
      button('Copy PGN', (e) => copyText(saved.pgn, e.currentTarget, 'Copy PGN'), 'mini-button copy-game'),
      button('PGN ↓', () => downloadGame(saved.pgn, saved.id)),
      button(
        'Delete',
        () =>
          confirmAction('Delete this saved game?', () => {
            Library.write(
              'games',
              games.filter((g) => g.id !== saved.id),
            );
            renderGames();
          }),
        'mini-button danger delete-game',
      ),
    );
    list.append(card);
  }
}
function renderProgress() {
  const log = $('progressBody');
  const stats = Library.list('stats');
  const drills = Library.list('drills');
  const due = drills.filter((d) => d.due <= Date.now()).length;
  const games = Library.list('games').filter((g) => g.end && g.mode === 'computer' && !g.imported);
  const wins = games.filter((g) => g.end.result === Rules.win(g.color)).length;
  const draws = games.filter((g) => g.end.result === Rules.draw).length;
  log.replaceChildren();
  const counters = element('div', 'analysis-summary progress-stats');
  for (const [label, set] of [
    ['Tactics', QK_PUZZLES],
    ['Openings', Openings],
    ['Endgames', Endgames],
  ]) {
    counters.append(
      metric(set.filter((item) => practice.solved.has(item.id)).length + '/' + set.length, label),
    );
  }
  log.append(
    counters,
    element('h3', '', 'Computer games'),
    element(
      'p',
      '',
      wins +
        ' wins · ' +
        draws +
        ' draws · ' +
        (games.length - wins - draws) +
        ' losses in the game library.',
    ),
  );
  log.append(element('h3', '', 'Accuracy over time'));
  const recent = stats
    .filter((s) => s.accuracy !== null)
    .slice(0, 8)
    .reverse();
  if (recent.length) {
    const trend = element('div', 'trend');
    for (const entry of recent) {
      const column = element('div', 'trend-col');
      const bar = element('div', 'trend-bar');
      bar.style.height = entry.accuracy + 'px';
      column.title = new Date(entry.date).toLocaleString() + ' · ' + entry.plies + ' moves';
      column.append(element('span', '', entry.accuracy + '%'), bar);
      trend.append(column);
    }
    log.append(
      trend,
      element(
        'p',
        '',
        'Last ' +
          recent.length +
          ' reviews, oldest first. Computer games count your moves. Local games and imports count both sides.',
      ),
    );
    const counts = {};
    for (const entry of stats)
      for (const [theme, n] of Object.entries(entry.counts || {})) counts[theme] = (counts[theme] || 0) + n;
    log.append(element('h3', '', 'Recurring mistakes'));
    const themes = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!themes.length) log.append(element('p', '', 'No mistakes recorded yet.'));
    for (const [theme, n] of themes) {
      const line = element('div', 'saved-game-head');
      line.append(element('span', '', theme), element('strong', '', n));
      log.append(line);
    }
  } else log.append(element('p', '', 'Analyze a game in Review to start tracking mistakes and accuracy.'));
  log.append(
    element(
      'p',
      'insight',
      due +
        ' of ' +
        drills.length +
        ' personal exercises due. Solved positions return after longer intervals.',
    ),
  );
  $('practiceMistakes').disabled = !drills.length;
}
function bindLibrary() {
  $('downloadCurrent').onclick = () => downloadGame(session.pgn, session.id);
  $('practiceMistakes').onclick = () => {
    practice.mode = 'personal';
    practice.index = 0;
    switchTab('puzzles');
  };
  $('pgnFile').onchange = async () => {
    const file = $('pgnFile').files[0];
    if (!file) return;
    if (file.size > 150000) {
      $('importFeedback').textContent = 'Choose a game under 150 KB.';
      return;
    }
    try {
      $('pgnInput').value = await file.text();
      $('importFeedback').textContent = '';
    } catch {
      $('importFeedback').textContent = 'This file could not be opened.';
    }
  };
  $('importPgn').onclick = () => {
    try {
      const game = new GameSession({ pgn: $('pgnInput').value, mode: 'local', imported: true });
      if (!game.moves.length) throw Error('Enter at least one legal move.');
      Library.archive(game);
      showLibrary(true);
      $('importFeedback').textContent = '';
      $('pgnInput').value = '';
      $('pgnFile').value = '';
      switchTab('review', game);
    } catch (err) {
      $('importFeedback').textContent = err.message;
    }
  };
}
