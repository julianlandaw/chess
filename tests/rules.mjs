import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.window = globalThis;
for (const name of [
  'chess',
  'chess960',
  'clock',
  'game',
  'notation',
  'puzzles',
  'analysis',
  'engine-controller',
  'storage',
  'database',
  'positions',
  'game-stats',
  'openings',
  'tablebase',
]) {
  runInThisContext(readFileSync(new URL('../docs/' + name + '.js', import.meta.url), 'utf8'), {
    filename: name + '.js',
  });
}
const memory = new Map();
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
const local = (options) => new GameSession({ mode: 'local', ...options });
const play = (g, m, t) => g.play(Rules.move(m), false, t);
const black = '8/5q2/8/8/8/6k1/8/7K b - - 0 29';

const samplePgn = '[Event "Test"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1.e4 e5 1-0';
test('summaries distinguish the searched player from White and use only recorded results and ratings', () => {
  const summary = new GameStats([
    { result: '0-1', side: 'b', whiteElo: 2100, blackElo: 2400 },
    { result: '1-0', side: 'w', whiteElo: 2300, blackElo: 0 },
    { result: '1-0', side: 'b', blackElo: 2000 },
    { result: Rules.draw, side: 'w', whiteElo: 0 },
    { result: '*', side: 'b', whiteElo: 2400, blackElo: 1900 },
    { result: '0-1', side: 'wb', whiteElo: -1, blackElo: Infinity },
  ]);
  assert.equal(summary.total, 6);
  assert.deepEqual(summary.color, { wins: 2, draws: 1, losses: 2 });
  assert.deepEqual(summary.player, { wins: 2, draws: 1, losses: 1 });
  assert.deepEqual(GameStats.record(summary.player), {
    count: 4,
    score: '62.5%',
    percentages: ['50.0%', '25.0%', '25.0%'],
  });
  assert.equal(GameStats.average(summary.white), '2266.7');
  assert.equal(GameStats.average(summary.black), '2100.0');
  assert.equal(GameStats.record(summary.color).score, '50.0%');
});
test('missing outcomes, color and ratings do not count as losses or zero ratings', () => {
  const summary = new GameStats([{ result: '*' }]);
  assert.equal(GameStats.average(summary.white), '—');
  assert.equal(GameStats.record(summary.color).score, '—');
  summary.add('0-1');
  assert.equal(GameStats.record(summary.player).count, 0);
  assert.equal(GameStats.record(summary.color).score, '0.0%');
});
test('next moves count games even when a result is missing', () => {
  const summary = new GameStats([
    { result: '1-0', nextMove: 796 },
    { result: '0-1', nextMove: 796 },
    { result: '*', nextMove: 796 },
    { result: Rules.draw, nextMove: 731 },
    { result: Rules.draw, nextMove: 0 },
  ]);
  assert.deepEqual(summary.moves.get(796), { total: 3, white: 1, draws: 0, black: 1 });
  assert.deepEqual(summary.moves.get(731), { total: 1, white: 0, draws: 1, black: 0 });
  assert.equal(summary.moves.get(0).total, 1);
  assert.equal(GameStats.moveShare(0.002), '<0.1%');
  assert.equal(GameStats.moveShare(99.998), '>99.9%');
  assert.equal(GameStats.moveShare(100), '100.0%');
});
test('legal SAN and indexed moves agree for openings, castling, promotions and en passant', () => {
  const { moveTable } = PositionSearch;
  const start = moveTable('');
  assert.equal(start.names.size, 20);
  assert.equal(start.code('e4!?'), 796);
  assert.equal(start.code(), 0);
  assert.equal(start.code('e5'), -1);
  const castles = moveTable('4k3/8/8/8/8/8/8/R3K2R w KQ -');
  assert.equal(castles.names.get(4 * 64 + 6), 'O-O');
  assert.equal(castles.names.get(4 * 64 + 2), 'O-O-O');
  const promo = moveTable('5k2/P7/8/8/8/8/8/4K3 w - -');
  assert.equal(promo.names.get(4096 + 48 * 64 + 56), 'a8=N');
  assert.equal(promo.names.get(4 * 4096 + 48 * 64 + 56), 'a8=Q+');
  assert.equal(promo.code('a8Q'), promo.code('a8=Q+'));
  assert.equal(moveTable('4k3/8/8/3pP3/8/8/8/4K3 w - d6').names.get(36 * 64 + 43), 'exd6');
});
test('position search matches transpositions and the first occurrence regardless of counters', () => {
  const { parse, find } = PositionSearch;
  const { game, moves } = Rules.parse('1. d4 Nf6 2. Nf3 d5');
  const pos = parse(game.fen());
  assert.equal(find(Rules.start, moves, pos), 4);
  assert.equal(find(Rules.start, ['Nf3', 'd5', 'd4', 'Nf6'], parse(pos + ' 5 12')), 4);
  assert.equal(find(Rules.start, ['Nf3', 'Nf6', 'Ng1', 'Ng8'], parse(Rules.start)), 0);
  assert.equal(find(Rules.start, moves, pos.replace(' w ', ' b ')), -1);
  assert.equal(find(Rules.start, moves, pos.replace('KQkq', 'KQ')), -1);
  assert.throws(() => parse('not a position'));
});
test('only legal en passant captures distinguish a position', () => {
  const { parse } = PositionSearch;
  const legal = '4k3/8/8/3pP3/8/8/8/4K3 w - d6';
  assert.notEqual(parse(legal), parse(legal.replace('d6', '-')));
  const pinned = legal.replace('4k3', 'k3r3');
  assert.equal(parse(pinned), parse(pinned.replace('d6', '-')));
  const e4 = Rules.parse('1. e4').game.fen();
  assert.equal(parse(e4), parse(e4.replace('e3', '-')));
});
test('rating bounds are inclusive, missing ratings excluded only for the requested side', () => {
  const game = { whiteElo: 2451, blackElo: 0, side: 'b', result: '1-0' };
  const { accepts } = PositionSearch;
  assert.ok(accepts(game, { white: { min: 2451, max: 2451 }, side: 'b', result: '1-0' }));
  assert.ok(!accepts(game, { white: { max: 2450 } }));
  assert.ok(!accepts(game, { black: { max: 2600 } }));
  assert.ok(!accepts(game, { result: Rules.draw }));
  assert.ok(!accepts(game, { side: 'w' }));
  assert.equal(
    GameDatabase.playerSide({ white: 'Carlsen,M', black: 'Fischer, R' }, 'Bobby Fischer', 'historical'),
    'b',
  );
  assert.equal(GameDatabase.playerSide({ white: 'ALICE', black: 'Bob' }, 'alice', 'lichess'), 'w');
});
test('historical search resolves only listed players and events and separates PGNs', async (t) => {
  const db = GameDatabase;
  assert.equal(db.findCollection('Fischer'), 'Bobby Fischer');
  assert.equal(db.findCollection('judit polgar'), 'Judit Polgár');
  assert.equal(db.findCollection('1972'), 'World Championship 1972');
  assert.equal(db.findCollection('1990'), undefined);
  assert.equal(db.findCollection('Alexander'), undefined);
  const fetcher = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.ok(url.endsWith('/Extracted_Chess_Players/PolgarJ.pgn'));
    return new Response(
      [samplePgn, samplePgn.replace('Alice', 'Carol')].join('\n\n').replaceAll('\n', '\r\n'),
    );
  });
  await assert.rejects(db.historical('../foo'));
  await assert.rejects(db.lichess('x/path'));
  await assert.rejects(db.months('x?query'));
  assert.equal(fetcher.mock.callCount(), 0);
  const games = await db.historical('Judit Polgár');
  assert.deepEqual(
    games.map((g) => g.name),
    ['Carol vs Bob', 'Alice vs Bob'],
  );
  assert.notEqual(games[0].id, games[1].id);
  assert.equal(local(games[0]).moves.length, 2);
});

test('Lichess streams the full archive across split lines, skipped variants and month boundaries', async (t) => {
  const rows = Array.from({ length: 125 }, (_, i) => ({
    id: 'game' + i,
    variant: i === 19 ? 'atomic' : 'standard',
    createdAt: Date.UTC(2025, 0, 1) + 10 - i,
    pgn: i === 0 ? samplePgn.replaceAll('1-0', '*') : samplePgn,
  }));
  const fetcher = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Accept, 'application/x-ndjson');
    assert.equal(options.credentials, 'omit');
    assert.equal(new URL(url).searchParams.has('max'), false);
    if (url.includes('until=')) return new Response('');
    const text = rows.map((row) => JSON.stringify(row)).join('\r\n\n');
    return new Response(
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < text.length; i += 499)
            controller.enqueue(new TextEncoder().encode(text.slice(i, i + 499)));
          controller.close();
        },
      }),
    );
  });
  const batches = [];
  await GameDatabase.lichess('@Alice', undefined, (games, cursor) => batches.push({ games, cursor }));
  assert.deepEqual(
    batches.map((b) => b.games.length),
    [20, 100, 3],
  );
  const games = batches.flatMap((b) => b.games);
  assert.equal(games[0].month, '2025/01');
  assert.equal(games.at(-1).month, '2024/12');
  assert.equal(games.at(-1).id, 'lichess-game124');
  const until = batches[0].cursor;
  assert.equal(until, rows[21].createdAt);
  await GameDatabase.lichess('Alice', undefined, () => assert.fail('empty stream'), until);
  assert.ok(fetcher.mock.calls[1].arguments[0].includes('until=' + until));
});

test('only known calendar months appear in the date filter', () => {
  assert.equal(GameDatabase.monthKey('1972.07.??'), '1972/07');
  assert.equal(GameDatabase.monthKey('2024-02-02'), '2024/02');
  for (const date of ['1992.??.??', '????.??.??', '1992.13.00', undefined])
    assert.equal(GameDatabase.monthKey(date), '');
});

test('Chess.com requests an archive month from the API and skips non-chess games', async (t) => {
  const base = 'https://api.chess.com/pub/player/alice/games/';
  const game = { rules: 'chess', url: 'https://www.chess.com/game/daily/123', pgn: samplePgn };
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === base + 'archives')
      return Response.json({
        archives: [base + '2024/02', 'https://other.invalid/2024/03', base + '2024/99', base + '2024/02'],
      });
    assert.equal(url, base + '2024/03');
    return Response.json({ games: [game, { ...game, rules: 'chess960' }] });
  });
  const months = await GameDatabase.months('Alice');
  assert.deepEqual(months, ['2024/03', '2024/02']);
  await assert.rejects(GameDatabase.chesscom('Alice', '../path'));
  const games = await GameDatabase.chesscom('Alice', months[0]);
  assert.equal(games[0].month, '2024/03');
  assert.deepEqual(
    games.map((g) => g.id),
    ['chesscom-daily-123'],
  );
});

test('online searches isolate Chess960 and keep the starting position', async (t) => {
  const start = Chess960.start(518);
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('lichess.org')) {
      assert.equal(new URL(url).searchParams.get('perfType'), 'chess960');
      return new Response(
        ['chess960', 'standard']
          .map((variant) => JSON.stringify({ variant, id: variant, initialFen: start, pgn: samplePgn }))
          .join('\n'),
      );
    }
    return Response.json({
      games: ['chess', 'chess960'].map((rules) => ({
        rules,
        initial_setup: start,
        pgn: samplePgn,
        url: 'https://www.chess.com/game/live/101',
      })),
    });
  });
  const online = await GameDatabase.chesscom('Alice', '2024/03', undefined, true);
  await GameDatabase.lichess(
    'Alice',
    undefined,
    (batch) => online.push(...batch),
    undefined,
    undefined,
    true,
  );
  assert.deepEqual(
    online.map((g) => g.id),
    ['chesscom-live-101', 'lichess-chess960'],
  );
  for (const game of online) {
    assert.equal(game.chess960, true);
    assert.equal(local({ pgn: game.pgn, imported: true }).startFen, start);
  }
});
test('a rate-limited database pauses further requests without blocking other sources', async (t) => {
  const fetcher = t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('lichess.org') ? new Response('', { status: 429 }) : Response.json({ archives: [] }),
  );
  await assert.rejects(GameDatabase.lichess('Alice'), /Wait a minute/);
  await assert.rejects(GameDatabase.lichess('Bob'), /Wait a minute/);
  assert.deepEqual(await GameDatabase.months('Bob'), []);
  assert.equal(fetcher.mock.callCount(), 2);
});

test('every lesson starts legally and all scripted moves work', () => {
  const deck = [...QK_PUZZLES, ...Openings, ...Endgames];
  assert.equal(new Set(deck.map((p) => p.id)).size, deck.length);
  for (const p of deck) {
    const g = Rules.position(p.fen);
    assert.equal(Rules.outcome(g), null, p.title);
    for (const u of p.line || []) assert.ok(g.move(Rules.move(u)), p.title + ' ' + u);
    if (p.objective === 'checkmate') assert.ok(g.in_checkmate());
    if (p.objective === 'opening') assert.notEqual(g.turn(), p.side);
  }
});
test('rejects invalid chess setups and impossible rights', () => {
  for (const fen of [
    '8/8/8/8/8/8/8/8 w - - 0 1',
    '8/8/8/8/8/8/4k3/4K3 w - - 0 1',
    '4k3/8/8/8/8/8/8/4K3 w K - 0 1',
    '4k3/8/8/8/8/8/8/4K3 w - e6 0 1',
    '4k3/8/8/8/8/8/8/3PK3 w - - 0 1',
    QK_PUZZLES[4].fen.replace('r2q', 'r1bq'),
  ])
    assert.throws(() => Rules.position(fen));
});
test('a zero-move FEN survives PGN and local storage', () => {
  for (const fen of [black, Rules.start]) {
    const game = local({ startFen: fen });
    assert.equal(new GameSession(game.serialize()).game.fen(), fen);
    assert.equal(Rules.parse(game.pgn).game.fen(), fen);
  }
});
test('Black starts on move 29 and delivers mate', async () => {
  const g = local({ startFen: black });
  play(g, 'f7f1');
  assert.equal(g.moves[0].san, 'Qf1#');
  assert.equal(g.end.result, '0-1');
  const copy = local({ pgn: g.pgn });
  assert.equal(copy.startFen, black);
  assert.equal(copy.game.fen(), g.game.fen());
  const calls = [];
  const report = await Analysis.review(
    copy,
    {
      analyze: async (fen) => {
        calls.push(fen);
        return { lines: [{ kind: 'mate', value: 1, pv: ['f7f1'] }] };
      },
    },
    () => {},
  );
  assert.deepEqual(calls, [black]);
  assert.equal(report.rows[0].grade, 'Best');
  assert.equal(report.rows[0].move.color, 'b');
  assert.equal(Analysis.format(report.scores.at(-1)), '−M');
});
test('mate, stalemate, missing data and centipawn scores stay distinct', () => {
  assert.equal(Analysis.loss({ winner: -1, mate: 1 }, { winner: -1, mate: 0 }, 'b'), 0);
  assert.equal(Analysis.loss({ cp: 40 }, { winner: -1, mate: 1 }, 'w'), 1000);
  assert.equal(Analysis.loss({ winner: 1, mate: 1 }, { cp: 100 }, 'w'), 1000);
  assert.equal(Analysis.loss({ cp: 50 }, { cp: 230 }, 'b'), 180);
  assert.equal(Analysis.grade(Analysis.loss(null, { cp: 0 }, 'b')), 'Unscored');
  assert.equal(Analysis.accuracy([{ loss: null }]), null);
  const draw = local({ startFen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1' });
  assert.equal(draw.end.reason, 'Stalemate');
  assert.deepEqual(Analysis.evaluation({ end: draw.end }), { cp: 0 });
});
test('live lines number moves from the actual board and always score for White', () => {
  const fen = Rules.parse('1. e4').game.fen();
  const pv = ['c7c5', 'g1f3', 'd7d6', 'd2d4'];
  assert.equal(Analysis.variation(fen, pv, true), '1…c5 2.Nf3 d6 3.d4');
  assert.equal(Analysis.variation(fen, pv), 'c5 Nf3 d6 d4');
  assert.equal(Analysis.variation(black, ['f7f1'], true), '29…Qf1#');
  const score = Analysis.evaluation({ turn: 'b' }, { kind: 'cp', score: 125 });
  assert.equal(Analysis.format(score), '-1.25');
  assert.ok(Analysis.percent(score) < 50);
  assert.equal(Analysis.format(Analysis.evaluation({ turn: 'b' }, { kind: 'mate', value: 1 })), '−M1');
});
test('live engine sends complete iterations and waits for stop before changing boards', async (t) => {
  const commands = [];
  globalThis.Worker = class {
    postMessage(command) {
      commands.push(command);
    }
    terminate() {}
  };
  const live = new StockfishController();
  t.after(() => {
    live.dispose();
    delete globalThis.Worker;
  });
  live.handle('uciok');
  const updates = [];
  const context = {
    infinite: true,
    onUpdate: (lines, depth) => updates.push([depth, ...lines.map((l) => l.pv[0])]),
  };
  const first = live.analyze(Rules.start, null, 3, 20, context);
  assert.equal(commands.at(-1), 'go infinite');
  const info = (depth, rank, move) =>
    live.handle('info depth ' + depth + ' multipv ' + rank + ' score cp 23 pv ' + move);
  info(4, 1, 'e2e4');
  info(4, 2, 'd2d4');
  info(3, 3, 'g1f3');
  assert.deepEqual(updates, []);
  info(4, 3, 'g1f3');
  assert.deepEqual(updates, [[4, 'e2e4', 'd2d4', 'g1f3']]);
  live.stopLive();
  const next = live.analyze(black, null, 1, 20, context);
  assert.equal(commands.at(-1), 'stop');
  info(5, 1, 'd2d4');
  info(5, 2, 'g1f3');
  info(5, 3, 'e2e4');
  live.handle('bestmove e2e4');
  await first;
  assert.equal(updates.length, 1);
  assert.equal(commands.at(-2), 'position fen ' + black);
  info(1, 1, 'f7f1');
  assert.deepEqual(updates.at(-1), [1, 'f7f1']);
  live.dispose();
  await assert.rejects(next, /stopped/);
});
test('custom time controls preserve subsecond increments, undo and reload', () => {
  const g = local({ time: '5415+0.25' });
  assert.equal(g.clock.display('w'), '90:15');
  play(g, 'e2e4', 0);
  play(g, 'e7e5', 1200);
  const copy = new GameSession(g.serialize());
  assert.equal(copy.time, '5415+0.25');
  assert.deepEqual(copy.clock.remaining, { w: 5415250, b: 5414050 });
  copy.undo();
  assert.deepEqual(copy.clock.remaining, { w: 5415250, b: 5415000 });
  copy.redoMove();
  assert.deepEqual(copy.clock.remaining, g.clock.remaining);
  const tiny = local({ time: '0.5+0' });
  assert.equal(tiny.clock.display('w'), '0:00.5');
  play(tiny, 'e2e4', 0);
  assert.equal(tiny.tick(499), false);
  assert.equal(tiny.tick(500), true);
});
test('increment-only games start each side with one increment', () => {
  const g = local({ time: '0+3' });
  assert.deepEqual(g.clock.remaining, { w: 3000, b: 3000 });
  play(g, 'e2e4', 0);
  assert.deepEqual(g.clock.remaining, { w: 3000, b: 3000 });
  play(g, 'e7e5', 2000);
  assert.deepEqual(g.clock.remaining, { w: 3000, b: 4000 });
});
test('invalid saved controls do not start a clock', () => {
  for (const time of [
    null,
    300,
    'custom',
    '0+0',
    '10-2',
    '-3+1',
    '10+-1',
    '5+Infinity',
    '9'.repeat(400) + '+0',
  ]) {
    const g = local({ time });
    assert.equal(g.time, 'none');
    assert.equal(g.clock.enabled, false);
  }
});
test('time expires before a last-second increment and survives a reload', () => {
  const g = local({ time: '180+2' });
  play(g, 'e2e4', 0);
  assert.equal(play(g, 'e7e5', 180001), null);
  assert.equal(g.end.reason, 'Time');
  assert.equal(g.moves.length, 1);
  const restored = new GameSession(g.serialize());
  assert.equal(restored.clock.remaining.b, 0);
  assert.deepEqual(restored.end, g.end);
  assert.equal(play(restored, 'e7e5'), null);
  restored.undo();
  restored.redoMove();
  assert.equal(restored.clock.remaining.b, 0);
  assert.equal(restored.end.reason, 'Time');
});
test('clock pause, increment, undo and redo', () => {
  const g = local({ time: '180+2' });
  play(g, 'e2e4', 0);
  g.tick(1000);
  g.clock.pause();
  g.clock.start(15000);
  play(g, 'e7e5', 19000);
  assert.deepEqual(g.clock.remaining, { w: 182000, b: 177000 });
  g.undo();
  assert.deepEqual(g.clock.remaining, { w: 182000, b: 180000 });
  g.redoMove();
  assert.deepEqual(g.clock.remaining, { w: 182000, b: 177000 });
});
test('engine owns its turns, including after undo', () => {
  const g = new GameSession({ color: 'b' });
  assert.equal(play(g, 'e2e4'), null);
  assert.ok(g.play(Rules.move('e2e4'), true));
  g.undo();
  assert.equal(g.paused, true);
  assert.equal(g.play(Rules.move('e2e4'), true), null);
  g.redoMove();
  assert.equal(g.moves.length, 1);
  assert.equal(g.paused, false);
});
test('mainline PGN with comments, variations, annotations, castling and a result', () => {
  const g = local({
    pgn: '[Event "Local"]\r\n[Result "1-0"]\r\n\r\n1. e4 {start} e5 (1...c5 (1...e6)) 2.Nf3 Nc6 $1 3.Bc4 Nf6 4.0-0 1-0',
  });
  assert.equal(g.moves.at(-1).san, 'O-O');
  assert.equal(g.end.result, '1-0');
  assert.equal(local({ pgn: g.pgn }).moves.length, 7);
  for (const pgn of ['1. e4 e4', '[Result "1-0"]\n\n1. e4 0-1', '1. f3 e5 2. g4 Qh4# 1-0'])
    assert.throws(() => local({ pgn }));
});
test('annotated games preserve nested variations, final continuations and board marks', () => {
  const pgn =
    '[Event "Study"]\n\n{Plan [%cal Ge2e4] [%csl Rd4]} 1.e4 ! e5 (1...c5 2.Nf3 (2.Nc3 $5) d6) 2.Nf3 {Develop} *';
  const g = local({ imported: true, pgn });
  assert.deepEqual(g.study.notes[''], { text: 'Plan', shapes: ['Ge2e4', 'Rd4'] });
  assert.equal(g.study.notes.e2e4.mark, '!');
  assert.equal(g.study.notes['e2e4 c7c5 b1c3'].mark, '!?');
  assert.equal(g.study.lines.length, 2);
  const main = g.moves.map(Rules.uci);
  Notation.addLine(g.study, main.concat('b8c6'), main);
  Notation.addLine(g.study, main.concat('b8c6', 'f1b5'), main);
  assert.equal(g.study.lines.length, 3);
  const exported = Notation.exportGame(g);
  const copy = local({ imported: true, pgn: exported });
  assert.equal(copy.pgn, g.pgn);
  assert.deepEqual(copy.study.notes, g.study.notes);
  assert.deepEqual(copy.study.lines.sort(), g.study.lines.sort());
  const shortLine = g.study.lines.find((line) => line.at(-1) === 'b1c3');
  g.study.notes['e2e4 c7c5'] = { text: 'Shared' };
  Notation.removeLine(g.study, shortLine, main);
  assert.ok(!g.study.notes['e2e4 c7c5 b1c3']);
  assert.equal(g.study.notes['e2e4 c7c5'].text, 'Shared');
  assert.equal(g.study.lines.length, 2);
  assert.deepEqual(Notation.split(exported + '\n\n' + samplePgn), [exported, samplePgn]);
  assert.throws(() => local({ imported: true, pgn: '1.e4 (1.e5) *' }), /Illegal variation/);
});
test('recorded games may continue after claimable draws and return to the same position', () => {
  const pgn = '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8';
  const g = local({ pgn: pgn + ' 5. e4 1-0', imported: true });
  assert.equal(g.end.result, '1-0');
  assert.equal(Rules.timeline(g.startFen, g.moves)[8].end, null);
  assert.equal(local({ pgn: pgn + ' 0-1', imported: true }).boardEnd, null);
  assert.equal(
    local({ pgn: '1. e4 Nf6 2. Nf3 Ng8 3. Ng1 Nf6 4. Nf3 Ng8 5. Ng1' }).end.reason,
    'Threefold repetition',
  );
  assert.equal(
    local({ pgn: pgn + ' 5. Nf3 Nf6 6. Ng1 Ng8 7. Nf3 Nf6 8. Ng1 Ng8 *', imported: true }).end.reason,
    'Fivefold repetition',
  );
  assert.throws(
    () => local({ imported: true, startFen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', pgn: '1-0' }),
    /conflicts/,
  );
  for (const variant of ['chess 960', 'Chess960', 'Fischer Random', 'Fischer-Random Chess']) {
    assert.throws(() => local({ imported: true, pgn: '[Variant "' + variant + '"]\n\n1. e4 *' }), /Chess960/);
  }
});
test('database filters combine names, date range, opening code, event and main-line length', () => {
  const g = {
    white: 'José Garcia',
    black: 'Brown, Alice',
    event: 'Spring Open',
    eco: 'A07',
    date: '2001.04.25',
  };
  const f = {
    whiteName: 'jose',
    blackName: 'brown',
    eventName: 'open',
    ecoCode: 'a0',
    dateFrom: '2001-04-25',
    dateTo: '2001-05-01',
  };
  assert.ok(GameDatabase.matches(g, f));
  for (const changed of [
    { whiteName: 'alice' },
    { blackName: 'garcia' },
    { eventName: 'summer' },
    { ecoCode: 'A08' },
    { dateTo: '2001-04-24' },
    { dateFrom: '2001-04-26' },
  ])
    assert.ok(!GameDatabase.matches(g, { ...f, ...changed }));
  const score = '1.e4 (1.d4 d5 2.c4 e6) e5 2.Nf3 *';
  assert.ok(GameDatabase.lengthMatches(score, { minMoves: 2, maxMoves: 2 }));
  assert.ok(!GameDatabase.lengthMatches(score, { minMoves: 3 }));
  assert.ok(!GameDatabase.lengthMatches(score, { maxMoves: 1 }));
});
test('tactical labels describe what the recommended move does on the board', () => {
  for (const [id, label] of [
    ['royal-fork', 'Missed knight fork'],
    ['pawn-fork', 'Missed pawn fork'],
    ['escort', 'Missed promotion'],
    ['ladder', 'Missed mate'],
  ]) {
    const puzzle = QK_PUZZLES.find((p) => p.id === id);
    assert.equal(Analysis.missedTactic(puzzle.fen, puzzle.line[0]), label);
  }
  assert.equal(Analysis.missedTactic(Rules.start, 'e2e4'), undefined);
});
test('practice exercises and reviews deduplicate and schedule the next attempt', () => {
  const g = local({ pgn: '1. e4 e5' });
  const report = {
    rows: [
      {
        move: g.moves[0],
        loss: 400,
        theme: 'Opening',
        fen: Rules.start,
        verified: true,
        best: 'd2d4',
        line: 'd4',
      },
    ],
  };
  Library.record(g, report);
  Library.record(g, report);
  assert.equal(Library.list('stats').length, 1);
  assert.equal(Library.list('drills').length, 1);
  const id = Library.list('drills')[0].id;
  Library.practice(id, true);
  assert.ok(Library.list('drills')[0].due > Date.now());
  Library.practice(id, false);
  assert.equal(Library.list('drills')[0].due, 0);
});
test('adaptive levels and creative play respect bounds and mate', () => {
  const won = { mode: 'computer', color: 'w', level: 3, end: { result: '1-0' } };
  assert.equal(Rules.adapt(3, [won, won, won]), 4);
  assert.equal(Rules.adapt(3, [won, won]), 3);
  assert.equal(Rules.adapt(3, Array(3).fill({ ...won, color: 'b' })), 2);
  const lines = [
    { score: 120, pv: ['e2e4'] },
    { score: 60, pv: ['d2d4'] },
  ];
  assert.equal(
    Analysis.computerMove({ lines }, 3, 'creative', () => 0.9),
    'd2d4',
  );
  assert.equal(
    Analysis.computerMove({ lines }, 5, 'creative', () => 0.9),
    'e2e4',
  );
  lines[0].kind = 'mate';
  assert.equal(
    Analysis.computerMove({ lines }, 1, 'creative', () => 0.9),
    'e2e4',
  );
});
test('restore a legacy game, header-only setup, and time forfeit', () => {
  const legacy = new GameSession({ pgn: '1. d4 d5', result: 'White won on time', time: '180+2' });
  assert.equal(legacy.end.reason, 'Time');
  assert.equal(legacy.end.result, '1-0');
  const setup = local({ pgn: '[SetUp "1"]\n[FEN "' + black + '"]\n' });
  assert.equal(setup.game.fen(), black);
  assert.throws(() => local({ pgn: '[SetUp "1"]\n1. e4' }));
});
test('PGN tags and Black move numbers survive export', () => {
  const g = local({
    pgn: '[White "Alex"]\n[Black "Morgan"]\n[SetUp "1"]\n[FEN "' + black + '"]\n\n29... Qf1# 0-1',
  });
  assert.ok(g.pgn.includes('[Black "Morgan"]'));
  assert.ok(g.pgn.endsWith('29... Qf1# 0-1'));
  assert.deepEqual(local({ pgn: g.pgn }).moves, g.moves);
});
test('multi-move game with en passant, undo and branch', () => {
  const g = local({ pgn: '1. e4 a6 2. e5 d5 3. exd6' });
  assert.equal(g.moves.at(-1).flags, 'e');
  g.undo();
  assert.ok(g.game.get('d5'));
  play(g, 'e5e6');
  assert.equal(g.redo.length, 0);
  assert.equal(local({ pgn: g.pgn }).game.fen(), g.game.fen());
});
test('draw by repetition survives export and replay', () => {
  const g = local({ pgn: '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8' });
  assert.equal(g.end.reason, 'Threefold repetition');
  const copy = local({ pgn: g.pgn });
  assert.equal(Rules.timeline(copy.startFen, copy.moves).at(-1).end.result, Rules.draw);
});
test('a playable alternative can earn credit in a retry', async () => {
  const lines = [
    { score: 45, pv: ['e2e4'] },
    { score: 30, pv: ['d2d4'] },
    { score: -85, pv: ['f2f3'] },
  ];
  const engine = { analyze: async () => ({ lines }) };
  assert.ok(await Analysis.acceptable(Rules.start, Rules.move('d2d4'), engine));
  assert.equal(await Analysis.acceptable(Rules.start, Rules.move('f2f3'), engine), false);
});

test('all 960 Scharnagl starts are distinct, mirrored, legal and reversible', () => {
  assert.throws(() => Chess960.start(960));
  assert.throws(() => Chess960.start(-1));
  assert.throws(() => Chess960.start(2.5));
  assert.equal(Chess960.start(518), Rules.start.replace('KQkq', 'HAha'));
  assert.equal(Chess960.start(0).split('/')[0], 'bbqnnrkr');
  assert.equal(Chess960.start(959).split('/')[0], 'rkrnnqbb');
  const seen = new Set();
  for (let n = 0; n < 960; n++) {
    const fen = Chess960.start(n);
    const rank = fen.slice(0, 8);
    assert.match(rank, /r.*k.*r/);
    assert.equal((rank.lastIndexOf('b') - rank.indexOf('b')) % 2, 1);
    assert.ok(fen.includes('/' + rank.toUpperCase() + ' '));
    assert.equal(Rules.position(fen).fen(), fen);
    assert.equal(Chess960.number(fen), n);
    assert.equal(Chess960.normalize(fen.replace(/ w \w+ /, ' w KQkq ')), fen);
    seen.add(fen);
  }
  assert.equal(seen.size, 960);
});

test('Chess960 castles cover swaps, stationary pieces, long king travel and Black move numbers', () => {
  for (const [setup, uci, after] of [
    ['5KR1 w G', 'f1g1', '5RK1'],
    ['6KR w H', 'g1h1', '5RK1'],
    ['2K2R2 w F', 'c1f1', '5RK1'],
    ['RK6 w A', 'b1a1', '2KR4'],
    ['1RK5 w B', 'c1b1', '2KR4'],
    ['3RK3 w D', 'e1d1', '2KR4'],
    ['2RK4 w C', 'd1c1', '2KR4'],
  ]) {
    const startFen = '4k3/8/8/8/8/8/8/' + setup + ' - 7 21';
    const session = local({ startFen });
    const move = play(session, uci);
    assert.ok(move.kingTo);
    assert.equal(Rules.uci(move), uci);
    assert.equal(session.game.fen(), '4k3/8/8/8/8/8/8/' + after + ' b - - 8 21');
    assert.equal(local({ pgn: session.pgn }).game.fen(), session.game.fen());
    session.undo();
    assert.equal(session.game.fen(), startFen);
    session.redoMove();
    assert.equal(session.game.history()[0], move.san);
  }
  const game = Rules.position('1r3kr1/8/8/8/8/8/8/4K3 b kq - 4 18', true);
  assert.equal(Rules.uci(game.move('O-O-O')), 'f8b8');
  assert.equal(game.fen(), '2kr2r1/8/8/8/8/8/8/4K3 w - - 5 19');
});

test('Chess960 respects check, blocked paths, exposed kings and lost rook rights', () => {
  for (const fen of [
    'k7/8/8/8/8/8/8/rRK5 w B',
    'k4r2/8/8/8/8/8/8/4K2R w H',
    'k5r1/8/8/8/8/8/8/4K2R w H',
    'k3r3/8/8/8/8/8/8/4K2R w H',
    'k7/8/8/8/8/8/8/4KB1R w H',
  ]) {
    assert.deepEqual(Rules.position(fen + ' - 0 1').castles(), []);
  }
  const game = Rules.position('1r2k3/8/8/8/8/8/8/1R3K1R w HBb - 0 1');
  assert.equal(game.move('Rxb8+').captured, 'r');
  assert.equal(game.fen().split(' ')[2], 'H');
  game.undo();
  assert.equal(game.fen().split(' ')[2], 'HBb');
  assert.equal(game.move('Kg1').san, 'Kg1');
  assert.equal(game.fen().split(' ')[2], 'b');
  assert.throws(() => Rules.position('4k3/8/8/8/8/8/8/5KR1 w H - 0 1'));
  assert.throws(() => Rules.position('4k3/8/8/8/8/8/8/5KRR w HG - 0 1'));
});

test('Chess960 annotations, positions, training and analysis use king-to-rook encoding', () => {
  const startFen = '4k3/8/8/8/8/8/8/1R3K1R w HB - 0 1';
  const game = local({
    imported: true,
    pgn:
      '[Variant "Fischer Random"]\n[FEN "' +
      startFen.replace('HB', 'KQ') +
      '"]\n\n1. O-O! {Castle} (1. Kg1) *',
  });
  assert.equal(game.study.notes.f1h1.text, 'Castle');
  assert.deepEqual(game.study.lines, [['f1g1']]);
  assert.equal(Analysis.variation(game.startFen, ['f1h1']), 'O-O');
  const copy = local({ imported: true, pgn: Notation.exportGame(game) });
  assert.deepEqual(copy.study, game.study);
  const target = PositionSearch.key(game.game);
  assert.equal(PositionSearch.find(startFen, game.moves, target), 1);
  const moves = PositionSearch.moveTable(PositionSearch.parse(startFen));
  assert.notEqual(moves.code('Kg1'), moves.code('O-O'));
  assert.equal(moves.names.get(moves.code('O-O')), 'O-O');
  const history = Array.from({ length: 3 }, () => ({
    mode: 'computer',
    level: 2,
    end: { result: '1-0' },
    color: 'w',
    chess960: true,
  }));
  assert.equal(Rules.adapt(2, history), 2);
  assert.equal(Rules.adapt(2, history, true), 3);
});

test('the opening explorer counts the selected side, dates and observed replies', () => {
  const cache = new Map();
  const rows = ['e5', 'e5', 'c5'].map((reply) =>
    OpeningBook.parse({ pgn: samplePgn.replace('e5', reply), side: 'b', date: '2025-08-01' }, cache),
  );
  assert.equal(OpeningBook.record(rows).losses, 3);
  assert.equal(OpeningBook.record(rows).score, '0.0%');
  assert.deepEqual(
    OpeningBook.group(rows, (r) => r.san[1]).map(([name, g]) => [name, g.length]),
    [
      ['e5', 2],
      ['c5', 1],
    ],
  );
  const moves = [Rules.move('e2e4')];
  assert.equal(
    OpeningBook.reply({ rows }, moves, () => 0.6),
    'e7e5',
  );
  assert.equal(
    OpeningBook.reply({ rows }, moves, () => 0.9),
    'c7c5',
  );
  assert.equal(OpeningBook.reply({ rows }, [Rules.move('d2d4')]), undefined);
  assert.equal(OpeningBook.recent(rows[0], new Date('2026-08-01')), true);
  assert.equal(OpeningBook.recent(rows[0], new Date('2026-08-02')), false);
  assert.equal(OpeningBook.parse({ pgn: samplePgn.replace('e5', 'Qe1'), side: 'w' }, cache), undefined);
});

test('tablebase results use the mover’s perspective and reject incomplete lists', () => {
  assert.equal(Tablebase.supported(Rules.start), false);
  assert.equal(Tablebase.supported('4k3/8/8/8/8/8/8/4K2R w K - 0 1'), false);
  assert.equal(Tablebase.supported(black), true);
  const moves = Rules.board(black)
    .moves({ verbose: true })
    .map((m, i) => ({
      uci: Rules.uci(m),
      category: ['loss', 'win', 'draw', 'blessed-loss', 'cursed-win', 'unknown'][i % 6],
    }));
  const groups = Tablebase.classify(black, { moves });
  assert.equal(groups.get('Win')[0].uci, moves[0].uci);
  assert.equal(groups.get('Loss')[0].uci, moves[1].uci);
  assert.equal(groups.get('Draw · cursed win')[0].uci, moves[3].uci);
  assert.equal(groups.get('Draw · blessed loss')[0].uci, moves[4].uci);
  assert.throws(() => Tablebase.classify(black, { moves: moves.slice(1) }));
});

test('review flags only engine-confirmed offers and scores each phase by side', async () => {
  const game = local({ startFen: '4k3/p4p2/8/6N1/8/8/8/4K3 w - - 0 1' });
  play(game, 'g5f7');
  const review = (gap) =>
    Analysis.review(
      game,
      {
        analyze: async (fen, depth, pv) => {
          const turn = fen.split(' ')[1];
          const lines = [{ score: turn === 'w' ? 80 : -80, pv: [turn === 'w' ? 'g5f7' : 'e8f7'] }];
          if (pv === 2) lines.push({ score: 80 - gap, pv: ['g5h3'] });
          return { lines };
        },
      },
      () => {},
    );
  const report = await review(160);
  assert.equal(report.rows[0].brilliant, true);
  assert.equal((await review(20)).rows[0].brilliant, false);
  assert.deepEqual(
    Analysis.phaseAccuracy(report.rows).map((r) => [r.white, r.black]),
    [
      [null, null],
      [null, null],
      [100, null],
    ],
  );
});
