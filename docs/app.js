function announce(message) {
  const announcer = document.getElementById('announcer');
  announcer.textContent = '';
  requestAnimationFrame(() => {
    announcer.textContent = message;
  });
}

function playSound(type) {
  if (!document.getElementById('soundEnabled')?.checked) return;
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const tones = {
      move: [330, 0.045],
      capture: [190, 0.075],
      check: [520, 0.09],
      success: [660, 0.14],
      error: [130, 0.12],
    };
    const [frequency, duration] = tones[type] || tones.move;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.055, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch {}
}
function fullBoardSize() {
  const workspace = document.querySelector('.workspace');
  const side = document.querySelector('.side-panel').offsetWidth;
  const gap = parseFloat(getComputedStyle(workspace).columnGap);
  return Math.min(720, workspace.clientWidth - side - gap);
}

function defaultBoardSize() {
  if (window.innerWidth <= 860) return 100;
  const fullSize = fullBoardSize();
  const fittedSize = Math.min(fullSize, Math.max(300, window.innerHeight - 308));
  return Math.max(55, Math.min(100, Math.round((fittedSize / fullSize) * 100)));
}

function updateBoardSize(value, persist = true) {
  const size = Math.max(55, Math.min(100, Number(value) || 100));
  // On phones the slider sizes the board within its column, leaving controls full width.
  const width = innerWidth <= 860 ? size + '%' : Math.round((fullBoardSize() * size) / 100) + 'px';
  document.querySelector('.workspace').style.setProperty('--board-size', width);
  document.getElementById('boardSize').value = size;
  document.getElementById('boardSizeValue').value = `${size}%`;
  if (persist) {
    boardSizeIsManual = true;
    Library.write('size', size);
  }
}

function fitBoardToWindow() {
  boardSizeIsManual = false;
  Library.remove('size');
  updateBoardSize(defaultBoardSize(), false);
  announce(`Board fitted to ${document.getElementById('boardSizeValue').value}.`);
}

async function copyText(value, button, resetLabel) {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(value);
    else {
      const field = document.createElement('textarea');
      field.value = value;
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      try {
        field.select();
        if (!document.execCommand('copy')) throw Error('Copy failed');
      } finally {
        field.remove();
      }
    }
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Unavailable';
  }
  setTimeout(() => {
    button.textContent = resetLabel;
  }, 1400);
}

const $ = (id) => document.getElementById(id);
function element(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
function button(label, fn, cls = 'mini-button') {
  const btn = element('button', cls, label);
  btn.onclick = fn;
  return btn;
}
function warn(text) {
  $('warning').hidden = false;
  $('warning').textContent = text;
}
window.addEventListener('storage-error', () =>
  warn('This browser could not save your progress. Copy your game before leaving.'),
);
function confirmAction(message, run) {
  const dialog = $('confirmDialog');
  $('confirmText').textContent = message;
  dialog.returnValue = '';
  dialog.onclose = () => {
    if (dialog.returnValue === 'ok') run();
  };
  dialog.showModal();
}
const levelNames = ['Casual', 'Improver', 'Club', 'Expert', 'Master'];
const levelDepths = [5, 7, 9, 11, 13];
let audioContext,
  boardSizeIsManual = false;
let tab = 'play',
  session,
  flipped,
  engineBusy = false,
  turnToken = 0;
let preferences = {
  legal: true,
  coordinates: true,
  sound: false,
  theme: 'classic',
  autoFlip: true,
  adaptive: false,
  ...Library.read('preferences', {}),
};
const restored = Library.read('current', {}) || {};
let revision = restored.revision || restored.date,
  detached = false;
try {
  session = new GameSession(restored);
} catch {
  session = new GameSession();
  warn('The previous game could not be restored. Check your saved games.');
}
flipped = Library.read('flip', preferences.autoFlip && session.mode === 'computer' && session.color === 'b');

function engineState(message, state = '') {
  $('engine-status').textContent = message;
  $('engine-light').className = 'engine-light ' + state;
}
const engine = new StockfishController((message, state) => {
  engineState(message, state);
  if (!state && !message.startsWith('Loading'))
    queueMicrotask(() => {
      if (tab === 'play' && session.computerTurn) {
        session.paused = true;
        session.clock.pause();
        renderSidebar();
      }
    });
});
const board = new BoardView($('board'), playInput, canPlay);
const practice = new Practice();
const liveStockfish = new LiveStockfish();
const review = new Review(liveStockfish);
function playInput(input) {
  if (!canPlay()) return;
  if (tab === 'play') submit(input);
  if (tab === 'puzzles') practice.play(input);
  if (tab === 'review') review.play(input);
}
function canPlay() {
  if (tab === 'puzzles') return practice.enabled;
  if (tab === 'review') return review.enabled;
  return tab === 'play' && !session.end && !engineBusy && !session.computerTurn && !session.paused;
}

function setLiveAnalysis(enabled) {
  if (liveStockfish.enabled === enabled || tab === 'puzzles') return;
  liveStockfish.setEnabled(enabled);
  if (tab === 'review') review.setLiveLayout(enabled);
  if (enabled) requestAnimationFrame(fitLiveBoard);
}
function fitLiveBoard() {
  if (!liveStockfish.enabled || (tab !== 'play' && tab !== 'review')) return;
  if (innerWidth > 860 && innerHeight > 520) return;
  // On a short screen the variations may extend below the fold. Never
  // scroll a rank off the top to make space for an extra recommendation.
  const view = window.visualViewport;
  const top = view?.offsetTop || 0;
  const bottom = top + (view?.height || window.innerHeight);
  const boardRect = $('board').getBoundingClientRect();
  const lines = $('liveLines').getBoundingClientRect();
  const needed = Math.max(0, Math.max(boardRect.bottom, lines.bottom) + 4 - bottom);
  const room = boardRect.top - top - 4;
  window.scrollBy(0, Math.floor(Math.min(needed, room)));
}
function refreshLiveAnalysis() {
  if (tab === 'review') return review.render();
  if (!liveStockfish.enabled || document.hidden) return;
  const searching = !$('onlineGames').hidden && $('searchResults').childElementCount;
  if (
    tab === 'games' &&
    searching &&
    $('variantFilter').value === 'chess960' &&
    !$('positionFen').value.trim()
  ) {
    liveStockfish.release();
    $('liveStatus').textContent = 'Choose a Chess960 starting number or paste a position to analyze.';
    return;
  }
  if (tab === 'games' && ($('positionFen').value.trim() || searching)) {
    let game;
    try {
      game = PositionSearch.readBoard(
        $('positionFen').value.trim() || Rules.start,
        $('variantFilter').value === 'chess960',
      );
    } catch (error) {
      liveStockfish.release();
      $('liveStatus').textContent = 'Position filter · ' + error.message;
      return;
    }
    liveStockfish.preview(game, 'Position filter', flipped);
    liveStockfish.update({ game, startFen: game.fen() });
    return;
  }
  if (tab === 'games' || tab === 'progress') liveStockfish.preview(session.game, 'Play board', flipped);
  liveStockfish.update(session);
}
$('liveToggle').onclick = () => {
  setLiveAnalysis(!liveStockfish.enabled);
  refreshLiveAnalysis();
};
$('positionFen').addEventListener('input', () => {
  if (tab === 'games') refreshLiveAnalysis();
});

function showBoard(
  game,
  {
    history = [],
    last = history.at(-1),
    flip = flipped,
    finished = false,
    hint,
    message = '',
    animate = false,
  } = {},
) {
  board.show(game, { flipped: flip, practice: tab === 'puzzles', last, hint, animate });
  Tablebase.refresh(game, finished);
  $('positionTools').hidden = !['play', 'review'].includes(tab);
  const castles =
    canPlay() && !finished && (tab === 'play' || tab === 'review') ? game.castles?.() || [] : [];
  $('castles').hidden = !castles.length;
  $('castles').replaceChildren(
    ...castles.map(({ move }) =>
      button(move.san + ' · King ' + move.kingTo + ' · Rook ' + move.rookTo, () =>
        playInput({ from: move.from, to: move.to }),
      ),
    ),
  );
  $('board-group').classList.toggle('flipped', flip);
  $('board-message').hidden = !message;
  $('board-message').textContent = message;
  if (game === session.game && liveStockfish.enabled) refreshLiveAnalysis();
  else $('evalBar').hidden = true;
  playerSummary(game, history);
  for (const c of ['w', 'b']) {
    const name = Rules.color(c).toLowerCase();
    $(name + '-turn').hidden = game.turn() !== c || finished;
    $(name + '-clock').hidden = tab !== 'play' || !session.clock.enabled;
  }
}
function updateClocks() {
  for (const side of ['w', 'b']) {
    const el = $(Rules.color(side).toLowerCase() + '-clock');
    el.textContent = session.clock.display(side);
    el.classList.toggle('active', !session.end && !session.paused && session.game.turn() === side);
    el.classList.toggle('low', session.clock.remaining[side] <= 30000);
  }
}
function renderGame(animate = false) {
  showBoard(session.game, { history: session.moves, finished: !!session.end, animate });
  renderSidebar();
}
function renderSidebar() {
  const { game, moves, end, mode, paused } = session;
  const cpu = mode === 'computer',
    turn = Rules.color(game.turn());
  const locked = moves.length > 0 && !(cpu && moves.length === 1 && moves[0].color !== session.color);
  $('header-mode').textContent = cpu ? 'Computer game · Local engine' : 'Two-player practice · Offline';
  if (session.preparation)
    $('header-mode').textContent =
      'Preparation · ' +
      session.preparation.name +
      ' · ' +
      (session.preparation.out ? 'Stockfish' : 'Recorded lines');
  $('status').textContent = end
    ? end.reason
    : paused
      ? 'Computer paused'
      : engineBusy
        ? 'Stockfish is thinking'
        : turn + ' to move' + (game.in_check() ? ' · Check' : '');
  $('status-detail').textContent = end
    ? Rules.label(end) + ' · ' + end.result
    : paused
      ? 'Resume the computer or take back a move.'
      : session.computerTurn
        ? 'Waiting for the computer move.'
        : 'Select or drag a piece to move.';
  $('insight').textContent = end
    ? 'Open Review to explore the game and replay mistakes.'
    : game.in_check()
      ? 'Look for a capture, a block or a safe king move.'
      : game.board().flat().filter(Boolean).length <= 10
        ? 'Activate your king and check for passed pawns.'
        : Number(game.fen().split(' ')[5]) < 10
          ? 'Develop your pieces, contest the center and prepare to castle.'
          : 'Check for threats on both sides before choosing your move.';
  $('undo').disabled = !moves.length || engineBusy;
  $('redo').disabled = !session.redo.length || engineBusy;
  $('stopEngine').hidden = !engineBusy;
  $('resumeEngine').hidden = !paused && !(engine.failed && cpu);
  $('resumeEngine').textContent = engine.failed ? 'Retry engine' : 'Resume computer';
  $('gameDecisions').hidden = !moves.length || !!end;
  $('draw').textContent = cpu ? 'End as draw' : 'Agree draw';
  $('postGameEval').hidden = !end || !moves.length;
  $('retryPosition').hidden = session.startFen === Rules.start;
  $('opponentMode').disabled = locked;
  $('timeControl').disabled = locked;
  $('humanColor').disabled = locked || !cpu;
  $('personality').disabled = !cpu;
  $('engineLevel').disabled = !cpu;
  $('level-name').textContent = levelNames[session.level - 1] + ' · ' + session.level;
  $('move-count').textContent = moves.length + ' half-move' + (moves.length === 1 ? '' : 's');
  const ledger = $('moves');
  ledger.replaceChildren();
  if (!moves.length) ledger.append(element('div', 'empty-moves', 'Your game will be recorded here.'));
  let n = Number(session.startFen.split(' ')[5]),
    row;
  moves.forEach((m, i) => {
    if (m.color === 'w' || !row) {
      row = element('div', 'move-row');
      row.append(element('span', 'move-no', n++));
      if (m.color === 'b') row.append(element('span', 'move', '…'));
      ledger.append(row);
    }
    row.append(button(m.san, () => switchTab('review', session, i), 'move'));
  });
  ledger.scrollTop = ledger.scrollHeight;
  updateClocks();
}
function save(changed = true) {
  const latest = Library.read('current', {}) || {};
  if (detached || (latest.revision || latest.date) !== revision) {
    // A passive pagehide from an old tab must never replace newer moves.
    if (!changed) return;
    if (!detached) {
      session.branch();
      detached = true;
      warn(
        'Another tab changed the game. This tab’s moves are saved separately in Games. Reload to open the other game.',
      );
    }
    Library.archive(session);
    return;
  }
  revision = GameSession.newId();
  Library.write('current', { ...session.serialize(), revision });
}
function stopWork() {
  turnToken++;
  engineBusy = false;
  engine.cancel();
  if (engine.ready) engineState(engine.readyMessage, 'ready');
}
function finishTurn() {
  review.reset();
  stopWork();
  save();
  Library.archive(session);
  renderGame();
  announce(session.end.reason + '. ' + Rules.label(session.end));
}
function tick() {
  if (session.clock.since === null) return;
  if (session.tick()) return finishTurn();
  updateClocks();
}
function startClock() {
  if (tab === 'play' && !document.hidden && !session.end && !session.paused && session.moves.length)
    session.clock.start();
}
function pauseClock(changed = false) {
  const running = session.clock.since !== null;
  tick();
  session.clock.pause();
  if (running || changed) save(changed);
}
function submit(input, computer = false) {
  if (tab !== 'play' || (!computer && !canPlay())) return;
  const m = session.play(input, computer);
  if (!m) {
    if (session.end) finishTurn();
    return;
  }
  review.reset();
  playSound(session.game.in_check() ? 'check' : m.captured ? 'capture' : 'move');
  if (session.end) return finishTurn();
  save();
  if (document.hidden) session.clock.pause();
  if (session.computerTurn) maybeComputerMove(true);
  else renderGame(true);
  announce(Rules.color(m.color) + ' played ' + m.san);
}
async function maybeComputerMove(animate = false) {
  if (tab !== 'play' || document.hidden || !session.computerTurn || session.paused || engineBusy) return;
  if (session.preparation) {
    const move = OpeningBook.reply(session.preparation, session.moves);
    if (move) {
      session.preparation.out = false;
      const token = ++turnToken;
      engineBusy = true;
      renderGame(animate);
      $('status').textContent = 'Choosing a recorded reply';
      await new Promise((resolve) => setTimeout(resolve, 380));
      if (token !== turnToken) return;
      engineBusy = false;
      submit(Rules.move(move), true);
      return;
    }
    session.preparation.out = true;
  }
  if (engine.failed) {
    session.paused = true;
    session.clock.pause();
    renderGame();
    return;
  }
  const token = ++turnToken;
  const fen = session.game.fen();
  const { level, personality, clock } = session;
  engineBusy = true;
  renderGame(animate);
  engineState('Stockfish is thinking…', 'busy');
  const solid = personality === 'solid';
  const remaining = clock.remaining[session.game.turn()];
  const budget = clock.enabled
    ? Math.round(Math.max(10, Math.min(5000, remaining * 0.6, remaining / 25 + clock.increment * 0.5)))
    : undefined;
  try {
    const result = await engine.analyze(
      fen,
      levelDepths[level - 1] + Number(solid),
      personality === 'creative' ? 3 : 1,
      [0, 4, 8, 13, 18][level - 1] + (solid ? 2 : 0),
      { startFen: session.startFen, moves: session.moves.map(Rules.uci), moveTime: budget },
    );
    if (token !== turnToken || fen !== session.game.fen() || tab !== 'play') return;
    engineBusy = false;
    engineState(engine.readyMessage, 'ready');
    const choice = Analysis.computerMove(result, level, personality);
    if (!choice || choice === '(none)') throw Error('No computer move.');
    submit(Rules.move(choice), true);
    if (session.computerTurn) throw Error('Move unavailable.');
  } catch (error) {
    if (token !== turnToken) return;
    engineBusy = false;
    session.paused = true;
    pauseClock(true);
    engineState(error.message);
    renderGame();
  }
}
function syncSettings(keepNextVariant = false) {
  if (!keepNextVariant) {
    $('variant').value = session.chess960 ? 'chess960' : 'standard';
    $('variantSummary').textContent = session.chess960
      ? 'Chess960 · ' +
        (Chess960.number(session.startFen) === undefined
          ? 'Custom position'
          : '#' + Chess960.number(session.startFen))
      : 'Standard chess · Choose Chess960';
    $('startNumber').value = session.fixedStart ?? '';
    previewVariant();
  }
  $('opponentMode').value = session.mode;
  $('humanColor').value = session.color;
  const control = $('timeControl');
  if (![...control.options].some((option) => option.value === session.time)) {
    const option = $('lastCustomTime') || new Option();
    option.id = 'lastCustomTime';
    option.value = session.time;
    option.textContent =
      GameClock.format(session.clock.base / 1000) + ' + ' + session.clock.increment / 1000 + 's';
    control.add(option, control.querySelector('[value="custom"]'));
  }
  control.value = session.time;
  $('personality').value = session.personality;
  $('engineLevel').value = session.level;
}
function replaceGame(next, keepNextVariant = false) {
  if (tab === 'play') pauseClock();
  if (next.id === session.id && next.pgn !== session.pgn) session.branch();
  if (next.id !== session.id) Library.archive(session);
  review.reset();
  session = next;
  if (preferences.autoFlip && session.mode === 'computer') {
    flipped = session.color === 'b';
    Library.write('flip', flipped);
  }
  syncSettings(keepNextVariant);
  save();
  if (session.end) Library.archive(session);
  switchTab('play');
}
function newGame() {
  const options = { ...session.options, chess960: $('variant').value === 'chess960', fixedStart: undefined };
  if (options.chess960) {
    if (!$('startNumber').validity.valid) {
      $('variantSetup').open = true;
      $('startNumber').reportValidity();
      return;
    }
    options.fixedStart = $('startNumber').value === '' ? undefined : $('startNumber').valueAsNumber;
    options.startFen = Chess960.start(options.fixedStart ?? Math.floor(Math.random() * 960));
  }
  if (preferences.adaptive && options.mode === 'computer')
    options.level = Rules.adapt(options.level, Library.list('games'), options.chess960);
  replaceGame(new GameSession(options));
}
function loadFenPosition() {
  try {
    const chess960 = $('variant').value === 'chess960';
    const game = Rules.position($('fenInput').value, chess960);
    replaceGame(new GameSession({ ...session.options, chess960, startFen: game.fen() }));
    $('fenFeedback').textContent = 'Position loaded.';
  } catch (err) {
    $('fenFeedback').textContent = err.message;
  }
}
function switchTab(name, source, index) {
  if (!$(name + '-panel')) return;
  if (name !== tab) window.scrollTo(0, 0);
  if (tab === 'play' && name !== 'play') pauseClock();
  if (tab === 'puzzles') practice.cancel();
  if (tab !== name || tab === 'review') setLiveAnalysis(false);
  if (tab === 'review') {
    if (review.draft && review.source) saveNote();
    review.cancel();
    if ($('drawMode').getAttribute('aria-pressed') === 'true') $('drawMode').click();
  }
  stopWork();
  tab = name;
  drawBoardMarks();
  document.body.dataset.tab = name;
  $('liveStockfish').hidden = name === 'puzzles';
  $('gameBrowser').hidden = name !== 'games';
  document.querySelectorAll('[data-tab].tab-button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === name);
    btn.setAttribute('aria-pressed', String(btn.dataset.tab === name));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => (panel.hidden = panel.id !== name + '-panel'));
  for (const id of ['undo', 'redo', 'newGame', 'copyPgn']) $(id).hidden = name !== 'play';
  for (const id of ['reviewPrev', 'reviewNext', 'variationBack', 'resetLine'])
    $(id).hidden = name !== 'review';
  $('returnPlay').hidden = name === 'play';
  if (name === 'play') {
    renderGame();
    startClock();
    maybeComputerMove();
  } else {
    $('header-mode').textContent = session.end ? 'Game complete' : 'Game paused';
    if (name === 'review') {
      if (!source && review.source) {
        review.render();
        review.scrollToMove();
      } else review.open(source || session, index);
    } else if (name === 'puzzles') practice.load(practice.index, true);
    else {
      showBoard(session.game, {
        history: session.moves,
        finished: !!session.end,
        message: session.end ? 'Game complete' : 'Return to Play to continue.',
      });
      if (name === 'games') renderGames();
      if (name === 'progress') renderProgress();
    }
  }
}

function bindPreferences() {
  function apply() {
    document.body.classList.toggle('hide-legal', !preferences.legal);
    document.body.classList.toggle('hide-coordinates', !preferences.coordinates);
    document.body.dataset.theme = preferences.theme;
  }
  for (const [id, key] of Object.entries({
    showLegalMoves: 'legal',
    showCoordinates: 'coordinates',
    soundEnabled: 'sound',
    autoFlip: 'autoFlip',
    adaptive: 'adaptive',
    boardTheme: 'theme',
  })) {
    const prop = key === 'theme' ? 'value' : 'checked';
    $(id)[prop] = preferences[key];
    $(id).onchange = () => {
      preferences[key] = $(id)[prop];
      Library.write('preferences', preferences);
      apply();
      if (key === 'autoFlip' && preferences.autoFlip && session.mode === 'computer') {
        flipped = session.color === 'b';
        Library.write('flip', flipped);
        renderGame();
      }
    };
  }
  apply();
}
function takeback(redo) {
  if (engineBusy || tab !== 'play') return;
  tick();
  if (redo) session.redoMove();
  else {
    if (session.moves.length && (session.imported || session.end || Vault.find(session.id))) {
      Library.archive(session);
      session.branch();
    }
    session.undo();
  }
  review.reset();
  startClock();
  save();
  renderGame();
  maybeComputerMove();
}
function finishByChoice(resign) {
  const loser = session.mode === 'computer' ? session.color : session.game.turn();
  const message = resign ? 'Resign as ' + Rules.color(loser) + '?' : 'Record this game as a draw?';
  confirmAction(message, () => {
    tick();
    if (session.end) return;
    session.finish(resign ? Rules.win(Rules.other(loser)) : Rules.draw, resign ? 'Resignation' : 'Draw');
    finishTurn();
  });
}

document.querySelectorAll('.tab-button').forEach(
  (btn) =>
    (btn.onclick = () => {
      if (tab !== btn.dataset.tab) switchTab(btn.dataset.tab);
    }),
);
$('returnPlay').onclick = () => switchTab('play');
$('undo').onclick = () => takeback(false);
$('redo').onclick = () => takeback(true);
$('newGame').onclick = newGame;
$('resign').onclick = () => finishByChoice(true);
$('draw').onclick = () => finishByChoice(false);
$('flip').onclick = () => {
  if (tab === 'puzzles') {
    practice.flip = !practice.flip;
    practice.render();
  } else if (tab === 'review') {
    review.flip = !review.flip;
    review.render();
  } else {
    flipped = !flipped;
    Library.write('flip', flipped);
    if (tab === 'play') renderGame();
    else showBoard(session.game, { history: session.moves, finished: !!session.end });
  }
  announce('Board shown from ' + (board.flipped ? 'Black' : 'White') + '’s side.');
};
$('stopEngine').onclick = () => {
  stopWork();
  session.paused = true;
  pauseClock(true);
  renderGame();
};
$('resumeEngine').onclick = () => {
  if (engine.failed) engine.restart();
  session.paused = false;
  startClock();
  renderGame();
  maybeComputerMove();
};
$('loadFen').onclick = loadFenPosition;
$('copyPgn').onclick = () => copyText(session.pgn, $('copyPgn'), 'Copy PGN');
$('copyFen').onclick = () => copyText(session.game.fen(), $('copyFen'), 'Copy FEN');
$('postGameEval').onclick = () => {
  switchTab('review', session);
  review.analyze();
};
$('engineLevel').oninput = () => {
  session.level = Number($('engineLevel').value);
  renderSidebar();
  save();
};
$('personality').onchange = () => {
  session.personality = $('personality').value;
  save();
};
function setTimeControl(time) {
  if (time !== session.time)
    replaceGame(new GameSession({ ...session.options, time, startFen: session.startFen }), true);
}
$('timeControl').onchange = () => {
  const time = $('timeControl').value;
  if (time !== 'custom') return setTimeControl(time);
  $('timeControl').value = session.time;
  const seconds = session.clock.enabled ? session.clock.base / 1000 : 300;
  $('clockMinutes').value = Math.floor(seconds / 60);
  $('clockSeconds').value = (session.clock.base % 60000) / 1000;
  $('clockIncrement').value = session.clock.increment / 1000;
  $('clockFeedback').textContent = '';
  $('clockDialog').showModal();
  $('clockMinutes').select();
};
$('cancelClock').onclick = () => $('clockDialog').close();
$('clockForm').oninput = () => {
  $('clockFeedback').textContent = '';
};
$('clockForm').onsubmit = (event) => {
  event.preventDefault();
  const base = $('clockMinutes').valueAsNumber * 60 + $('clockSeconds').valueAsNumber;
  const increment = $('clockIncrement').valueAsNumber;
  const time = GameClock.control(base, increment);
  if (time === 'none') {
    $('clockFeedback').textContent =
      base || increment ? 'That time is too large.' : 'Enter a starting time or an increment above zero.';
    return;
  }
  $('clockDialog').close();
  setTimeControl(time);
};
for (const [id, key] of [
  ['humanColor', 'color'],
  ['opponentMode', 'mode'],
]) {
  $(id).onchange = () =>
    replaceGame(
      new GameSession({
        ...session.options,
        [key]: $(id).value,
        startFen: session.startFen,
      }),
      true,
    );
}
$('boardSize').oninput = () => updateBoardSize($('boardSize').value);
$('fitBoard').onclick = fitBoardToWindow;
let layoutWidth = innerWidth;
window.addEventListener('resize', () => {
  updateBoardSize(boardSizeIsManual ? $('boardSize').value : defaultBoardSize(), false);
  // Refocus on rotation, without fighting a scroll that hides the browser toolbar.
  if (innerWidth !== layoutWidth && liveStockfish.enabled && $('board').getBoundingClientRect().bottom > 0)
    requestAnimationFrame(fitLiveBoard);
  layoutWidth = innerWidth;
});
document.addEventListener('keydown', (event) => {
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)
  )
    return;
  const key = event.key.toLowerCase();
  if ($('promotionDialog').open) {
    if (/^[qrbn]$/.test(key)) document.querySelector('[data-piece="' + key + '"]').click();
    return;
  }
  if (document.querySelector('dialog[open]')) return;
  if (key === 'escape') board.clear();
  if (key === 'f') $('flip').click();
  if (tab === 'play' && key === 'u') $('undo').click();
  if (tab === 'play' && key === 'r') $('redo').click();
});
setInterval(tick, 200);
document.addEventListener('visibilitychange', () => {
  if (liveStockfish.enabled) {
    if (document.hidden) liveStockfish.release();
    else refreshLiveAnalysis();
  }
  if (tab !== 'play') return;
  if (document.hidden) {
    pauseClock();
    if (engineBusy) stopWork();
  } else {
    startClock();
    maybeComputerMove();
  }
});
window.addEventListener('pagehide', () => {
  if (tab === 'play') pauseClock();
  if (tab === 'review' && review.draft) saveNote();
});
window.addEventListener('pageshow', startClock);
async function startApp() {
  await Vault.init();
  initStudy();
  initPositionTools();
  $('progressVariant').onchange = renderProgress;
  bindPreferences();
  syncSettings();
  bindLibrary();
  bindGameSearch();
  const size = Library.read('size', null);
  boardSizeIsManual = size !== null;
  updateBoardSize(size ?? defaultBoardSize(), false);
  const requested = new URLSearchParams(location.search).get('tab');
  switchTab(['puzzles', 'review', 'games', 'progress'].includes(requested) ? requested : 'play');
  document.body.dataset.ready = 'true';
}
// The load event can fire while IndexedDB is still opening. Consumers that
// need an interactive board must wait for that work and the first render.
const appReady = startApp();
