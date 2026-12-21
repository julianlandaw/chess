function bindPreparation(current) {
  const source = $('bookSource'),
    player = $('bookName'),
    side = $('bookSide'),
    start = $('bookStart'),
    period = $('bookPeriod'),
    status = $('bookStatus');
  let loading,
    layouts,
    path = [],
    sample,
    playerName;
  function clear() {
    loading?.abort();
    status.textContent = '';
    $('bookResults').hidden = true;
    $('bookHelp').textContent =
      source.value === 'own'
        ? 'Your side is known in computer games. Enter your PGN name to use named games instead.'
        : 'Search for a player first. Leave the name blank to use the searched player. The explorer takes a snapshot of completed results across pages.';
  }
  function reset() {
    source.value = current() ? 'search' : 'own';
    player.value = '';
    clear();
  }
  source.onchange = player.oninput = clear;
  $('cancelBook').onclick = () => {
    clear();
    status.textContent = 'Stopped.';
  };
  reset();
  async function* games(result, signal) {
    if (!result) {
      yield* Library.list('games');
      return;
    }
    const { matches } = result.filtered(),
      keys = result.extraKeys || [];

    // Extra TWIC pages contain game IDs only, so restore the player side
    // from the original player index, including spelling variants.
    let sides;
    if (result.player && result.archive && (result.filters.position || result.chess960)) {
      const { rows } = await result.archive.playerRows(result.player, result.issue, signal);
      sides = new Map(rows.map((row) => [row[0], row[10]]));
    }
    for (const item of matches.slice()) yield sides ? { ...item, side: sides.get(item.key) } : item;
    for (let i = 0; i < keys.length; i += 500) {
      for (const row of await result.archive.rowsForKeys(keys.subarray(i, i + 500), signal)) {
        if (sides) row[10] = sides.get(row[0]);
        yield result.archive.entry(row);
      }
    }
  }
  $('buildBook').onclick = async () => {
    clear();
    const result = source.value === 'search' ? current() : null;
    if (source.value === 'search' && !result) {
      status.textContent = 'Search a database first.';
      return;
    }
    if (result?.loading) {
      status.textContent = 'Wait for the search to finish, or stop loading to use the results so far.';
      return;
    }
    const name = player.value.trim();
    if (
      result &&
      !name &&
      (!result.player || (result.source === 'historical' && !GameDatabase.isPlayer(result.player)))
    ) {
      status.textContent = 'Enter the player’s exact PGN name or search by player.';
      return;
    }
    const controller = (loading = new AbortController()),
      { signal } = controller;
    playerName = name || result?.player || 'My games';
    $('cancelBook').hidden = false;
    $('buildBook').disabled = true;
    const reports = new Map(Library.list('stats').map((r) => [r.id, r.openingMistakes]));
    const rows = [];
    let batch = [],
      count = 0,
      worker;
    async function submitBatch() {
      signal.throwIfAborted();
      const chunk = await new Promise((resolve, reject) => {
        signal.onabort = () => reject(signal.reason);
        worker.onerror = () => reject(Error('Could not start the opening reader.'));
        worker.onmessage = (e) => resolve(e.data);
        worker.postMessage(batch);
      });
      rows.push(...chunk);
      batch = [];
    }
    try {
      worker = new Worker('opening-worker.js');
      status.textContent = 'Reading games…';
      for await (const item of games(result, signal)) {
        signal.throwIfAborted();
        if (++count % 100 === 0) status.textContent = 'Checked ' + count.toLocaleString() + ' games…';
        let color = result ? item.side : !item.imported && item.mode === 'computer' ? item.color : '';
        if (name && result) color = GameDatabase.playerSide(item, name, 'account');
        if ((result || !name) && !['w', 'b'].includes(color)) continue;
        const pgn = item.readPgn ? await item.readPgn() : item.pgn;
        if (name && !result) {
          const tags = GameDatabase.headers(pgn);
          color = GameDatabase.playerSide(
            { white: tags.get('White'), black: tags.get('Black') },
            name,
            'account',
          );
          if (!['w', 'b'].includes(color)) continue;
        }
        batch.push({
          pgn,
          side: color,
          date: item.imported ? undefined : item.date,
          mistakes: reports.get(item.id),
        });
        if (batch.length === 100) await submitBatch();
      }
      if (batch.length) await submitBatch();
      signal.throwIfAborted();
      status.textContent =
        playerName +
        ' · ' +
        rows.length.toLocaleString() +
        ' of ' +
        count.toLocaleString() +
        ' games · First ten moves per side. Unfinished, unmatched or unreadable openings are excluded.';
      if (!rows.length) return;
      layouts = OpeningBook.group(rows, (r) => r.start);
      start.replaceChildren(
        ...layouts.map(([fen, games], i) => {
          const n = Chess960.number(fen);
          return new Option(
            (fen === Rules.start ? 'Standard' : n === undefined ? 'Custom ' + (i + 1) : 'Chess960 #' + n) +
              ' · ' +
              games.length,
            i,
          );
        }),
      );
      $('bookResults').hidden = false;
      period.value = 'all';
      start.onchange();
    } catch (error) {
      if (!signal.aborted) status.textContent = error.message;
    } finally {
      worker?.terminate();
      loading = null;
      $('buildBook').disabled = false;
      $('cancelBook').hidden = true;
    }
  };

  const resultText = (rows) => {
    const r = OpeningBook.record(rows);
    return r.wins + ' W · ' + r.draws + ' D · ' + r.losses + ' L · ' + r.score + ' score';
  };
  function select() {
    const rows = layouts[start.value][1].filter((r) => r.side === side.value);
    const now = new Date();
    const recent = rows.filter((r) => OpeningBook.recent(r, now));
    sample = period.value === 'recent' ? recent : rows;
    const overview = $('bookOverview');
    overview.replaceChildren(
      element('p', '', 'All dates · ' + resultText(rows)),
      element('p', '', 'Last 12 months · ' + resultText(recent)),
    );
    const list = element('details', 'study-tools');
    list.append(element('summary', '', 'Results by opening · ' + sample.length + ' games'));
    for (const [name, games] of OpeningBook.group(sample, (r) => r.opening)) {
      const r = OpeningBook.record(games);
      const low = r.count >= 3 && r.wins + r.draws / 2 < r.count * 0.4;
      const line = element('div', 'book-line');
      line.append(
        button(name, () => {
          const [prefix] = OpeningBook.group(games, (r) => r.uci.slice(0, 4).join(' '))[0];
          show(prefix.split(' '));
        }),
        element('small', '', (low ? 'Low score · ' : '') + resultText(games)),
      );
      list.append(line);
    }
    if (sample.length) {
      overview.append(list);
      const errors = sample.flatMap((row) =>
        (row.mistakes || [])
          .filter((m) => m.i < row.uci.length && (m.i % 2 === 0) === (row.start.split(' ')[1] === row.side))
          .map((m) => ({ row, i: m.i, theme: m.theme })),
      );
      if (errors.length) {
        const flagged = element('details', 'study-tools');
        flagged.append(element('summary', '', 'Opening mistakes in reviewed games · ' + errors.length));
        for (const [name, group] of OpeningBook.group(errors, (e) => e.row.uci.slice(0, e.i + 1).join(' '))) {
          const { row, i, theme } = group[0];
          const line = element('div', 'book-line');
          line.append(
            button(row.san.slice(0, i + 1).join(' '), () => show(name.split(' ').slice(0, -1))),
            element('small', '', theme + ' · ' + group.length),
          );
          flagged.append(line);
        }
        overview.append(flagged);
      }
    }
    show([]);
  }
  start.onchange = () => {
    side.value = layouts[start.value][1][0].side;
    select();
  };
  side.onchange = period.onchange = select;
  function show(next) {
    path = next;
    const board = Rules.board(layouts[start.value][0]);
    const trail = $('bookPath');
    trail.replaceChildren(button('Start', () => show([])));
    for (const [i, move] of path.entries()) {
      const san = board.move(Rules.move(move)).san;
      trail.append(button(san, () => show(path.slice(0, i + 1))));
    }
    const rows = OpeningBook.matches(sample, path),
      index = path.length;
    const panel = $('bookMoves');
    const table = element('div', 'book-table');
    const grouped = OpeningBook.group(rows, (r) => r.uci[index]);
    const total = grouped.reduce((sum, [, matches]) => sum + matches.length, 0);
    const own = board.turn() === side.value;
    const heading = Rules.color(board.turn()) + ' to move · ' + (own ? 'Player choices' : 'Replies faced');
    table.append(
      element('strong', '', heading),
      element('p', '', rows.length + ' games · ' + resultText(rows)),
    );
    for (const [uci, lines] of grouped) {
      const line = element('div', 'book-line');
      const r = OpeningBook.record(lines);
      const weak = r.count >= 3 && r.wins + r.draws / 2 < 0.4 * r.count;
      line.append(
        button(lines[0].san[index], () => show([...path, uci]), 'explore-move'),
        element(
          'small',
          '',
          lines.length +
            ' · ' +
            GameStats.moveShare((100 * lines.length) / total) +
            ' · ' +
            resultText(lines),
        ),
      );
      if (weak) line.append(element('strong', '', 'Low score'));
      if (own) {
        const errors = lines.flatMap((game) => game.mistakes?.filter((m) => m.i === index) || []);
        if (errors.length) {
          const [theme] = OpeningBook.group(errors, (m) => m.theme)[0];
          line.append(element('small', '', errors.length + ' flagged in Review · ' + theme));
        }
      }
      table.append(line);
    }
    if (!total)
      table.append(
        element(
          'small',
          '',
          !rows.length ? 'No games for this color and period.' : 'End of recorded opening.',
        ),
      );
    panel.replaceChildren(positionPreview(board, side.value === 'b'), table);
    $('bookEngine').disabled = !rows.length;
    $('bookPractice').disabled = !total;
    $('bookPractice').textContent =
      'Play as ' + Rules.color(Rules.other(side.value)) + ' against this repertoire';
  }
  function setup(mode) {
    const [startFen, rows] = layouts[start.value];
    const game = new GameSession({
      mode,
      startFen,
      chess960: rows[0].variant,
      color: Rules.other(side.value),
      level: session.level,
    });
    for (const uci of path) {
      if (!game.play(Rules.move(uci), game.computerTurn)) break;
    }
    return game;
  }
  $('bookEngine').onclick = () => {
    switchTab('review', setup('local'));
    setLiveAnalysis(true);
    refreshLiveAnalysis();
  };
  $('bookPractice').onclick = () => {
    const game = setup('computer');
    game.preparation = { name: playerName, rows: sample };
    replaceGame(game);
  };
  return reset;
}
