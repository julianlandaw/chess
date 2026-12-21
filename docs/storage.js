(function () {
  'use strict';

  // Preserve the session in memory if storage is blocked or full.
  const temporary = new Map();
  window.QKStorage = {
    read(key, fallback) {
      try {
        const value = temporary.has(key) ? temporary.get(key) : localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
      } catch {
        return fallback;
      }
    },
    write(key, value) {
      const json = JSON.stringify(value);
      try {
        localStorage.setItem(key, json);
        temporary.delete(key);
      } catch {
        temporary.set(key, json);
        window.dispatchEvent(new Event('storage-error'));
      }
    },
    remove(key) {
      temporary.delete(key);
      try {
        localStorage.removeItem(key);
      } catch {
        temporary.set(key, null);
      }
    },
    // During restore an in-memory fallback would be lost on reload. Keep the
    // old values if even one setting cannot be written.
    replace(entries) {
      const before = entries.map(([key]) => [key, localStorage.getItem(key)]);
      let written = 0;
      try {
        for (const [key, value] of entries) {
          if (value == null) localStorage.removeItem(key);
          else localStorage.setItem(key, JSON.stringify(value));
          written++;
        }
      } catch (error) {
        const changed = before.slice(0, written);
        for (const [key] of changed) localStorage.removeItem(key);
        for (const [key, value] of changed) if (value !== null) localStorage.setItem(key, value);
        throw error;
      }
      for (const [key] of entries) temporary.delete(key);
    },
  };
})();

const Library = (() => {
  const keys = {
    current: 'current.v2',
    games: 'games.v2',
    preferences: 'preferences.v1',
    solved: 'puzzles.v2',
    stats: 'stats.v1',
    drills: 'drills.v1',
    size: 'boardSize.v2',
    flip: 'flipped.v1',
    training: 'training.v1',
    repertoire: 'repertoire.v1',
    searches: 'searches.v1',
    collections: 'collections.v1',
    analysis: 'analysis.v1',
  };
  const key = (name) => 'quietKnight.' + keys[name];
  const read = (name, otherwise) => QKStorage.read(key(name), otherwise);
  const write = (name, value) => QKStorage.write(key(name), value);
  const list = (name) => {
    if (name === 'games' && typeof Vault !== 'undefined') return Vault.list();
    const data = read(name, []);
    return Array.isArray(data) ? data.filter((item) => item && typeof item === 'object') : [];
  };
  function upsert(name, item, limit) {
    return write(name, [item, ...list(name).filter((s) => s.id !== item.id)].slice(0, limit));
  }
  function archive(session, edited = false) {
    if (
      !session.moves.length &&
      !session.end &&
      (session.startFen === Rules.start || (session.chess960 && Chess960.isStart(session.startFen))) &&
      !session.study?.lines.length &&
      !Object.keys(session.study?.notes || {}).length
    )
      return;
    const data = session.serialize();
    if (typeof Vault === 'undefined') return upsert('games', data, Infinity);
    const existing = Vault.find(data.id);
    if (existing) {
      data.collection = existing.collection;
      if (existing.pgn === data.pgn && !edited) data.study = existing.study ?? data.study;
    }
    return Vault.save(data);
  }
  function record(session, report) {
    const relevant = report.rows.filter(
      (row) => session.mode === 'local' || row.move.color === session.color,
    );
    if (!relevant.length) return;
    const mistakes = relevant.filter((r) => r.loss >= 80);
    const counts = {};
    for (const row of mistakes) counts[row.theme] = (counts[row.theme] || 0) + 1;
    upsert(
      'stats',
      {
        id: session.id,
        accuracy: Analysis.accuracy(relevant),
        counts,
        openingMistakes: report.rows
          .slice(0, 20)
          .flatMap((r, i) => (r.loss >= 80 ? [{ i, theme: r.theme, best: r.best }] : [])),
        plies: relevant.length,
        date: new Date().toISOString(),
        mode: session.mode,
        imported: session.imported,
        chess960: session.chess960,
      },
      100,
    );
    const exercises = list('drills');
    for (const row of mistakes.sort((a, b) => b.loss - a.loss).slice(0, 3)) {
      if (!row.best || !row.verified) continue;
      const id =
        (session.chess960 ? '960-' : '') +
        (session.imported ? 'study-' : 'retry-') +
        row.fen.split(' ').slice(0, 4).join(' ');
      if (exercises.some((item) => item.id === id)) continue;
      exercises.unshift({
        id,
        imported: session.imported,
        chess960: session.chess960,
        sourceId: session.id,
        fen: row.fen,
        title: row.theme,
        theme: 'From your games',
        prompt: Rules.color(row.move.color) + ' to move. Improve on ' + row.move.san + '.',
        line: [row.best],
        answer: row.line,
        objective: 'retry',
        due: 0,
        repetitions: 0,
      });
    }
    // Retain explicitly saved puzzles even after many automatic reviews.
    let automatic = 0;
    write(
      'drills',
      exercises.filter((d) => d.manual || ++automatic <= 60),
    );
  }
  function practice(id, solved) {
    const drills = list('drills');
    const card = drills.find((item) => item.id === id);
    if (!card) return;
    card.repetitions = solved ? card.repetitions + 1 : 0;
    card.due = solved ? Date.now() + 86400000 * Math.min(30, 2 ** (card.repetitions - 1)) : 0;
    write('drills', drills);
    return card.due;
  }
  function restore(settings) {
    QKStorage.replace(Object.entries(settings).map(([name, value]) => [key(name), value]));
  }
  return {
    read,
    write,
    list,
    archive,
    record,
    practice,
    restore,
    remove: (name) => QKStorage.remove(key(name)),
  };
})();
