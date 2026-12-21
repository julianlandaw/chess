importScripts('chess.js', 'chess960.js', 'game.js', 'openings.js');

const cache = new Map();
onmessage = ({ data }) => {
  const rows = [];
  for (const game of data) {
    try {
      const row = OpeningBook.parse(game, cache);
      if (row) rows.push(row);
    } catch {
      // Skip individual malformed scores. The UI reports the number omitted.
    }
  }
  postMessage(rows);
};
