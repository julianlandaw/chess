// Chess960 uses file letters for castling rights internally. A castling move
// targets the rook, as in UCI_Chess960, so a king step is never ambiguous.
const Chess960 = (() => {
  const files = 'abcdefgh';
  const fileRights = (fen) => /[A-Ha-h]/.test(fen.split(' ')[2] || '');
  function start(id) {
    if (!Number.isInteger(id) || id < 0 || id > 959) throw Error('Choose a position from 0 to 959.');
    const rank = Array(8).fill('');
    const empty = () => rank.flatMap((p, i) => (p ? [] : [i]));
    rank[(id % 4) * 2 + 1] = 'B';
    id = Math.floor(id / 4);
    rank[(id % 4) * 2] = 'B';
    id = Math.floor(id / 4);
    rank[empty()[id % 6]] = 'Q';
    id = Math.floor(id / 6);
    const spots = empty();
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 5; j++) {
        if (id-- === 0) rank[spots[i]] = rank[spots[j]] = 'N';
      }
    const [left, king, right] = empty();
    rank[left] = rank[right] = 'R';
    rank[king] = 'K';
    const back = rank.join(''),
      rights = files[right] + files[left];
    return (
      back.toLowerCase() +
      '/pppppppp/8/8/8/8/PPPPPPPP/' +
      back +
      ' w ' +
      rights.toUpperCase() +
      rights +
      ' - 0 1'
    );
  }
  let numbers;
  function number(fen) {
    numbers ??= new Map(Array.from({ length: 960 }, (_, i) => [start(i).split(' ')[0], i]));
    return numbers.get(fen.split(' ')[0]);
  }
  function isStart(fen) {
    const id = number(fen);
    return id !== undefined && start(id) === fen;
  }
  function plain(fen) {
    const fields = fen.split(' ');
    fields[2] = '-';
    return fields.join(' ');
  }
  // Accept X-FEN K/Q for the outer rooks as well as explicit Shredder-FEN files.
  function normalize(fen) {
    const fields = fen.trim().split(/\s+/);
    if (fields[2] === '-') return fields.join(' ');
    const board = new Chess();
    const invalid = () => {
      throw Error('Check the Chess960 king and castling rooks.');
    };
    if (!board.load(plain(fields.join(' '))) || !/^[A-HKQa-hkq]{1,4}$/.test(fields[2])) invalid();
    const rights = {};
    for (const value of fields[2]) {
      const w = value === value.toUpperCase(),
        side = w ? 'w' : 'b',
        rank = w ? '1' : '8';
      const has = (f, t) => board.get(f + rank)?.type === t && board.get(f + rank).color === side;
      const king = [...files].find((f) => has(f, 'k'));
      const rooks = [...files].filter((f) => has(f, 'r'));
      let file = value.toLowerCase();
      if (file === 'k') file = rooks.at(-1);
      if (file === 'q') file = rooks[0];
      const wing = file > king ? 'k' : 'q',
        key = side + wing;
      if (
        !king ||
        !rooks.includes(file) ||
        rights[key] ||
        ('kq'.includes(value.toLowerCase()) && wing !== value.toLowerCase())
      )
        invalid();
      rights[key] = w ? file.toUpperCase() : file;
    }
    fields[2] = ['wk', 'wq', 'bk', 'bq'].map((k) => rights[k] || '').join('');
    return fields.join(' ');
  }
  class Board {
    constructor(fen) {
      this.stack = [];
      this.base = new Chess(plain(fen));
      this.SQUARES = this.base.SQUARES;
      this.rights = fen.split(' ')[2].replace('-', '');
    }
    fen() {
      const parts = this.base.fen().split(' ');
      parts[2] = this.rights || '-';
      return parts.join(' ');
    }
    get(sq) {
      return this.base.get(sq);
    }
    board() {
      return this.base.board();
    }
    turn() {
      return this.base.turn();
    }
    in_check() {
      return this.base.in_check();
    }
    in_checkmate() {
      return this.base.in_checkmate();
    }
    insufficient_material() {
      return this.base.insufficient_material();
    }
    in_stalemate() {
      return this.base.in_stalemate() && !this.castles().length;
    }
    history(opts = {}) {
      return this.stack.map(({ move }) => (opts.verbose ? move : move.san));
    }
    castles(square) {
      const color = this.turn(),
        rank = color === 'w' ? '1' : '8';
      const rights = [...this.rights].filter((r) => (r === r.toUpperCase()) === (color === 'w'));
      if (!rights.length || this.in_check()) return [];
      const sq = (i) => files[i] + rank;
      const king = [...files].findIndex(
        (f) => this.get(f + rank)?.type === 'k' && this.get(f + rank).color === color,
      );
      if (king < 0 || (square && square !== sq(king))) return [];
      const castles = [];
      for (const letter of rights) {
        const rook = files.indexOf(letter.toLowerCase());
        const short = rook > king,
          k = short ? 6 : 2,
          r = short ? 5 : 3;
        const path = (a, b) =>
          Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + i * Math.sign(b - a));
        if ([...path(king, k), ...path(rook, r)].some((i) => i !== king && i !== rook && this.get(sq(i))))
          continue;
        // Test the king's transit squares with the rook still on its original
        // file. Recheck the destination after the rook moves, even for a stationary king.
        const trial = new Chess(this.base.fen());
        trial.remove(sq(king));
        let safe = true;
        for (const i of path(king, k).slice(1, -1)) {
          if (i === rook) trial.remove(sq(rook));
          trial.put({ type: 'k', color }, sq(i));
          if (trial.in_check()) safe = false;
          trial.remove(sq(i));
          if (i === rook) trial.put({ type: 'r', color }, sq(rook));
        }
        trial.remove(sq(rook));
        trial.put({ type: 'k', color }, sq(k));
        trial.put({ type: 'r', color }, sq(r));
        if (!safe || trial.in_check()) continue;
        const parts = trial.fen().split(' ');
        parts[1] = Rules.other(color);
        parts[3] = '-';
        parts[4] = Number(parts[4]) + 1;
        parts[5] = Number(parts[5]) + Number(color === 'b');
        const next = new Chess(parts.join(' '));
        const san = (short ? 'O-O' : 'O-O-O') + (next.in_checkmate() ? '#' : next.in_check() ? '+' : '');
        castles.push({
          move: {
            color,
            from: sq(king),
            to: sq(rook),
            kingTo: sq(k),
            rookTo: sq(r),
            flags: short ? 'k' : 'q',
            piece: 'k',
            san,
          },
          next,
        });
      }
      return castles;
    }
    moves(opts = {}) {
      const extra = this.castles(opts.square).map(({ move }) => (opts.verbose ? move : move.san));
      return this.base.moves(opts).concat(extra);
    }
    move(input) {
      const before = this.fen();
      const castle =
        typeof input === 'string'
          ? /^[O0]-[O0]/.test(input)
          : this.get(input.from)?.type === 'k' &&
            this.get(input.to)?.type === 'r' &&
            this.get(input.to).color === this.turn();
      let move;
      if (castle) {
        const result = this.castles().find(({ move: m }) =>
          typeof input === 'string'
            ? m.san.replace(/[+#]/g, '') === input.replace(/0/g, 'O').replace(/[+#?!]+$/, '')
            : m.from === input.from && m.to === input.to,
        );
        if (!result) return null;
        move = result.move;
        this.base = result.next;
      } else {
        move = this.base.move(input);
        // Some TWIC scores disambiguate against pinned pieces (e.g. Ree3).
        // Require the stated origin to match a unique legal move.
        if (!move && typeof input === 'string') {
          const match = /^([QRBN])([a-h1-8])(x?)([a-h][1-8])[+#?!]*$/.exec(input);
          if (match) {
            const candidates = this.base
              .moves({ verbose: true })
              .filter(
                (m) =>
                  m.piece === match[1].toLowerCase() &&
                  m.from.includes(match[2]) &&
                  !!m.captured === !!match[3] &&
                  m.to === match[4],
              );
            if (candidates.length === 1) move = this.base.move(candidates[0]);
          }
        }
      }
      if (!move) return null;
      this.rights = [...this.rights]
        .filter((r) => {
          const white = r === r.toUpperCase(),
            sq = r.toLowerCase() + (white ? '1' : '8');
          return (
            !(move.piece === 'k' && white === (move.color === 'w')) && move.from !== sq && move.to !== sq
          );
        })
        .join('');
      this.stack.push({ before, move });
      return move;
    }
    undo() {
      const entry = this.stack.pop();
      if (!entry) return null;
      this.base = new Chess(plain(entry.before));
      this.rights = entry.before.split(' ')[2].replace('-', '');
      return entry.move;
    }
  }
  return { start, number, isStart, normalize, fileRights, plain, Board };
})();
