const symbols = { p: '♟', r: '♜', n: '♞', b: '♝', q: '♛', k: '♚' };
const names = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };

class BoardView {
  constructor(el, submit, canPlay) {
    this.el = el;
    this.submit = submit;
    this.canPlay = canPlay;
    this.cursor = 'e2';
    this.legal = [];
    this.dialog = document.getElementById('promotionDialog');
    this.dialog.oncancel = () => this.clear();
    this.dialog.querySelectorAll('[data-piece]').forEach(
      (btn) =>
        (btn.onclick = () => {
          const choice = this.pending;
          this.dialog.close();
          this.pending = null;
          if (choice && this.canPlay() && choice.fen === this.game.fen())
            this.submit({ ...choice.input, promotion: btn.dataset.piece });
        }),
    );
    el.onpointermove = (e) => this.pointerMove(e);
    el.onpointerup = (e) => this.pointerUp(e);
    el.onpointercancel = () => this.clear();
    el.ondragstart = (e) => e.preventDefault();
    this.build(false);
  }
  build(flipped) {
    this.flipped = flipped;
    this.squares = [...new Chess().SQUARES];
    if (flipped) this.squares.reverse();
    this.el.replaceChildren();
    this.cells = new Map();
    this.squares.forEach((name, i) => {
      const cell = document.createElement('button');
      cell.className = 'square ' + ((i + Math.floor(i / 8)) % 2 ? 'dark' : 'light');
      cell.type = 'button';
      cell.dataset.square = name;
      cell.tabIndex = name === this.cursor ? 0 : -1;
      cell.onfocus = () => this.focus(name);
      cell.onclick = () => {
        if (!this.suppress) this.choose(name);
      };
      cell.onkeydown = (e) => this.key(e, i);
      cell.onpointerdown = (e) => this.pointerDown(e, name);
      if (i % 8 === 0)
        cell.insertAdjacentHTML('beforeend', '<span class="coord rank">' + name[1] + '</span>');
      if (i >= 56) cell.insertAdjacentHTML('beforeend', '<span class="coord file">' + name[0] + '</span>');
      this.cells.set(name, cell);
      this.el.append(cell);
    });
  }
  focus(name) {
    this.cells.get(this.cursor).tabIndex = -1;
    this.cursor = name;
    this.cells.get(name).tabIndex = 0;
  }
  key(e, i) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.choose(this.squares[i]);
      return;
    }
    const delta = { ArrowLeft: i % 8 ? -1 : 0, ArrowRight: i % 8 === 7 ? 0 : 1, ArrowUp: -8, ArrowDown: 8 }[
      e.key
    ];
    if (delta === undefined) return;
    e.preventDefault();
    this.cells.get(this.squares[i + delta])?.focus();
  }
  clear() {
    this.drag?.ghost?.remove();
    this.drag = null;
    this.pending = null;
    this.selected = null;
    if (this.dialog.open) this.dialog.close();
    this.highlight([]);
  }
  highlight(moves) {
    this.legal = moves;
    for (const [name, cell] of this.cells) {
      const target = moves.find((m) => m.to === name);
      cell.classList.toggle('selected', name === this.selected);
      cell.setAttribute('aria-pressed', String(name === this.selected));
      cell.classList.toggle('legal', !!target && !target.captured);
      cell.classList.toggle('capture', !!target?.captured);
    }
  }
  show(game, { flipped = false, last, hint, animate = false, practice = false } = {}) {
    this.clear();
    this.game = game;
    if (flipped !== this.flipped) this.build(flipped);
    const check = game.in_check();
    for (const [name, cell] of this.cells) {
      const p = game.get(name);
      cell.classList.toggle('last', name === last?.from || name === last?.to);
      cell.classList.toggle('hint-source', name === hint?.from);
      cell.classList.toggle('hint-target', name === hint?.to);
      cell.classList.toggle('check', check && p?.color === game.turn() && p.type === 'k');
      cell.classList.toggle('puzzle-square', practice);
      cell.setAttribute(
        'aria-label',
        name + ', ' + (p ? Rules.color(p.color) + ' ' + names[p.type] : 'empty'),
      );
      let span = cell.querySelector('.piece');
      if (!p) {
        span?.remove();
        continue;
      }
      if (!span) {
        span = document.createElement('span');
        cell.append(span);
      }
      span.className = 'piece ' + (p.color === 'w' ? 'white' : 'black') + '-piece';
      span.textContent = symbols[p.type];
      span.draggable = false;
    }
    if (last && animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const from = this.cells.get(last.from),
        to = this.cells.get(last.to);
      to.querySelector('.piece')?.animate(
        [
          {
            transform:
              'translate(' +
              (from.offsetLeft - to.offsetLeft) +
              'px,' +
              (from.offsetTop - to.offsetTop) +
              'px)',
          },
          { transform: 'translate(0,0)' },
        ],
        { duration: 170, easing: 'ease-out' },
      );
    }
  }
  select(name) {
    this.selected = name;
    this.highlight(this.game.moves({ square: name, verbose: true }));
    const targets = [...new Set(this.legal.map((m) => m.to))];
    announce(
      name +
        ' selected. ' +
        (targets.length
          ? preferences.legal
            ? 'Legal destinations ' + targets.join(', ')
            : targets.length + ' legal destinations.'
          : 'No legal moves.'),
    );
  }
  choose(name) {
    if (!this.canPlay()) return;
    if (this.legal.some((m) => m.to === name)) return this.tryMove(name);
    if (this.selected === name || this.game.get(name)?.color !== this.game.turn()) return this.clear();
    this.select(name);
  }
  tryMove(to) {
    const input = { from: this.selected, to };
    const target = this.legal.find((m) => m.to === to);
    this.clear();
    if (!target || !this.canPlay()) return;
    if (target.promotion) {
      this.pending = { fen: this.game.fen(), input };
      this.dialog.showModal();
    } else this.submit(input);
  }
  pointerDown(event, name) {
    if (
      event.button !== 0 ||
      !event.isPrimary ||
      !this.canPlay() ||
      this.game.get(name)?.color !== this.game.turn()
    )
      return;
    this.drag = { id: event.pointerId, name, x: event.clientX, y: event.clientY };
    this.cells.get(name).setPointerCapture(event.pointerId);
  }
  pointerMove(e) {
    const drag = this.drag;
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      if (!this.canPlay()) return this.clear();
      this.select(drag.name);
      const piece = this.cells.get(drag.name).querySelector('.piece');
      drag.ghost = piece.cloneNode(true);
      drag.ghost.classList.add('drag-ghost');
      drag.ghost.style.fontSize = getComputedStyle(piece).fontSize;
      document.body.append(drag.ghost);
    }
    drag.ghost.style.left = e.clientX + 'px';
    drag.ghost.style.top = e.clientY + 'px';
  }
  pointerUp(e) {
    if (this.drag?.id !== e.pointerId) return;
    const drag = this.drag;
    this.drag = null;
    if (!drag.ghost) return;
    drag.ghost.remove();
    this.suppress = true;
    setTimeout(() => (this.suppress = false), 0);
    this.tryMove(document.elementFromPoint(e.clientX, e.clientY)?.closest('.square')?.dataset.square);
  }
}

function playerSummary(game, history) {
  const score = { w: 0, b: 0 },
    captured = { w: [], b: [] };
  for (const p of game.board().flat())
    if (p) score[p.color] += { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }[p.type];
  for (const m of history) if (m.captured) captured[m.color].push(symbols[m.captured]);
  for (const side of ['w', 'b']) {
    const id = Rules.color(side).toLowerCase();
    const diff = score[side] - score[Rules.other(side)];
    document.getElementById(id + '-material').textContent = diff > 0 ? '+' + diff : '';
    document.getElementById(id + '-captures').textContent = captured[side].join(' ');
  }
}
