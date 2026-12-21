// Optional integrity check on a private portable export. Reads one metadata
// page and one sample score per week, without loading the archive into RAM.
import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import assert from 'node:assert/strict';

for (const name of ['chess', 'chess960', 'game', 'database', 'positions', 'twic']) {
  runInThisContext(readFileSync(new URL('../docs/' + name + '.js', import.meta.url), 'utf8'), {
    filename: name + '.js',
  });
}
const fd = openSync(process.argv[2] || 'twic-data/twic.qkdb', 'r');
const size = fstatSync(fd).size;
// Node 22's file-backed Blob can truncate offsets at 4 GiB. Model File.slice
// with explicit file offsets, retaining the browser's gzip and query code.
const file = {
  size,
  slice(start, end = size) {
    if (start < 0) start += size;
    const buffer = Buffer.alloc(end - start);
    assert.equal(readSync(fd, buffer, 0, buffer.length, start), buffer.length);
    return new Blob([buffer]);
  },
};
try {
  const archive = await TwicArchive.open(file);
  let games = 0,
    indexed = 0,
    checked = 0;
  for (const issue of archive.issues) {
    const [count, location] = archive.index.weeks[issue];
    const rows = await archive.page(location);
    assert.equal(rows.length, count);
    for (const [i, row] of rows.entries()) {
      assert.equal(row[0], issue * archive.index.stride + i);
      assert.ok(Number.isInteger(row[12]), 'Missing game length in issue ' + issue);
      if (row[12]) indexed++;
      games++;
    }
    const row = rows.findLast((row) => row[12] > 0);
    if (row) {
      const entry = archive.entry(row);
      const score = Rules.mainline(await entry.readPgn());
      assert.equal(Math.ceil(score.words.length / 2), entry.moveCount, 'Wrong length for ' + entry.id);
      assert.ok(!Rules.chess960(score.headers));
      checked++;
    }
  }
  assert.equal(games, archive.count);
  assert.ok(indexed > 0);
  const issue = archive.issues[0];
  const position = PositionSearch.key(Rules.parse('1.e4 e5').game);
  let matches = 0;
  for await (const row of archive.positionRows('', issue, { position }, new AbortController().signal)) {
    if (!matches) {
      const pgn = await archive.entry(row).readPgn();
      const { words, headers } = Rules.mainline(pgn);
      const ply = PositionSearch.find(headers.get('FEN') || Rules.start, words, position);
      assert.ok(ply >= 0);
      assert.equal(row[11], PositionSearch.moveTable(position).code(words[ply]));
    }
    matches++;
  }
  const directory = archive.index.chess960;
  const variantKeys = Object.keys(directory || {});
  if (variantKeys.length) {
    const key = Number(variantKeys.find((k) => directory[k]));
    const week = Math.floor(key / archive.index.stride);
    const target = PositionSearch.key(Rules.position(directory[key], true));
    const signal = new AbortController().signal;
    let found = false;
    for await (const row of archive.chess960Rows('', week, { position: target }, signal)) {
      if (row[0] !== key) continue;
      const game = archive.entry(row);
      const { headers, words } = Rules.mainline(await game.readPgn());
      assert.ok(game.chess960 && Rules.chess960(headers));
      assert.equal(row[11], PositionSearch.moveTable(target).code(words[0]));
      found = true;
      break;
    }
    assert.ok(found, 'Chess960 starting board missing from the archive');
    const keys = new Set();
    for await (const row of archive.chess960Rows('', 0, {}, signal)) keys.add(String(row[0]));
    assert.deepEqual(keys, new Set(variantKeys));
  }
  console.log({
    chess960: variantKeys.length,
    issues: archive.issues.length,
    games,
    indexed,
    sampledScores: checked,
    issue,
    matchesAfterE4E5: matches,
  });
} finally {
  closeSync(fd);
}
