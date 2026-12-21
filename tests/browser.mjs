import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const dir = fs.mkdtempSync(path.join(tmpdir(), 'quiet-knight-tests-'));
const errors = [];
const check = async (name, expr) => {
  const ok = await js(expr);
  assert.ok(ok, name + ' (' + expr + ')');
  console.log('PASS', name);
};
const server = createServer((req, res) => {
  const name = new URL(req.url, 'http://127.0.0.1').pathname.slice(1) || 'index.html';
  if (!/^[\w.-]+\.(?:html|js|css|wasm|txt)$/.test(name) || !fs.existsSync('docs/' + name)) {
    res.writeHead(404).end();
    return;
  }
  const type = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.wasm': 'application/wasm',
    '.txt': 'text/plain',
  }[path.extname(name)];
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  fs.createReadStream('docs/' + name).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
const proc = spawn(
  process.env.CHROME_BIN || 'google-chrome',
  [
    '--headless',
    '--remote-debugging-pipe',
    ...(process.env.CHROME_NO_SANDBOX ? ['--no-sandbox'] : []),
    '--disable-background-networking',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    '--disk-cache-size=2000000',
    '--user-data-dir=' + dir + '/profile',
    'about:blank',
  ],
  {
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
    env: { ...process.env, TMPDIR: dir, HOME: dir, XDG_CACHE_HOME: dir },
  },
);
proc.on('error', (err) => {
  throw err;
});
const chromeClosed = new Promise((resolve) => proc.once('close', resolve));
proc.stderr.on('data', (b) => {
  if (!/bus.cc|dbus|pulse|proxy_resolver|alsa|gl_factory/.test(b.toString()))
    console.error(b.toString().slice(0, 350));
});
let calls = new Map(),
  seq = 0,
  sid,
  buf = '';
proc.stdio[4].setEncoding('utf8').on('data', (s) => {
  const all = (buf + s).split('\0');
  buf = all.pop();
  for (const msg of all) {
    const { id, method, result, error, params } = JSON.parse(msg);
    if (method === 'Runtime.exceptionThrown')
      errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
    if (!id) continue;
    const cb = calls.get(id);
    calls.delete(id);
    if (cb) cb(error, result);
  }
});
function send(method, params = {}, sessionId = sid) {
  const id = ++seq;
  return new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('Timeout: ' + method)), 15000);
    calls.set(id, (e, r) => {
      clearTimeout(timer);
      if (e) rej(new Error(e.message));
      else res(r);
    });
    proc.stdio[3].write(JSON.stringify({ method, params, sessionId, id }) + '\0');
  });
}
async function js(expression) {
  const ret = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (ret.exceptionDetails)
    throw new Error(ret.exceptionDetails.exception?.description || ret.exceptionDetails.text);
  return ret.result.value;
}
async function until(test, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    try {
      if (await js(test)) return;
    } catch {}
    await delay(50);
  }
  throw Error('wait failed ' + test);
}
async function load(page = 'index.html?selftest=1') {
  await send('Page.navigate', { url: base + page });
  await until("document.readyState==='complete' && location.href===" + JSON.stringify(base + page));
  if (page.startsWith('index.html')) {
    // Surface startup exceptions directly instead of polling a flag that will never change.
    await js('QuietKnight.ready');
    assert.equal(await js('document.body.dataset.ready'), 'true', 'App startup for ' + page);
  }
}
async function tab(name) {
  await js('document.querySelector(\'.tab-button[data-tab="' + name + '"]\').click()');
}
async function click(id) {
  await js('document.getElementById(' + JSON.stringify(id) + ').click()');
}
async function moves(...squares) {
  for (const sq of squares) await js('document.querySelector(\'#board [data-square="' + sq + '"]\').click()');
}
async function change(id, v) {
  const val = JSON.stringify(v);
  await js(
    '(()=>{const el=document.getElementById(' +
      JSON.stringify(id) +
      ');if(el.disabled)throw Error(el.id+" disabled");el.value=' +
      val +
      ';el.dispatchEvent(new Event("change"))})()',
  );
}
async function fen(value) {
  await js('document.getElementById("fenInput").value=' + JSON.stringify(value));
  await click('loadFen');
}
async function local() {
  await click('newGame');
  if (await js('session.mode!=="local"')) await change('opponentMode', 'local');
}
async function liveLines(count = 3) {
  await until(
    `$("liveLines").childElementCount===${count} && !$("evalBar").hidden && Number($("liveDepth").textContent.split(" ")[1]) >= 5`,
  );
}
async function checkFlippedPhone(width) {
  // Measure the visible result after Chrome has painted the first evaluation.
  // White's fill should start at the top of the track when Black is at the bottom.
  await until('$("evalBar").firstElementChild.offsetHeight > 0');
  const layout = await js(`(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bar = $("evalBar"), track = bar.getBoundingClientRect();
    const fill = bar.firstElementChild.getBoundingClientRect();
    const boardRect = $("board").getBoundingClientRect();
    return {
      firstSquare: $("board").firstElementChild.dataset.square,
      fillOffset: fill.top - track.top - bar.clientTop,
      barGap: boardRect.left - track.right,
      boardTop: boardRect.top,
      linesBottom: $("liveLines").getBoundingClientRect().bottom,
      height: innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      width: innerWidth
    };
  })()`);
  const detail = JSON.stringify(layout);
  assert.equal(layout.firstSquare, 'h1', 'Black at the bottom ' + detail);
  assert.ok(Math.abs(layout.fillOffset) < 0.5, 'White fill at the top of the evaluation bar ' + detail);
  assert.ok(layout.barGap >= 0, 'Evaluation bar clear of the board ' + detail);
  assert.ok(layout.boardTop >= 0, 'Top rank visible ' + detail);
  assert.ok(layout.linesBottom <= layout.height, 'All three engine lines visible ' + detail);
  assert.ok(layout.scrollWidth <= layout.width, 'No horizontal overflow ' + detail);
  console.log('PASS flipped board, evaluation bar and three Play lines fit together at ' + width + 'px');
}
async function checkPhoneBoard(label, before) {
  const layout = await js(`(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = el => el.getBoundingClientRect();
    const board = rect($('board')), bar = rect($('evalBar'));
    const squares = [...$('board').querySelectorAll('.square')].map(rect);
    const pieces = [...$('board').querySelectorAll('.piece-icon')].map(rect);
    const {offsetTop,offsetLeft,width,height}=visualViewport;
    return {
      width: board.width, height: board.height, top: board.top, bottom: board.bottom,
      barGap: board.left - bar.right,
      squares: squares.filter(s => Math.abs(s.width-board.width/8)<1 && Math.abs(s.height-board.height/8)<1).length,
      visible: pieces.filter(p => p.width>0 && p.height>0 &&
        p.top>=Math.max(offsetTop,board.top)-1 && p.bottom<=Math.min(offsetTop+height,board.bottom)+1 &&
        p.left>=Math.max(offsetLeft,board.left)-1 && p.right<=Math.min(offsetLeft+width,board.right)+1).length,
      overflow: document.documentElement.scrollWidth>innerWidth
    };
  })()`);
  const detail = label + ' ' + JSON.stringify(layout);
  if (before !== undefined)
    assert.ok(Math.abs(before - layout.width) < 1, 'Board width changed from ' + before + ' · ' + detail);
  assert.ok(Math.abs(layout.height - layout.width) < 1, 'Board must be square · ' + detail);
  assert.equal(layout.visible, 32, 'Every starting piece is visible · ' + detail);
  assert.equal(layout.squares, 64, 'Even grid · ' + detail);
  assert.ok(layout.barGap >= 0 && !layout.overflow, 'Board fits alongside evaluation · ' + detail);
  console.log('PASS ' + label);
}
async function testPhoneBoards() {
  await clean();
  for (const [width, height, mode, count] of [
    [320, 568, 'review', 3],
    [375, 600, 'play', 3],
    [390, 660, 'review', 3],
    [360, 640, 'play', 5],
    [412, 740, 'review', 5],
    [812, 375, 'review', 3],
    [844, 390, 'play', 3],
    [915, 412, 'review', 3],
  ]) {
    await size(width, height, true);
    await tab(mode);
    await change('pvCount', String(count));
    const before = await js('$("board").getBoundingClientRect().width');
    // A user can already be scrolled past the top ranks when tapping the switch.
    await js('$("liveToggle").scrollIntoView({block:"center"})');
    await click('liveToggle');
    await liveLines(count);
    await checkPhoneBoard(mode + ' at ' + width + '×' + height + ' with ' + count + ' live lines', before);
    await shot('analysis-' + mode + '-' + width);
    await click('liveToggle');
    await check(
      'switching off preserves the board size',
      'Math.abs($("board").getBoundingClientRect().width-' + before + ')<1',
    );
  }
  await size(390, 690, true);
  await tab('play');
  await js('$("boardSize").value=80; $("boardSize").dispatchEvent(new Event("input"))');
  const before = await js('$("board").getBoundingClientRect().width');
  assert.ok(before > 260 && before < 320, 'Phone board size control adjusts the board');
  await click('liveToggle');
  await liveLines();
  await checkPhoneBoard('custom board size during live analysis', before);
  await size(844, 390, true);
  await checkPhoneBoard('rotate to landscape during analysis');
  await size(390, 690, true);
  await checkPhoneBoard('rotate back to portrait during analysis', before);
}
async function testLivePlay() {
  await check('Live Stockfish is optional in Play', '$("liveToggle").offsetWidth && $("livePanel").hidden');
  await moves('e2');
  await click('liveToggle');
  await liveLines();
  await check(
    'opening analysis preserves selection and waits for a move',
    'board.selected==="e2" && !session.moves.length && session.clock.since===null && !engine.active',
  );
  await check(
    'a tap plays the move pressed even if Stockfish reorders the lines',
    `(() => {
      window.chosen = document.querySelector(".live-variation strong").textContent.slice(2);
      window.oldLine = $("liveLines").firstElementChild;
      oldLine.dispatchEvent(new PointerEvent("pointerdown"));
      const position = liveStockfish.position;
      if (position.lines[0].pv[0] === oldLine.dataset.move) position.lines.reverse();
      liveStockfish.showLines(position);
      const changed = oldLine.querySelector("strong").textContent.slice(2)!==chosen;
      oldLine.dispatchEvent(new PointerEvent("pointerup"));
      oldLine.dispatchEvent(new MouseEvent("click", {detail:1}));
      return changed && session.moves[0]?.san===chosen;
    })()`,
  );
  await liveLines();
  await check(
    'selecting a move in Play records it and starts the opponent clock',
    `session.moves[0].san===chosen && session.moves.length===1 && session.clock.remaining.w===182000 &&
     session.clock.since!==null && liveStockfish.engine.active.context.moves[0]===Rules.uci(session.moves[0]) &&
     document.querySelector(".live-variation strong").textContent.startsWith("1…")`,
  );
  await shot('live-play');
  await click('undo');
  await liveLines();
  await js('oldLine.click()');
  await check('stale recommendations cannot replay a move after undo', '!session.moves.length');
  await click('redo');
  await liveLines();
  await click('liveToggle');
  await check(
    'turning off Play analysis leaves the game clock running',
    '!liveStockfish.engine && $("evalBar").hidden && session.clock.since!==null && session.moves.length===1',
  );
  await click('flip');
  for (const width of [390, 320]) {
    await size(width, 730);
    await js('window.scrollTo(0,0)');
    await click('liveToggle');
    await liveLines();
    await checkFlippedPhone(width);
    if (width === 390) await click('liveToggle');
  }
  await shot('live-play-phone');
  await click('flip');
  await tab('progress');
  await check(
    'leaving Play stops analysis and pauses the clock',
    '!liveStockfish.engine && $("livePanel").hidden && session.clock.since===null',
  );
  await click('liveToggle');
  await liveLines();
  await check(
    'Progress shows the paused position and scores on a phone',
    `$("liveToggle").offsetWidth && $("liveBoard").offsetWidth && document.querySelector("#livePreview .eval-bar").offsetHeight &&
     liveStockfish.position.fen===session.game.fen() && session.clock.since===null && !document.querySelector(".live-line:enabled")`,
  );
  await shot('live-progress-phone');
  await size(1280, 850);
  await check('desktop Progress shows one board', '!$("liveBoard").offsetWidth && $("evalBar").offsetHeight');
  await tab('games');
  await click('liveToggle');
  await liveLines();
  await check(
    'Games defaults to the Play board',
    '$("liveToggle").offsetWidth && liveStockfish.position.game===session.game',
  );
  await js('$("positionFen").value="bad"; $("positionFen").dispatchEvent(new Event("input"))');
  await check(
    'invalid filters clear stale analysis',
    '!liveStockfish.engine && !$("liveLines").childElementCount',
  );
  await js(
    '$("positionFen").value="8/5q2/8/8/8/6k1/8/7K b - - 0 29"; $("positionFen").dispatchEvent(new Event("input"))',
  );
  await liveLines();
  await check(
    'Games follows the position filter without playing its moves',
    `$("liveBoard").offsetWidth && document.querySelector(".live-score").textContent==="−M1" &&
     document.querySelector(".live-variation strong").textContent==="29…Qf1#" &&
     !document.querySelector(".live-line:enabled") && session.moves.length===1`,
  );
  await shot('live-games');
  await tab('puzzles');
  await click('liveToggle');
  await check(
    'Practice has no live toggle, hints or analysis worker',
    '!$("liveToggle").offsetWidth && !liveStockfish.enabled && !liveStockfish.engine && !$("liveLines").childElementCount && $("evalBar").hidden',
  );
  await tab('play');
  await click('newGame');
}
async function testLiveReview() {
  await check(
    'position analysis starts off',
    '!review.report && $("livePanel").hidden && $("evalBar").hidden',
  );
  await click('liveToggle');
  await liveLines();
  await check(
    'three legal choices and the best evaluation on an ungraded board',
    `
    (() => {
      const lines = [...document.querySelectorAll(".live-variation strong")].map(el=>el.textContent);
      return new Set(lines).size===3 && lines.every(m=>m.startsWith("3.") && review.game.moves().includes(m.slice(2))) &&
        document.querySelectorAll(".live-score").length===3 &&
        $("evalBar").getAttribute("aria-label").includes(document.querySelector(".live-score").textContent) &&
        !review.report && !engine.active;
    })()`,
  );
  await shot('live-review');
  await click('flip');
  await check(
    'flip preserves live evaluation',
    '!!$("liveLines").childElementCount && !$("evalBar").hidden && review.flip',
  );
  await click('flip');
  await js(
    'Object.defineProperty(document,"hidden",{value:true,configurable:true}); document.dispatchEvent(new Event("visibilitychange"))',
  );
  await check('backgrounding releases the live worker', 'review.live.enabled && !review.live.engine');
  await js('delete document.hidden; document.dispatchEvent(new Event("visibilitychange"))');
  await liveLines();
  await js('review.select(0);review.select(4);review.select(1)');
  await liveLines();
  await check(
    'quick navigation discards old recommendations',
    '[...document.querySelectorAll(".live-variation strong")].every(el=>el.textContent.startsWith("1…") && review.game.moves().includes(el.textContent.slice(2)))',
  );
  await moves('c7', 'c5');
  await liveLines();
  await check(
    'a side line uses the game prefix and alternative moves',
    'review.live.engine.active.context.moves.join(" ")==="e2e4 c7c5" && review.live.engine.active.fen===review.game.fen() && document.querySelector(".live-variation strong").textContent.startsWith("2.")',
  );
  await size(320, 730);
  await js('$("board-group").scrollIntoView({block:"start"})');
  await check(
    'live analysis fits on a phone',
    'document.documentElement.scrollWidth<=innerWidth && $("liveLines").scrollWidth<=$("liveLines").clientWidth',
  );
  await shot('live-phone');
  await size(1280, 850);
  await js(
    'window.triedLine = document.querySelectorAll(".live-variation strong")[1].textContent.slice(2); $("liveLines").children[1].click()',
  );
  await liveLines();
  await check(
    'try a recommendation without changing the game',
    'review.game.history()[1]===triedLine && review.source.moves.length===4 && session.moves[0].promotion==="q"',
  );
  await click('variationBack');
  await click('resetLine');
  await liveLines();
  await check(
    'reset follows the main line again',
    'review.live.engine.active.context.moves.join(" ")==="e2e4"',
  );
  await click('liveToggle');
  await check(
    'turn off clears the live bar and releases the worker',
    '!review.live.engine && $("livePanel").hidden && $("evalBar").hidden',
  );
  await js('$("analyzeGame").click(); $("liveToggle").click()');
  await liveLines();
  await until('!review.busy');
  await check(
    'whole-game analysis and live analysis coexist',
    'review.report && review.index===1 && $("liveLines").childElementCount===3',
  );
  await shot('live-graded');
  await click('liveToggle');
  await check(
    'turn off restores the report evaluation',
    '!!review.report && !$("evalBar").hidden && $("evalBar").getAttribute("aria-label").includes(Analysis.format(review.report.scores[1]))',
  );
}

async function testLiveEndings() {
  await js('switchTab("review",new GameSession({mode:"local",startFen:"7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"}))');
  await click('liveToggle');
  await check(
    'a stalemate needs no engine search',
    '!review.live.engine && $("liveStatus").textContent.includes("Stalemate") && $("evalBar").firstElementChild.style.height==="50%"',
  );
  for (const [fen, count] of [
    ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 3],
    ['7k/8/6K1/8/8/8/8/R7 b - - 0 21', 1],
    ['7k/8/5K2/8/8/8/8/R7 b - - 0 21', 2],
    ['8/5q2/8/8/8/6k1/8/7K b - - 0 29', 3],
  ]) {
    await js(`switchTab('review',new GameSession({mode:'local',startFen:'${fen}'}))`);
    await click('liveToggle');
    await liveLines(count);
  }
  await check(
    'Black mate in one on a zero-move FEN',
    'document.querySelector(".live-score").textContent==="−M1" && document.querySelector(".live-variation strong").textContent==="29…Qf1#" && $("evalBar").firstElementChild.style.height==="0%"',
  );
  await js('$("liveLines").firstElementChild.click()');
  await check(
    'mate replaces all recommendations with the result',
    'review.game.in_checkmate() && !$("liveLines").childElementCount && $("liveStatus").textContent.includes("Checkmate") && !$("evalBar").hidden',
  );
  await click('variationBack');
  await liveLines();
  await tab('games');
  await check(
    'leaving review ends live analysis',
    '!review.live.engine && !$("liveLines").childElementCount && $("evalBar").hidden',
  );
}
async function testCustomClock() {
  await change('timeControl', 'custom');
  await check(
    'open custom clock without changing the game',
    '$("clockDialog").open && session.time==="none"',
  );
  await change('clockMinutes', '0');
  await click('setClock');
  await check('prevent a zero clock', '$("clockDialog").open && !!$("clockFeedback").textContent');
  await change('clockMinutes', '7');
  await js('$("clockMinutes").dispatchEvent(new Event("input", {bubbles:true}))');
  await change('clockSeconds', '15');
  await change('clockIncrement', '2.5');
  await size(320, 730);
  await check('clock form fits a phone', '$("clockDialog").scrollWidth <= $("clockDialog").clientWidth');
  await shot('custom-clock');
  await size(1280, 850);
  await click('setClock');
  await check(
    'set custom time for both players',
    `
    !$("clockDialog").open && $("timeControl").value==="435+2.5" && session.clock.increment===2500 &&
    $("white-clock").textContent==="7:15" && $("black-clock").textContent==="7:15"`,
  );
  await change('timeControl', 'custom');
  await check(
    'edit the current time',
    '$("clockMinutes").value==="7" && $("clockSeconds").value==="15" && $("clockIncrement").value==="2.5"',
  );
  await change('clockMinutes', '90');
  await click('cancelClock');
  await check(
    'cancel keeps the custom clock',
    '$("timeControl").value===session.time && session.time==="435+2.5"',
  );
  await moves('e2', 'e4');
  await check(
    'clock locks and credits the chosen increment',
    '$("timeControl").disabled && session.clock.remaining.w===437500',
  );
  await load('index.html?restore=custom');
  await check(
    'restore a running custom clock',
    '$("timeControl").value==="435+2.5" && session.clock.remaining.w===437500 && session.clock.since!==null',
  );
  await click('newGame');
  await check(
    'new game reuses the custom control',
    'session.clock.remaining.w===435000 && session.clock.remaining.b===435000',
  );
  await change('timeControl', 'custom');
  await change('clockMinutes', '0');
  await change('clockSeconds', '45');
  await change('clockIncrement', '0');
  await click('setClock');
  await check(
    'change the custom control to a short game without increment',
    '$("timeControl").value==="45+0" && session.clock.remaining.w===45000 && session.clock.increment===0',
  );
  await change('timeControl', 'none');
}
async function clean() {
  await tab('games');
  await js('Promise.all(["games","reports","cache"].map(k=>Vault.clear(k)))');
  await js('localStorage.clear()');
  await load('index.html?trial=' + Date.now());
  await until('engine.ready||engine.failed');
}
async function shot(file) {
  if (!process.env.SHOT_DIR) return;
  const data = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(process.env.SHOT_DIR, file + '.png'), Buffer.from(data.data, 'base64'));
}
async function size(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile,
  });
  await delay(120);
}
// Keep CI deterministic and independent of public API availability and request limits.
function mockArchives() {
  window.realFetch = window.fetch;
  window.requests = [];
  const pgn = (white, black, event) =>
    '[Event "' +
    event +
    '"]\n[White "' +
    white +
    '"]\n[Black "' +
    black +
    '"]\n[WhiteElo "2050"]\n[BlackElo "2134"]\n[Result "1-0"]\n\n1.e4 e5 1-0';
  window.fetch = async (url, options) => {
    requests.push(url);
    if (url.includes('/pending?')) {
      window.pendingRequest = options.signal;
      return new Promise((resolve, reject) =>
        options.signal.addEventListener('abort', () => reject(options.signal.reason)),
      );
    }
    if (url.includes('/absent?')) return new Response('', { status: 404 });
    if (url.startsWith('https://lichess.org/api/games/user/Alice?')) {
      const rows = Array.from({ length: 21 }, (_, i) =>
        JSON.stringify({
          id: 'abcdef' + i,
          createdAt: Date.UTC(2024, 1, 1) + 19 - i,
          variant: 'standard',
          pgn:
            i === 20 ? pgn('Alice', 'Older', 'Rapid').replace('1.e4', '1.Qh5') : pgn('Alice', 'Bob', 'Blitz'),
        }),
      );
      if (url.includes('until=')) return new Response(rows.slice(19).join('\n'));
      if (!window.triedStream) {
        window.triedStream = true;
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(rows.slice(0, 20).join('\n') + '\n'));
              options.signal.addEventListener('abort', () => controller.error(options.signal.reason));
            },
          }),
        );
      }
      return new Response(rows.join('\n'));
    }
    if (url.endsWith('/retry/games/archives') || url.endsWith('/jump/games/archives')) {
      return Response.json({ archives: ['2024/01', '2024/02', '2024/03'] });
    }
    if (url.endsWith('/jump/games/2024/03')) {
      await new Promise((resolve) => {
        window.finishMonth = resolve;
      });
    }
    if (url.includes('/retry/games/2024/') && url.endsWith('02') && !window.triedMonth) {
      window.triedMonth = true;
      return new Response('', { status: 503 });
    }
    if (url.endsWith('/bob/games/archives')) {
      return Response.json({ archives: ['2024/01', '2024/02', '2024/02'] });
    }
    if (url.includes('/games/2024/')) {
      const month = url.slice(-2);
      return Response.json({
        games: [
          {
            rules: 'chess',
            url: 'https://www.chess.com/game/live/9' + month,
            pgn: pgn('Bob', 'Rival' + month, 'Live Chess').replace(' e5', month === '01' ? ' c5' : ' e5'),
          },
        ],
      });
    }
    if (url.endsWith('/Fischer.pgn')) {
      return new Response(
        Array.from({ length: 6 }, (_, i) =>
          pgn('Fischer', i ? 'Opponent ' + i : 'Spassky', 'Test 1972').replace(
            '[White ',
            '[Date "1972.' + (i ? '08' : '07') + '.??"]\n[White ',
          ),
        ).join('\n\n'),
      );
    }
    if (url.endsWith('/Tal.pgn')) {
      return new Response(
        ['1958', '1960']
          .map((year) =>
            pgn('Tal', 'Opponent', 'Match').replace('[White ', '[Date "' + year + '.??.??"]\n[White '),
          )
          .join('\n\n'),
      );
    }
    throw Error('Unexpected archive request ' + url);
  };
}
async function selectMonth(month) {
  await js(`(() => {
    const select = document.querySelector('.database-results .library-heading select');
    select.value = ${JSON.stringify(month)};
    if (select.selectedIndex < 0) throw Error('Missing month');
    select.dispatchEvent(new Event('change'));
  })()`);
}
async function checkNextMoves(label, expected) {
  const rows = await js(
    '[...document.querySelectorAll(".next-moves tbody tr")].map(row=>[...row.cells].map(cell=>cell.textContent))',
  );
  assert.deepEqual(rows, expected, label);
  console.log('PASS', label);
}
async function testGameSearch() {
  await js('(' + mockArchives.toString() + ')()');
  await check(
    'all four databases start closed in the requested order',
    `
    [...document.querySelectorAll('.database-choice summary')].map(s => s.textContent).join('|')
      === 'The Week in Chess|Historical tournaments|Chess.com|Lichess' &&
    !document.querySelector('.database-choice[open]') && $('searchGames').disabled &&
    [...document.querySelectorAll('.database-choice input, .database-choice select')].every(el=>el.disabled && !el.checkVisibility())`,
  );
  await click('useTwic');
  await until('!$("twicFile").disabled && !$("searchGames").disabled');
  await click('useTwic');
  await until('$("twicFile").disabled && $("searchGames").disabled');
  await click('useHistorical');
  await until('!$("historicalName").disabled');
  await change('historicalName', 'Fischer');
  await click('searchGames');
  await until('document.querySelectorAll("#historicalResults article").length===5');
  await check('search only selected database', 'requests.length===1 && requests[0].endsWith("/Fischer.pgn")');
  await js('document.querySelector("#historicalResults .result-pages button").click()');
  await check('page through historical results', '$("historicalResults").textContent.includes("Spassky")');
  await check(
    'a second page still summarizes all six games',
    'document.querySelector(".stats-total").textContent==="6 games" && document.querySelector(".player-record strong").textContent==="6"',
  );
  await checkNextMoves('historical first moves include every page', [['e4', '6', '100.0%', '6', '0', '0']]);
  await selectMonth('1972/07');
  await check(
    'historical month returns to page one',
    'document.querySelector(".stats-total").textContent==="1 game" && $("historicalResults").textContent.includes("Spassky")',
  );
  await selectMonth('');
  await js('$("gameFilter").value="spassky 1972";$("gameFilter").dispatchEvent(new Event("input"))');
  await check(
    'filter loaded results locally',
    'requests.length===1 && document.querySelectorAll("#searchResults article").length===1 && document.querySelector(".stats-total").textContent==="1 game"',
  );
  await checkNextMoves('text filters update move counts', [['e4', '1', '100.0%', '1', '0', '0']]);
  await js('document.querySelector("#historicalResults article button").click()');
  await check(
    'review a historical game from move one without replacing or saving',
    'tab==="review" && review.index===0 && $("reviewTitle").textContent==="Fischer vs Spassky" && session.moves[0].promotion==="q" && !Library.list("games").some(g=>g.id===review.source.id)',
  );
  await tab('games');
  await js('document.querySelectorAll("#historicalResults article button")[1].click()');
  await click('toggleLibrary');
  await check(
    'save search results with player names',
    '!$("saved-games").hidden && $("saved-games").textContent.includes("Fischer vs Spassky")',
  );
  await click('toggleLibrary');
  await check(
    'keep filter when returning to search results',
    '$("gameFilter").value==="spassky 1972" && document.querySelectorAll("#historicalResults article button")[1].disabled',
  );
  await click('useLichess');
  await until('!$("lichessName").disabled && $("historicalName").disabled');
  await check(
    'opening a different database closes the previous one',
    `
    document.querySelectorAll(".database-choice[open]").length===1 && !$("historicalResults") &&
    $("twicFile").disabled && $("chesscomName").disabled && !$("historicalName").checkVisibility()`,
  );
  await change('lichessName', 'Alice');
  await click('searchGames');
  await until('document.querySelector(".stats-total")?.textContent==="20 games so far"');
  await js('document.querySelector(".archive-progress button").click()');
  await until('document.querySelector(".archive-progress button").textContent==="Resume loading"');
  await check(
    'stop preserves partial results',
    'document.querySelector(".stats-total").textContent==="20 games so far"',
  );
  await js('document.querySelector(".archive-progress button").click()');
  await until('document.querySelector(".stats-total")?.textContent==="21 games"');
  await check(
    'resume Lichess without duplicates',
    'requests.at(-1).includes("until=") && !requests[1].includes("max=")',
  );
  await checkNextMoves('illegal openings stay in the denominator', [['e4', '20', '95.2%', '20', '0', '0']]);
  await check(
    'unusable opening counted separately',
    'document.querySelector(".move-missing").textContent.includes("1 game.")',
  );
  await selectMonth('2024/01');
  await check(
    'filter the entire Lichess history',
    'document.querySelector(".stats-total").textContent==="1 game" && $("lichessResults").textContent.includes("Older")',
  );
  await js('document.querySelector("#lichessResults article button").click()');
  await until('$("lichessResults").textContent.includes("Illegal move")');
  await check(
    'invalid moves in older games leave the current game intact',
    'tab==="games" && session.moves[0].promotion==="q" && $("lichessResults").textContent.includes("Illegal move")',
  );
  await click('useChesscom');
  await until('!$("chesscomName").disabled');
  await change('chesscomName', 'Bob');
  await click('searchGames');
  await until('document.querySelector(".stats-total")?.textContent==="2 games"');
  await check(
    'Chess.com searches every month once, newest first',
    'requests.length===6 && requests[4].endsWith("2024/02") && requests[5].endsWith("2024/01") && !$("lichessResults") && [...document.querySelectorAll("#searchResults article strong")].map(n=>n.textContent).join(",")==="Bob vs Rival02,Bob vs Rival01"',
  );
  await shot('search');
  await selectMonth('2024/01');
  await check(
    'month changes reuse the archive and update the summary',
    'requests.length===6 && document.querySelector(".stats-total").textContent==="1 game" && $("chesscomResults").textContent.includes("Rival01")',
  );
  await selectMonth('');
  await check(
    'return to all months',
    'requests.length===6 && document.querySelector(".stats-total").textContent==="2 games"',
  );
  await change('chesscomName', 'Jump');
  await click('searchGames');
  await until('!!window.finishMonth');
  await selectMonth('2024/01');
  await js('window.finishMonth()');
  await until('document.querySelector(".stats-total")?.textContent==="1 game"');
  await check(
    'choose an older month during the first download',
    'requests.at(-1).endsWith("jump/games/2024/01") && !requests.some(u=>u.endsWith("jump/games/2024/02"))',
  );
  await selectMonth('');
  await until('document.querySelector(".stats-total")?.textContent==="3 games"');
  await check(
    'restore chronological order while filling skipped months',
    'requests.filter(u=>u.includes("/jump/games/")).length===4 && [...document.querySelectorAll("#searchResults article strong")].map(el=>el.textContent).join(",")==="Bob vs Rival03,Bob vs Rival02,Bob vs Rival01"',
  );
  await change('chesscomName', 'Retry');
  await click('searchGames');
  await until('$("chesscomResults").textContent.includes("503")');
  await check(
    'a failed month preserves the partial history',
    'document.querySelector(".stats-total").textContent==="1 game so far"',
  );
  await js('document.querySelector(".archive-progress button").click()');
  await until('document.querySelector(".stats-total")?.textContent==="3 games"');
  await check(
    'continue at the missing month',
    'requests.filter(u=>u.endsWith("retry/games/2024/03")).length===1',
  );
  await change('chesscomName', 'Bob');
  await js('$("gameFilters").open=true');
  await click('usePlayBoard');
  await check('copy the play board', '$("positionFen").value===session.game.fen()');
  await change('positionFen', 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -');
  await change('whiteMin', '2050');
  await change('blackMax', '2134');
  await change('playerSide', 'w');
  await click('searchGames');
  await until('document.querySelector(".stats-total")?.textContent==="2 games"');
  await checkNextMoves('Chess.com replies across all months after e4', [
    ['c5', '1', '50.0%', '1', '0', '0'],
    ['e5', '1', '50.0%', '1', '0', '0'],
  ]);
  await selectMonth('2024/02');
  await checkNextMoves('Chess.com replies in one month after e4', [['e5', '1', '100.0%', '1', '0', '0']]);
  await js('window.requestCount=requests.length;document.querySelector(".explore-move").click()');
  await until('!$("exportResults").disabled && document.querySelector("#chesscomResults article")');
  await check(
    'opening explorer retains month, player, rating and color',
    'document.querySelector("#chesscomResults select").value==="2024/02" && $("positionFen").value.includes("4p3") && $("whiteMin").value==="2050" && $("chesscomName").value==="Bob" && $("playerSide").value==="w"',
  );
  for (const index of [0, 1, 0]) {
    await js('$("explorer").children[' + index + '].click()');
    await until('!$("exportResults").disabled && document.querySelector("#chesscomResults article")');
  }
  await checkNextMoves('back and forward revisit the original replies', [
    ['e5', '1', '100.0%', '1', '0', '0'],
  ]);
  await check('exploration uses cached downloads', 'requests.length===window.requestCount');
  await change('queryName', 'Sicilian ideas');
  await click('rememberSearch');
  await click('clearFilters');
  await click('reuseSearch');
  await check(
    'saved searches restore filters',
    '$("whiteMin").value==="2050" && $("playerSide").value==="w" && $("positionFen").value.includes("4P3")',
  );
  await js('document.querySelector("#chesscomResults article button").click()');
  await until('tab==="review"');
  await check(
    'search a Chess.com month and review the matched board',
    'tab==="review" && review.index===1 && review.game.get("e4").type==="p"',
  );
  await tab('games');
  await click('clearFilters');
  await click('useReviewBoard');
  await check(
    'copy the review position independently',
    '$("positionFen").value===review.game.fen() && $("positionFen").value!==session.game.fen()',
  );
  for (const [panel, source] of [
    ['useHistorical', 'historical'],
    ['useLichess', 'lichess'],
  ]) {
    await click(panel);
    await until('!$("' + source + 'Name").disabled');
    await check(
      'filters stay available when changing the database',
      '$("gameFilters").open && $("positionFen").value===review.game.fen()',
    );
    await click('searchGames');
    await until('document.querySelectorAll("#' + source + 'Results article").length===5');
    const games = source === 'historical' ? '6' : '20';
    await until('!$("searchResults").textContent.includes("so far")');
    await checkNextMoves(source + ' replies from the review board', [
      ['e5', games, '100.0%', games, '0', '0'],
    ]);
  }
  await click('clearFilters');
  await js('$("gameFilters").open=false');
  await click('useHistorical');
  await until('!$("historicalName").disabled');
  await change('historicalName', 'Tal');
  await click('searchGames');
  await until('document.querySelector(".stats-total")?.textContent==="2 games"');
  await check(
    'historical collections with no months use years',
    'document.querySelector("#historicalResults select").options[0].text==="All years"',
  );
  await selectMonth('1958');
  await check(
    'year-only PGNs filter by recorded year',
    'document.querySelector(".stats-total").textContent==="1 game" && document.querySelector("#historicalResults article").textContent.includes("1958")',
  );
  await click('useLichess');
  await until('!$("lichessName").disabled');
  await change('lichessName', 'pending');
  await click('searchGames');
  await click('useChesscom');
  await until('pendingRequest.aborted && !$("lichessResults")');
  await click('useLichess');
  await until('!$("lichessName").disabled');
  await change('lichessName', 'absent');
  await click('searchGames');
  await until('$("lichessResults").querySelector("a")');
  await check(
    'cancel stale requests on switch and show a source-specific failure',
    'pendingRequest.aborted && !$("chesscomResults") && $("lichessResults").querySelector("a").href.endsWith("/absent/all")',
  );
  await size(320, 730);
  await check('database panels fit a narrow phone', 'document.documentElement.scrollWidth<=innerWidth');
  await size(1280, 850);
  await js('window.fetch=window.realFetch;void 0');
}
async function testTwic() {
  const file = path.join(dir, 'fixture.qkdb');
  execFileSync('python3', ['tests/twic.py', file]);
  await click('useTwic');
  await until('!$("twicFile").disabled');
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#twicFile' });
  await send('DOM.setFileInputFiles', { nodeId, files: [file] });
  await until('$("twicIssue").options.length===4');
  await check('open a private TWIC index', '$("twicStatus").textContent.includes("571 games")');
  await check(
    'all issues and the latest numbered issue have distinct labels',
    '$("twicIssue").selectedOptions[0].text==="All issues" && $("twicIssue").options[1].text.startsWith("Latest · 1675")',
  );
  await change('eventName', 'spring');
  await change('whiteName', 'Rook');
  await change('blackName', 'Knight');
  await change('ecoCode', 'C2');
  await change('dateFrom', '2013-01-01');
  await change('dateTo', '2013-01-01');
  await change('minMoves', '3');
  await click('searchGames');
  await until(
    '!$("exportResults").disabled && document.querySelector(".stats-total")?.textContent==="1 game"',
  );
  await check(
    'combined TWIC filters include repeated positions in move count',
    'document.querySelector("#twicResults article").textContent.includes("Spring Finals")',
  );
  await click('clearFilters');
  await click('searchGames');
  await until('$("twicResults").querySelector("article")');
  await until('document.querySelector(".stats-total")?.textContent==="571 games"');
  await until('!$("exportResults").disabled');
  const pgn = await captureDownload('exportResults');
  assert.equal(pgn.match(/\[Event "/g).length, 571);
  assert.equal(pgn.match(/\[Event "Spring Finals"/g).length, 5);
  console.log('PASS filtered export includes results beyond the first 500');
  await check(
    'default to all TWIC issues',
    '$("twicResults").textContent.includes("TWIC 1675") && $("twicResults").textContent.includes("All issues")',
  );
  await selectMonth('2013/01');
  await until('document.querySelector(".stats-total")?.textContent==="505 games"');
  await checkNextMoves('TWIC month covers all batches', [['d4', '505', '100.0%', '500', '5', '0']]);
  await selectMonth('');
  await until('document.querySelector(".stats-total")?.textContent==="571 games"');
  await change('twicIssue', '1675');
  await click('searchGames');
  await until('document.querySelector(".stats-total")?.textContent==="1 game"');
  await checkNextMoves('weekly first moves', [['e4', '1', '100.0%', '1', '0', '0']]);
  await change('twicIssue', '');
  await js('$("twicName").value="cafe";$("twicName").dispatchEvent(new Event("input"))');
  await until('$("twicPlayers").options.length===1');
  await check('suggest players by surname and ID', '$("twicPlayers").options[0].value.includes("12345")');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 66 games")');
  await checkNextMoves('starting position skips Chess960', [['e4', '65', '98.5%', '65', '0', '0']]);
  await check(
    'identify the starting board and missing opening',
    'document.querySelector(".next-moves summary").textContent.includes("Starting position") && document.querySelector(".move-missing").textContent.includes("1 game.")',
  );
  await check(
    'show player results separately from White and Black wins',
    `
    [...document.querySelectorAll(".player-record strong")].map(el=>el.textContent).join(",")==="65,0,1" &&
    document.querySelector(".stats-score").textContent.includes("98.5%") &&
    document.querySelector(".color-record strong").textContent==="66"`,
  );
  await check(
    'search White and Black with spelling changes',
    '$("twicResults").textContent.includes("Cafe,Alice") && $("twicResults").textContent.includes("Café,A")',
  );
  await shot('twic');
  await change('twicIssue', '920');
  await change('twicName', '12345');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 65 games")');
  await js('document.querySelector("#twicResults article button").click()');
  await until('tab==="review"');
  await check(
    'seek a PGN beyond the first compressed block',
    'review.source.id==="twic-920-65" && new Map(review.source.tags).get("Round")==="65" && review.source.moves.length===3 && session.moves[0].promotion==="q"',
  );
  await check(
    'an odd last move stays in the White column',
    `
    document.querySelectorAll(".review-row").length===2 &&
    document.querySelectorAll(".review-row")[1].querySelectorAll(".review-move").length===1 &&
    review.moveButtons[2].offsetLeft===review.moveButtons[0].offsetLeft &&
    review.moveButtons[2].querySelector("strong").textContent==="Nf3"`,
  );
  await js('document.querySelector(".review-final").click()');
  await check(
    'the final position remains selectable',
    'review.index===3 && document.querySelector(".review-final").getAttribute("aria-current")==="step"',
  );
  await tab('games');
  await js('document.querySelectorAll("#twicResults article button")[1].click()');
  await until('Library.list("games").some(g=>g.id==="twic-920-65")');
  await change('twicName', '');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 65 games")');
  await js('document.querySelector("#twicResults article button").click()');
  await until('tab==="review"');
  await check(
    'open a tagged TWIC Chess960 game with X-FEN',
    'review.source.chess960 && review.source.startFen===Chess960.start(0) && review.source.moves[2].san==="Nd3"',
  );
  await tab('games');
  await js(
    'const pageJump=$("twicResults").querySelector(".twic-page");pageJump.value="13";pageJump.dispatchEvent(new Event("change"))',
  );
  await check('jump to the last page of an issue', '$("twicResults").textContent.includes("61–65 of 65")');
  await js(
    'window.originalDownload=downloadGame;downloadGame=(pgn,id)=>{window.weekPgn={pgn,id}};document.querySelector("#twicResults .library-heading button").click()',
  );
  await until('window.weekPgn');
  await check(
    'export the entire weekly PGN',
    'weekPgn.id==="twic-920" && weekPgn.pgn.split("[Event ").length===66',
  );
  await js('downloadGame=window.originalDownload;void 0');
  await change('twicIssue', '');
  await js('$("gameFilters").open=true');
  await change('variantFilter', 'chess960');
  await change('searchNumber', '0');
  await click('useNumber');
  await click('searchGames');
  await until('document.querySelector(".stats-total")?.textContent==="1 game"');
  await checkNextMoves('Chess960 position search starts with the selected layout', [
    ['e4', '1', '100.0%', '1', '0', '0'],
  ]);
  await js('document.querySelector(".explore-move").click()');
  await until('document.querySelector(".stats-total")?.textContent==="1 game"');
  await checkNextMoves('Chess960 explorer follows legal replies', [['e5', '1', '100.0%', '1', '0', '0']]);
  await click('clearFilters');
  await change('twicName', '12345');
  await click('searchGames');
  await until(
    '!$("exportResults").disabled && document.querySelector(".stats-total")?.textContent==="66 games"',
  );
  await js('$("preparation").open=true');
  await click('buildBook');
  await until('!$("bookResults").hidden');
  await change('bookSide', 'w');
  await check(
    'build opening explorer from TWIC player with spelling changes',
    '$("bookMoves").textContent.includes("64 games") && $("bookStart").options.length===2',
  );
  await change('bookSide', 'b');
  await check('player as Black has separate results', '$("bookMoves").textContent.includes("1 L")');
  await js('$("preparation").open=false');
  await change('twicName', '');
  await change('blackMin', '2300');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 66 games")');
  await check(
    'rating-only search spans weeks without a player',
    '$("twicResults").textContent.includes("TWIC 1675") && $("twicResults").textContent.includes("TWIC 920")',
  );
  await click('clearFilters');
  await change('positionFen', 'bad input');
  await click('searchGames');
  await check(
    'reject an invalid search position without clearing results',
    '$("filterFeedback").textContent.includes("FEN") && $("twicResults").textContent.includes("of 66 games")',
  );
  await change('positionFen', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 4 20');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 65 games")');
  await checkNextMoves('all weeks use the move after the selected board', [
    ['Nf3', '65', '100.0%', '65', '0', '0'],
  ]);
  await check(
    'show the submitted position',
    '$("searchSummary").querySelectorAll("svg").length===32 && $("searchSummary").textContent.includes("White to move")',
  );
  await check(
    'find a board across all TWIC issues without a player, skipping Chess960',
    '$("twicResults").textContent.includes("TWIC 1675") && $("twicResults").textContent.includes("TWIC 920")',
  );
  await change('twicName', '12345');
  await change('playerSide', 'b');
  await change('whiteMin', '2280');
  await change('blackMax', '2395');
  await change('gameOutcome', '1-0');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 1 game")');
  await checkNextMoves('player and color filters narrow the continuation', [
    ['Nf3', '1', '100.0%', '1', '0', '0'],
  ]);
  await check(
    'filter by position, player, color, result and both ratings',
    '$("twicResults").textContent.includes("Black 2395") && $("twicResults").textContent.includes("Cafe,Alice")',
  );
  await js('document.querySelector("#twicResults article button").click()');
  await until('tab==="review"');
  await check(
    'open TWIC at the first matching half-move',
    'review.source.id==="twic-1675-1" && review.index===2 && review.game.get("e5").type==="p"',
  );
  await click('findReviewPosition');
  await check(
    'search directly from Review',
    'tab==="games" && $("gameFilters").open && $("positionFen").value===review.game.fen()',
  );
  await change('whiteMin', '2281');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("No matching games")');
  await check('empty selections remove stale totals', 'document.querySelector(".game-stats").hidden');
  await change('whiteMax', '2200');
  await click('searchGames');
  await check('reject inverted rating bounds', '$("filterFeedback").textContent.includes("Minimum rating")');
  await size(320, 730);
  await check('TWIC fits narrow screens', 'document.documentElement.scrollWidth<=innerWidth');
  await js('$("gameFilters").scrollIntoView({block:"center"})');
  await shot('filters');
  await click('clearFilters');
  await change('twicName', '');
  await change('positionFen', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 65 games")');
  await check(
    'when all games end here, show only the count',
    '!document.querySelector(".next-moves table") && document.querySelector(".move-ended").textContent==="65 games ended here."',
  );
  await click('clearFilters');
  await change('whiteMin', '2000');
  await change('whiteMax', '2280');
  await change('blackMax', '1900');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 500 games")');
  await check(
    'a rating filter excludes games missing that rating',
    'document.querySelector(".stats-total").textContent==="500 games"',
  );
  await checkNextMoves('rating-only opening counts', [['d4', '500', '100.0%', '500', '0', '0']]);
  await click('clearFilters');
  await change('positionFen', await js('Rules.start'));
  await click('searchGames');
  await until('document.querySelector(".stats-total")?.textContent==="570 games"');
  await checkNextMoves('an explicit starting board counts first moves across every indexed issue', [
    ['d4', '505', '88.6%', '500', '5', '0'],
    ['e4', '65', '11.4%', '65', '0', '0'],
  ]);
  await change('positionFen', 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -');
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 500 loaded games")');
  const replies = [
    ['d5', '500', '99.0%', '500', '0', '0'],
    ['Nf6', '4', '0.8%', '0', '4', '0'],
  ];
  await checkNextMoves('count the first reply per game, including replies beyond the first 500', replies);
  await check(
    'count games without a reply',
    'document.querySelector(".move-ended").textContent==="1 game ended here."',
  );
  await check(
    'all matches contribute even when only the first 500 have loaded',
    `
    document.querySelector(".stats-total").textContent==="505 games" &&
    [...document.querySelectorAll(".color-record strong")].map(el=>el.textContent).join(",")==="500,5,0" &&
    document.querySelector(".color-record .stats-pct").textContent==="99.0%" &&
    [...document.querySelectorAll(".stats-ratings strong")].map(el=>el.textContent).join(",")==="2277.2,1900.0" &&
    document.querySelector(".stats-ratings small").textContent==="500 rated"`,
  );
  await check(
    'phone summary fits',
    'document.documentElement.scrollWidth<=innerWidth && document.querySelector(".game-stats").scrollWidth<=document.querySelector(".game-stats").clientWidth',
  );
  await js('document.querySelector(".game-stats").scrollIntoView({block:"center"})');
  await shot('game-summary');
  await js('document.querySelector("#twicResults .result-pages button:last-child").click()');
  await until('$("twicResults").textContent.includes("501–505 of 505 games")');
  await checkNextMoves('loading more matches preserves the breakdown', replies);
  await check(
    'loading the next batch does not count it twice',
    'document.querySelector(".stats-total").textContent==="505 games" && $("twicResults").textContent.includes("Spring Finals")',
  );
  await click('searchGames');
  await until('$("twicResults").textContent.includes("of 500 loaded games")');
  await js(
    'for(const text of ["Rook","Spring Finals"]) { $("gameFilter").value=text; $("gameFilter").dispatchEvent(new Event("input")); }',
  );
  await until('document.querySelector(".stats-total")?.textContent==="5 games"');
  await checkNextMoves('text filters include distant replies and games ending here', [
    ['Nf6', '4', '80.0%', '0', '4', '0'],
  ]);
  await check(
    'text search finds draws outside the loaded batch',
    'document.querySelector(".color-record .stats-cell:nth-child(2) .stats-pct").textContent==="100.0%" && document.querySelector(".stats-ratings div:last-child strong").textContent==="—"',
  );
  await click('clearFilters');
  await size(1280, 850);
}
async function drag(from, to) {
  const points = await js(
    '[' +
      [from, to]
        .map((sq) => 'document.querySelector(\'#board [data-square="' + sq + '"]\').getBoundingClientRect()')
        .join(',') +
      '].map(r=>[r.x+r.width/2,r.y+r.height/2])',
  );
  const [[a, b], [c, d]] = points;
  const mouse = (type, x, y, buttons) =>
    send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  await mouse('mouseMoved', a, b, 0);
  await mouse('mousePressed', a, b, 1);
  for (let step = 1; step <= 8; step++) {
    await mouse('mouseMoved', a + ((c - a) * step) / 8, b + ((d - b) * step) / 8, 1);
    await delay(15);
  }
  await mouse('mouseReleased', c, d, 0);
  await delay(100);
}
try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  sid = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await send('Runtime.enable');
  await send('Page.enable');
  await size(1280, 850);
  await load('tests.html');
  await until('document.body.dataset.result');
  console.log(await js('document.querySelector("#summary").textContent'));
  await check('tests.html', 'document.body.dataset.result==="passed"');
  await load();
  await until('engine.ready||engine.failed');
  await check('real engine and smoke test', 'engine.ready && document.body.dataset.selftest==="passed"');
  await check(
    'Stockfish 19 Lite UCI identity',
    'engine.name==="Stockfish 19 Lite" && $("engine-status").textContent===engine.readyMessage',
  );
  // Bypass the UI's FEN validation to exercise Stockfish 19's fatal error response.
  await check(
    'engine rejects a bad position without waiting for the search timeout',
    'engine.analyze("8/8/8/8/8/8/8/8 w - - 0 1").then(()=>false, e=>e.message.startsWith("Stockfish rejected"))',
  );
  await until('engine.ready && engine.name==="Stockfish 19 Lite"');
  await check(
    'one turn indicator',
    '[...document.querySelectorAll(".turn-dot")].filter(e=>e.offsetWidth).length===1',
  );
  await shot('play');
  await check(
    'engine sees a draw in the defensive exercise',
    'engine.analyze(Endgames[4].fen,15).then(r=>Math.abs(r.lines[0].score)<50)',
  );
  await check(
    'engine sees a winning pawn ending',
    'engine.analyze(Endgames[2].fen,15).then(r=>r.lines[0].score < -100)',
  );
  await click('liveToggle');
  await liveLines();
  await moves('e2', 'e4');
  await until('!engineBusy');
  await liveLines();
  await check(
    'live analysis follows the real computer reply independently',
    'liveStockfish.engine!==engine && liveStockfish.engine.active.fen===session.game.fen() && liveStockfish.engine.active.context.moves.length===2',
  );
  await click('liveToggle');
  await check('legal reply to e4', 'session.moves.length===2 && session.game.turn()==="w"');
  await local();
  await click('liveToggle');
  await moves('f2', 'f3', 'e7', 'e5', 'g2', 'g4', 'd8', 'h4');
  await check('mate on the board', 'session.end.reason==="Checkmate" && session.pgn.endsWith("0-1")');
  await check(
    'mate in Play replaces live recommendations with the result',
    '!$("liveLines").childElementCount && $("liveStatus").textContent.includes("Checkmate") && $("evalBar").firstElementChild.style.height==="0%"',
  );
  await click('postGameEval');
  await until('!review.busy');
  await check(
    'Fool’s mate grading',
    'review.report?.rows[3].grade==="Best" && review.report.rows[2].grade==="Blunder"',
  );
  await check(
    'review has phase accuracy and a decisive turning point',
    '!$("advancedReport").hidden && $("phaseAccuracy").textContent.includes("Opening") && review.report.rows[2].turning && $("highlights").querySelector("button")',
  );
  await check('graph and evaluation bar', 'document.querySelector("#evalGraph svg") && !$("evalBar").hidden');
  await check(
    'critical positions marked on graph',
    'document.querySelector("#evalGraph circle") && document.querySelector("#criticalMoves button")',
  );
  await check(
    'two numbered review rows with four graded moves',
    `
    document.querySelectorAll("#review-list .review-row").length===2 &&
    document.querySelectorAll("#review-list .classification").length===4 &&
    [...document.querySelectorAll("#review-list .review-row")].every(row=>
      row.children[1].offsetTop === row.children[2].offsetTop && row.children[1].offsetLeft < row.children[2].offsetLeft)`,
  );
  await js('document.querySelector(".review-row .review-move:last-child").click()');
  await check(
    'select Black independently',
    'review.index===1 && review.game.turn()==="b" && document.querySelector(".review-move.current strong").textContent==="e5"',
  );
  await click('reviewNext');
  await check(
    'step across a review row',
    'review.index===2 && document.querySelector(".review-move.current strong").textContent==="g4"',
  );
  await size(320, 730);
  await js('$("review-list").scrollIntoView({block:"center"})');
  await check(
    'paired analysis fits a phone',
    '$("review-list").scrollWidth <= $("review-list").clientWidth && review.moveButtons[2].offsetTop===review.moveButtons[3].offsetTop',
  );
  await shot('paired-review');
  await size(1280, 850);
  await js('window.scrollTo(0,0);review.select(review.mistakes[0] ?? 0)');
  await shot('review');
  await check('positions saved as exercises', 'Library.list("drills").length>0');
  await click('retryMove');
  await js('board.choose(review.row.best.slice(0,2));board.choose(review.row.best.slice(2,4))');
  await check(
    'retry does not change game',
    '!review.retry && review.game.history().length===1 && session.game.in_checkmate()',
  );
  await click('variationBack');
  await click('revealMove');
  await check('variation and preferred move', 'review.game.history().length===0 && !!review.hint');
  await tab('progress');
  await check('progress', 'document.querySelectorAll(".trend-bar").length===1');
  await shot('progress');
  await click('practiceMistakes');
  await check('personal lesson', 'practice.mode==="personal" && practice.enabled');
  await tab('play');
  await click('newGame');
  await fen('8/5q2/8/8/8/6k1/8/7K b - - 0 29');
  await load('index.html?restore=1');
  await check('zero-move FEN restored', 'session.game.fen()==="8/5q2/8/8/8/6k1/8/7K b - - 0 29"');
  await moves('f7', 'f1');
  await check(
    'ledger starts on Black’s 29th move',
    'document.querySelector(".move-no").textContent==="29" && document.querySelectorAll(".move")[1].textContent==="Qf1#"',
  );
  await click('postGameEval');
  await until('!review.busy');
  await check(
    'custom review',
    'review.positions[0].fen===session.startFen && review.report.rows[0].best==="f7f1" && review.report.rows[0].grade==="Best"',
  );
  await check(
    'Black starts in the right column on move 29',
    `
    document.querySelector(".review-number").textContent==="29." &&
    document.querySelector(".review-row").children[1].classList.contains("review-skip") &&
    document.querySelector(".review-row").children[2].querySelector("strong").textContent==="Qf1#"`,
  );
  await tab('play');
  await click('newGame');
  await testCustomClock();
  await change('timeControl', '180+2');
  await moves('e2', 'e4', 'e7', 'e5');
  await js('session.clock.since-=184000;tick()');
  await check('time forfeit', 'session.end.reason==="Time"');
  await load('index.html?restore=2');
  await check('time forfeit persists', 'session.end.reason==="Time" && session.clock.remaining.w===0');
  await click('newGame');
  await change('timeControl', 'none');
  await moves('d2', 'd4', 'd7', 'd5');
  await fen('8/8/8/8/8/8/8/8 w - - 0 1');
  await check('reject empty board', 'session.moves.length===2');
  await fen('8/P4k2/8/8/8/8/8/3QK3 w - - 0 1');
  await check('archive before FEN', 'Library.list("games").some(g=>g.pgn.includes("1. d4 d5"))');
  await moves('a7', 'a8');
  await js('document.querySelector("[data-piece=q]").click()');
  await check(
    'promotion and material',
    'session.moves[0].promotion==="q" && $("white-material").textContent==="+18"',
  );
  await tab('games');
  await js('$("pgnInput").value="1. e4 e5 2. Nf3 Nc6"');
  await click('importPgn');
  await check(
    'import without replacing live board',
    'review.source.moves.length===4 && session.moves[0].promotion==="q"',
  );
  await testLiveReview();
  await click('analyzeGame');
  await tab('games');
  await check('cancel analysis on tab change', '!review.busy && !engine.active');
  await testLiveEndings();
  await shot('games');
  await js('$("pgnInput").value="1. Qh5"');
  await click('importPgn');
  await check('invalid PGN rejected', 'tab==="games" && !!$("importFeedback").textContent');
  await testGameSearch();
  await testTwic();
  await tab('puzzles');
  await js('practice.choose("tactics");practice.load(4)');
  await click('showPuzzle');
  await click('nextPuzzle');
  await delay(650);
  await check('cancel puzzle animation', 'practice.index===5 && !practice.done && practice.step===0');
  await js('practice.load(4)');
  await moves('f3', 'e5');
  await click('retryPuzzle');
  await delay(550);
  await check('cancel opponent reply', 'practice.index===4 && practice.step===0 && !practice.busy');
  await js('practice.load(0);board.cells.get("e1").focus()');
  for (const key of ['Enter', ...Array(7).fill('ArrowUp'), 'Enter']) {
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      windowsVirtualKeyCode: key === 'Enter' ? 13 : 38,
    });
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      windowsVirtualKeyCode: key === 'Enter' ? 13 : 38,
    });
  }
  await check('keyboard puzzle', 'practice.done && document.activeElement.dataset.square==="e8"');
  await js('practice.choose("openings")');
  await moves('e2', 'e4');
  await until('practice.step===2');
  await check('opening practice', 'practice.game.history().join(" ")==="e4 e5"');
  await shot('practice');
  await js('practice.choose("endgames")');
  await moves('d1', 'd4');
  await until('practice.step===2');
  await check('endgame worker reply', 'practice.enabled');
  await clean();
  await change('humanColor', 'b');
  await until('!engineBusy');
  await check(
    'orientation follows Black',
    'board.flipped && $("black-row").getBoundingClientRect().top>$("white-row").getBoundingClientRect().top',
  );
  await click('undo');
  await check('undo to computer turn can resume', 'session.paused && !$("resumeEngine").hidden');
  await click('resumeEngine');
  await until('!engineBusy', 40000);
  await check('opening played again', 'session.moves.length===1');
  await clean();
  await js(
    'session.level=5;session.personality="creative";board.choose("e2");board.choose("e4");$("stopEngine").click()',
  );
  await drag('e7', 'e5');
  await check(
    'stopped computer owns the turn',
    'session.computerTurn && session.paused && session.moves.length===1',
  );
  await click('resumeEngine');
  await until('!engineBusy', 40000);
  await check('resume after Stop', 'session.moves.length===2');
  await local();
  await drag('e2', 'e4');
  await check('drag works on own turn', 'session.moves[0]?.san==="e4"');
  await click('resign');
  await click('confirmAction');
  await until('session.end?.reason==="Resignation"');
  await check('resignation result', 'session.end.result==="1-0" && session.pgn.endsWith("1-0")');
  await click('newGame');
  await moves('e2', 'e4');
  await click('draw');
  await click('confirmAction');
  await until('session.end?.reason==="Draw"');
  await check('draw result', 'session.pgn.endsWith("1/2-1/2")');
  await clean();
  await js(
    'window.originalAnalyze=engine.analyze;engine.analyze=()=>new Promise(resolve=>window.reply=resolve)',
  );
  await moves('e2', 'e4');
  await click('liveToggle');
  await liveLines();
  await js('$("liveLines").firstElementChild.click()');
  await check(
    'computer turn recommendations are read-only',
    'engineBusy && session.moves.length===1 && !document.querySelector(".live-line:enabled")',
  );
  await click('liveToggle');
  await drag('e7', 'e5');
  await moves('e7', 'e5');
  await check('block clicks and drags during search', 'engineBusy && session.moves.length===1');
  await js('window.stale=window.reply');
  await click('newGame');
  await moves('e2', 'e4');
  await check('second search pending', 'engineBusy && session.moves.length===1');
  await js('window.stale({bestMove:"e7e5",lines:[]})');
  await check('ignore a stale answer even on the same position', 'engineBusy && session.moves.length===1');
  await js('engine.analyze=window.originalAnalyze');
  await click('newGame');
  await js('window.reply({bestMove:"e7e5",lines:[]})');
  await check('old search cannot move in a new game', 'session.moves.length===0 && !engineBusy');
  await local();
  await change('timeControl', '180+2');
  await testLivePlay();
  await click('liveToggle');
  await fen('8/P4k2/8/8/8/8/8/3QK3 b - - 0 1');
  await moves('f7', 'f6');
  await liveLines();
  await check(
    'Play analysis follows a new FEN and its move history',
    'liveStockfish.engine.active.context.startFen===session.startFen && liveStockfish.engine.active.context.moves.join(" ")==="f7f6"',
  );
  await moves('a7', 'a8');
  await check('promotion is pending', '$("promotionDialog").open');
  await js('session.clock.since-=185000;tick()');
  await check(
    'flag cancels pending promotion and disables live moves',
    'session.end.reason==="Time" && !$("promotionDialog").open && session.moves.length===1 && !document.querySelector(".live-line:enabled")',
  );
  await clean();
  await local();
  await moves('d2', 'd4');
  await size(320, 730);
  await check('narrowest phone fits', 'document.documentElement.scrollWidth<=innerWidth');
  await check(
    'phone pawns use different fills and the same scale as the other pieces',
    `
    (() => {
      const icon = sq => board.cells.get(sq).querySelector("svg");
      return $("board").querySelectorAll(".piece-icon").length === 32 &&
        getComputedStyle(icon("e2").firstChild).fill==="rgb(255, 250, 240)" &&
        getComputedStyle(icon("e7").firstChild).fill==="rgb(32, 35, 31)" &&
        icon("e2").clientWidth === icon("e1").clientWidth &&
        icon("e2").getBBox().height < icon("e1").getBBox().height;
    })()`,
  );
  await shot('small');
  await size(911, 710);
  await check(
    'tablet fits',
    'document.documentElement.scrollWidth<=innerWidth && $("board").clientWidth>300',
  );
  await shot('tablet');
  await size(375, 812);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const [from, to] = await js(
    '["d7","d5"].map(s=>{const r=board.cells.get(s).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})',
  );
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await delay(150);
  await check('touch drag', 'session.moves[1]?.san==="d5"');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  for (const name of ['play', 'review', 'games', 'progress', 'puzzles']) {
    await tab(name);
    await check('mobile width ' + name, 'document.documentElement.scrollWidth<=innerWidth');
    await shot('mobile-' + name);
  }
  await testStudies();
  await testNewTools();
  await testPhoneBoards();
  assert.deepEqual(errors, []);
} catch (error) {
  // The runner may use a different font, scrollbar width or startup timing.
  const state = await js(`({
    page: location.pathname + location.search,
    tab: document.body?.dataset.tab,
    ready: document.body?.dataset.ready,
    selftest: document.body?.dataset.selftestFailures,
    engine: document.getElementById('engine-status')?.textContent,
    viewport: [innerWidth, innerHeight], scrollWidth: document.documentElement.scrollWidth,
    bounds: Object.fromEntries(['board','evalBar','liveLines'].map(id =>
      [id, document.getElementById(id)?.getBoundingClientRect().toJSON()]))
  })`).catch((e) => e.message);
  console.error('Browser state at failure', state, errors);
  throw error;
} finally {
  // Let Chrome finish writing its profile. The launcher can exit before its
  // helpers close the debugging pipes, especially on the hosted Linux runner.
  if (proc.exitCode === null && !proc.signalCode) {
    proc.stdio[3].write(JSON.stringify({ id: ++seq, method: 'Browser.close' }) + '\0');
    const fallback = setTimeout(() => proc.kill('SIGKILL'), 5000);
    await chromeClosed;
    clearTimeout(fallback);
  }
  server.close();
  server.closeAllConnections();
  // Restart the traversal if a late profile write created a new child.
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.rm(dir, { recursive: true, force: true });
      break;
    } catch (err) {
      if (!['EBUSY', 'ENOTEMPTY', 'EPERM'].includes(err.code)) throw err;
      if (attempt === 8) {
        console.warn('Temporary Chrome profile is still busy', dir);
        break;
      }
      await delay(150 * (attempt + 1));
    }
  }
}
console.log('Browser suite passed');

async function captureDownload(id) {
  await js(`window.download=null;
    window.normalClick=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){window.download=fetch(this.href).then(response=>response.text())};void 0`);
  try {
    await click(id);
    await until('!!window.download');
    return await js('window.download');
  } finally {
    await js('HTMLAnchorElement.prototype.click=window.normalClick;void 0');
  }
}

async function testStudies() {
  await size(1280, 850);
  await clean();
  await local();
  await moves('e2', 'e4', 'e7', 'e5');
  const primary = sid;
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', background: true });
  sid = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  await load('index.html?second=1');
  const other = sid;
  sid = primary;
  await moves('g1', 'f3');
  sid = other;
  await send('Page.navigate', { url: 'about:blank' });
  await until('location.href==="about:blank"');
  sid = primary;
  await send('Target.closeTarget', { targetId });
  await check('an older tab closing preserves newer moves', 'Library.read("current").plies===3');
  await js('window.original=session.id');
  await click('newGame');
  await tab('games');
  await js('document.querySelector(".resume-game").click()');
  await click('undo');
  await moves('b1', 'c3');
  await click('newGame');
  await check(
    'undo after resume archives both branches',
    'Vault.find(original).pgn.includes("Nf3") && Vault.list().some(g=>g.parentId===original && g.pgn.includes("Nc3"))',
  );

  await tab('games');
  await change('pgnInput', '[White "Lee"]\n[Black "Chen"]\n\n1.e4! e5 2.Nf3 Nc6 *');
  await click('importPgn');
  await until('tab==="review"');
  await check(
    'imported move symbols appear in the score',
    'review.moveButtons[0].querySelector("strong").textContent==="e4!"',
  );
  await js('review.select(1)');
  await moves('c7', 'c5');
  await click('openNotes');
  await change('noteText', 'Fight for d4');
  await change('moveMark', '!?');
  await click('drawMode');
  await moves('c5', 'd4', 'd4', 'd4');
  await click('saveStudy');
  await check(
    'variation includes text, symbol, arrow and square',
    'review.note.mark==="!?" && review.note.text==="Fight for d4" && review.source.study.lines.length===1 && document.querySelectorAll("#board .board-marks > *").length===2',
  );
  await click('findReviewPosition');
  await check('leaving review clears drawings', '!document.querySelector(".board-marks")');
  await tab('review');
  await check(
    'review retains variation after a database visit',
    'review.game.history()[0]==="c5" && review.note.shapes.length===2 && $("drawMode").getAttribute("aria-pressed")==="false"',
  );
  await size(320, 730);
  await js('$("studyEditor").scrollIntoView({block:"center"})');
  await check('study tools fit a small phone', 'document.documentElement.scrollWidth<=innerWidth');
  await shot('study-phone');
  await size(1280, 850);
  await change('liveLimit', '8');
  await change('pvCount', '2');
  await click('engineArrows');
  await click('liveToggle');
  await liveLines(2);
  await until('document.querySelectorAll("#board .board-marks path").length===3');
  await js('$("keepEngine").firstElementChild.click()');
  await check(
    'save an engine variation',
    'review.source.study.lines.some(line=>line.length>2 && line[1]==="c7c5")',
  );
  await click('liveToggle');
  await change('trainSide', 'b');
  await click('saveRepertoire');
  await click('makeDrill');
  await until('!review.checking && Library.list("drills").some(d=>d.imported)');
  await tab('puzzles');
  await js('practice.choose("repertoire")');
  await until('practice.enabled && practice.step===1');
  await moves('c7', 'c5');
  await check(
    'practice a saved line from Black’s side',
    'practice.done && Library.read("training")["My lines"].correct===1',
  );
  await js('practice.choose("studies");practice.play(Rules.move(practice.expected))');
  await check(
    'solved game puzzles are rescheduled',
    'practice.done && Library.list("drills")[0].due>Date.now()',
  );
  await js('$("dueOnly").checked=true;$("dueOnly").onchange()');
  await check('due-only excludes the solved puzzle', '!practice.item');
  await tab('review');
  await change('gradeDepth', '5');
  await click('analyzeGame');
  await until('!review.busy && !!review.report', 40000);
  await tab('games');
  await load('index.html?tab=games&study=1');
  await js(
    '$("localQuery").value="Chen";renderGames();document.querySelector("#saved-games button").click()',
  );
  await until('!!review.report && $("analysis-progress").textContent.includes("Saved analysis")');
  await click('openNotes');
  await js('$("studyLines").querySelector("button").click()');
  await check(
    'saved lines, settings and analysis survive reload',
    '$("pvCount").value==="2" && review.note.text==="Fight for d4" && review.note.shapes.length===2 && review.report.rows.length===4',
  );
  const studied = await captureDownload('exportStudy');
  assert.match(studied, /c5!\? \{Fight for d4 \[%cal /);
  const position = await js('review.game.fen()');
  await click('playHere');
  await change('playLevel', '2');
  await change('playTime', 'custom');
  await change('playSeconds', '72');
  await change('playBonus', '1.5');
  await js('$("playForm").requestSubmit()');
  await check(
    'play a variation with a custom clock',
    'tab==="play" && session.level===2 && session.time==="72+1.5" && session.startFen===' +
      JSON.stringify(position),
  );
  await click('retryPosition');
  await check(
    'retry uses the same position and clock',
    '$("playDialog").dataset.fen===session.startFen && $("playTime").value===session.time',
  );
  await click('cancelPlay');
  await change('humanColor', 'b');
  await until('!engineBusy && session.moves.length===1', 40000);
  await change('humanColor', 'w');
  await check(
    'switching sides after a computer first move keeps the custom setup',
    'session.game.fen()===' + JSON.stringify(position) + ' && !session.moves.length',
  );
  await tab('games');
  const games = Array.from({ length: 42 }, (_, i) => '[Event "Batch ' + i + '"]\n\n1.d4 d5 *');
  await change('pgnInput', [...games, games[1]].join('\n\n'));
  await change('importCollection', 'Queen pawn');
  await click('importPgn');
  await until('!$("importPgn").disabled');
  await check(
    'batch import deduplicates and keeps over forty games',
    '$("importFeedback").textContent.includes("42 imported · 1 duplicates")',
  );
  await change('localCollection', 'Queen pawn');
  await check('collection narrows the library', '$("libraryCount").textContent.startsWith("42 of ")');
  await click('localPlay');
  await until('$("libraryCount").textContent.startsWith("0 of ")');
  await js('$("localFen").value=Rules.parse("1.e4 e5 2.Nf3 Nc6").game.fen()');
  await change('localCollection', '');
  await until('$("libraryCount").textContent.startsWith("1 of ")');
  const backup = await captureDownload('backupLibrary');
  const data = JSON.parse(backup);
  assert.ok(data.games.length > 42 && data.reports.length === 1 && data.settings.repertoire.length === 1);
  await clean();
  await tab('games');
  await js(`(()=>{const input=$("restoreLibrary"),dt=new DataTransfer();
    dt.items.add(new File([${JSON.stringify(backup)}],"backup.json",{type:"application/json"}));
    input.files=dt.files;input.dispatchEvent(new Event("change"))})()`);
  await until('$("confirmDialog").open');
  await click('confirmAction');
  await until('document.body.dataset.ready && tab==="play" && Vault.list().length===' + data.games.length);
  await check(
    'restore the current board, reports and progress',
    'libraryBackup().then(b=>b.reports.length===1 && b.current.time==="72+1.5" && b.settings.repertoire.length===1 && b.settings.training["My lines"].correct===1)',
  );
  await check(
    'a malformed backup is rejected before saving',
    `libraryBackup().then(b=>{
    b.settings.repertoire[0].line=["e2e7"];
    try{prepareRestore(b);return false;}catch{return Library.list('repertoire')[0].line[0]==="e2e4";}
  })`,
  );
  await check(
    'conflicting backup IDs preserve both scores and move their reports',
    `libraryBackup().then(b=>{
    const edited=b.games.find(g=>g.id===b.reports[0][0]);
    edited.study.notes['e2e4 c7c5'].text='Replacement';
    const restored=prepareRestore(b);
    return restored.fresh.length===1 && restored.fresh[0].parentId===edited.id &&
      restored.reports[0][0]===restored.fresh[0].id && Vault.find(edited.id).study.notes['e2e4 c7c5'].text==='Fight for d4';
  })`,
  );
  await check(
    'a conflicting write aborts the whole restore batch',
    `(async()=>{
    const game=Vault.list()[0];
    try{await Vault.restore([{...game,id:"test-add"},game],[]);return false;}
    catch{return !(await Vault.get("games","test-add"));}
  })()`,
  );
  await check(
    'failed settings restore preserves progress and current board',
    `(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='quietKnight.current.v2')throw Error("Storage full");
      return original.call(this,key,value);
    };
    try{Library.restore({training:{},current:{}});return false;}
    catch{return Library.read('training')['My lines'].correct===1 && Library.read('current').time==='72+1.5';}
    finally{Storage.prototype.setItem=original;}
  })()`,
  );
}

async function testNewTools() {
  await size(1280, 850);
  await clean();
  await local();
  await js('$("variantSetup").open=true');
  await change('variant', 'chess960');
  await change('startNumber', '0');
  await change('timeControl', '180+2');
  await click('startVariant');
  await check(
    'select Chess960 number zero',
    'session.time==="180+2" && session.chess960 && session.startFen===Chess960.start(0) && $("variantSummary").textContent.includes("#0")',
  );
  await moves('e2', 'e4');
  await click('liveToggle');
  await liveLines();
  await check(
    'Stockfish searches Chess960 after a move',
    'liveStockfish.position.fen===session.game.fen() && !liveStockfish.engine.failed',
  );
  await click('liveToggle');
  await click('switchSides');
  await check(
    'replay the same layout as Black',
    'session.color==="b" && session.startFen===Chess960.start(0) && !session.moves.length',
  );
  await change('opponentMode', 'computer');
  await until('session.moves.length===1 && !engineBusy');
  await check('Stockfish plays a legal Chess960 opening', 'session.chess960 && session.moves[0].color==="w"');
  await change('opponentMode', 'local');
  await fen('4k3/8/8/8/8/8/8/1R3K1R w HB - 0 1');
  await moves('f1');
  await check(
    'castling targets and landing squares are explicit',
    'document.querySelectorAll(".castle-rook").length===2 && $("castles").textContent.includes("King g1")',
  );
  await moves('h1');
  await check(
    'castling with a rook click',
    'session.game.get("g1").type==="k" && session.game.get("f1").type==="r"',
  );
  await click('undo');
  await js('$("castles").lastChild.click()');
  await check('alternate castling button', 'session.moves[0].san==="O-O-O"');
  await tab('review');
  await click('analyzeGame');
  await until('!!review.report');
  await check(
    'real Stockfish grades a Chess960 castling move',
    'review.report.rows[0].loss!==null && !engine.failed',
  );
  await tab('progress');
  await check('standard accuracy excludes Chess960', '!document.querySelector("#progressBody .trend")');
  await change('progressVariant', 'chess960');
  await check(
    'Chess960 review contributes to its own accuracy',
    'document.querySelector("#progressBody .trend")',
  );
  await tab('play');
  await size(320, 730);
  await click('editPosition');
  await click('clearEditor');
  await change('editVariant', 'standard');
  await click('editAnalyze');
  await check(
    'reject an incomplete position without closing the editor',
    '$("editor").open && $("editFeedback").textContent.includes("kings")',
  );
  for (const [tool, square] of [
    ['K', 'e1'],
    ['k', 'e8'],
    ['R', 'a1'],
  ]) {
    await js(
      `document.querySelector('#palette [data-tool="${tool}"]').click();document.querySelector('#editBoard [data-square="${square}"]').click()`,
    );
  }
  await js('window.editorBefore=$("editBoard").firstChild.dataset.square');
  await click('flipEditor');
  await shot('editor');
  await check(
    'position editor fits a phone and keeps the arrangement when flipped',
    '$("editor").scrollWidth<=$("editor").clientWidth && $("editBoard").firstChild.dataset.square===(editorBefore==="h1"?"a8":"h1") && $("editFen").value==="4k3/8/8/8/8/8/8/R3K3 w - - 0 1"',
  );
  await click('editAnalyze');
  await liveLines();
  await check(
    'analyze a custom board separately from Play',
    'tab==="review" && !review.source.chess960 && session.chess960 && review.game.get("a1").type==="r" && !$("lookupEndgame").hidden',
  );
  await click('liveToggle');
  await js(`window.tableRequests=0;window.origFetch=fetch;window.fetch=async url=>{
    if(!url.startsWith('https://tablebase.lichess.ovh/standard?fen='))return origFetch(url);
    tableRequests++;
    if(tableRequests===1)return new Response('',{status:429});
    const moves=review.game.moves({verbose:true}).map((m,i)=>({uci:Rules.uci(m),category:['loss','draw','win'][i%3]}));
    return Response.json({category:'win',dtz:7,moves});
  };void 0`);
  await click('lookupEndgame');
  await until('$("tablebase").textContent.includes("busy")');
  await click('lookupEndgame');
  await until('$("tablebase").querySelector("button")');
  await check(
    'online tablebase is opt-in, retryable and from the mover’s perspective',
    'tableRequests===2 && $("tablebase").textContent.includes("White to move · Win") && $("tablebase").querySelector("span").textContent==="Win"',
  );
  await js('$("tablebase").querySelector("button").click(); window.fetch=origFetch; void 0');
  await check(
    'tablebase move updates Review and clears the previous lookup',
    'review.game.history().length===1 && $("tablebase").hidden && session.moves.length===1',
  );
  await click('editPosition');
  await click('editSearch');
  await check(
    'search with an edited board',
    'tab==="games" && $("gameFilters").open && $("positionFen").value===review.game.fen()',
  );
  await clean();
  await js(`for(let i=0;i<3;i++){
    const game=new GameSession({mode:"computer",color:"b",pgn:"1. e4 e5 2. Nf3 Nc6 0-1"});
    Library.archive(game);
  }`);
  await tab('games');
  await js('$("preparation").open=true');
  await click('buildBook');
  await until('!$("bookResults").hidden');
  await change('bookPeriod', 'recent');
  await js('$("preparation").scrollIntoView()');
  await shot('preparation');
  await check(
    'personal opening history and phone layout',
    '$("bookSide").value==="b" && $("bookMoves").textContent.includes("3 W") && $("bookMoves").textContent.includes("e4") && document.documentElement.scrollWidth<=innerWidth',
  );
  await js('$("bookMoves").querySelector("button").click()');
  await check(
    'recorded opening response',
    'document.querySelector("#bookMoves .explore-move").textContent==="e5"',
  );
  await click('bookEngine');
  await liveLines();
  await check(
    'study the explorer line with live Stockfish',
    'tab==="review" && review.index===1 && review.game.get("e4").color==="w"',
  );
  await tab('games');
  await click('bookPractice');
  await until('session.moves.length===2 && !engineBusy');
  await check(
    'simulation uses the recorded reply',
    'tab==="play" && session.preparation && session.color==="w" && session.moves[1].san==="e5" && !session.preparation.out',
  );
  await moves('d2', 'd4');
  await until('session.moves.length===4 && !engineBusy');
  await check(
    'simulation uses Stockfish for an unseen line',
    'session.preparation.out && session.moves[3].color==="b"',
  );
}
