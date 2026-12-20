// Counters do not change legal moves. An en passant square only matters when
// the side to move has a legal capture there.
const PositionSearch = (() => {
  function key(board) {
    const fields = board.fen().split(' ').slice(0, 4);
    if (fields[3] !== '-' && !board.moves({ verbose: true }).some((m) => m.flags.includes('e')))
      fields[3] = '-';
    return fields.join(' ');
  }
  function parse(text) {
    let fen = text.trim();
    if (fen.split(/\s+/).length === 4) fen += ' 0 1';
    return key(Rules.position(fen));
  }
  // Same byte order as tools/positions.cpp. Only computed once per search.
  function fingerprint(target) {
    const [, side, rights, ep] = target.split(' ');
    let h = 14695981039346656037n;
    function add(n) {
      h = BigInt.asUintN(64, (h ^ BigInt(n)) * 1099511628211n);
    }
    add(side === 'w' ? 0 : 1);
    add([...rights].reduce((mask, r) => (r === '-' ? mask : mask | (1 << 'KQkq'.indexOf(r))), 0));
    add(ep === '-' ? 64 : (ep[1] - 1) * 8 + ep.charCodeAt(0) - 97);
    const board = new Chess(target + ' 0 1');
    for (const piece of board.board().reverse().flat()) {
      add(piece ? 'pnbrqk'.indexOf(piece.type) + (piece.color === 'b' ? 6 : 0) : 12);
    }
    return {
      bucket: Number(h >> 48n),
      high: Number((h >> 16n) & 0xffffffffn),
      low: Number((h >> 8n) & 255n),
    };
  }
  // The TWIC move column uses the same square numbering as the position index.
  // Build the legal SAN names once for the selected board, including checks,
  // castling, promotions and disambiguation between identical pieces.
  function moveTable(target) {
    const board = target ? new Chess(target + ' 0 1') : new Chess();
    const names = new Map(),
      codes = new Map();
    const square = (s) => (s[1] - 1) * 8 + s.charCodeAt(0) - 97;
    const clean = (san) => san.replace(/[+#!?]+$/, '').replace('=', '');
    for (const move of board.moves({ verbose: true })) {
      const promotion = move.promotion ? 'nbrq'.indexOf(move.promotion) + 1 : 0;
      const code = (promotion << 12) | (square(move.from) << 6) | square(move.to);
      names.set(code, move.san);
      codes.set(clean(move.san), code);
    }
    return {
      names,
      turn: board.turn(),
      // Zero means the score ended here. A negative code means unusable notation.
      code: (word) => (word ? (codes.get(clean(word)) ?? -1) : 0),
    };
  }
  function find(start, moves, target) {
    const board = start === Rules.start ? new Chess() : Rules.position(start);
    if (key(board) === target) return 0;
    const [layout, turn] = target.split(' ');
    const pieces = (fen) => fen.split(' ')[0].replace(/[0-9/]/g, '').length;
    let capturesLeft = pieces(start) - pieces(layout);
    const wanted = new Chess(target + ' 0 1');
    for (let i = 0; i < moves.length; i++) {
      const move = board.move(moves[i]);
      if (!move) return -1;
      // A capture cannot be undone and a pawn cannot return to its home rank.
      // Stop an opening search as soon as the position is unreachable.
      if (move.captured && --capturesLeft < 0) return -1;
      if (move.piece === 'p' && move.from[1] === (move.color === 'w' ? '2' : '7')) {
        const pawn = wanted.get(move.from);
        if (pawn?.type === 'p' && pawn.color === move.color) return -1;
      }
      if (
        capturesLeft === 0 &&
        board.turn() === turn &&
        board.fen().startsWith(layout + ' ') &&
        key(board) === target
      )
        return i + 1;
    }
    return -1;
  }
  function accepts(game, filters) {
    if (filters.side && !(game.side || '').includes(filters.side)) return false;
    if (filters.result && filters.result !== game.result) return false;
    for (const side of ['white', 'black']) {
      const { min, max } = filters[side] || {};
      const elo = game[side + 'Elo'];
      if ((min || max) && (!elo || elo < min || (max && elo > max))) return false;
    }
    return true;
  }
  return { key, parse, fingerprint, moveTable, find, accepts };
})();
