const Analysis = (() => {
  // Scores are always from White's perspective. Draw, missing evaluation,
  // forced mate and checkmate are distinct throughout the review.
  function evaluation(position, line) {
    const side = position.turn === 'w' ? 1 : -1;
    if (position.end) {
      if (position.end.result === Rules.draw) return { cp: 0 };
      return { winner: -side, mate: 0 };
    }
    if (!line) return null;
    if (line.kind === 'mate') return { winner: side * Math.sign(line.value), mate: Math.abs(line.value) };
    return { cp: side * line.score };
  }
  function format(score) {
    if (!score) return '—';
    if (score.winner) return (score.winner > 0 ? '+' : '−') + 'M' + (score.mate || '');
    return (score.cp > 0 ? '+' : '') + (score.cp / 100).toFixed(2);
  }
  function percent(score) {
    if (!score) return 50;
    return score.winner ? 50 + 50 * score.winner : 50 + 48 * Math.tanh(score.cp / 420);
  }
  function loss(before, after, turn) {
    if (!before || !after) return null;
    const sign = turn === 'w' ? 1 : -1;
    if (after.winner === sign) return 0;
    if (before.winner === sign || (after.winner === -sign && before.winner !== -sign)) return 1000;
    if (before.winner === -sign) return 0;
    return Math.max(0, Math.min(1000, (before.cp - after.cp) * sign));
  }
  function grade(n) {
    if (n === null) return 'Unscored';
    if (n < 25) return 'Best';
    if (n < 80) return 'Good';
    if (n < 180) return 'Inaccuracy';
    if (n < 350) return 'Mistake';
    return 'Blunder';
  }
  function accuracy(rows) {
    const known = rows.filter((r) => r.loss !== null);
    if (!known.length) return null;
    return Math.round((100 * known.reduce((sum, r) => sum + Math.exp(-r.loss / 210), 0)) / known.length);
  }
  function variation(fen, pv, numbered = false) {
    const board = Rules.board(fen),
      san = [];
    let number = Number(fen.split(' ')[5]);
    for (const uci of (pv || []).slice(0, numbered ? 6 : 5)) {
      const m = board.move(Rules.move(uci));
      if (!m) break;
      const prefix = m.color === 'w' ? number + '.' : san.length ? '' : number + '…';
      san.push((numbered ? prefix : '') + m.san);
      if (m.color === 'b') number++;
    }
    return san.join(' ');
  }
  // Describe the concrete opportunity on the best move, leaving quiet
  // positional mistakes grouped by phase of the game.
  function missedTactic(fen, best) {
    if (!best) return;
    const board = Rules.board(fen);
    const m = board.move(Rules.move(best));
    if (!m) return;
    if (m.san.endsWith('#')) return 'Missed mate';
    if (m.promotion) return 'Missed promotion';
    if (m.piece === 'n' || m.piece === 'p') {
      const file = m.to.charCodeAt(0) - 97,
        rank = Number(m.to[1]);
      let targets = 0;
      for (const sq of board.SQUARES) {
        const x = Math.abs(sq.charCodeAt(0) - 97 - file),
          y = Number(sq[1]) - rank;
        if (m.piece === 'n' ? x * Math.abs(y) !== 2 : x !== 1 || y !== (m.color === 'w' ? 1 : -1)) continue;
        const victim = board.get(sq);
        if (victim && victim.color !== m.color && victim.type !== 'p') targets++;
      }
      if (targets >= 2) return m.piece === 'n' ? 'Missed knight fork' : 'Missed pawn fork';
    }
    if (m.san.endsWith('+')) return 'Missed check';
    if (m.captured) return 'Missed capture';
  }
  function phase(fen) {
    if (fen.split(' ')[0].replace(/[^a-z]/gi, '').length <= 10) return 'Endgame';
    return Number(fen.split(' ')[5]) <= 10 ? 'Opening' : 'Middlegame';
  }
  function phaseAccuracy(rows) {
    return ['Opening', 'Middlegame', 'Endgame'].map((name) => {
      const subset = rows.filter((r) => phase(r.fen) === name);
      return {
        name,
        white: accuracy(subset.filter((r) => r.move.color === 'w')),
        black: accuracy(subset.filter((r) => r.move.color === 'b')),
      };
    });
  }

  // An offer is a legal capture of the moved piece that wins at least
  // an exchange even after an immediate recapture. Stockfish still has
  // to confirm that the offer was sound and clearly better than alternatives.
  function sacrifice(fen, move) {
    const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    const cost = value[move.piece] - (value[move.captured] || 0);
    if (cost < 2 || move.san.endsWith('#')) return false;
    const game = Rules.board(fen);
    if (!game.move(move)) return false;
    for (const reply of game.moves({ verbose: true })) {
      if (reply.to !== move.to || !reply.captured) continue;
      game.move(reply);
      const recapture = game.moves({ verbose: true }).some((m) => m.to === move.to && m.captured);
      game.undo();
      if (!recapture || cost - value[reply.promotion || reply.piece] >= 2) return true;
    }
    return false;
  }
  function row(move, position, before, after) {
    const fen = position.fen,
      best = before.pv?.[0],
      a = before.score,
      b = after.score;
    let n = loss(a, b, move.color);
    if (n !== null && (best === Rules.uci(move) || move.san.endsWith('#'))) n = 0;
    const theme =
      n >= 80 && a?.winner
        ? 'Missed mate'
        : n >= 80 && b?.winner
          ? 'Allowed mate'
          : (n >= 80 && missedTactic(fen, best)) || phase(fen);
    const sign = move.color === 'w' ? 1 : -1;
    const advantage = (score) =>
      score?.winner ? score.winner : score?.cp >= 150 ? 1 : score?.cp <= -150 ? -1 : 0;
    const turning = n >= 150 && advantage(a) !== advantage(b);
    const offer =
      best === Rules.uci(move) && a && b && (b.winner === sign || b.cp * sign >= -30) && sacrifice(fen, move);
    const verified = before.deep && after.deep;
    const brilliant = !!(offer && verified && before.gap >= 100 && loss(a, b, move.color) < 50);
    return {
      move,
      fen,
      best,
      theme,
      loss: n,
      grade: grade(n),
      line: variation(fen, before.pv),
      verified,
      offer: !!offer,
      brilliant,
      turning,
      tactic: /^(Missed|Allowed) /.test(theme),
    };
  }

  async function review(session, engine, progress, { depth = 8, moveTime = 0 } = {}) {
    const moves = session.moves.slice(),
      positions = Rules.timeline(session.startFen, moves, !!session.boardEnd);
    const sequence = moves.map(Rules.uci);
    const values = [];
    async function search(i, deep = false, compare = false) {
      const pos = positions[i];
      if (pos.end) return { score: evaluation(pos), deep: true };
      const result = await engine.analyze(pos.fen, depth + (deep ? 3 : 0), compare ? 2 : 1, 20, {
        moveTime,
        startFen: session.startFen,
        moves: sequence.slice(0, i),
      });
      const line = result.lines[0];
      const score = evaluation(pos, line);
      const gap = compare ? loss(score, evaluation(pos, result.lines[1]), pos.turn) : null;
      return { score, pv: line?.pv, deep, gap };
    }
    for (let i = 0; i < positions.length; i++) {
      progress('Evaluating position ' + (i + 1) + ' of ' + positions.length);
      values.push(await search(i));
    }
    const buildRows = () => moves.map((m, i) => row(m, positions[i], values[i], values[i + 1]));
    const initial = buildRows().map((r, i) => ({ ...r, i }));
    const candidates = initial
      .filter((r) => r.loss >= 80 && (session.mode === 'local' || r.move.color === session.color))
      .sort((a, b) => b.loss - a.loss)
      .slice(0, 3);
    const offers = initial.filter((r) => r.offer).slice(0, 3);
    for (const { i, offer } of [...offers, ...candidates]) {
      progress(
        'Checking ' + Rules.number(positions[i].fen, moves[i].color) + ' ' + moves[i].san + ' more deeply',
      );
      for (const index of [i, i + 1]) {
        const compare = offer && index === i;
        if (!values[index].deep || compare) values[index] = await search(index, true, compare);
      }
    }
    return { positions, rows: buildRows(), scores: values.map((v) => v.score) };
  }

  // Compare the candidate against a fresh search, including moves outside the first three lines.
  async function acceptable(fen, input, engine) {
    const board = Rules.board(fen),
      side = board.turn();
    const m = board.move(input);
    if (!m) return false;
    if (board.in_checkmate()) return true;
    const { lines } = await engine.analyze(fen, 11, 3, 20);
    const before = evaluation({ turn: side }, lines[0]);
    if (!before) throw Error('No score available.');
    const same = lines.find((l) => l.pv[0] === Rules.uci(m));
    const end = Rules.outcome(board);
    let after;
    if (end) after = evaluation({ turn: board.turn(), end });
    else if (same) after = evaluation({ turn: side }, same);
    else after = evaluation({ turn: board.turn() }, (await engine.analyze(board.fen(), 11)).lines[0]);
    if (!after) throw Error('No score available.');
    return loss(before, after, side) < 35;
  }

  function computerMove(result, level, style, random = Math.random) {
    if (style !== 'creative' || !result.lines.length) return result.bestMove;
    const top = result.lines[0];
    if (top.kind === 'mate') return top.pv[0];
    const limit = [120, 90, 65, 40, 22][level - 1];
    const options = result.lines.filter((l) => l.kind !== 'mate' && top.score - l.score <= limit);
    return options[Math.floor(random() * options.length)]?.pv[0] || result.bestMove;
  }
  return {
    evaluation,
    format,
    percent,
    loss,
    grade,
    accuracy,
    variation,
    missedTactic,
    phaseAccuracy,
    sacrifice,
    review,
    acceptable,
    computerMove,
  };
})();
