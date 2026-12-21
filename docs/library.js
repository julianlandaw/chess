function downloadGame(pgn, id) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([pgn + '\n'], { type: 'application/x-chess-pgn' }));
  anchor.download = 'quiet-knight-' + id + '.pgn';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
function annotated(record) {
  return record.study ? Notation.exportGame(new GameSession(record)) : record.pgn;
}
function importKey(game) {
  const { notes, lines } = game.study || Notation.empty();
  return JSON.stringify([game.pgn, Object.entries(notes).sort(), lines.slice().sort()]);
}
let librarySearch;
function renderGames(limit = 40) {
  librarySearch?.terminate();
  const list = $('saved-games');
  list.replaceChildren();
  const all = Library.list('games');
  const groups = [
    ...new Set([...Library.read('collections', []), ...all.map((g) => g.collection)].filter(Boolean)),
  ].sort();
  const collection = $('localCollection').value;
  $('localCollection').replaceChildren(
    new Option('All collections', ''),
    ...groups.map((g) => new Option(g, g)),
  );
  $('localCollection').value = groups.includes(collection) ? collection : '';
  $('collectionNames').replaceChildren(...groups.map((g) => new Option(g, g)));
  const query = GameDatabase.normalize($('localQuery').value.trim()).split(/\s+/);
  const candidates = all.filter(
    (g) =>
      (!$('localCollection').value || g.collection === collection) &&
      query.every((q) =>
        GameDatabase.normalize(g.pgn + ' ' + g.result + ' ' + (g.collection || '')).includes(q),
      ),
  );
  let target;
  if ($('localFen').value.trim()) {
    try {
      target = PositionSearch.parse($('localFen').value);
    } catch (e) {
      $('libraryCount').textContent = e.message;
      return;
    }
  }
  if (!target) return display(candidates);
  $('libraryCount').textContent = 'Checking positions…';
  const worker = (librarySearch = new Worker('search-worker.js')),
    matches = [];
  worker.onmessage = ({ data }) => {
    if (worker !== librarySearch) return;
    if (data.done) {
      worker.terminate();
      display(matches);
    } else if (data.i !== undefined) matches.push({ ...candidates[data.i], matchPly: data.ply });
  };
  worker.onerror = () => {
    $('libraryCount').textContent = 'Could not check positions.';
  };
  worker.postMessage({ games: candidates.map((g) => g.pgn), target });
  function display(games) {
    $('libraryCount').textContent = games.length + ' of ' + all.length + ' saved games';
    if (!games.length)
      list.append(
        element(
          'p',
          'empty-state',
          'Save a search result, import a PGN or finish a game to see it here. Review keeps your current board intact.',
        ),
      );
    for (const saved of games.slice(0, limit)) {
      const card = element('article', 'saved-game');
      const heading = element('div', 'saved-game-head');
      const actions = element('div', 'saved-actions');
      const tags = saved.imported && GameDatabase.headers(saved.pgn || '');
      const players = tags && GameDatabase.title(tags);
      const label = players
        ? [saved.result, GameDatabase.details(tags)].filter(Boolean).join(' · ')
        : saved.imported
          ? 'PGN'
          : saved.mode === 'computer'
            ? 'vs Stockfish'
            : 'Two players';
      heading.append(
        element('strong', '', players || saved.result),
        element('span', '', new Date(saved.date).toLocaleDateString()),
      );
      const folder = element('select', 'folder-picker');
      folder.setAttribute('aria-label', 'Collection for ' + (players || saved.result));
      folder.append(new Option('Unfiled', ''), ...groups.map((name) => new Option(name, name)));
      folder.value = saved.collection || '';
      folder.onchange = () => {
        Vault.save({ ...Vault.find(saved.id), collection: folder.value });
        renderGames();
      };
      card.append(
        heading,
        element(
          'span',
          '',
          (saved.chess960 ? 'Chess960 · ' : '') +
            label +
            ' · ' +
            saved.plies +
            ' half-moves' +
            (saved.parentId ? ' · Branch' : ''),
        ),
        folder,
        actions,
      );
      function open(resume) {
        try {
          const game = new GameSession(saved);
          if (resume) replaceGame(game);
          else switchTab('review', game, saved.matchPly ?? (players ? 0 : undefined));
        } catch (err) {
          $('importFeedback').textContent = err.message;
        }
      }
      actions.append(
        button('Review', () => open(false)),
        button('Resume', () => open(true), 'mini-button resume-game'),
        button(
          'Copy PGN',
          (e) => copyText(annotated(saved), e.currentTarget, 'Copy PGN'),
          'mini-button copy-game',
        ),
        button('PGN ↓', () => downloadGame(annotated(saved), saved.id)),
        button(
          'Delete',
          () =>
            confirmAction('Delete this saved game?', () => {
              Vault.delete(saved.id);
              Vault.remove('reports', saved.id).catch(Vault.warning);
              renderGames();
            }),
          'mini-button danger delete-game',
        ),
      );
      list.append(card);
    }
    if (games.length > limit) list.append(button('Show more saved games', () => renderGames(limit + 40)));
  }
}
function renderProgress() {
  const log = $('progressBody');
  const variant = $('progressVariant').value === 'chess960';
  const records = (key) => Library.list(key).filter((item) => !!item.chess960 === variant);
  const stats = records('stats').filter((s) => !s.imported);
  const drills = records('drills').filter((d) => !d.imported);
  const due = drills.filter((d) => d.due <= Date.now()).length;
  const games = records('games').filter((g) => g.end && g.mode === 'computer' && !g.imported);
  const wins = games.filter((g) => g.end.result === Rules.win(g.color)).length;
  const draws = games.filter((g) => g.end.result === Rules.draw).length;
  log.replaceChildren();
  const counters = element('div', 'analysis-summary progress-stats');
  for (const [label, set] of [
    ['Tactics', QK_PUZZLES],
    ['Openings', Openings],
    ['Endgames', Endgames],
  ]) {
    counters.append(
      metric(set.filter((item) => practice.solved.has(item.id)).length + '/' + set.length, label),
    );
  }
  counters.hidden = variant;
  log.append(
    counters,
    element('h3', '', 'Computer games'),
    element(
      'p',
      '',
      wins +
        ' wins · ' +
        draws +
        ' draws · ' +
        (games.length - wins - draws) +
        ' losses in the game library.',
    ),
  );
  log.append(element('h3', '', 'Accuracy over time'));
  const recent = stats
    .filter((s) => s.accuracy !== null)
    .slice(0, 8)
    .reverse();
  if (recent.length) {
    const trend = element('div', 'trend');
    for (const entry of recent) {
      const column = element('div', 'trend-col');
      const bar = element('div', 'trend-bar');
      bar.style.height = entry.accuracy + 'px';
      column.title = new Date(entry.date).toLocaleString() + ' · ' + entry.plies + ' moves';
      column.append(element('span', '', entry.accuracy + '%'), bar);
      trend.append(column);
    }
    log.append(
      trend,
      element(
        'p',
        '',
        'Last ' +
          recent.length +
          ' personal reviews, oldest first. Computer games count your moves. Local games count both sides.',
      ),
    );
    const counts = {};
    for (const entry of stats)
      for (const [theme, n] of Object.entries(entry.counts || {})) counts[theme] = (counts[theme] || 0) + n;
    log.append(element('h3', '', 'Recurring mistakes'));
    const themes = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!themes.length) log.append(element('p', '', 'No mistakes recorded yet.'));
    for (const [theme, n] of themes) {
      const line = element('div', 'saved-game-head');
      line.append(element('span', '', theme), element('strong', '', n));
      log.append(line);
    }
  } else log.append(element('p', '', 'Analyze a game in Review to start tracking mistakes and accuracy.'));
  log.append(
    element(
      'p',
      'insight',
      due +
        ' of ' +
        drills.length +
        ' personal exercises due. Solved positions return after longer intervals.',
    ),
  );
  $('practiceMistakes').disabled = !drills.length;
  const training = Object.entries(Library.read('training', {})).filter(
    ([name]) => name.startsWith('Chess960 · ') === variant,
  );
  if (training.length) {
    log.append(
      element('h3', '', 'First move accuracy'),
      element('small', '', 'Correct without hints on the first attempt in each lesson.'),
    );
    for (const [topic, { tries, correct }] of training) {
      const row = element('div', 'saved-game-head');
      row.append(
        element('span', '', topic),
        element('strong', '', correct + ' / ' + tries + ' · ' + Math.round((100 * correct) / tries) + '%'),
      );
      log.append(row);
    }
  }
  log.append(
    element('h3', '', 'Study games'),
    element(
      'p',
      '',
      records('stats').filter((s) => s.imported).length +
        ' imported games analyzed · ' +
        records('drills').filter((d) => d.imported).length +
        ' game puzzles',
    ),
  );
}
function bindLibrary() {
  bindBackup();
  $('localQuery').oninput = $('localFen').oninput = $('localCollection').onchange = () => renderGames();
  $('localPlay').onclick = () => {
    $('localFen').value = session.game.fen();
    renderGames();
  };
  $('localReview').onclick = () => {
    if (!review.source) {
      $('libraryCount').textContent = 'Open a game in Review first.';
      return;
    }
    $('localFen').value = review.game.fen();
    renderGames();
  };
  $('resetLocal').onclick = () => {
    $('localQuery').value = $('localCollection').value = $('localFen').value = '';
    renderGames();
  };
  $('createCollection').onclick = () => {
    const name = $('newCollection').value.trim();
    if (!name) return;
    Library.write('collections', [...new Set([...Library.read('collections', []), name])]);
    $('newCollection').value = '';
    renderGames();
  };
  $('downloadCurrent').onclick = () => downloadGame(Notation.exportGame(session), session.id);
  $('practiceMistakes').onclick = () => {
    practice.personalVariant = $('progressVariant').value === 'chess960';
    practice.mode = 'personal';
    practice.index = 0;
    switchTab('puzzles');
  };
  $('pgnFile').onchange = async () => {
    const file = $('pgnFile').files[0];
    if (!file) return;
    if (file.size > 50000000) {
      $('importFeedback').textContent = 'Choose a file under 50 MB.';
      return;
    }
    try {
      $('pgnInput').value = await file.text();
      $('importFeedback').textContent = '';
    } catch {
      $('importFeedback').textContent = 'This file could not be opened.';
    }
  };
  $('importPgn').onclick = async () => {
    $('importPgn').disabled = true;
    try {
      const records = Notation.split($('pgnInput').value);
      if (!records.length) throw Error('Enter at least one legal move.');
      const collection = $('importCollection').value.trim();
      const known = new Set();
      if (records.length > 1) for (const game of Library.list('games')) known.add(importKey(game));
      let imported = 0,
        duplicates = 0,
        skipped = 0,
        first,
        problem;
      for (const [i, pgn] of records.entries()) {
        try {
          const game = new GameSession({ pgn, mode: 'local', imported: true, collection });
          if (!game.moves.length) throw Error('Enter at least one legal move.');
          const key = importKey(game);
          if (records.length > 1 && known.has(key)) {
            duplicates++;
            continue;
          }
          first ??= game;
          known.add(key);
          const write = Library.archive(game);
          if (records.length > 1) await write;
          imported++;
        } catch (err) {
          skipped++;
          problem ??= err.message;
        }
        if (i % 10 === 9) {
          $('importFeedback').textContent = 'Checked ' + (i + 1) + ' of ' + records.length;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      if (!imported && problem) throw Error(problem);
      showLibrary(true);
      $('resetLocal').click();
      $('importFeedback').textContent =
        records.length > 1
          ? imported +
            ' imported · ' +
            duplicates +
            ' duplicates · ' +
            skipped +
            ' skipped. ' +
            (problem || '')
          : '';
      if (!skipped) $('pgnInput').value = '';
      $('pgnFile').value = '';
      if (records.length === 1 && first && tab === 'games') switchTab('review', first);
    } catch (err) {
      $('importFeedback').textContent = err.message;
    } finally {
      $('importPgn').disabled = false;
    }
  };
}

const backupKeys = [
  'preferences',
  'size',
  'flip',
  'solved',
  'drills',
  'stats',
  'training',
  'collections',
  'searches',
  'repertoire',
  'analysis',
];
async function libraryBackup() {
  const games = structuredClone(Vault.list());
  const current = session.serialize();
  const reports = [];
  for (const id of new Set([current.id, ...games.map((g) => g.id)])) {
    const saved = await Vault.get('reports', id);
    if (saved) reports.push([id, saved]);
  }
  const settings = Object.fromEntries(backupKeys.map((k) => [k, Library.read(k, null)]));
  return { format: 'quiet-knight-1', games, current, reports, settings };
}
function bindBackup() {
  const status = $('backupStatus');
  $('exportLibrary').onclick = () => {
    const all = Vault.list();
    if (!all.length) {
      status.textContent = 'Save a game first.';
      return;
    }
    downloadGame(all.map(annotated).join('\n\n'), 'library');
  };
  $('backupLibrary').onclick = async () => {
    try {
      const backup = await libraryBackup();
      const link = element('a', '');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
      link.download = 'quiet-knight-' + new Date().toISOString().slice(0, 10) + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      status.textContent = backup.games.length + ' games and the current position included.';
    } catch (error) {
      status.textContent = error.message;
    }
  };
  $('restoreLibrary').onchange = async () => {
    const file = $('restoreLibrary').files[0];
    if (!file) return;
    $('restoreLibrary').value = '';
    try {
      const data = JSON.parse(await file.text());
      const { fresh, duplicates, settings, reports } = prepareRestore(data);
      confirmAction(
        'Restore ' +
          fresh.length +
          ' games and skip ' +
          duplicates +
          ' duplicates? Existing games will stay. The current board, settings and progress will be replaced.',
        async () => {
          try {
            const previous = session.serialize();
            if (previous.plies || previous.end || previous.startFen !== Rules.start || previous.study) {
              const sameId = Vault.find(previous.id) || fresh.find((g) => g.id === previous.id);
              if (!sameId || importKey(sameId) !== importKey(previous)) {
                if (sameId || previous.id === settings.current.id) {
                  previous.parentId = previous.id;
                  previous.id = GameSession.newId();
                }
                fresh.push(previous);
              }
            }
            await Vault.restore(fresh, reports);
            renderGames();
            Library.restore(settings);
            location.reload();
          } catch (error) {
            status.textContent = error.message;
          }
        },
      );
    } catch (error) {
      status.textContent = error.message;
    }
  };
}

// Validate the entire file before asking to change the local board or progress.
function prepareRestore(data) {
  const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
  function check(ok) {
    if (!ok) throw Error('Choose a valid Quiet Knight backup.');
  }
  check(
    data?.format === 'quiet-knight-1' &&
      Array.isArray(data.games) &&
      object(data.settings) &&
      Array.isArray(data.reports),
  );
  const settings = Object.fromEntries(backupKeys.map((key) => [key, data.settings[key]]));
  for (const key of ['preferences', 'analysis', 'training'])
    if (settings[key] != null) check(object(settings[key]));
  for (const key of ['solved', 'drills', 'stats', 'collections', 'searches', 'repertoire'])
    if (settings[key] != null) check(Array.isArray(settings[key]));
  for (const key of ['solved', 'collections'])
    check((settings[key] || []).every((s) => typeof s === 'string'));
  for (const value of Object.values(settings.training || {}))
    check(Number.isInteger(value?.tries) && Number.isInteger(value.correct));
  for (const entry of settings.searches || [])
    check(object(entry?.values) && typeof entry.title === 'string');
  for (const entry of settings.stats || []) check(object(entry));
  for (const lesson of [...(settings.drills || []), ...(settings.repertoire || [])]) {
    check(Array.isArray(lesson?.line) && lesson.line.length > 0);
    const game = Rules.position(lesson.fen);
    for (const u of lesson.line) check(typeof u === 'string' && game.move(Rules.move(u)));
  }
  function readGame(g) {
    check(typeof g?.id === 'string' && g.id && typeof g.pgn === 'string');
    const game = new GameSession(g);
    if (g.study) {
      check(object(g.study.notes) && Array.isArray(g.study.lines));
      for (const note of Object.values(g.study.notes)) {
        check(
          object(note) &&
            (note.text == null || typeof note.text === 'string') &&
            Notation.marks.includes(note.mark || ''),
        );
        check(
          !note.shapes ||
            (Array.isArray(note.shapes) &&
              note.shapes.every((s) => typeof s === 'string' && /^[GRYB][a-h][1-8]([a-h][1-8])?$/.test(s))),
        );
      }
      for (const path of g.study.lines) {
        check(Array.isArray(path));
        const board = Rules.board(game.startFen);
        for (const u of path) check(typeof u === 'string' && board.move(Rules.move(u)));
      }
    }
    return game;
  }
  const fresh = [],
    ids = new Map(),
    records = new Map();
  let duplicates = 0;
  for (const g of data.games) {
    readGame(g);
    check(!ids.has(g.id));
    const old = Vault.find(g.id);
    const duplicate = old && importKey(old) === importKey(g);
    const id = old && !duplicate ? GameSession.newId() : g.id;
    ids.set(g.id, id);
    records.set(id, g);
    if (duplicate) {
      duplicates++;
      continue;
    }
    fresh.push(id === g.id ? g : { ...g, parentId: g.id, id });
  }
  const current = readGame(data.current);
  current.id = ids.get(current.id) || current.id;
  const collision = records.get(current.id) || Vault.find(current.id);
  if (collision && collision.pgn !== current.pgn) {
    current.parentId = current.id;
    current.id = GameSession.newId();
  }
  settings.current = { ...current.serialize(), revision: GameSession.newId() };
  for (const entry of settings.stats || []) entry.id = ids.get(entry.id) || entry.id;
  for (const drill of settings.drills || []) drill.sourceId = ids.get(drill.sourceId) || drill.sourceId;
  const reports = [];
  for (const pair of data.reports) {
    check(Array.isArray(pair) && pair.length === 2);
    const [original, item] = pair;
    const id = original === data.current.id && item?.pgn === current.pgn ? current.id : ids.get(original);
    const game = id === current.id ? settings.current : records.get(id);
    if (!game || item?.pgn !== game.pgn) continue;
    const report = item.report;
    check(
      Array.isArray(report?.rows) &&
        Array.isArray(report.scores) &&
        report.rows.length === game.plies &&
        report.scores.length === game.plies + 1,
    );
    check(
      report.rows.every(
        (row) => object(row?.move) && typeof row.theme === 'string' && typeof row.grade === 'string',
      ),
    );
    reports.push([id, item]);
  }
  return { fresh, duplicates, settings, reports };
}
