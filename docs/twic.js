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
    const hits = await this.candidates(input);
    if (!hits.length) throw Error('No player found. Try a surname or FIDE ID with at least two characters.');
    if (hits.length > 40 || hits.reduce((n, h) => n + h.count, 0) > 50000)
      throw Error('Many players match. Choose a suggestion or enter a FIDE ID.');
    const games = new Map();
    for (const hit of hits) {
      if (signal.aborted) throw signal.reason;
      for (const row of await this.page(hit.page)) {
        if (!issue || Math.floor(row[0] / this.index.stride) === issue) games.set(row[0], row);
      }
    }
    const label = hits.length === 1 ? hits[0].label : input + ' · ' + hits.length + ' player records';
    return {
      label: (issue ? 'TWIC ' + issue : 'TWIC') + ' · ' + label,
      games: [...games.values()].sort((a, b) => b[0] - a[0]).map((row) => this.entry(row)),
    };
  }

  entry([key, white, black, event, date, round, result, eco]) {
    const issue = Math.floor(key / this.index.stride);
    const number = key % this.index.stride;
    const name = white + ' vs ' + black;
    const details = [date, event, round && round !== '?' && 'Round ' + round, eco, 'TWIC ' + issue]
      .filter(Boolean)
      .join(' · ');
    return {
      id: 'twic-' + issue + '-' + (number + 1),
      name,
      result,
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
        issue.append(new Option(n + ' · ' + count.toLocaleString() + ' games', n));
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
    issue.options[0].textContent =
      query || !archive ? 'All issues for a player' : 'Latest issue · ' + archive.issues[0];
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
