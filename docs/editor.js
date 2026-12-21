function previewVariant() {
  const chess960 = $('variant').value === 'chess960';
  $('numberField').hidden = !chess960;
  $('variantPreview').replaceChildren();
  $('variantNote').textContent = chess960
    ? 'Castle by moving the king onto its rook or using the buttons below the board.'
    : 'The next game will use the normal starting position.';
  if (chess960 && $('startNumber').value && $('startNumber').validity.valid)
    $('variantPreview').append(positionPreview(Rules.board(Chess960.start($('startNumber').valueAsNumber))));
}

function initPositionTools() {
  $('startVariant').onclick = newGame;
  $('variant').onchange = previewVariant;
  $('startNumber').oninput = previewVariant;
  $('switchSides').onclick = () => {
    if (session.mode === 'local') {
      flipped = !flipped;
      Library.write('flip', flipped);
    }
    replaceGame(
      new GameSession({ ...session.options, startFen: session.startFen, color: Rules.other(session.color) }),
    );
  };

  const dialog = $('editor'),
    feedback = $('editFeedback');
  const fields = ['editTurn', 'editRights', 'editEp', 'editHalf', 'editFull'];
  const squares = new Chess().SQUARES;
  let pieces,
    selected = 'K',
    flip = false;
  const variant = () => $('editVariant').value === 'chess960';
  const color = (p) => (p.toUpperCase() === p ? 'w' : 'b');
  const label = (p) => (p ? Rules.color(color(p)) + ' ' + names[p.toLowerCase()] : 'Empty');
  for (const p of [...'KQRBNPkqrbnp', '']) {
    const pick = button('', () => {
      selected = p;
      for (const b of $('palette').children) b.setAttribute('aria-pressed', String(b === pick));
    });
    pick.dataset.tool = p;
    pick.title = p ? label(p) : 'Erase';
    pick.setAttribute('aria-label', pick.title);
    pick.setAttribute('aria-pressed', String(p === selected));
    if (p) pick.append(pieceIcon(p.toLowerCase(), color(p)));
    else pick.textContent = 'Erase';
    $('palette').append(pick);
  }
  function write() {
    const rows = Array.from({ length: 8 }, (_, r) =>
      squares
        .slice(r * 8, r * 8 + 8)
        .map((sq) => pieces[sq] || '1')
        .join('')
        .replace(/1+/g, (ones) => ones.length),
    );
    $('editFen').value = [rows.join('/'), ...fields.map((id) => $(id).value.trim() || '-')].join(' ');
    feedback.textContent = '';
  }
  function draw() {
    const order = flip ? [...squares].reverse() : squares;
    $('editBoard').replaceChildren(
      ...order.map((sq, i) => {
        const p = pieces[sq];
        const cell = button(
          '',
          () => {
            if (p === selected || !selected) delete pieces[sq];
            else pieces[sq] = selected;
            draw();
            $('editBoard').children[i].focus({ preventScroll: true });
          },
          (i + Math.floor(i / 8)) % 2 ? 'dark' : '',
        );
        cell.dataset.square = sq;
        cell.setAttribute('aria-label', sq + ' ' + label(p));
        if (p) cell.append(pieceIcon(p.toLowerCase(), color(p)));
        if (i % 8 === 0) cell.append(element('span', 'rank', sq[1]));
        if (i >= 56) cell.append(element('span', 'file', sq[0]));
        return cell;
      }),
    );
    write();
  }
  function load(fen, chess960 = false) {
    pieces = {};
    const [board, ...values] = fen.split(' ');
    let i = 0;
    for (const p of board.replaceAll('/', '')) {
      if (Number(p)) i += Number(p);
      else pieces[squares[i++]] = p;
    }
    $('editVariant').value = chess960 || Chess960.fileRights(fen) ? 'chess960' : 'standard';
    fields.forEach((id, i) => ($(id).value = values[i] === '-' ? '' : values[i]));
    draw();
  }
  $('currentEditor').onclick = () =>
    load(board.game.fen(), tab === 'review' ? review.source.chess960 : session.chess960);
  $('editPosition').onclick = () => {
    flip = board.flipped;
    $('currentEditor').click();
    dialog.showModal();
  };
  $('closeEditor').onclick = () => dialog.close();
  $('resetEditor').onclick = () => load(Rules.start);
  $('clearEditor').onclick = () => load('8/8/8/8/8/8/8/8 w - - 0 1', variant());
  $('flipEditor').onclick = () => {
    flip = !flip;
    draw();
  };
  for (const id of fields) $(id).oninput = write;
  $('editVariant').onchange = () => {
    // Convert file rights only when the rooks are standard.
    if (!variant())
      $('editRights').value = $('editRights').value.replace(
        /[AHah]/g,
        (r) => ({ A: 'Q', a: 'q', H: 'K', h: 'k' })[r],
      );
    write();
  };
  for (const action of ['editAnalyze', 'editPlay', 'editSearch', 'editLoad']) {
    $(action).onclick = () => {
      try {
        const startFen = PositionSearch.readBoard($('editFen').value, variant()).fen();
        const chess960 = variant() || Chess960.fileRights(startFen);
        if (action === 'editLoad') return load(startFen, chess960);
        dialog.close();
        if (action === 'editSearch') {
          $('variantFilter').value = chess960 ? 'chess960' : '';
          $('variantFilter').oninput();
          $('positionFen').value = startFen;
          $('gameFilters').open = true;
          switchTab('games');
          $('gameFilters').scrollIntoView({ block: 'center' });
        } else if (action === 'editPlay') {
          replaceGame(new GameSession({ ...session.options, chess960, startFen }));
        } else {
          switchTab('review', new GameSession({ mode: 'local', chess960, startFen }), 0);
          setLiveAnalysis(true);
          refreshLiveAnalysis();
        }
      } catch (error) {
        feedback.textContent = error.message;
      }
    };
  }
}
