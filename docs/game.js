const Rules = (() => {
  const start = new Chess().fen();
  const color = (side) => (side === 'w' ? 'White' : 'Black');
  const other = (side) => (side === 'w' ? 'b' : 'w');
  const win = (side) => (side === 'w' ? '1-0' : '0-1');
  const draw = '1/2-1/2';
  const uci = (m) => m.from + m.to + (m.promotion || '');
  const move = (str) => ({ from: str.slice(0, 2), to: str.slice(2, 4), promotion: str[4] });
  const number = (fen, side) => fen.split(' ')[5] + (side === 'w' ? '.' : '…');

  function position(input) {
    const fen = input.trim().replace(/\s+/g, ' ');
    const [pieces, turn, rights, ep, half, full] = fen.split(' ');
    const game = new Chess();
    if (
      !game.validate_fen(fen).valid ||
      /0/.test(pieces) ||
      !/^\d{1,8}$/.test(half) ||
      !/^[1-9]\d{0,7}$/.test(full) ||
      !game.load(fen)
    )
      throw Error('Check all six FEN fields.');
    for (const side of ['w', 'b']) {
      const army = [...pieces].filter((c) => (side === 'w' ? /[A-Z]/.test(c) : /[a-z]/.test(c)));
      const count = (type) => army.filter((c) => c.toLowerCase() === type).length;
      const promotions = ['n', 'b', 'r', 'q'].reduce(
        (n, t) => n + Math.max(0, count(t) - (t === 'q' ? 1 : 2)),
        0,
      );
      if (count('k') !== 1 || army.length > 16 || count('p') + promotions > 8)
        throw Error('Check the kings and piece counts.');
    }
    const rows = pieces.split('/');
    if (/[pP]/.test(rows[0] + rows[7])) throw Error('Pawns cannot start on the first or last rank.');
    const has = (sq, c, t) => game.get(sq)?.color === c && game.get(sq).type === t;
    for (const right of rights.replace('-', '')) {
      const side = /[KQ]/.test(right) ? 'w' : 'b',
        rank = side === 'w' ? '1' : '8';
      if (!has('e' + rank, side, 'k') || !has((/k/i.test(right) ? 'h' : 'a') + rank, side, 'r'))
        throw Error('Castling rights do not match the king and rooks.');
    }
    if (
      ep !== '-' &&
      (game.get(ep) ||
        Number(half) !== 0 ||
        game.get(ep[0] + (turn === 'w' ? '7' : '2')) ||
        !has(ep[0] + (turn === 'w' ? '5' : '4'), other(turn), 'p'))
    )
      throw Error('Check the en passant target.');
    if (new Chess(pieces + ' ' + other(turn) + ' - - 0 1').in_check())
      throw Error('The side that just moved would be in check.');
    return game;
  }

  function outcome(game) {
    if (game.in_checkmate()) return { result: win(other(game.turn())), reason: 'Checkmate' };
    if (game.in_stalemate()) return { result: draw, reason: 'Stalemate' };
    if (game.insufficient_material()) return { result: draw, reason: 'Insufficient material' };
    if (game.in_threefold_repetition()) return { result: draw, reason: 'Threefold repetition' };
    if (game.in_draw()) return { result: draw, reason: 'Fifty-move rule' };
    return null;
  }
  function label(end) {
    if (!end) return 'In progress';
    return end.result === draw
      ? 'Draw'
      : (end.result === '1-0' ? 'White' : 'Black') + ' won' + (end.reason === 'Time' ? ' on time' : '');
  }

  // Only accept a single main line. Discard comments and variations before parsing moves.
  function mainline(text) {
    if (typeof text !== 'string' || text.length > 150000) throw Error('Choose one game under 150 KB.');
    const headers = new Map();
    let body = text
      .replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]\s*$/gm, (_, key, val) => {
        if (headers.has(key)) throw Error('Import one game at a time.');
        headers.set(key, val);
        return '';
      })
      .replace(/\{[^}]*\}|;[^\n]*/g, ' ');
    let depth = 0,
      main = '';
    for (const char of body) {
      if (char === '(') {
        depth++;
        main += ' ';
      } else if (char === ')') depth--;
      else if (!depth) main += char;
      if (depth < 0) break;
    }
    if (depth) throw Error('Unbalanced PGN variation.');
    body = main;
    if (headers.get('SetUp') === '1' && !headers.has('FEN')) throw Error('Missing starting FEN.');
    const words = body
      .replace(/\$\d+|\d+\.(?:\.\.)?|\.\.\./g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const valid = (r) => ['*', draw, '1-0', '0-1'].includes(r);
    const marker = valid(words.at(-1)) ? words.pop() : null;
    const tag = headers.get('Result');
    if ((tag && !valid(tag)) || (marker && tag && marker !== tag)) throw Error('Inconsistent PGN result.');
    if (words.length > 1000) throw Error('This game has too many moves.');
    return {
      headers,
      words: words.map((word) => word.replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O')),
      result: marker || tag || '*',
    };
  }

  function parse(text, fallback = start) {
    const { headers, words, result } = mainline(text);
    const game = position(headers.get('FEN') || fallback);
    const startFen = game.fen();
    const moves = [];
    for (const word of words) {
      const m = word.length < 24 && game.move(word);
      if (!m) throw Error('Illegal move at half-move ' + (moves.length + 1) + '.');
      moves.push(m);
    }
    let end = outcome(game);
    if (end && result !== '*' && end.result !== result)
      throw Error('The PGN result conflicts with the final position.');
    if (!end && result !== '*') end = { result, reason: 'Recorded result' };
    const tags = [...headers].filter(([name]) => !['Result', 'SetUp', 'FEN'].includes(name));
    return { game, startFen, moves, end, tags };
  }

  function timeline(startFen, moves) {
    const board = position(startFen);
    const positions = [{ fen: board.fen(), turn: board.turn(), end: outcome(board) }];
    for (const move of moves) {
      if (!board.move(move)) throw Error('Cannot reconstruct the game.');
      positions.push({ fen: board.fen(), turn: board.turn(), end: outcome(board) });
    }
    return positions;
  }
  function adapt(level, history) {
    const recent = history
      .filter((r) => r.mode === 'computer' && r.level === level && r.end && !r.imported)
      .slice(0, 3);
    if (recent.length < 3) return level;
    const points = recent.reduce(
      (n, r) => n + (r.end.result === draw ? 0.5 : Number(r.end.result === win(r.color))),
      0,
    );
    return Math.min(5, Math.max(1, level + (points >= 2.5 ? 1 : points <= 0.5 ? -1 : 0)));
  }
  return {
    start,
    color,
    other,
    win,
    draw,
    uci,
    move,
    number,
    position,
    outcome,
    label,
    mainline,
    parse,
    timeline,
    adapt,
  };
})();

class GameSession {
  constructor(data = {}) {
    Object.assign(this, Rules.parse(data.pgn || '', data.startFen || Rules.start));
    this.id = data.id || Date.now();
    this.imported = !!data.imported;
    this.mode = data.mode === 'local' ? 'local' : 'computer';
    this.color = data.color === 'b' ? 'b' : 'w';
    this.level = [1, 2, 3, 4, 5].includes(data.level) ? data.level : 3;
    this.personality = ['solid', 'creative'].includes(data.personality) ? data.personality : 'balanced';
    this.time = ['180+2', '300+3', '600+0'].includes(data.time) ? data.time : 'none';
    this.clock = new GameClock(this.time, data.clock, this.moves.length);
    if (
      data.end &&
      [Rules.draw, '1-0', '0-1'].includes(data.end.result) &&
      (!this.end || data.end.result === this.end.result)
    )
      this.end = { result: data.end.result, reason: String(data.end.reason) };
    if (!this.end && /^(White|Black) won on time$/.test(data.result))
      this.end = { result: data.result.startsWith('White') ? '1-0' : '0-1', reason: 'Time' };
    this.redo = [];
    this.paused = this.computerTurn && !!data.paused;
  }
  get computerTurn() {
    return !this.end && this.mode === 'computer' && this.game.turn() !== this.color;
  }
  get options() {
    return {
      mode: this.mode,
      color: this.color,
      level: this.level,
      personality: this.personality,
      time: this.time,
    };
  }
  get pgn() {
    const result = this.end?.result || '*';
    // Keep the live chess.js headers untouched so takebacks cannot leave a stale result.
    const tags = this.tags.map(([key, value]) => '[' + key + ' "' + value + '"]');
    tags.push('[Result "' + result + '"]');
    if (this.startFen !== Rules.start) tags.push('[SetUp "1"]', '[FEN "' + this.startFen + '"]');
    const notation = [];
    let n = Number(this.startFen.split(' ')[5]);
    for (const [i, m] of this.moves.entries()) {
      if (m.color === 'w') notation.push(n + '.');
      else if (!i) notation.push(n + '...');
      notation.push(m.san);
      if (m.color === 'b') n++;
    }
    return tags.join('\n') + '\n\n' + [...notation, result].join(' ');
  }
  serialize() {
    return {
      ...this.options,
      id: this.id,
      imported: this.imported,
      startFen: this.startFen,
      pgn: this.pgn,
      paused: this.paused,
      clock: this.clock.serialize(),
      plies: this.moves.length,
      result: Rules.label(this.end),
      end: this.end,
      date: new Date().toISOString(),
    };
  }
  tick(now) {
    if (this.end || !this.clock.settle(this.game.turn(), now)) return false;
    const winner = Rules.other(this.game.turn());
    const bare = !this.game
      .board()
      .flat()
      .some((p) => p?.color === winner && p.type !== 'k');
    this.finish(bare ? Rules.draw : Rules.win(winner), 'Time');
    return true;
  }
  finish(result, reason) {
    this.end = { result, reason };
    this.clock.pause();
    this.paused = false;
  }
  play(input, engine = false, now = performance.now()) {
    if (this.end || engine !== this.computerTurn || this.paused || this.tick(now)) return null;
    const m = this.game.move(input);
    if (!m) return null;
    this.clock.moved(m.color);
    this.moves.push(m);
    this.redo = [];
    this.end = Rules.outcome(this.game);
    if (this.end) this.clock.pause();
    else this.clock.start(now);
    return m;
  }
  undo() {
    if (!this.moves.length) return;
    this.paused = false;
    do {
      this.redo.push({ move: this.moves.pop(), time: this.clock.rollback(), end: this.end });
      this.game.undo();
      this.end = null;
    } while (this.computerTurn && this.moves.length);
    this.paused = this.computerTurn;
  }
  redoMove() {
    this.paused = false;
    do {
      const entry = this.redo.pop();
      if (!entry) break;
      this.moves.push(this.game.move(entry.move));
      this.clock.replay(entry.time);
      this.end = entry.end;
    } while (this.computerTurn && this.redo.length);
    this.clock.pause();
  }
}
