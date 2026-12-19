"""Make one private, seekable Quiet Knight file from the indexed TWIC database."""

from collections import Counter, defaultdict
import gzip
from itertools import groupby
import json
import sqlite3
import struct
import unicodedata

from fetch_twic import DATA
from index_twic import BLOCK, STRIDE

# The browser can filter a player's entire career without opening any scores.
# These fields are also used for browsing a whole week, in the original game order.
FIELDS = 'id, white, black, event, played, round, result, eco'


def write_page(output, items):
    start = output.tell()
    data = json.dumps(items, ensure_ascii=False, separators=(',', ':')).encode()
    output.write(gzip.compress(data, compresslevel=2, mtime=0))
    return [start, output.tell() - start]


def name_prefix(name):
    text = unicodedata.normalize('NFD', name.lower())
    return ''.join(c for c in text if c.isalnum())[:2]


def export(db, output):
    # Each score block is independently compressed. A browser reads one block
    # with File.slice() when the user reviews, saves or downloads a game.
    weeks = {}
    for number, count in db.execute('SELECT number, games FROM issues ORDER BY number'):
        base = number * STRIDE
        positions = []
        for first, packed in db.execute(
            'SELECT first_id, pgn_gzip FROM scores WHERE first_id>=? AND first_id<? ORDER BY first_id',
            (base, base + STRIDE),
        ):
            if first != base + len(positions) * BLOCK:
                raise ValueError(f'Missing score block for issue {number}')
            positions.append(output.tell())
            output.write(packed)
        positions.append(output.tell())
        games = db.execute(f'SELECT {FIELDS} FROM games WHERE issue=? ORDER BY id', (number,)).fetchall()
        if len(games) != count or len(positions) != (count + BLOCK - 1) // BLOCK + 1:
            raise ValueError(f'Incomplete issue {number}')
        weeks[number] = [count, write_page(output, games), positions]
    if not weeks:
        raise ValueError('No issues to export')
    print(f'Wrote {len(weeks)} issues. Building player directory…', flush=True)

    # SQLite merges the two ordered indexes. Retain all recorded spellings under
    # one FIDE ID. Where an ID is missing, use only the exact recorded name.
    rows = db.execute(f"""
        SELECT white_key AS player, white AS name, {FIELDS} FROM games
        UNION ALL
        SELECT black_key, black, {FIELDS} FROM games WHERE black_key != white_key
        ORDER BY player, id
    """)
    directory = defaultdict(list)
    players = 0
    for key, group in groupby(rows, lambda row: row[0]):
        aliases = Counter()
        games = []
        for row in group:
            aliases[row[1]] += 1
            games.append(row[2:])
        names = [name for name, _ in aliases.most_common()]
        fide = '' if key.startswith('~') else key
        record = [fide, names, len(games), write_page(output, games)]
        prefixes = {name_prefix(name) for name in names}
        if fide:
            prefixes.add(fide[:2])
        for prefix in prefixes:
            directory[prefix].append(record)
        players += 1
    buckets = {prefix: write_page(output, records) for prefix, records in directory.items()}
    # Last 12 bytes identify this format and locate its small top-level index.
    _, size = write_page(output, dict(weeks=weeks, players=players, buckets=buckets,
                                      stride=STRIDE, block=BLOCK))
    output.write(struct.pack('<I8s', size, b'QKTWIC01'))
    print(f'{players:,} player records. {output.tell():,} bytes.', flush=True)


def main():
    db = sqlite3.connect((DATA / 'twic.sqlite3').as_uri() + '?mode=ro', uri=True)
    db.execute('PRAGMA mmap_size = 2147483648')
    db.execute('BEGIN')
    target = DATA / 'twic.qkdb'
    temp = target.with_suffix('.part')
    with temp.open('wb') as output:
        export(db, output)
    db.close()
    temp.replace(target)
    print(f'Open {target} under Games → The Week in Chess.')


if __name__ == '__main__':
    main()
