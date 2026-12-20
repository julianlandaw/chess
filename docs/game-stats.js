// One pass over filtered metadata. A draw is half a point for either side.
// The counters also travel from the TWIC worker as plain structured data.
class GameStats {
  constructor(games = []) {
    this.total = 0;
    this.color = { wins: 0, draws: 0, losses: 0 };
    this.player = { wins: 0, draws: 0, losses: 0 };
    this.white = { sum: 0, count: 0 };
    this.black = { sum: 0, count: 0 };
    for (const game of games) this.add(game.result, game.whiteElo, game.blackElo, game.side);
  }

  add(result, white, black, side) {
    this.total++;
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
}

// The numeric labels carry the same information as the proportional bar.
function renderGameStats(container, stats, partial, loaded) {
  container.replaceChildren();
  container.hidden = !stats.total;
  if (!stats.total) return;
  const byColor = GameStats.record(stats.color);
  const byPlayer = GameStats.record(stats.player);
  const title = element('div', 'stats-heading');
  const total =
    stats.total.toLocaleString() + (loaded ? ' loaded' : '') + (stats.total === 1 ? ' game' : ' games');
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
          ' without a result. Percentages use completed games.',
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
}
