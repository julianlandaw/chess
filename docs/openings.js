// A snapshot contains only the first ten moves per side. Keep individual
// lines so filters and simulations can use exactly the same sample.
const OpeningBook = (() => {
  const limit = 20;
  function parse({ pgn, side, date, mistakes }, cache) {
    const { headers, words, result } = Rules.mainline(pgn);
    if (!words.length || result === '*' || !['w', 'b'].includes(side)) return;
    const variant = Rules.chess960(headers);
    if (variant && !headers.has('FEN')) return;
    const start = Rules.position(headers.get('FEN') || Rules.start, variant).fen();
    const uci = [],
      san = [];
    let fen = start,
      game;
    // Memoize common prefixes to avoid replaying popular openings thousands of times.
    for (const word of words.slice(0, limit)) {
      const key = fen + ' ' + word;
      const entry = cache.get(key);
      if (entry) {
        uci.push(entry.uci);
        san.push(entry.san);
        fen = entry.fen;
        game = null;
      } else {
        game ??= Rules.board(fen);
        const m = game.move(word);
        if (!m) return;
        fen = game.fen();
        const move = Rules.uci(m);
        uci.push(move);
        san.push(m.san);
        if (cache.size < 30000) cache.set(key, { fen, uci: move, san: m.san });
      }
    }
    const played = (headers.get('Date') || headers.get('UTCDate') || date || '')
      .slice(0, 10)
      .replace(/[./]/g, '-');
    const opening =
      [headers.get('ECO'), headers.get('Opening')].filter((v) => v && v !== '?').join(' · ') ||
      san.slice(0, 4).join(' ');
    return {
      start,
      variant: variant || Chess960.fileRights(start),
      uci,
      san,
      result,
      side,
      played,
      opening,
      mistakes,
    };
  }

  function recent(row, today = new Date()) {
    const from = new Date(today);
    from.setUTCFullYear(from.getUTCFullYear() - 1);
    return (
      /^\d{4}-\d\d-\d\d$/.test(row.played) &&
      row.played >= from.toISOString().slice(0, 10) &&
      row.played <= today.toISOString().slice(0, 10)
    );
  }
  function matches(rows, path) {
    return rows.filter((game) => path.every((move, i) => game.uci[i] === move));
  }
  function group(rows, key) {
    const groups = new Map();
    for (const row of rows) {
      const name = key(row);
      if (!name) continue;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(row);
    }
    return [...groups].sort((a, b) => b[1].length - a[1].length);
  }
  function record(rows) {
    const { player } = new GameStats(rows);
    return { ...player, ...GameStats.record(player) };
  }
  function reply(prep, moves, random = Math.random) {
    const path = moves.map(Rules.uci);
    const pool = matches(prep.rows, path).filter((r) => r.uci.length > path.length);
    return pool[Math.floor(random() * pool.length)]?.uci[path.length];
  }
  return { limit, parse, recent, matches, group, record, reply };
})();
