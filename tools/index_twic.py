"""Incrementally index personal TWIC downloads in SQLite, preserving the PGNs."""

import argparse
import gzip
import re
import sqlite3
import time
import zlib

from fetch_twic import DATA, read_pgn

STRIDE = 100000
BLOCK = 64
HEADER = re.compile(r'^\[(\w+)\s+"(.*)"\s*\][ \t]*$', re.M)
SCHEMA = """
CREATE TABLE IF NOT EXISTS issues(
    number INTEGER PRIMARY KEY, games INTEGER NOT NULL, zip_crc INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS games(
    id INTEGER PRIMARY KEY, issue INTEGER NOT NULL, white TEXT, black TEXT, event TEXT,
    played TEXT, round TEXT, result TEXT, eco TEXT, white_key TEXT, black_key TEXT
);
CREATE INDEX IF NOT EXISTS by_issue ON games(issue);
CREATE TABLE IF NOT EXISTS scores(first_id INTEGER PRIMARY KEY, pgn_gzip BLOB NOT NULL);
"""


def connect(path):
    db = sqlite3.connect(path)
    db.execute('PRAGMA cache_size = -131072')
    db.execute('PRAGMA mmap_size = 1073741824')
    db.execute('PRAGMA temp_store = MEMORY')
    db.executescript(SCHEMA)
    return db


def index_players(db):
    # Build both secondary indexes in bulk on first import. Later weeks update them incrementally.
    db.execute('CREATE INDEX IF NOT EXISTS by_white ON games(white_key)')
    db.execute('CREATE INDEX IF NOT EXISTS by_black ON games(black_key)')


def player(tags, side):
    name = tags.get(side) or '?'
    fide = tags.get(side + 'FideId', '').strip().lstrip('0')
    return name, fide if fide.isdecimal() else '~' + name.casefold()


def records(raw):
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp1252', errors='replace')
    text = text.replace('\r\n', '\n').replace('\r', '\n')
    for pgn in re.split(r'^[ \t]*(?=\[Event\s+")', text, flags=re.M):
        pgn = pgn.strip()
        if not pgn:
            continue
        tags = dict(HEADER.findall(pgn.partition('\n\n')[0]))
        if not all(key in tags for key in ('Event', 'White', 'Black')):
            raise ValueError('Missing game headers in ' + repr(pgn[:150]))
        white, wk = player(tags, 'White')
        black, bk = player(tags, 'Black')
        yield pgn, (white, black, tags['Event'], tags.get('Date', ''), tags.get('Round', ''),
                    tags.get('Result', '*'), tags.get('ECO', ''), wk, bk)


def index_issue(db, number, path):
    crc = zlib.crc32(path.read_bytes())
    if db.execute('SELECT 1 FROM issues WHERE number=? AND zip_crc=?', (number, crc)).fetchone():
        return 0
    raw = read_pgn(path)
    base = number * STRIDE
    rows, scores = [], []
    for i, (pgn, fields) in enumerate(records(raw)):
        rows.append((base + i, number, *fields))
        scores.append(pgn)
    if not 0 < len(rows) < STRIDE or len(rows) != raw.count(b'[White "'):
        raise ValueError(f'Unexpected PGN count for issue {number}')
    # Each issue commits atomically. A changed ZIP replaces just that issue.
    with db:
        db.execute('DELETE FROM games WHERE issue=?', (number,))
        db.execute('DELETE FROM scores WHERE first_id>=? AND first_id<?', (base, base + STRIDE))
        db.executemany('INSERT INTO games VALUES (?,?,?,?,?,?,?,?,?,?,?)', rows)
        for start in range(0, len(scores), BLOCK):
            packed = '\0'.join(scores[start:start + BLOCK]).encode()
            db.execute('INSERT INTO scores VALUES (?,?)',
                       (base + start, gzip.compress(packed, compresslevel=4, mtime=0)))
        db.execute('INSERT OR REPLACE INTO issues VALUES (?,?,?)', (number, len(rows), crc))
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--first', type=int, default=920)
    parser.add_argument('--last', type=int)
    parser.add_argument('--wait', action='store_true', help='Wait for new ZIPs while downloading')
    args = parser.parse_args()
    folder = DATA / 'zips'
    available = [int(p.stem[4:-1]) for p in folder.glob('twic*g.zip')]
    if not available:
        parser.error('Run tools/fetch_twic.py first')
    build(args.first, args.last or max(available), args.wait)


def build(first, last, wait=False):
    folder = DATA / 'zips'
    db = connect(DATA / 'twic.sqlite3')
    for number in range(first, last + 1):
        path = folder / f'twic{number}g.zip'
        while wait and not path.exists() and not (folder / f'twic{number+1}g.zip').exists():
            time.sleep(1)
        if not path.exists():
            raise FileNotFoundError(f'Missing issue {number}. Resume the download first.')
        count = index_issue(db, number, path)
        if count:
            print(f'TWIC {number}   {count:,} games', flush=True)
    index_players(db)
    issues, games = db.execute('SELECT count(*), sum(games) FROM issues').fetchone()
    print(f'Indexed {games:,} games from {issues} issues.')
    db.close()


if __name__ == '__main__':
    main()
