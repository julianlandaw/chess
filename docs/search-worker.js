// Scan the selected online batch without blocking play or the search controls.
importScripts('chess.js', 'game.js', 'positions.js');
onmessage = ({ data: { games, target } }) => {
  for (let i = 0; i < games.length; i++) {
    try {
      const { headers, words } = Rules.mainline(games[i]);
      if (headers.get('Variant') === 'Chess960') continue;
      const ply = PositionSearch.find(headers.get('FEN') || Rules.start, words, target);
      if (ply >= 0) postMessage({ i, ply });
    } catch {
      // A malformed record cannot be used to establish a position.
    }
    if ((i + 1) % 10 === 0) postMessage({ scanned: i + 1 });
  }
  postMessage({ done: true });
};
