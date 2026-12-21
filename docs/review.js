function metric(value, label) {
  const stat = element('div', 'summary-stat');
  stat.append(element('strong', '', value), element('span', '', label));
  return stat;
}
function accuracyLabel(value) {
  return value === null ? '—' : value + '%';
}

class Review {
  constructor(live) {
    this.generation = 0;
    this.live = live;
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
      this.keys.pop();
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
    return !!this.game && !this.busy && !this.checking && !this.boardEnd;
  }
  get mistakes() {
    return (
      this.report?.rows.flatMap((r, i) =>
        r.loss >= 80 && (this.source.mode === 'local' || r.move.color === this.source.color) ? [i] : [],
      ) || []
    );
  }
  reset() {
    if (this.draft && this.source) saveNote();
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
    $('noteStatus').textContent = '';
    $('drawMode').setAttribute('aria-pressed', 'false');
    $('drawMode').textContent = 'Draw';
    if (source !== this.source) {
      this.report = null;
      this.source = source;
      const saved = Vault.find(source.id);
      if (saved?.pgn === source.pgn && saved.study) source.study = structuredClone(saved.study);
      Vault.get('reports', source.id)
        .then((cached) => {
          if (
            this.source !== source ||
            this.busy ||
            this.report ||
            cached?.pgn !== source.pgn ||
            tab !== 'review'
          )
            return;
          this.report = cached.report;
          $('analysis-progress').textContent = 'Saved analysis · Depth ' + cached.depth;
          this.list();
          this.render();
          this.scrollToMove();
        })
        .catch(Vault.warning);
      this.positions = Rules.timeline(source.startFen, source.moves, !!source.boardEnd);
      $('analysis-progress').textContent = '';
    }
    this.flip = source === session ? flipped : source.color === 'b';
    $('reviewTitle').textContent =
      source === session
        ? 'Review your game'
        : source.imported
          ? GameDatabase.title(new Map(source.tags)) || 'Imported game'
          : 'Saved game';
    if (source.chess960)
      $('reviewTitle').textContent +=
        ' · Chess960' +
        (Chess960.number(source.startFen) === undefined ? '' : ' #' + Chess960.number(source.startFen));
    $('reviewIntro').textContent = source.moves.length
      ? 'Select a move to explore the position before it. Your game stays unchanged.'
      : 'Try a move on the board or import a game in Games.';
    this.list();
    this.select(index ?? source.moves.length);
  }
  select(index, retry = false) {
    if (this.checking) this.cancel();
    this.index = Math.max(0, Math.min(index, this.positions.length - 1));
    this.game = Rules.board(this.positions[this.index].fen);
    this.keys = this.positions.slice(0, this.index + 1).map((p) => p.key);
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
  setLiveLayout(enabled) {
    // Keep the move list next to the recommendations above a long report.
    if (enabled) $('analyzeGame').before($('review-list'));
    else $('reviewChoice').after($('review-list'));
    this.scrollToMove();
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
      const depth = Number($('gradeDepth').value) || 8;
      const moveTime = Math.round(Number($('gradeSeconds').value) * 1000);
      const result = await Analysis.review(this.source, engine, progress, { depth, moveTime });
      if (id !== this.generation) return;
      this.report = result;
      Vault.put('reports', this.source.id, { pgn: this.source.pgn, report: result, depth, moveTime }).catch(
        Vault.warning,
      );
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
    if (!this.game.move(input)) return;
    this.keys.push(Rules.positionKey(this.game));
    this.hint = null;
    this.render(true);
  }
  list() {
    const list = $('review-list');
    list.replaceChildren();
    const report = this.report;
    let pair,
      path = '';
    this.source.moves.forEach((move, i) => {
      path = (path + ' ' + Rules.uci(move)).trim();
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
      head.append(element('strong', '', move.san + (this.source.study?.notes[path]?.mark || '')));
      btn.append(
        element('span', 'sr-only', Rules.number(fen, move.color) + ' ' + Rules.color(move.color) + ' '),
      );
      if (row) {
        const cls = row.loss === null ? '' : row.loss < 80 ? 'best' : row.grade.toLowerCase();
        head.append(element('span', 'classification ' + cls, row.brilliant ? 'Brilliant?' : row.grade));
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
    this.highlights(report);
    $('analysis-summary').replaceChildren(
      ...stats,
      metric(this.mistakes.length, 'To retry'),
      metric(Analysis.format(report.scores.at(-1)), 'Final eval'),
    );
  }
  highlights(report) {
    const grid = $('phaseAccuracy');
    grid.replaceChildren();
    for (const label of ['Accuracy', 'White', 'Black']) grid.append(element('strong', '', label));
    for (const phase of Analysis.phaseAccuracy(report.rows)) {
      grid.append(
        element('span', '', phase.name),
        element('span', '', accuracyLabel(phase.white)),
        element('span', '', accuracyLabel(phase.black)),
      );
    }
    const list = $('highlights');
    list.replaceChildren();
    const moves = report.rows.map((row, i) => ({ ...row, i }));
    for (const [label, rows] of [
      ['Brilliant candidates', moves.filter((r) => r.brilliant)],
      ['Turning points', moves.filter((r) => r.turning)],
      ['Tactical opportunities', moves.filter((r) => /^(Missed|Allowed) /.test(r.theme))],
    ]) {
      list.append(element('strong', '', label + ' · ' + rows.length));
      for (const r of rows) {
        const scores = Analysis.format(report.scores[r.i]) + ' → ' + Analysis.format(report.scores[r.i + 1]);
        const reason = r.brilliant ? 'Material offer' : r.tactic ? r.theme : r.grade;
        const text = Rules.number(r.fen, r.move.color) + r.move.san + ' · ' + reason + ' · ' + scores;
        list.append(button(text, () => this.select(r.i)));
      }
    }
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
    this.boardEnd = exploring
      ? Rules.outcome(this.game, Rules.occurrences(this.keys))
      : this.positions[this.index].end;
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
      finished: !!this.boardEnd,
      hint: this.hint,
      message,
      animate,
    });
    this.live.update({
      game: this.game,
      startFen: source.startFen,
      moves: history,
      boardEnd: this.boardEnd,
      fallback: !exploring && !this.retry ? score : null,
    });
    $('reviewPrev').disabled = this.index === 0;
    $('reviewNext').disabled = this.index === this.positions.length - 1;
    $('variationBack').disabled = !exploring;
    $('resetLine').disabled = !exploring && !this.retry && !this.hint;
    $('analyzeGame').disabled = !source.moves.length || this.checking;
    $('analyzeGame').hidden = this.busy;
    $('analyzeGame').textContent = this.report ? 'Analyze again' : 'Analyze this game';
    $('stopReview').hidden = !this.busy;
    $('advancedReport').hidden = $('analysis-summary').hidden = !this.report || this.retry;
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
    renderStudy();
    showCriticalMoves(this);
  }
}
