const Rules = (() => {
  const start = new Chess().fen();
  const color = (side) => (side === 'w' ? 'White' : 'Black');
  const other = (side) => (side === 'w' ? 'b' : 'w');
  const win = (side) => (side === 'w' ? '1-0' : '0-1');
  const draw = '1/2-1/2';
  const uci = (m) => m.from + m.to + (m.promotion || '');
  const move = (str) => ({ from: str.slice(0, 2), to: str.slice(2, 4), promotion: str[4] });
  const number = (fen, side) => fen.split(' ')[5] + (side === 'w' ? '.' : '…');

  function board(fen) {
    return Chess960.fileRights(fen) ? new Chess960.Board(fen) : new Chess(fen);
  }
  function position(input, variant = false) {
    let fen = input.trim().replace(/\s+/g, ' ');
    if (variant || Chess960.fileRights(fen)) {
      fen = Chess960.normalize(fen);
      position(Chess960.plain(fen));
      return board(fen);
    }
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

  function positionKey(game) {
    const fields = game.fen().split(' ').slice(0, 4);
    if (fields[3] !== '-' && !game.moves({ verbose: true }).some((m) => m.flags.includes('e')))
      fields[3] = '-';
    return fields.join(' ');
  }
  function occurrences(keys) {
    return keys.reduce((n, k) => n + Number(k === keys.at(-1)), 0);
  }
  // Play automatically claims available draws. A recorded line may legally
  // continue past a claim. Only the current position can be repeated here.
  function outcome(game, count = 1, claim = true) {
    if (game.in_checkmate()) return { result: win(other(game.turn())), reason: 'Checkmate' };
    if (game.in_stalemate()) return { result: draw, reason: 'Stalemate' };
    if (game.insufficient_material()) return { result: draw, reason: 'Insufficient material' };
    if (count >= 5) return { result: draw, reason: 'Fivefold repetition' };
    const half = Number(game.fen().split(' ')[4]);
    if (half >= 150) return { result: draw, reason: 'Seventy-five-move rule' };
    if (claim && count >= 3) return { result: draw, reason: 'Threefold repetition' };
    if (claim && half >= 100) return { result: draw, reason: 'Fifty-move rule' };
    return null;
  }
  function label(end) {
    if (!end) return 'In progress';
    return end.result === draw
      ? 'Draw'
      : (end.result === '1-0' ? 'White' : 'Black') + ' won' + (end.reason === 'Time' ? ' on time' : '');
  }

  // Parse the score separately from the annotations handled by Notation.read.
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
      .filter((word) => word && !/^[!?]{1,2}$/.test(word));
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

  function chess960(headers) {
    return /^(chess960|fischerrandom(chess)?)$/i.test((headers.get('Variant') || '').replace(/[\s-]/g, ''));
  }
  function parse(text, fallback = start, imported = false, variant = false) {
    const { headers, words, result } = mainline(text);
    if (chess960(headers) && !headers.has('FEN')) throw Error('Chess960 requires a starting FEN.');
    const fen = headers.get('FEN') || fallback;
    variant = variant || chess960(headers) || Chess960.fileRights(fen);
    const game = position(fen, variant);
    const startFen = game.fen();
    const moves = [];
    const keys = [positionKey(game)];
    for (const word of words) {
      const m = word.length < 24 && game.move(word);
      if (!m) throw Error('Illegal move at half-move ' + (moves.length + 1) + '.');
      moves.push(m);
      keys.push(positionKey(game));
    }
    let end = outcome(game, occurrences(keys), result === draw || (!imported && result === '*'));
    if (end && result !== '*' && end.result !== result)
      throw Error('The PGN result conflicts with the final position.');
    if (!end && result !== '*') end = { result, reason: 'Recorded result' };
    const tags = [...headers].filter(([name]) => !['Result', 'SetUp', 'FEN'].includes(name));
    if (variant && !headers.has('Variant')) tags.push(['Variant', 'Chess960']);
    return { game, startFen, moves, end, tags, keys, chess960: variant };
  }

  function timeline(startFen, moves, claimFinal = true) {
    const board = position(startFen);
    const positions = [];
    const counts = new Map();
    function record() {
      const key = positionKey(board),
        count = (counts.get(key) || 0) + 1;
      counts.set(key, count);
      positions.push({
        fen: board.fen(),
        turn: board.turn(),
        key,
        end: outcome(board, count, claimFinal && positions.length === moves.length),
      });
    }
    record();
    for (const move of moves) {
      if (!board.move(move)) throw Error('Cannot reconstruct the game.');
      record();
    }
    return positions;
  }
  function adapt(level, history, variant = false) {
    const recent = history
      .filter(
        (r) => r.mode === 'computer' && r.level === level && r.end && !r.imported && !!r.chess960 === variant,
      )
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
    board,
    position,
    positionKey,
    occurrences,
    chess960,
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
    Object.assign(
      this,
      Rules.parse(data.pgn || '', data.startFen || Rules.start, data.imported, data.chess960),
    );
    this.fixedStart =
      this.chess960 && Chess960.number(this.startFen) === data.fixedStart ? data.fixedStart : undefined;
    this.id = data.id || GameSession.newId();
    this.parentId = data.parentId;
    this.collection = data.collection || '';
    this.study = data.study || (data.imported && data.pgn ? Notation.read(data.pgn, this) : undefined);
    this.imported = !!data.imported;
    this.mode = data.mode === 'local' ? 'local' : 'computer';
    this.color = data.color === 'b' ? 'b' : 'w';
    this.level = [1, 2, 3, 4, 5].includes(data.level) ? data.level : 3;
    this.personality = ['solid', 'creative'].includes(data.personality) ? data.personality : 'balanced';
    this.clock = new GameClock(data.time, data.clock, this.moves.length);
    this.time = this.clock.control;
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
  static newId() {
    return globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);
  }
  branch() {
    this.parentId = this.id;
    this.id = GameSession.newId();
    this.imported = false;
    this.study = undefined;
    this.tags = this.tags.filter(([name]) => !['Termination', 'PlyCount', 'TimeControl'].includes(name));
  }
  get boardEnd() {
    return Rules.outcome(
      this.game,
      Rules.occurrences(this.keys),
      !this.imported || this.end?.result === Rules.draw,
    );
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
      chess960: this.chess960,
      fixedStart: this.fixedStart,
    };
  }
  get pgn() {
    const result = this.end?.result || '*';
    // Keep the live chess.js headers untouched so takebacks cannot leave a stale result.
    const tags = this.tags.map(([key, value]) => '[' + key + ' "' + value + '"]');
    tags.push('[Result "' + result + '"]');
    if (this.chess960 || this.startFen !== Rules.start)
      tags.push('[SetUp "1"]', '[FEN "' + this.startFen + '"]');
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
      parentId: this.parentId,
      collection: this.collection,
      study: this.study && structuredClone(this.study),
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
    this.keys.push(Rules.positionKey(this.game));
    this.redo = [];
    this.end = Rules.outcome(this.game, Rules.occurrences(this.keys));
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
      this.keys.pop();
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
      this.keys.push(Rules.positionKey(this.game));
      this.clock.replay(entry.time);
      this.end = entry.end;
    } while (this.computerTurn && this.redo.length);
    this.clock.pause();
  }
}
