// Scan the selected online batch without blocking play or the search controls.
importScripts('chess.js', 'game.js', 'positions.js');
onmessage = ({ data: { games, target } }) => {
  const moves = PositionSearch.moveTable(target);
  if (!target) {
    const start = PositionSearch.key(new Chess());
    const openings = games.map((pgn) => {
      try {
        const { headers, words } = Rules.mainline(pgn);
        const fen = headers.get('FEN');
        if (headers.get('Variant') === 'Chess960' || (fen && PositionSearch.parse(fen) !== start)) return -1;
        return moves.code(words[0]);
      } catch {
        return -1;
      }
    });
    postMessage({ openings, done: true });
    return;
  }
  for (let i = 0; i < games.length; i++) {
    try {
      const { headers, words } = Rules.mainline(games[i]);
      if (headers.get('Variant') === 'Chess960') continue;
      const ply = PositionSearch.find(headers.get('FEN') || Rules.start, words, target);
      if (ply >= 0) postMessage({ i, ply, nextMove: moves.code(words[ply]) });
    } catch {
      // A malformed record cannot be used to establish a position.
    }
    if ((i + 1) % 10 === 0) postMessage({ scanned: i + 1 });
  }
  postMessage({ done: true });
};
