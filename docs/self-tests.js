function runSelfTests() {
  const results = [];
  function check(name, fn) {
    try {
      const pass = !!fn();
      results.push({ name, pass });
    } catch (error) {
      results.push({ name, pass: false, detail: error.message });
    }
  }
  const deck = [...QK_PUZZLES, ...Openings, ...Endgames];
  check('Lesson IDs are unique', () => new Set(deck.map((p) => p.id)).size === deck.length);
  for (const lesson of deck) {
    check(lesson.title + ' • playable starting position', () => !Rules.outcome(Rules.position(lesson.fen)));
    if (!lesson.line) continue;
    check(lesson.title + ' • complete legal solution', () => {
      const g = Rules.position(lesson.fen);
      return (
        lesson.line.every((uci) => g.move(Rules.move(uci))) &&
        (lesson.objective !== 'checkmate' || g.in_checkmate())
      );
    });
  }
  check('Basic move validation', () => {
    const g = new Chess();
    return !g.move('e5') && g.move('e4') && g.turn() === 'b';
  });
  check('Round trip FEN', () => {
    const g = new Chess();
    g.move('e4');
    return Rules.position(g.fen()).fen() === g.fen();
  });
  check('Round trip PGN from Black’s move', () => {
    const g = new GameSession({ mode: 'local', startFen: '8/5q2/8/8/8/6k1/8/7K b - - 0 29' });
    g.play(Rules.move('f7f1'));
    return Rules.parse(g.pgn).game.fen() === g.game.fen() && g.end.result === '0-1';
  });
  check('App startup completed', () => document.body.dataset.ready === 'true');
  check('Required controls exist', () =>
    [
      'board',
      'fitBoard',
      'timeControl',
      'personality',
      'fenInput',
      'hintPuzzle',
      'announcer',
      'pgnInput',
    ].every((id) => $(id)),
  );
  check('Unique DOM IDs', () => {
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    return ids.length === new Set(ids).size;
  });
  check('Feature modules loaded', () => window.StockfishController && window.QKStorage && window.QK_PUZZLES);
  return results;
}
window.QuietKnight = {
  ready: appReady,
  get game() {
    return session.game;
  },
  puzzles: QK_PUZZLES,
  runSelfTests,
  loadFenPosition,
  fitBoardToWindow,
};
if (new URLSearchParams(location.search).has('selftest')) {
  appReady.then(() => {
    const failures = runSelfTests().filter((result) => !result.pass);
    document.body.dataset.selftest = failures.length ? 'failed' : 'passed';
    document.body.dataset.selftestFailures = failures.map((r) => r.name).join('|');
  });
}
