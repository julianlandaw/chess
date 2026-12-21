// Summarize the whole selection while keeping the first batch available for review.
// Additional matches need just a four-byte game key until the reader requests them.
importScripts(
  'chess.js',
  'chess960.js',
  'game.js',
  'database.js',
  'game-stats.js',
  'positions.js',
  'twic.js',
);

onmessage = async ({ data: { file, player, issue, filters, month, query, batchSize } }) => {
  try {
    const archive = await TwicArchive.open(file);
    const signal = new AbortController().signal;
    const rows =
      filters.variantFilter === 'chess960'
        ? archive.chess960Rows(player, issue, filters, signal)
        : filters.position
          ? archive.positionRows(player, issue, filters, signal)
          : archive.filteredWeeks(filters, signal);
    const stats = new GameStats();
    const months = new Set();
    const first = [];
    let keys = new Uint32Array(0),
      used = 0;
    let update = performance.now() + 500;
    for await (const row of rows) {
      const played = GameDatabase.monthKey(row[4]);
      if (played) months.add(played);
      if (month && month !== played) continue;
      if (query.length) {
        const text = archive.entry(row).search;
        if (!query.every((word) => text.includes(word))) continue;
      }
      if (filters.minMoves || filters.maxMoves) {
        // Older archives lack the metadata. Read those scores in compressed blocks.
        const pgn = row[12] ? null : await archive.entry(row).readPgn();
        if (!GameDatabase.lengthMatches(pgn, filters, row[12])) continue;
      }
      stats.add(row[6], row[8], row[9], row[10], row[11]);
      if (stats.total <= batchSize) first.push(row);
      else {
        if (used === keys.length) {
          const larger = new Uint32Array(keys.length * 2 || 1024);
          larger.set(keys);
          keys = larger;
        }
        keys[used++] = row[0];
      }
      if (stats.total === batchSize || performance.now() >= update) {
        postMessage({ stats, months, rows: first.splice(0) });
        update = performance.now() + 500;
      }
    }
    postMessage({ stats, months, rows: first, keys: keys.subarray(0, used) }, [keys.buffer]);
  } catch (error) {
    postMessage({ error: error.message });
  }
};
