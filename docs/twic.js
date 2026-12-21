// Read the user's private archive in place. Only small, independently compressed
// sections of the file are needed for a lookup. See tools/export_twic.py.
class TwicArchive {
  static async open(file) {
    if (typeof DecompressionStream === 'undefined')
      throw Error('Open this database in a browser with gzip support.');
    const tail = await file.slice(-12).arrayBuffer();
    if (new TextDecoder().decode(tail.slice(4)) !== 'QKTWIC01')
      throw Error('Choose the twic.qkdb file created by Quiet Knight.');
    const size = new DataView(tail).getUint32(0, true);
    const archive = new TwicArchive();
    archive.file = file;
    archive.index = await archive.page([file.size - 12 - size, size]);
    archive.issues = Object.keys(archive.index.weeks)
      .map(Number)
      .sort((a, b) => b - a);
    if (!archive.issues.length || !archive.index.block || !archive.index.stride)
      throw Error('The TWIC index is incomplete.');
    archive.count = archive.issues.reduce((n, i) => n + archive.index.weeks[i][0], 0);
    return archive;
  }

  async read(start, size) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(size) ||
      start < 0 ||
      size <= 0 ||
      size > 16000000 ||
      start + size > this.file.size - 12
    )
      throw Error('Invalid TWIC database offset.');
    const stream = this.file
      .slice(start, start + size)
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }

  async page(location) {
    return JSON.parse(await this.read(...location));
  }

  async candidates(input) {
    const text = GameDatabase.normalize(input.trim());
    const id = text.match(/(?:^| · )(\d+)$/)?.[1];
    const words = text.match(/[\p{L}\p{N}]+/gu) || [];
    // Names in the source often use initials, e.g. Carlsen,M.
    const prefixes = new Set(
      (id ? [id] : words).filter((word) => word.length >= 2).map((word) => word.slice(0, 2)),
    );
    const hits = new Map();
    for (const prefix of prefixes) {
      const location = this.index.buckets[prefix];
      if (!location) continue;
      if (this.prefix !== prefix) {
        this.bucket = await this.page(location);
        this.prefix = prefix;
      }
      for (const [fide, names, count, page] of this.bucket) {
        const matches = id
          ? fide.startsWith(id)
          : names.some((name) => {
              const tokens = GameDatabase.normalize(name).match(/[\p{L}\p{N}]+/gu) || [];
              return words.every((word) =>
                tokens.some(
                  (token) =>
                    token.startsWith(word) ||
                    (words.length > 1 && token.length === 1 && word.startsWith(token)),
                ),
              );
            });
        if (!matches) continue;
        const label = names[0] + (fide ? ' · ' + fide : '');
        const result = { label, count, page };
        if (fide === id || label === input.trim()) return [result];
        hits.set(page[0], result);
      }
    }
    return [...hits.values()].sort((a, b) => b.count - a.count);
  }

  async search(input, issue, signal) {
    if (!input) {
      const selected = issue || this.issues[0];
      const rows = await this.page(this.index.weeks[selected][1]);
      return { label: 'TWIC ' + selected, games: rows.map((row) => this.entry(row)) };
    }
    const { label, rows } = await this.playerRows(input, issue, signal);
    return { label, games: rows.map((row) => this.entry(row)) };
  }

  async playerRows(input, issue, signal) {
    const hits = await this.candidates(input);
    if (!hits.length) throw Error('No player found. Try a surname or FIDE ID with at least two characters.');
    if (hits.length > 40 || hits.reduce((n, h) => n + h.count, 0) > 50000)
      throw Error('Many players match. Choose a suggestion or enter a FIDE ID.');
    const games = new Map();
    for (const hit of hits) {
      if (signal.aborted) throw signal.reason;
      for (const row of await this.page(hit.page)) {
        if (issue && Math.floor(row[0] / this.index.stride) !== issue) continue;
        if (games.has(row[0]) && row[10]) row[10] += games.get(row[0])[10];
        games.set(row[0], row);
      }
    }
    const label = hits.length === 1 ? hits[0].label : input + ' · ' + hits.length + ' player records';
    return {
      label: (issue ? 'TWIC ' + issue : 'TWIC') + ' · ' + label,
      rows: [...games.values()].sort((a, b) => b[0] - a[0]),
    };
  }

  // The standard position index excludes variants. Narrow to tagged scores
  // here and replay them only when a board has been supplied.
  async *chess960Rows(player, issue, filters, signal) {
    const { chess960, stride } = this.index;
    const target = filters.position;
    const moves = target && PositionSearch.moveTable(target);
    const keys = Object.keys(chess960)
      .map(Number)
      .reverse()
      .filter((k) => !issue || Math.floor(k / stride) === issue);
    const rows = player
      ? (await this.playerRows(player, issue, signal)).rows
      : await this.rowsForKeys(keys, signal);
    const starts = new Map();
    for (const row of rows) {
      signal.throwIfAborted();
      if (!Object.hasOwn(chess960, row[0]) || !this.accepts(row, filters)) continue;
      row[11] = -1;
      if (target) {
        const fen = chess960[row[0]];
        if (!fen) continue;
        if (!starts.has(fen)) {
          try {
            starts.set(fen, Rules.position(fen, true).fen());
          } catch {
            starts.set(fen, null);
          }
        }
        const start = starts.get(fen);
        if (!start) continue;
        // Lost castling rights cannot be restored.
        if ([...target.split(' ')[2].replace('-', '')].some((file) => !start.split(' ')[2].includes(file)))
          continue;
        const score = await this.entry(row).readPgn();
        try {
          const { words } = Rules.mainline(score);
          const ply = PositionSearch.find(start, words, target);
          if (ply < 0) continue;
          row[11] = moves.code(words[ply]);
        } catch {
          continue;
        }
      }
      yield row;
    }
  }

  async *filteredWeeks(filters, signal) {
    for (const issue of this.issues) {
      signal.throwIfAborted();
      const rows = await this.page(this.index.weeks[issue][1]);
      for (const row of rows.reverse()) {
        if (this.accepts(row, filters)) yield row;
      }
    }
  }

  accepts(row, filters) {
    if (filters.variantFilter === 'standard' && Object.hasOwn(this.index.chess960, row[0])) return false;
    return (
      PositionSearch.accepts(
        { result: row[6], whiteElo: row[8], blackElo: row[9], side: row[10] },
        filters,
      ) &&
      GameDatabase.matches(
        { white: row[1], black: row[2], event: row[3], date: row[4], eco: row[7] },
        filters,
      )
    );
  }

  // Each group stores 65,536 bucket offsets, 8-byte postings in game ID order
  // and (in newer files) a 2-byte next move per posting. Read one bucket.
  async *positionRows(input, issue, filters, signal) {
    const { stride, weeks, positions } = this.index;
    const { bucket, high, low } = PositionSearch.fingerprint(filters.position);
    let playerGames;
    if (input) {
      const { rows } = await this.playerRows(input, issue, signal);
      playerGames = new Map(rows.filter((row) => this.accepts(row, filters)).map((row) => [row[0], row]));
      if (!playerGames.size) return;
    }
    for (const base of Object.keys(positions)
      .map(Number)
      .sort((a, b) => b - a)) {
      if (issue && (issue < base || issue >= base + 64)) continue;
      signal.throwIfAborted();
      const offset = positions[base];
      const start = offset + 4 * bucket;
      const limits = new DataView(await this.file.slice(start, start + 8).arrayBuffer());
      const first = limits.getUint32(0, true),
        last = limits.getUint32(4, true);
      if (last < first || last - first > 64 * stride) throw Error('Invalid TWIC position index.');
      if (first === last) continue;
      const data = offset + 65537 * 4;
      const records = new DataView(await this.file.slice(data + first * 8, data + last * 8).arrayBuffer());
      const moves = this.index.nextMoves?.[base];
      const next =
        moves === undefined
          ? null
          : new DataView(await this.file.slice(moves + first * 2, moves + last * 2).arrayBuffer());
      let current, rows;
      for (let index = last - first - 1; index >= 0; index--) {
        const i = index * 8;
        if (records.getUint32(i + 4, true) !== high || records.getUint8(i + 3) !== low) continue;
        const key = base * stride + (records.getUint32(i, true) & 0xffffff);
        const week = Math.floor(key / stride);
        if (issue && issue !== week) continue;
        if (!playerGames && week !== current) {
          signal.throwIfAborted();
          rows = await this.page(weeks[week][1]);
          current = week;
        }
        const row = playerGames ? playerGames.get(key) : rows[key % stride];
        if (!row || (!playerGames && !this.accepts(row, filters))) continue;
        // Replace the opening move with the continuation at this exact position.
        row[11] = next?.getUint16(index * 2, true);
        yield row;
      }
    }
  }

  // Matching keys arrive in issue order. Read each week's metadata only once per batch.
  async rowsForKeys(keys, signal) {
    const rows = [];
    let current, week;
    for (const key of keys) {
      const issue = Math.floor(key / this.index.stride);
      if (current !== issue) {
        signal.throwIfAborted();
        week = await this.page(this.index.weeks[issue][1]);
        current = issue;
      }
      rows.push(week[key % this.index.stride]);
    }
    return rows;
  }

  entry([key, white, black, event, date, round, result, eco, whiteElo, blackElo, side, nextMove, moveCount]) {
    const issue = Math.floor(key / this.index.stride);
    const number = key % this.index.stride;
    const name = white + ' vs ' + black;
    const fen = this.index.chess960?.[key];
    const chess960 = fen !== undefined;
    const number960 = fen ? Chess960.number(fen) : undefined;
    const details = [
      chess960 && 'Chess960' + (number960 === undefined ? '' : ' #' + number960),
      date,
      event,
      round && round !== '?' && 'Round ' + round,
      eco,
      'TWIC ' + issue,
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      id: 'twic-' + issue + '-' + (number + 1),
      key,
      chess960,
      white,
      black,
      event,
      date,
      eco,
      whiteElo,
      blackElo,
      side,
      nextMove,
      moveCount,
      name,
      result,
      month: GameDatabase.monthKey(date),
      details,
      search: GameDatabase.normalize(name + ' ' + details),
      readPgn: () => this.pgn(issue, number),
    };
  }

  async pgn(issue, number) {
    const positions = this.index.weeks[issue][2];
    const i = Math.floor(number / this.index.block);
    const start = positions[i];
    if (this.blockStart !== start) {
      this.blockGames = (await this.read(start, positions[i + 1] - start)).split('\0');
      this.blockStart = start;
    }
    const game = this.blockGames[number % this.index.block];
    if (!game) throw Error('Missing PGN in the TWIC database.');
    return game;
  }
}

function bindTwic() {
  const state = {};
  const picker = $('twicFile'),
    input = $('twicName'),
    issue = $('twicIssue');
  const status = $('twicStatus'),
    options = $('twicPlayers');
  let timer;
  picker.onchange = async () => {
    const file = picker.files[0];
    state.archive = null;
    options.replaceChildren();
    issue.options.length = 1;
    if (!file) {
      status.textContent = 'Choose twic-data/twic.qkdb.';
      return;
    }
    status.textContent = 'Opening index…';
    try {
      const archive = await TwicArchive.open(file);
      if (picker.files[0] !== file) return;
      state.archive = archive;
      for (const n of archive.issues) {
        const count = archive.index.weeks[n][0];
        const latest = n === archive.issues[0] ? 'Latest · ' : '';
        issue.append(new Option(latest + n + ' · ' + count.toLocaleString() + ' games', n));
      }
      status.textContent =
        archive.count.toLocaleString() +
        ' games across ' +
        archive.issues.length +
        ' issues. Stored on this device.';
      input.dispatchEvent(new Event('input'));
    } catch (err) {
      if (picker.files[0] === file) status.textContent = err.message;
    }
  };
  input.oninput = () => {
    clearTimeout(timer);
    const query = input.value.trim();
    const archive = state.archive;
    options.replaceChildren();
    if (!archive || query.length < 2) return;
    timer = setTimeout(async () => {
      try {
        const hits = await archive.candidates(query);
        if (archive !== state.archive || input.value.trim() !== query) return;
        for (const hit of hits.slice(0, 20))
          options.append(new Option(hit.count.toLocaleString() + ' games', hit.label));
      } catch {
        status.textContent = 'Could not read the player index. Reopen the database.';
      }
    }, 180);
  };
  return state;
}
