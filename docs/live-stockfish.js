function showEvaluation(score) {
  for (const bar of document.querySelectorAll('.eval-bar')) {
    bar.hidden = !score;
    if (!score) continue;
    bar.setAttribute('aria-label', 'Evaluation ' + Analysis.format(score) + ' for White');
    bar.firstElementChild.style.height = Analysis.percent(score) + '%';
  }
}

// The live search has its own worker, independent of the opponent and game grading.
class LiveStockfish {
  enabled = false;

  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    $('liveToggle').setAttribute('aria-checked', String(enabled));
    $('livePanel').hidden = !enabled;
    if (!enabled) this.release();
  }
  release() {
    this.position = null;
    this.engine?.dispose();
    this.engine = null;
    showEvaluation(null);
    $('livePreview').hidden = true;
    $('liveBoard').replaceChildren();
    $('liveDepth').textContent = '';
    $('liveLines').replaceChildren();
    $('liveLines').style.removeProperty('--line-count');
    $('liveStatus').textContent = '';
    drawBoardMarks();
    engineLineButtons();
  }
  preview(game, label, flipped) {
    $('livePreview').hidden = false;
    $('livePreview').classList.toggle('flipped', flipped);
    $('liveBoard').replaceChildren(positionPreview(game, flipped));
    $('liveSource').textContent = label + ' · ' + Rules.color(game.turn()) + ' to move';
  }
  update({ game, startFen, moves = [], boardEnd, fallback }) {
    if (!this.enabled || document.hidden) return showEvaluation(fallback);
    const fen = game.fen();
    if (this.position?.game === game && this.position.fen === fen) {
      showEvaluation(this.position.score);
      drawBoardMarks();
      if ($('liveLines').childElementCount) this.setPlayable();
      return;
    }

    // A resignation or timeout ends play, but the position may still have legal moves.
    const end = boardEnd === undefined ? Rules.outcome(game) : boardEnd;
    const position = { game, fen, turn: game.turn(), end };
    this.position = position;
    drawBoardMarks();
    engineLineButtons();
    this.engine?.stopLive();
    $('liveLines').replaceChildren();
    $('liveDepth').textContent = '';
    if (end) {
      $('liveLines').style.removeProperty('--line-count');
      position.score = Analysis.evaluation(position);
      showEvaluation(position.score);
      $('liveDepth').textContent = Analysis.format(position.score);
      $('liveStatus').textContent = end.reason + ' · ' + Rules.label(end);
      return;
    }
    showEvaluation(null);
    $('liveStatus').textContent = 'Evaluating ' + Rules.color(position.turn) + ' to move…';
    this.engine ??= new StockfishController();
    const count = Math.min(Number($('pvCount').value) || 3, game.moves().length);
    const depth = Number($('liveLimit').value),
      moveTime = Math.round(Number($('liveSeconds').value) * 1000);
    $('liveLines').style.setProperty('--line-count', count);
    this.engine
      .analyze(fen, depth || 100, count, 20, {
        startFen,
        moves: moves.map(Rules.uci),
        infinite: !depth && !moveTime,
        moveTime,
        onUpdate: (lines, depth) => {
          if (position !== this.position) return;
          // Forced lines can reach hundreds of depths in a single frame.
          position.lines = lines;
          position.depth = depth;
          if (position.frame) return;
          position.frame = requestAnimationFrame(() => {
            position.frame = null;
            if (position === this.position) this.showLines(position);
          });
        },
      })
      .then((result) => {
        if (position !== this.position || position.lines) return;
        const lines = result.lines.filter((line) => line.pv?.length);
        if (!lines.length) throw Error('No lines at this limit');
        this.showLines(Object.assign(position, { lines, depth: lines[0].depth }));
      })
      .catch((error) => {
        if (position !== this.position) return;
        this.release();
        showEvaluation(fallback);
        $('liveStatus').textContent = error.message + '. Switch Live Stockfish off and on to retry.';
      });
  }
  setPlayable() {
    const playable = canPlay();
    for (const row of $('liveLines').children) row.disabled = !playable;
    let hint = 'Positive favors White. Negative favors Black.';
    if (playable)
      hint +=
        tab === 'play' ? ' Select a line to play its first move.' : ' Select a line to try its first move.';
    if ($('liveStatus').textContent !== hint) $('liveStatus').textContent = hint;
  }
  showLines(position) {
    const { lines, depth } = position;
    position.score = Analysis.evaluation(position, lines[0]);
    showEvaluation(position.score);
    $('liveDepth').textContent = 'Depth ' + depth;
    const container = $('liveLines');
    lines.forEach((line, i) => {
      const score = Analysis.evaluation(position, line);
      const [first, ...rest] = Analysis.variation(position.fen, line.pv, true).split(' ');
      let row = container.children[i];
      if (!row) {
        row = element('button', 'live-line');
        row.type = 'button';
        // Rankings can change between pressing a line and releasing it.
        let pressedMove;
        row.onpointerdown = () => (pressedMove = row.dataset.move);
        row.onclick = (event) => {
          if (this.position !== position || position.game.fen() !== position.fen) return;
          const move = event.detail && pressedMove ? pressedMove : row.dataset.move;
          pressedMove = null;
          playInput(Rules.move(move));
        };
        container.append(row);
      }
      row.dataset.move = line.pv[0];
      const value = element('span', 'live-score', Analysis.format(score));
      value.classList.toggle('black-ahead', Analysis.percent(score) < 50);
      const moves = element('span', 'live-variation');
      moves.append(element('strong', '', first), ' ' + rest.join(' '));
      row.replaceChildren(value, moves);
    });
    this.setPlayable();
    drawBoardMarks();
    engineLineButtons();
  }
}
