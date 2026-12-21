class Practice {
  constructor() {
    this.mode = 'tactics';
    this.index = 0;
    this.generation = 0;
    const stored = Library.read('solved', []);
    this.solved = new Set(Array.isArray(stored) ? stored : []);
    document
      .querySelectorAll('[data-training]')
      .forEach((btn) => (btn.onclick = () => this.choose(btn.dataset.training)));
    $('lesson').onchange = () => this.load(Number($('lesson').value));
    $('dueOnly').onchange = () => this.load(0, true);
    $('nextPuzzle').onclick = () => this.load(this.index + 1);
    $('retryPuzzle').onclick = () => this.load(this.index);
    $('showPuzzle').onclick = () => this.show();
    $('hintPuzzle').onclick = () => this.hint();
    $('removeLesson').onclick = () => {
      const item = this.item;
      if (!item || !['personal', 'studies', 'repertoire'].includes(this.mode)) return;
      const key = this.mode === 'repertoire' ? 'repertoire' : 'drills';
      confirmAction('Remove this lesson from Practice? The source game and its notes will stay.', () => {
        Library.write(
          key,
          Library.list(key).filter((card) => card.id !== item.id),
        );
        this.solved.delete(item.id);
        Library.write('solved', [...this.solved]);
        this.load(this.index, true);
      });
    };
  }
  choose(mode) {
    this.personalVariant = undefined;
    this.mode = mode;
    this.load(0, true);
  }
  cancel() {
    ++this.generation;
    clearTimeout(this.timer);
    if (this.busy) engine.cancel();
    this.busy = false;
  }
  get enabled() {
    return !!this.item && !this.busy && !this.done && this.game.turn() === this.side;
  }
  load(index, refresh = false) {
    this.cancel();
    if (window.innerWidth <= 860 && $('board').getBoundingClientRect().top < 0)
      $('board-group').scrollIntoView({ block: 'start' });
    const scheduled = this.mode === 'personal' || this.mode === 'studies';
    $('dueTools').hidden = !scheduled;
    const drills = Library.list('drills')
      .filter((d) => !$('dueOnly').checked || d.due <= Date.now())
      .sort((a, b) => a.due - b.due);
    const decks = {
      tactics: QK_PUZZLES,
      openings: Openings,
      endgames: Endgames,
      personal: drills.filter(
        (d) => !d.imported && (this.personalVariant === undefined || !!d.chess960 === this.personalVariant),
      ),
      studies: drills.filter((d) => d.imported),
      repertoire: Library.list('repertoire'),
    };
    if (refresh || this.deckMode !== this.mode || index >= this.deck.length) {
      this.deck = decks[this.mode];
      this.deckMode = this.mode;
    }
    this.index = this.deck.length ? index % this.deck.length : 0;
    this.item = this.deck[this.index];
    this.game = Rules.board(this.item?.fen || Rules.start);
    this.side = this.item?.side || this.game.turn();
    this.flip = this.side === 'b';
    this.busy = this.done = false;
    this.highlight = null;
    this.hints = 0;
    this.attempted = false;
    this.feedback =
      this.item?.objective === 'endgame'
        ? this.item.answer
        : this.item?.objective === 'opening'
          ? this.item.hints[0]
          : '';
    this.state = '';
    for (const btn of document.querySelectorAll('[data-training]')) {
      btn.classList.toggle('active', btn.dataset.training === this.mode);
      btn.setAttribute('aria-pressed', String(btn.dataset.training === this.mode));
    }
    $('lesson').replaceChildren(
      ...this.deck.map(
        (p, i) => new Option(i + 1 + '. ' + p.title + (p.due > Date.now() ? ' · Practiced' : ''), i),
      ),
    );
    $('lesson').value = this.index;
    if (this.item && this.game.turn() !== this.side) this.reply();
    else this.render();
  }
  get step() {
    return this.game.history().length;
  }
  get expected() {
    return this.item?.line?.[this.step];
  }
  get endgame() {
    return this.item?.objective === 'endgame';
  }
  render(animate = false) {
    const p = this.item;
    const moves = this.game.history({ verbose: true });
    const progress = $('puzzle-progress');
    progress.replaceChildren();
    $('lesson').hidden = !p;
    $('removeLesson').hidden = !p || !['personal', 'studies', 'repertoire'].includes(this.mode);
    $('puzzle-title').textContent = p?.title || 'No mistakes due';
    $('puzzle-count').textContent = p ? this.index + 1 + ' of ' + this.deck.length : '';
    $('puzzle-theme').textContent = p?.theme || 'Personal practice';
    $('puzzle-prompt').textContent =
      p?.prompt || 'Analyze a game in Review to turn key mistakes into practice positions.';
    if (!p) {
      $('puzzle-title').textContent = this.mode === 'repertoire' ? 'No saved lines' : 'No exercises due';
      $('puzzle-prompt').textContent =
        this.mode === 'personal'
          ? 'Analyze one of your games to practice mistakes.'
          : 'In Review, choose Annotate and save a line or create a puzzle.';
    }
    $('lessonMoves').textContent = moves.map((m) => m.san).join(' ');
    $('puzzle-feedback').textContent =
      this.feedback ||
      (p ? 'Find the best continuation.' : 'New exercises appear here after a deeper engine check.');
    $('puzzle-feedback').className = 'puzzle-feedback ' + this.state;
    $('hintPuzzle').disabled = !this.enabled;
    $('showPuzzle').disabled = !p || this.busy || (this.endgame && this.done);
    $('showPuzzle').textContent = this.endgame ? 'Show best move' : 'Show solution';
    $('retryPuzzle').disabled = !p;
    $('nextPuzzle').disabled = !p;
    $('nextPuzzle').textContent = this.index === this.deck.length - 1 ? 'Back to first' : 'Next lesson';
    for (const [i, item] of this.deck.entries()) {
      const done = this.solved.has(item.id) || item.due > Date.now();
      const dot = button(
        '',
        () => this.load(i),
        'puzzle-dot' + (i === this.index ? ' current' : '') + (done ? ' complete' : ''),
      );
      dot.title = item.title + (done ? ' · Complete' : '');
      dot.setAttribute('aria-label', dot.title);
      progress.append(dot);
    }
    const message = !p
      ? 'Review a game to create exercises'
      : this.done || this.busy || this.hints || this.state === 'error'
        ? this.feedback
        : this.endgame
          ? p.prompt + ' ' + Rules.color(this.game.turn()) + ' to move.'
          : p.title + ' · ' + p.prompt;
    showBoard(this.game, {
      history: moves,
      flip: this.flip,
      finished: this.done || !p,
      hint: this.highlight,
      message,
      animate,
    });
  }
  complete(success, detail) {
    this.done = true;
    this.busy = false;
    this.highlight = null;
    this.feedback = detail;
    this.state = success ? 'success' : 'error';
    if (success && !['personal', 'studies'].includes(this.mode)) {
      this.solved.add(this.item.id);
      Library.write('solved', [...this.solved]);
    }
    if (this.mode === 'personal' || this.mode === 'studies') {
      this.item.due = Library.practice(this.item.id, success);
    }
    playSound(success ? 'success' : 'error');
    this.render(true);
  }
  async play(input) {
    if (!this.enabled) return;
    const item = this.item,
      token = this.generation;
    let accepted = this.endgame || Rules.uci(input) === this.expected;
    if (!accepted && item.objective === 'retry') {
      this.busy = true;
      this.feedback = 'Comparing your move…';
      this.render();
      try {
        accepted = await Analysis.acceptable(this.game.fen(), input, engine);
      } catch {
        if (token === this.generation) this.fail();
        return;
      }
      if (token !== this.generation) return;
      this.busy = false;
    }
    const m = this.game.move(input);
    if (!m) return;
    const mate = this.game.in_checkmate();
    if (!this.attempted) {
      const data = Library.read('training', {});
      const topic =
        (item.chess960 ? 'Chess960 · ' : '') + (item.objective === 'retry' ? item.title : item.theme);
      const record = (data[topic] ??= { tries: 0, correct: 0 });
      record.tries++;
      if ((accepted || mate) && !this.hints && !this.endgame) record.correct++;
      if (!this.endgame) Library.write('training', data);
      this.attempted = true;
    }
    if (!accepted && !mate) {
      this.game.undo();
      this.state = 'error';
      this.feedback = 'Try again. Look for checks, captures and threats.';
      if (this.mode === 'openings') {
        const prefix = this.game.history({ verbose: true }).map(Rules.uci).concat(Rules.uci(m));
        const alternative = Openings.find((o) => prefix.every((u, i) => o.line[i] === u));
        this.feedback =
          (alternative ? m.san + ' follows the ' + alternative.title + '. ' : m.san + ' leaves this line. ') +
          item.answer;
      }
      if (this.mode === 'personal' || this.mode === 'studies') Library.practice(item.id, false);
      playSound('error');
      this.render();
      return;
    }
    this.highlight = null;
    this.hints = 0;
    this.state = '';
    if (this.endgame) {
      if (this.finishEndgame()) return;
    } else if (mate || this.step === item.line.length) {
      this.complete(true, 'Solved · ' + (accepted ? item.answer : m.san + ' also mates.'));
      return;
    }
    playSound(m.captured ? 'capture' : 'move');
    this.reply();
  }
  finishEndgame() {
    const end = Rules.outcome(this.game);
    if (!end) return false;
    const success =
      end.result === Rules.win(this.side) || (this.item.goal === 'draw' && end.result === Rules.draw);
    this.complete(
      success,
      end.reason + ' · ' + Rules.label(end) + (success ? '. Goal reached.' : '. Try again.'),
    );
    return true;
  }
  fail() {
    this.busy = false;
    this.state = 'error';
    this.feedback = 'Engine unavailable. Choose Retry to start again.';
    if (engine.failed) engine.restart();
    this.render();
  }
  async engineMove() {
    const history = this.game.history({ verbose: true }).map(Rules.uci);
    const result = await engine.analyze(this.game.fen(), 13, 1, 20, {
      startFen: this.item.fen,
      moves: history,
      moveTime: 1200,
    });
    if (!result.bestMove || result.bestMove === '(none)') throw Error('No move');
    return result.bestMove;
  }
  reply() {
    const token = this.generation;
    this.busy = true;
    this.feedback = this.endgame ? 'Stockfish is thinking…' : 'Watch the reply…';
    this.render(true);
    this.timer = setTimeout(async () => {
      if (token !== this.generation) return;
      try {
        const uci = this.endgame ? await this.engineMove() : this.expected;
        if (token !== this.generation) return;
        const reply = this.game.move(Rules.move(uci));
        this.busy = false;
        if (this.endgame && this.finishEndgame()) return;
        this.feedback = reply.san + ' · Your move.';
        this.render(true);
      } catch {
        if (token === this.generation) this.fail();
      }
    }, 400);
  }
  hint() {
    if (!this.enabled) return;
    this.hints++;
    this.state = '';
    if (this.endgame && this.hints > 1) return this.show();
    const hints = this.item.hints;
    this.feedback =
      hints?.[Math.min(hints.length - 1, Math.floor(this.step / 2))] ||
      (this.endgame ? this.item.answer : 'Start with the piece on ' + this.expected.slice(0, 2) + '.');
    if (this.hints > 1) this.highlight = Rules.move(this.expected);
    this.render();
  }
  async show() {
    if (this.busy || !this.item) return;
    const token = this.generation;
    this.highlight = null;
    this.busy = true;
    this.state = '';
    if (this.endgame) {
      this.feedback = 'Finding a move…';
      this.render();
      try {
        const best = await this.engineMove();
        if (token !== this.generation) return;
        this.highlight = Rules.move(best);
        this.hints = 1;
        this.feedback = 'Stockfish suggests ' + Analysis.variation(this.game.fen(), [best]) + '.';
        this.busy = false;
        this.render();
      } catch {
        if (token === this.generation) this.fail();
      }
      return;
    }
    this.game = Rules.board(this.item.fen);
    this.done = false;
    this.feedback = 'Showing the solution…';
    this.render();
    const advance = () => {
      if (token !== this.generation) return;
      this.game.move(Rules.move(this.expected));
      if (this.step === this.item.line.length) {
        this.done = true;
        this.busy = false;
        this.feedback = 'Solution · ' + this.item.answer;
      } else this.timer = setTimeout(advance, 550);
      this.render(true);
    };
    this.timer = setTimeout(advance, 450);
  }
}
