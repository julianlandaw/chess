// All drawings are stored in board coordinates, independent of orientation.
function drawBoardMarks() {
  const host =
    tab === 'games' || (tab === 'progress' && innerWidth <= 860)
      ? $('liveBoard').firstElementChild
      : $('board');
  document.querySelectorAll('.board-marks').forEach((n) => n.remove());
  if (!host || tab === 'puzzles') return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'board-marks');
  svg.setAttribute('viewBox', '0 0 800 800');
  svg.setAttribute('aria-hidden', 'true');
  function point(sq) {
    const x = sq.charCodeAt(0) - 97,
      y = 8 - Number(sq[1]);
    return (tab === 'review' ? review.flip : flipped)
      ? [750 - 100 * x, 750 - 100 * y]
      : [50 + 100 * x, 50 + 100 * y];
  }
  function mark(shape, color, opacity) {
    if (!/^[a-h][1-8]([a-h][1-8])?$/.test(shape)) return;
    const [x, y] = point(shape);
    const square = shape.length === 2;
    const node = document.createElementNS(svg.namespaceURI, square ? 'rect' : 'path');
    node.setAttribute('fill', color);
    node.setAttribute('opacity', opacity);
    if (square) {
      node.setAttribute('x', x - 50);
      node.setAttribute('y', y - 50);
      node.setAttribute('width', 100);
      node.setAttribute('height', 100);
    } else {
      const [a, b] = point(shape.slice(2)),
        len = Math.hypot(a - x, b - y);
      node.setAttribute(
        'transform',
        'translate(' + x + ' ' + y + ') rotate(' + (Math.atan2(b - y, a - x) * 180) / Math.PI + ')',
      );
      node.setAttribute('d', 'M0 -8H' + (len - 38) + 'v-15L' + len + ' 0l-38 23v-15H0Z');
    }
    svg.append(node);
  }
  if (tab === 'review')
    for (const code of review.note?.shapes || []) {
      mark(
        code.slice(1),
        { R: '#e32e3f', G: '#18ae4a', Y: '#ffcb00', B: '#318ff4' }[code[0]],
        code.length === 3 ? 0.48 : 0.85,
      );
    }
  if ($('engineArrows').checked && liveStockfish.enabled)
    liveStockfish.position?.lines?.forEach((line, i) =>
      mark(line.pv[0].slice(0, 4), i ? '#258ee4' : '#12ad48', i ? 0.48 : 0.9),
    );
  if (svg.childElementCount) host.append(svg);
}

function initStudy() {
  const options = Library.read('analysis', {});
  const ids = ['liveLimit', 'pvCount', 'liveSeconds', 'engineArrows', 'gradeDepth', 'gradeSeconds'];
  for (const id of ids) {
    const field = $(id),
      key = field.type === 'checkbox' ? 'checked' : 'value';
    if (options[id] !== undefined) field[key] = options[id];
    field.onchange = () => {
      if (!field.checkValidity() || field.value === '') {
        field.value = options[id] ?? field.defaultValue;
        return;
      }
      options[id] = field[key];
      Library.write('analysis', options);
      if (id === 'engineArrows') return drawBoardMarks();
      if (liveStockfish.enabled && !id.startsWith('grade')) {
        liveStockfish.release();
        refreshLiveAnalysis();
      }
    };
  }
  window.addEventListener('resize', drawBoardMarks);
  for (const mark of Notation.marks) $('moveMark').add(new Option(mark || 'No symbol', mark));
  $('openNotes').onclick = () => {
    $('studyEditor').hidden = !$('studyEditor').hidden;
    if ($('studyEditor').hidden) draw(false);
    renderStudy();
  };
  let from;
  function draw(on) {
    from = null;
    $('drawMode').setAttribute('aria-pressed', String(on));
    $('drawMode').textContent = on ? 'Done drawing' : 'Draw';
    board.clear();
  }
  $('drawMode').onclick = () => draw($('drawMode').getAttribute('aria-pressed') !== 'true');
  function toggleShape(start, end) {
    if (!start || !end) return;
    const code = $('drawColor').value + start + (start === end ? '' : end);
    const shapes = (review.note.shapes ??= []);
    if (shapes.includes(code)) shapes.splice(shapes.indexOf(code), 1);
    else shapes.push(code);
    saveNote();
    drawBoardMarks();
  }
  $('board').addEventListener('contextmenu', (e) => {
    if (tab === 'review') e.preventDefault();
  });
  let right;
  $('board').addEventListener(
    'pointerdown',
    (e) => {
      if (tab !== 'review') return;
      const sq = e.target.closest('.square')?.dataset.square;
      if (e.button === 2) {
        right = sq;
        e.preventDefault();
      }
      if ($('drawMode').getAttribute('aria-pressed') === 'true') e.stopPropagation();
    },
    true,
  );
  $('board').addEventListener('pointerup', (e) => {
    if (tab === 'review' && right && e.button === 2) {
      toggleShape(right, document.elementFromPoint(e.clientX, e.clientY)?.closest('.square')?.dataset.square);
      right = null;
    }
  });
  $('board').addEventListener(
    'click',
    (e) => {
      if (tab !== 'review' || $('drawMode').getAttribute('aria-pressed') !== 'true') return;
      e.stopPropagation();
      const sq = e.target.closest('.square')?.dataset.square;
      if (!from) {
        from = sq;
        $('noteStatus').textContent = 'From ' + from + ' · Choose the destination.';
      } else {
        toggleShape(from, sq);
        from = null;
      }
    },
    true,
  );
  $('eraseShapes').onclick = () => {
    review.note.shapes = [];
    saveNote();
    drawBoardMarks();
  };
  $('saveStudy').onclick = () => {
    saveNote();
    renderStudy();
  };
  // Blur occurs before the click on a saved line. Keep that button in place.
  $('noteText').oninput = () => {
    review.draft = true;
  };
  $('noteText').onchange = $('moveMark').onchange = () => saveNote();
  $('exportStudy').onclick = () => {
    saveNote();
    downloadGame(Notation.exportGame(review.source), review.source.id);
  };
  $('saveRepertoire').onclick = () => saveTrainingLine();
  $('makeDrill').onclick = () => makePuzzle();
  $('playHere').onclick = () => playFrom(review.game.fen());
  $('retryPosition').onclick = () => playFrom(session.startFen);
  $('cancelPlay').onclick = () => $('playDialog').close();
  $('playTime').onchange = () => {
    const custom = $('playTime').value === 'custom';
    $('playCustom').hidden = !custom;
    for (const el of $('playCustom').querySelectorAll('input')) el.disabled = !custom;
  };
  levelNames.forEach((name, i) => $('playLevel').add(new Option(name, i + 1)));
  $('playForm').onsubmit = (e) => {
    e.preventDefault();
    let time = $('playTime').value;
    if (time === 'custom') {
      time = GameClock.control($('playSeconds').valueAsNumber, $('playBonus').valueAsNumber);
      if (time === 'none') {
        $('playError').textContent = 'Enter positive time or increment.';
        return;
      }
    }
    const next = new GameSession({
      mode: 'computer',
      chess960: tab === 'review' ? review.source.chess960 : session.chess960,
      startFen: $('playDialog').dataset.fen,
      color: $('playSide').value,
      level: Number($('playLevel').value),
      personality: session.personality,
      time,
    });
    $('playDialog').close();
    replaceGame(next);
  };
}
function playFrom(fen) {
  const game = Rules.position(fen);
  $('playDialog').dataset.fen = fen;
  $('playPreview').replaceChildren(
    positionPreview(game),
    element('p', '', Rules.color(game.turn()) + ' to move'),
  );
  $('playSide').value = tab === 'review' ? game.turn() : session.color;
  $('playLevel').value = session.level;
  $('playTime').replaceChildren(...[...$('timeControl').options].map((o) => new Option(o.text, o.value)));
  $('playTime').value = session.time;
  $('playTime').onchange();
  $('playError').textContent = '';
  $('playDialog').showModal();
}
function saveNote(extra = []) {
  const source = review.source;
  review.draft = false;
  const name = review.path.join(' ');
  const note = review.note;
  note.text = $('noteText').value.trim();
  note.mark = $('moveMark').value;
  if (note.text || note.mark || note.shapes?.length) source.study.notes[name] = note;
  else delete source.study.notes[name];
  $('positionNote').textContent = [note.mark, note.text].filter(Boolean).join(' ');
  const san = source.moves[review.path.length - 1]?.san;
  if (san && review.path.every((u, i) => u === Rules.uci(source.moves[i])))
    review.moveButtons[review.path.length - 1].querySelector('strong').textContent = san + note.mark;
  const path = review.path.concat(extra);
  Notation.addLine(source.study, path, source.moves.map(Rules.uci));
  Library.archive(source, true);
  if (source === session) save();
  $('noteStatus').textContent = 'Saved in Games.';
}
function renderStudy() {
  const s = review.source;
  if (review.draft) saveNote();
  s.study ??= Notation.empty();
  review.path = s.moves
    .slice(0, review.index)
    .concat(review.game.history({ verbose: true }))
    .map(Rules.uci);
  const key = review.path.join(' ');
  const note = (review.note = s.study.notes[key] || {});
  $('noteText').value = note.text || '';
  $('moveMark').value = note.mark || '';
  $('moveMark').disabled = !key;
  $('noteTitle').textContent = key
    ? 'After ' + (review.game.history().at(-1) || s.moves[review.index - 1].san)
    : 'Starting position';
  $('positionNote').textContent = [note.mark, note.text].filter(Boolean).join(' ');
  $('openNotes').textContent = $('studyEditor').hidden
    ? 'Annotate' + (s.study.lines.length ? ' · ' + s.study.lines.length + ' lines' : '')
    : 'Close notes';
  $('playHere').disabled = !!review.boardEnd;
  $('saveRepertoire').disabled = !key;
  $('makeDrill').disabled = !!review.boardEnd || review.busy || review.checking;
  $('studyLines').replaceChildren();
  if (!$('studyEditor').hidden)
    for (const path of s.study.lines) {
      const game = Rules.board(s.startFen),
        row = element('div', 'line-trail');
      let main = 0;
      while (main < path.length && main < s.moves.length && path[main] === Rules.uci(s.moves[main])) main++;
      for (let i = 0; i < path.length; i++) {
        const prefix = Rules.number(game.fen(), game.turn());
        const move = game.move(Rules.move(path[i]));
        if (!move) break;
        if (i < main) continue;
        const prefixKey = path.slice(0, i + 1).join(' ');
        const b = button(prefix + move.san + (s.study.notes[prefixKey]?.mark || ''), () => {
          review.select(main);
          for (const u of path.slice(main, i + 1)) {
            review.game.move(Rules.move(u));
            review.keys.push(Rules.positionKey(review.game));
          }
          review.render();
        });
        if (prefixKey === key) b.setAttribute('aria-current', 'step');
        row.append(b);
      }
      row.append(
        button(
          'Remove line',
          () =>
            confirmAction(
              'Remove this variation and its notes? Shared moves and the recorded game will stay.',
              () => {
                Notation.removeLine(s.study, path, s.moves.map(Rules.uci));
                Library.archive(s, true);
                if (s === session) save();
                review.select(main);
                $('noteStatus').textContent = 'Variation removed.';
              },
            ),
          'mini-button danger',
        ),
      );
      $('studyLines').append(row);
    }
  engineLineButtons();
  drawBoardMarks();
}
function engineLineButtons() {
  const box = $('keepEngine');
  const lines = liveStockfish.position?.lines || [];
  if (tab !== 'review' || $('studyEditor').hidden || !lines.length) {
    box.replaceChildren();
    return;
  }
  if (box.childElementCount === lines.length) return;
  box.replaceChildren(
    ...lines.map((_, i) =>
      button('Save PV ' + (i + 1), () => {
        const pv = liveStockfish.position?.lines?.[i]?.pv;
        if (pv) {
          saveNote(pv.slice(0, 6));
          renderStudy();
        }
      }),
    ),
  );
}

function showCriticalMoves(r) {
  const panel = $('criticalMoves');
  panel.replaceChildren();
  if (!r.report || r.retry) return;
  const moments = r.report.rows
    .map((row, i) => ({ ...row, i }))
    .filter((row) => row.loss >= 80)
    .sort((a, b) => b.loss - a.loss)
    .slice(0, 5);
  if (moments.length) panel.append(element('small', '', 'Critical moments'));
  for (const m of moments) {
    const reason = /^(Missed|Allowed) /.test(m.theme) ? m.theme : m.grade;
    const label = Rules.number(m.fen, m.move.color) + m.move.san + ' · ' + reason;
    panel.append(button(label, () => r.select(m.i)));
    const svg = $('evalGraph').querySelector('svg');
    if (svg) {
      const dot = document.createElementNS(svg.namespaceURI, 'circle');
      dot.setAttribute('cx', (300 * m.i) / r.report.rows.length);
      dot.setAttribute('cy', 100 - Analysis.percent(r.report.scores[m.i]));
      dot.setAttribute('r', 3.5);
      dot.setAttribute('fill', '#ce582f');
      dot.setAttribute('stroke', '#fff3d2');
      const title = document.createElementNS(svg.namespaceURI, 'title');
      title.textContent = label;
      dot.append(title);
      dot.onclick = (e) => {
        e.stopPropagation();
        r.select(m.i);
      };
      svg.append(dot);
    }
  }
  const graph = $('evalGraph');
  graph.tabIndex = 0;
  graph.setAttribute('aria-label', 'Evaluation graph. Arrow keys change position.');
  graph.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    r.select(r.index + (e.key === 'ArrowRight' ? 1 : -1));
  };
}

function saveTrainingLine() {
  const line = review.path.slice(),
    side = $('trainSide').value,
    fen = review.source.startFen;
  const game = Rules.board(fen),
    san = [];
  for (const uci of line) san.push(game.move(Rules.move(uci)).san);
  // A lesson must end on the trainee's move.
  if (game.turn() === side) {
    line.pop();
    san.pop();
  }
  if (!line.length) {
    $('noteStatus').textContent = 'Include at least one move for the chosen side.';
    return;
  }
  const id = (review.source.chess960 ? '960-' : '') + fen + ' ' + line.join(' ');
  const list = Library.list('repertoire').filter((item) => item.id !== id);
  const title = Rules.color(side) + ' · ' + san.slice(-6).join(' ');
  list.unshift({
    id,
    title,
    fen,
    side,
    line,
    chess960: review.source.chess960,
    theme: 'My lines',
    objective: 'opening',
    answer: san.join(' '),
    hints: ['Recall the continuation from your study.'],
    prompt: 'Play your saved ' + Rules.color(side) + ' line.',
  });
  Library.write('repertoire', list);
  $('noteStatus').textContent = 'Saved in Practice → My lines.';
}
async function makePuzzle() {
  if (!review.enabled) return;
  const fen = review.game.fen(),
    source = review.source,
    token = review.generation;
  review.checking = true;
  review.render();
  $('noteStatus').textContent = 'Checking the best move…';
  try {
    const result = await engine.analyze(fen, 14, 3, 20, { moveTime: 2500 });
    if (review.generation !== token) return;
    const best = result.lines[0];
    if (!best) throw Error('No move available.');
    const id = (source.chess960 ? '960-' : '') + 'study-' + Rules.positionKey(review.game);
    const theme = best.kind === 'mate' && best.value > 0 ? 'Find mate' : 'Find the strongest move';
    const drills = Library.list('drills').filter((d) => d.id !== id);
    drills.unshift({
      id,
      fen,
      title: theme,
      theme: 'Game study',
      imported: true,
      manual: true,
      chess960: source.chess960,
      sourceId: source.id,
      objective: 'retry',
      prompt: Rules.color(review.game.turn()) + ' to move. ' + theme + '.',
      line: [best.pv[0]],
      answer: Analysis.variation(fen, best.pv, true),
      due: 0,
      repetitions: 0,
    });
    Library.write('drills', drills);
    $('noteStatus').textContent = 'Saved in Practice → Game puzzles.';
  } catch (err) {
    if (token === review.generation) $('noteStatus').textContent = err.message;
  } finally {
    if (token === review.generation) {
      review.checking = false;
      review.render();
    }
  }
}
