// One pass over filtered metadata. A draw is half a point for either side.
// The counters also travel from the TWIC worker as plain structured data.
class GameStats {
  constructor(games = []) {
    this.total = 0;
    this.color = { wins: 0, draws: 0, losses: 0 };
    this.player = { wins: 0, draws: 0, losses: 0 };
    this.white = { sum: 0, count: 0 };
    this.black = { sum: 0, count: 0 };
    this.moves = new Map();
    for (const game of games) this.addGame(game);
  }

  addGame(game) {
    this.add(game.result, game.whiteElo, game.blackElo, game.side, game.nextMove);
  }

  add(result, white, black, side, nextMove) {
    this.total++;
    // A game can have a recorded continuation even when its result is unknown.
    if (nextMove !== undefined) {
      let move = this.moves.get(nextMove);
      if (!move) {
        move = { total: 0, white: 0, draws: 0, black: 0 };
        this.moves.set(nextMove, move);
      }
      move.total++;
      if (result === '1-0') move.white++;
      else if (result === '0-1') move.black++;
      else if (result === Rules.draw) move.draws++;
    }
    if (Number.isFinite(white) && white > 0) {
      this.white.count++;
      this.white.sum += white;
    }
    if (Number.isFinite(black) && black > 0) {
      this.black.count++;
      this.black.sum += black;
    }
    if (result === '1-0') this.color.wins++;
    else if (result === '0-1') this.color.losses++;
    else if (result === Rules.draw) this.color.draws++;
    else return;

    // A surname can match both opponents. Count that game only by color.
    if (side !== 'w' && side !== 'b') return;
    if (result === Rules.draw) this.player.draws++;
    else if (result === Rules.win(side)) this.player.wins++;
    else this.player.losses++;
  }

  static record({ wins, draws, losses }) {
    const count = wins + draws + losses;
    const percent = (n) => (count ? ((100 * n) / count).toFixed(1) + '%' : '—');
    return { count, score: percent(wins + draws / 2), percentages: [wins, draws, losses].map(percent) };
  }

  static average({ sum, count }) {
    return count ? (sum / count).toFixed(1) : '—';
  }

  static moveShare(percent) {
    if (percent > 0 && percent < 0.1) return '<0.1%';
    if (percent > 99.9 && percent < 100) return '>99.9%';
    return percent.toFixed(1) + '%';
  }
}

// The numeric labels carry the same information as the proportional bar.
function renderGameStats(container, stats, partial, moves, position, explore) {
  const previous = container.querySelector('.next-moves');
  const scrollTop = previous?.querySelector('.move-breakdown')?.scrollTop || 0;
  container.replaceChildren();
  container.hidden = !stats.total;
  if (!stats.total) return;
  const byColor = GameStats.record(stats.color);
  const byPlayer = GameStats.record(stats.player);
  const title = element('div', 'stats-heading');
  const total = stats.total.toLocaleString() + (stats.total === 1 ? ' game' : ' games');
  title.append(element('strong', 'stats-total', total + (partial ? ' so far' : '')));
  if (byColor.count) {
    const score = byPlayer.count ? 'Player score · ' + byPlayer.score : 'White score · ' + byColor.score;
    const badge = element('span', 'stats-score', score);
    badge.title = 'A win earns one point and a draw earns half a point.';
    title.append(badge);
  }
  container.append(title);

  function recordRow(data, record, isPlayer) {
    const labels = isPlayer ? ['Wins', 'Draws', 'Losses'] : ['White wins', 'Draws', 'Black wins'];
    const counts = [data.wins, data.draws, data.losses];
    const row = element('div', 'stats-record ' + (isPlayer ? 'player-record' : 'color-record'));
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', isPlayer ? 'Player record' : 'Results by color');
    const bar = element('div', 'stats-bar');
    bar.setAttribute('aria-hidden', 'true');
    counts.forEach((count, i) => {
      const segment = element('span', '');
      segment.style.flexGrow = count;
      bar.append(segment);
      const cell = element('div', 'stats-cell');
      cell.append(
        element('span', '', labels[i]),
        element('strong', '', count.toLocaleString()),
        element('span', 'stats-pct', record.percentages[i]),
      );
      row.append(cell);
    });
    if (!isPlayer) container.append(bar);
    container.append(row);
  }

  if (byPlayer.count) recordRow(stats.player, byPlayer, true);
  if (byColor.count) recordRow(stats.color, byColor, false);
  if (byColor.count < stats.total)
    container.append(
      element(
        'small',
        '',
        (stats.total - byColor.count).toLocaleString() +
          ' without a result. Result percentages use completed games.',
      ),
    );
  if (byPlayer.count && byPlayer.count < byColor.count)
    container.append(
      element(
        'small',
        '',
        'Player record uses ' + byPlayer.count.toLocaleString() + ' completed games with a known side.',
      ),
    );

  const ratings = element('div', 'stats-ratings');
  for (const [label, rating] of [
    ['White', stats.white],
    ['Black', stats.black],
  ]) {
    const cell = element('div', '');
    cell.append(
      element('span', '', 'Avg. ' + label + ' rating'),
      element('strong', '', GameStats.average(rating)),
    );
    if (rating.count < stats.total)
      cell.append(element('small', '', rating.count.toLocaleString() + ' rated'));
    ratings.append(cell);
  }
  container.append(ratings);
  if (!moves) {
    container.append(element('small', '', 'Set a Chess960 number or a position to see its next moves.'));
    return;
  }
  const panel = renderNextMoves(stats, moves, position, previous?.open ?? true, explore);
  container.append(panel);
  const scroll = panel.querySelector('.move-breakdown');
  if (scroll && scrollTop) scroll.scrollTop = scrollTop;
}

function renderNextMoves(stats, moves, position, open, explore) {
  const panel = element('details', 'next-moves');
  panel.open = open;
  const context = position ? Rules.color(moves.turn) + ' to move' : 'Starting position';
  panel.append(element('summary', '', 'Next moves · ' + context));
  if (!stats.moves.size) {
    panel.append(
      element('small', '', 'Rebuild this TWIC file with python3 tools/export_twic.py to see the next moves.'),
    );
    return panel;
  }

  const entries = [];
  let ended = 0,
    unavailable = 0;
  for (const [code, record] of stats.moves) {
    const san = moves.names.get(code);
    if (san) entries.push({ san, ...record });
    else if (position && code === 0) ended += record.total;
    else unavailable += record.total;
  }
  entries.sort((a, b) => b.total - a.total || a.san.localeCompare(b.san));

  if (entries.length) {
    const scroll = element('div', 'move-breakdown');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', 'Next moves');
    const table = element('table', '');
    table.setAttribute('aria-label', 'Next moves by frequency and game result');
    const header = table.createTHead().insertRow();
    for (const label of ['Move', 'Games', 'Share', 'White wins', 'Draws', 'Black wins']) {
      const th = element('th', '', label);
      if (label === 'Share') th.title = 'Percentage of all matching games';
      th.scope = 'col';
      header.append(th);
    }
    const body = table.createTBody();
    for (const move of entries) {
      const row = body.insertRow();
      const name = element('th', '');
      if (explore) {
        const choose = button(move.san, () => explore(move.san), 'explore-move');
        choose.title = 'Explore ' + move.san;
        name.append(choose);
      } else name.textContent = move.san;
      name.scope = 'row';
      row.append(name);
      row.insertCell().textContent = move.total.toLocaleString();
      const share = row.insertCell();
      const percent = (100 * move.total) / stats.total;
      share.textContent = GameStats.moveShare(percent);
      share.style.setProperty('--share', percent + '%');
      for (const count of [move.white, move.draws, move.black])
        row.insertCell().textContent = count.toLocaleString();
    }
    scroll.append(table);
    panel.append(scroll);
  }
  if (ended)
    panel.append(
      element(
        'small',
        'move-ended',
        ended.toLocaleString() + (ended === 1 ? ' game ended here.' : ' games ended here.'),
      ),
    );
  if (unavailable)
    panel.append(
      element(
        'small',
        'move-missing',
        'No ' +
          (position ? 'usable next move' : 'standard first move') +
          ' for ' +
          unavailable.toLocaleString() +
          (unavailable === 1 ? ' game.' : ' games.'),
      ),
    );
  return panel;
}
