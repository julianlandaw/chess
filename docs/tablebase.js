// The Lichess tablebase returns each successor from the opponent's perspective.
const Tablebase = (() => {
  const reverse = {
    win: 'loss',
    loss: 'win',
    draw: 'draw',
    'cursed-win': 'blessed-loss',
    'blessed-loss': 'cursed-win',
    'maybe-win': 'maybe-loss',
    'maybe-loss': 'maybe-win',
    'syzygy-win': 'syzygy-loss',
    'syzygy-loss': 'syzygy-win',
  };
  const labels = {
    win: 'Win',
    draw: 'Draw',
    loss: 'Loss',
    'cursed-win': 'Draw · cursed win',
    'blessed-loss': 'Draw · blessed loss',
    'maybe-win': 'Possible win',
    'maybe-loss': 'Possible loss',
    'syzygy-win': 'Win without 50-move limit',
    'syzygy-loss': 'Loss without 50-move limit',
  };
  const label = (c) => (Object.hasOwn(labels, c) ? labels[c] : 'Unknown');
  function supported(fen) {
    const [layout, , rights] = fen.split(' ');
    return rights === '-' && layout.replace(/[^a-z]/gi, '').length <= 7;
  }
  function classify(fen, data) {
    const legal = new Map(
      Rules.board(fen)
        .moves({ verbose: true })
        .map((m) => [Rules.uci(m), m.san]),
    );
    const groups = new Map();
    for (const { uci, category } of data.moves) {
      if (!legal.has(uci)) continue;
      const name = label(reverse[category]);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push({ san: legal.get(uci), uci });
      legal.delete(uci);
    }
    if (legal.size) throw Error('Incomplete result');
    return groups;
  }
  let job;
  function refresh(game, finished) {
    const btn = $('lookupEndgame'),
      box = $('tablebase');
    const fen = game.fen();
    btn.hidden = finished || !['play', 'review'].includes(tab) || !supported(fen);
    $('lookupNote').hidden = btn.hidden;
    if (!btn.hidden && job?.game === game && job.fen === fen && job.tab === tab) {
      for (const b of box.querySelectorAll('button')) b.disabled = !canPlay();
      return;
    }
    job?.controller.abort();
    job = null;
    box.hidden = true;
    box.replaceChildren();
    btn.disabled = false;
    btn.onclick = async () => {
      const controller = new AbortController();
      const request = (job = { game, fen, tab, controller });
      btn.disabled = true;
      box.hidden = false;
      box.textContent = 'Checking Lichess…';
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const url =
          'https://tablebase.lichess.ovh/standard?fen=' + encodeURIComponent(fen.replaceAll(' ', '_'));
        const response = await fetch(url, {
          signal: controller.signal,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
        if (response.status === 429) throw Error('Rate limited');
        if (!response.ok) throw Error('Unavailable');
        const data = await response.json();
        if (job !== request) return;
        const groups = classify(fen, data);
        const title = [Rules.color(game.turn()) + ' to move', label(data.category)];
        if (Number.isFinite(data.dtz)) title.push('DTZ ' + Math.abs(data.dtz));
        if (Number.isFinite(data.dtm)) title.push('Mate in ' + Math.abs(data.dtm) + ' plies');
        box.replaceChildren(element('strong', '', title.join(' · ')));
        for (const [outcome, moves] of groups) {
          const row = element('div', 'study-row');
          row.append(element('span', '', outcome));
          for (const { san, uci } of moves) {
            const pick = button(san, () => {
              if (job === request && game.fen() === fen) playInput(Rules.move(uci));
            });
            pick.disabled = !canPlay();
            row.append(pick);
          }
          box.append(row);
        }
        box.append(
          element(
            'small',
            '',
            'Select a move to play it. DTZ counts half-moves to a pawn move, capture or mate. Cursed wins and blessed losses draw under the 50-move rule. Repetition history is excluded.',
          ),
        );
      } catch (error) {
        if (job !== request) return;
        box.textContent =
          error.message === 'Rate limited'
            ? 'Lichess is busy. Wait a minute before trying again.'
            : 'Tablebase unavailable for this position. Check your connection and retry.';
        btn.disabled = false;
      } finally {
        clearTimeout(timer);
      }
    };
  }
  return { supported, classify, refresh };
})();
