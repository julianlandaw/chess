function metric(value, label) {
  const stat = element('div', 'summary-stat');
  stat.append(element('strong', '', value), element('span', '', label));
  return stat;
}
function accuracyLabel(value) {
  return value === null ? '—' : value + '%';
}

function showEvaluation(score) {
  const bar = $('evalBar');
  bar.hidden = !score;
  if (!score) return;
  bar.setAttribute('aria-label', 'Evaluation ' + Analysis.format(score) + ' for White');
  bar.firstElementChild.style.height = Analysis.percent(score) + '%';
}

// The position search has its own worker so it never queues behind game
// grading, interferes with retries, or supplies a move to the Play board.
class LiveStockfish {
  constructor(review) {
    this.review = review;
    this.enabled = false;
    $('liveToggle').onclick = () => {
      this.setEnabled(!this.enabled);
      review.render();
    };
    document.addEventListener('visibilitychange', () => {
      if (!this.enabled) return;
      if (document.hidden) this.release();
      else review.render();
    });
  }
  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    $('liveToggle').setAttribute('aria-checked', String(enabled));
    $('livePanel').hidden = !enabled;
    // Keep the move list next to the recommendations above a long report.
    if (enabled) $('analyzeGame').before($('review-list'));
    else {
      this.release();
      $('reviewChoice').after($('review-list'));
    }
    this.review.scrollToMove();
  }
  release() {
    this.position = null;
    this.engine?.dispose();
    this.engine = null;
    $('liveDepth').textContent = '';
    $('liveLines').replaceChildren();
    $('liveLines').style.removeProperty('--line-count');
    $('liveStatus').textContent = '';
  }
  update(history, fallback) {
    if (!this.enabled || document.hidden) return showEvaluation(fallback);
    const { game, index, positions, source } = this.review;
    const fen = game.fen();
    if (this.position?.game === game && this.position.fen === fen) {
      showEvaluation(this.position.score);
      if ($('liveLines').childElementCount) this.setPlayable();
      return;
    }

    const end = history.length === index ? positions[index].end : Rules.outcome(game);
    const position = { game, fen, turn: game.turn(), end };
    this.position = position;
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
    const count = Math.min(3, game.moves().length);
    $('liveLines').style.setProperty('--line-count', count);
    this.engine
      .analyze(fen, null, count, 20, {
        startFen: source.startFen,
        moves: history.map(Rules.uci),
        infinite: true,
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
      .catch((error) => {
        if (position !== this.position) return;
        this.release();
        showEvaluation(fallback);
        $('liveStatus').textContent = error.message + '. Switch Live Stockfish off and on to retry.';
      });
  }
  setPlayable() {
    const playable = this.review.enabled;
    for (const row of $('liveLines').children) row.disabled = !playable;
    const hint =
      'Positive favors White. Negative favors Black.' +
      (playable ? ' Select a line to try its first move.' : '');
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
        container.append(row);
      }
      const value = element('span', 'live-score', Analysis.format(score));
      value.classList.toggle('black-ahead', Analysis.percent(score) < 50);
      const moves = element('span', 'live-variation');
      moves.append(element('strong', '', first), ' ' + rest.join(' '));
      row.replaceChildren(value, moves);
      row.onclick = () => {
        if (this.position === position) this.review.play(Rules.move(line.pv[0]));
      };
    });
    this.setPlayable();
  }
}

class Review {
  constructor() {
    this.generation = 0;
    this.live = new LiveStockfish(this);
    $('analyzeGame').onclick = () => this.analyze();
    $('stopReview').onclick = () => {
      this.cancel();
      this.render();
    };
    $('reviewPrev').onclick = () => this.select(this.index - 1);
    $('reviewNext').onclick = () => this.select(this.index + 1);
    $('resetLine').onclick = () => this.select(this.index);
    $('variationBack').onclick = () => {
      this.game.undo();
      this.feedback = '';
      this.render();
    };
    $('retryMove').onclick = () => this.select(this.index, true);
    $('revealMove').onclick = () => {
      this.select(this.index);
      this.feedback = 'Stockfish • ' + this.row.line;
      this.hint = Rules.move(this.row.best);
      this.render();
    };
    $('nextMistake').onclick = () => {
      const indices = this.mistakes;
      this.select(indices.find((i) => i > this.index) ?? indices[0], true);
    };
  }
  get row() {
    return this.report?.rows[this.index];
  }
  get enabled() {
    return !!this.game && !this.busy && !this.checking && !this.game.game_over();
  }
  get mistakes() {
    return (
      this.report?.rows.flatMap((r, i) =>
        r.loss >= 80 && (this.source.mode === 'local' || r.move.color === this.source.color) ? [i] : [],
      ) || []
    );
  }
  reset() {
    this.source = null;
    this.report = null;
  }
  cancel() {
    this.generation++;
    if (this.busy || this.checking) engine.cancel();
    if (this.busy) $('analysis-progress').textContent = 'Analysis stopped.';
    this.busy = this.checking = false;
  }
  open(source, index) {
    if (source !== this.source) {
      this.report = null;
      this.source = source;
      this.positions = Rules.timeline(source.startFen, source.moves);
      $('analysis-progress').textContent = '';
    }
    this.flip = source === session ? flipped : source.color === 'b';
    $('reviewTitle').textContent =
      source === session
        ? 'Review your game'
        : source.imported
          ? GameDatabase.title(new Map(source.tags)) || 'Imported game'
          : 'Saved game';
    $('reviewIntro').textContent = source.moves.length
      ? 'Select a move to explore the position before it. Your game stays unchanged.'
      : 'Try a move on the board or import a game in Games.';
    this.list();
    this.select(index ?? source.moves.length);
  }
  select(index, retry = false) {
    if (this.checking) this.cancel();
    this.index = Math.max(0, Math.min(index, this.positions.length - 1));
    this.game = new Chess(this.positions[this.index].fen);
    this.retry = retry;
    if (window.innerWidth <= 860 && $('board').getBoundingClientRect().top < 0)
      $('board-group').scrollIntoView({ block: 'start' });
    this.feedback = '';
    this.hint = null;
    this.render();
    this.scrollToMove();
  }
  scrollToMove() {
    const list = $('review-list');
    const selected = this.moveButtons[this.index];
    if (selected) list.scrollTop = selected.offsetTop - list.clientHeight / 3;
  }
  async analyze() {
    if (this.busy || this.checking || !this.source.moves.length) return;
    if (engine.failed) engine.restart();
    this.busy = true;
    const id = ++this.generation;
    this.render();
    const progress = (message) => {
      if (id === this.generation) $('analysis-progress').textContent = message;
    };
    try {
      const result = await Analysis.review(this.source, engine, progress);
      if (id !== this.generation) return;
      this.report = result;
      Library.record(this.source, result);
      progress('Analysis complete · Accuracy by side');
      this.list();
      if (this.live.enabled) this.scrollToMove();
      else this.select(this.mistakes[0] ?? 0);
    } catch (err) {
      progress('Analysis interrupted. ' + err.message);
    } finally {
      if (id === this.generation) {
        this.busy = false;
        this.render();
      }
    }
  }
  async play(input) {
    if (!this.enabled) return;
    const id = this.generation;
    if (this.retry) {
      const row = this.row;
      this.checking = true;
      this.feedback = 'Checking your alternative…';
      this.render();
      try {
        const valid = Rules.uci(input) === row.best || (await Analysis.acceptable(row.fen, input, engine));
        if (id !== this.generation) return;
        if (!valid) {
          this.feedback = 'Look for a stronger move. Try again or reveal the line.';
          return;
        }
        this.retry = false;
        this.feedback = 'Good choice. Stockfish’s line • ' + row.line;
      } catch {
        if (id === this.generation) this.feedback = 'Could not compare moves. Try again or reveal the line.';
        return;
      } finally {
        if (id === this.generation) {
          this.checking = false;
          this.render();
        }
      }
    } else this.feedback = '';
    this.game.move(input);
    this.hint = null;
    this.render(true);
  }
  list() {
    const list = $('review-list');
    list.replaceChildren();
    const report = this.report;
    let pair;
    this.source.moves.forEach((move, i) => {
      const fen = this.positions[i].fen;
      if (!pair || move.color === 'w') {
        pair = element('div', 'review-row');
        pair.append(element('span', 'review-number', fen.split(' ')[5] + '.'));
        if (move.color === 'b') pair.append(element('span', 'review-skip', '…'));
        list.append(pair);
      }
      const row = report?.rows[i];
      const btn = button('', () => this.select(i), 'review-move');
      const head = element('span', 'review-top');
      head.append(element('strong', '', move.san));
      btn.append(
        element('span', 'sr-only', Rules.number(fen, move.color) + ' ' + Rules.color(move.color) + ' '),
      );
      if (row) {
        const cls = row.loss === null ? '' : row.loss < 80 ? 'best' : row.grade.toLowerCase();
        head.append(element('span', 'classification ' + cls, row.grade));
      }
      btn.append(head);
      if (row) {
        const detail =
          row.loss === null
            ? 'No evaluation available'
            : move.san.endsWith('#')
              ? 'Checkmate'
              : row.loss < 25
                ? 'Strong move'
                : row.theme.endsWith('mate')
                  ? row.theme
                  : (row.loss / 100).toFixed(2) + ' pawns lost';
        btn.append(element('span', 'review-detail', detail));
      }
      pair.append(btn);
    });
    if (this.source.moves.length)
      list.append(
        button(
          'Final position · ' + Rules.label(this.source.end),
          () => this.select(this.source.moves.length),
          'review-move review-final',
        ),
      );
    this.moveButtons = list.querySelectorAll('.review-move');
    if (!report) return;
    const stats = ['w', 'b'].map((c) =>
      metric(accuracyLabel(Analysis.accuracy(report.rows.filter((r) => r.move.color === c))), Rules.color(c)),
    );
    $('analysis-summary').replaceChildren(
      ...stats,
      metric(this.mistakes.length, 'To retry'),
      metric(Analysis.format(report.scores.at(-1)), 'Final eval'),
    );
  }
  graph() {
    const graph = $('evalGraph');
    graph.hidden = !this.report || this.retry;
    if (graph.hidden) return;
    const scores = this.report.scores;
    if (scores.includes(null)) {
      graph.textContent = 'Graph unavailable because at least one position has no score.';
      graph.onclick = null;
      return;
    }
    const x = (i) => (i * 300) / (scores.length - 1);
    const y = (s) => 100 - Analysis.percent(s);
    const points = scores.map((s, i) => x(i) + ',' + y(s)).join(' ');
    graph.innerHTML =
      '<svg viewBox="0 0 300 100" role="img" aria-label="Evaluation over the game. Higher favors White.">' +
      '<polygon points="0,100 ' +
      points +
      ' 300,100" fill="#e1decf"/>' +
      '<path d="M0 50H300" stroke="#819683" stroke-dasharray="4 4"/>' +
      '<polyline points="' +
      points +
      '" fill="none" stroke="#86ac87" stroke-width="2"/>' +
      '<path d="M' +
      x(this.index) +
      ' 0v100" stroke="#d1922b" stroke-width="3"/></svg>';
    graph.onclick = (e) =>
      this.select(
        Math.round(
          ((e.clientX - graph.getBoundingClientRect().left) / graph.clientWidth) * (scores.length - 1),
        ),
      );
  }
  render(animate = false) {
    const row = this.row,
      source = this.source,
      moves = this.game.history({ verbose: true });
    const current = source.moves[this.index];
    const fen = this.positions[this.index].fen;
    const label = current
      ? 'Before ' + Rules.number(fen, current.color) + ' ' + current.san
      : 'Final position';
    const score = this.report?.scores[this.index];
    const exploring = moves.length > 0;
    const message =
      this.feedback && !exploring
        ? this.feedback
        : exploring
          ? 'Variation • ' + moves.map((m) => m.san).join(' ')
          : this.retry
            ? Rules.color(this.game.turn()) + ' to move · Find an improvement'
            : label + (score && !this.live.enabled ? ' · ' + Analysis.format(score) : '');
    const history = source.moves.slice(0, this.index).concat(moves);
    showBoard(this.game, {
      history,
      flip: this.flip,
      finished: this.game.game_over(),
      hint: this.hint,
      message,
      animate,
    });
    this.live.update(history, !exploring && !this.retry ? score : null);
    $('reviewPrev').disabled = this.index === 0;
    $('reviewNext').disabled = this.index === this.positions.length - 1;
    $('variationBack').disabled = !exploring;
    $('resetLine').disabled = !exploring && !this.retry && !this.hint;
    $('analyzeGame').disabled = !source.moves.length || this.checking;
    $('analyzeGame').hidden = this.busy;
    $('analyzeGame').textContent = this.report ? 'Analyze again' : 'Analyze this game';
    $('stopReview').hidden = !this.busy;
    $('analysis-summary').hidden = !this.report || this.retry;
    $('reviewChoice').hidden = !this.report;
    $('reviewFeedback').textContent =
      this.feedback ||
      (this.retry
        ? 'Try a better move on the board.'
        : row
          ? label + ' · ' + row.grade + '. Explore a line or try the move yourself.'
          : 'Select a move or jump to a mistake.');
    $('retryMove').disabled = !row?.best || this.busy || this.checking;
    $('revealMove').disabled = !row?.best || this.busy || this.checking;
    $('nextMistake').disabled = !this.mistakes.length || this.busy;
    this.moveButtons.forEach((btn, i) => {
      btn.classList.toggle('current', i === this.index);
      if (i === this.index) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    });
    this.graph();
  }
}
