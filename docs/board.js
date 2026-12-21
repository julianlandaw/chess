const names = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };

// A shared viewBox and explicit fills keep mobile emoji fonts out of the board.
// Each silhouette is followed by its interior lines.
const piecePaths = {
  p: [
    'M12 41Q11 36 16 34Q19 31 20 25Q13 24 15 21Q16 20 19 20A7 7 0 1 1 29 20Q32 20 33 21Q35 24 28 25Q29 31 32 34Q37 36 36 41Z',
    'M19 24H29M16 35Q24 33 32 35',
  ],
  r: [
    'M8 41V37L12 34L15 18L10 15V7H16V11H21V7H27V11H32V7H38V15L33 18L36 34L40 37V41Z',
    'M12 15H36M16 19H32M13 33H35M10 37H38',
  ],
  n: [
    'M8 41V37L12 34Q23 31 23 21L14 28L9 27L6 22L14 13L16 8L21 9L24 4L27 10Q39 13 38 34L41 37V41Z',
    'M26 13Q34 18 33 30M23 21L26 18M11 36H38M11 23L12 22M17 15H18',
  ],
  b: [
    'M8 41L10 37Q18 36 20 29Q14 30 14 26L17 24Q10 18 22 9A3 3 0 1 1 26 9Q38 18 31 24L34 26Q34 30 28 29Q30 36 38 37L40 41Z',
    'M27 12L21 19M17 24H31M19 28H29M14 37Q24 34 34 37',
  ],
  q: [
    'M10 41L11 36L15 33L8 16A2.6 2.6 0 1 1 10 15L17 22L15 12A2.6 2.6 0 1 1 17 12L22 21L23 9A2.6 2.6 0 1 1 25 9L26 21L31 12A2.6 2.6 0 1 1 33 12L31 22L38 15A2.6 2.6 0 1 1 40 16L33 33L37 36L38 41Z',
    'M14 27Q24 24 34 27M15 32Q24 29 33 32M13 36Q24 34 35 36',
  ],
  k: [
    'M10 41L11 35L14 32Q2 19 12 15Q17 13 21 18L22 11H18V7H22V3H26V7H30V11H26L27 18Q31 13 36 15Q46 19 34 32L37 35L38 41Z',
    'M21 18L24 26L27 18M13 29Q24 25 35 29M14 33Q24 30 34 33M13 37Q24 34 35 37',
  ],
};
function pieceIcon(type, color) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', 'piece-icon ' + (color === 'w' ? 'white-piece' : 'black-piece'));
  svg.setAttribute('aria-hidden', 'true');
  for (const d of piecePaths[type]) {
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function positionPreview(game, flipped = false) {
  const preview = element('div', 'position-preview');
  preview.setAttribute('role', 'img');
  preview.setAttribute('aria-label', 'Position · ' + game.fen());
  const squares = game.board().flat();
  if (flipped) squares.reverse();
  squares.forEach((piece, i) => {
    const square = element('span', (i + Math.floor(i / 8)) % 2 ? 'dark' : '');
    if (piece) square.append(pieceIcon(piece.type, piece.color));
    preview.append(square);
  });
  return preview;
}

class BoardView {
  constructor(el, submit, canPlay) {
    this.el = el;
    this.submit = submit;
    this.canPlay = canPlay;
    this.cursor = 'e2';
    this.legal = [];
    this.dialog = document.getElementById('promotionDialog');
    document.querySelector('.brand-mark').replaceChildren(pieceIcon('n', 'w'));
    for (const color of ['w', 'b'])
      document
        .querySelector('#' + Rules.color(color).toLowerCase() + '-row .avatar')
        .replaceChildren(pieceIcon('p', color));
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
      cell.classList.toggle('castle-rook', !!target?.kingTo);
      if (target?.kingTo) cell.title = 'Castle ' + target.san + ' · King to ' + target.kingTo;
      else cell.removeAttribute('title');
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
      cell.classList.toggle(
        'last',
        name === last?.from || name === last?.to || name === last?.kingTo || name === last?.rookTo,
      );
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
      span.className = 'piece';
      if (span.dataset.piece !== p.color + p.type) {
        span.dataset.piece = p.color + p.type;
        span.replaceChildren(pieceIcon(p.type, p.color));
      }
      span.draggable = false;
    }
    if (last && animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const from = this.cells.get(last.from),
        to = this.cells.get(last.kingTo || last.to);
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
      for (const btn of this.dialog.querySelectorAll('[data-piece]'))
        btn.replaceChildren(pieceIcon(btn.dataset.piece, this.game.turn()));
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
      drag.ghost.style.width = drag.ghost.style.height = piece.getBoundingClientRect().width + 'px';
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
  for (const m of history) if (m.captured) captured[m.color].push(m.captured);
  for (const side of ['w', 'b']) {
    const id = Rules.color(side).toLowerCase();
    const diff = score[side] - score[Rules.other(side)];
    document.getElementById(id + '-material').textContent = diff > 0 ? '+' + diff : '';
    const captures = document.getElementById(id + '-captures');
    captures.replaceChildren(...captured[side].map((type) => pieceIcon(type, Rules.other(side))));
    captures.setAttribute('aria-label', captured[side].map((type) => names[type]).join(', '));
  }
}
