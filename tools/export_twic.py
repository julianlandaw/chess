"""Make one private, seekable Quiet Knight file from the indexed TWIC database."""

from array import array
from collections import Counter, defaultdict
import gzip
from itertools import groupby
import json
import re
import sqlite3
import struct
import sys
import unicodedata

from fetch_twic import DATA
from index_twic import BLOCK, STRIDE
from build_positions import GROUP, build as build_positions

# The browser can filter a player's entire career without opening any scores.
# These fields are also used for browsing a whole week, in the original game order.
FIELDS = 'id, white, black, event, played, round, result, eco'
WHITE_ELO = re.compile(rb'\[WhiteElo "(\d{1,4})"\]')
BLACK_ELO = re.compile(rb'\[BlackElo "(\d{1,4})"\]')
CHESS960 = re.compile(rb'\[Variant "(?:chess[ -]*960|fischer[ -]*random(?:[ -]*chess)?)"\]', re.I)
SETUP = re.compile(rb'\[FEN "([^"]+)"\]')


def write_page(output, items):
    start = output.tell()
    data = json.dumps(items, ensure_ascii=False, separators=(',', ':')).encode()
    output.write(gzip.compress(data, compresslevel=2, mtime=0))
    return [start, output.tell() - start]


def name_prefix(name):
    text = unicodedata.normalize('NFD', name.lower())
    return ''.join(c for c in text if c.isalnum())[:2]


def read_openings(db, indexes):
    """The local index ends with opening code and move count pairs in game ID order."""
    openings, sizes = {}, {}
    for base, path in indexes.items():
        with path.open('rb') as source:
            source.seek(65536 * 4)
            count, = struct.unpack('<I', source.read(4))
            moves = 65537 * 4 + count * 8
            end = moves + count * 2
            sizes[base] = (moves, end)
            source.seek(end)
            for issue, games in db.execute(
                'SELECT number,games FROM issues WHERE number>=? AND number<? ORDER BY number',
                (base, base + GROUP),
            ):
                codes = array('H')
                codes.fromfile(source, games * 2)
                if sys.byteorder != 'little':
                    codes.byteswap()
                openings[issue] = codes
            if source.read(1):
                raise ValueError(f'Unexpected opening data in {path}')
    return openings, sizes


def export(db, output, position_folder):
    # Each score block is independently compressed. A browser reads one block
    # with File.slice() when the user reviews, saves or downloads a game.
    weeks, ratings, chess960 = {}, {}, {}
    indexes = build_positions(db, position_folder)
    openings, sizes = read_openings(db, indexes)

    def rated(row, side=None):
        issue, index = divmod(row[0], STRIDE)
        table = ratings[issue]
        codes = openings[issue]
        return (*row, table[index * 2], table[index * 2 + 1], side, codes[index * 2], codes[index * 2 + 1])

    for number, count in db.execute('SELECT number, games FROM issues ORDER BY number'):
        base = number * STRIDE
        positions = []
        ratings[number] = array('H')
        for first, packed in db.execute(
            'SELECT first_id, pgn_gzip FROM scores WHERE first_id>=? AND first_id<? ORDER BY first_id',
            (base, base + STRIDE),
        ):
            if first != base + len(positions) * BLOCK:
                raise ValueError(f'Missing score block for issue {number}')
            positions.append(output.tell())
            output.write(packed)
            for offset, pgn in enumerate(gzip.decompress(packed).split(b'\0')):
                # These scores are excluded from the standard position postings.
                if b'[Variant ' in pgn and CHESS960.search(pgn):
                    fen = SETUP.search(pgn)
                    chess960[first + offset] = fen[1].decode('ascii') if fen else ''
                for pattern in (WHITE_ELO, BLACK_ELO):
                    match = pattern.search(pgn)
                    ratings[number].append(int(match[1]) if match else 0)
        positions.append(output.tell())
        games = db.execute(f'SELECT {FIELDS} FROM games WHERE issue=? ORDER BY id', (number,)).fetchall()
        if len(games) != count or len(positions) != (count + BLOCK - 1) // BLOCK + 1:
            raise ValueError(f'Incomplete issue {number}')
        weeks[number] = [count, write_page(output, [rated(row) for row in games]), positions]
    if not weeks:
        raise ValueError('No issues to export')
    print(f'Wrote {len(weeks)} issues. Building player directory…', flush=True)

    # SQLite merges the two ordered indexes. Retain all recorded spellings under
    # one FIDE ID. Where an ID is missing, use only the exact recorded name.
    rows = db.execute(f"""
        SELECT white_key AS player, white AS name, 'w', {FIELDS} FROM games
        UNION ALL
        SELECT black_key, black, 'b', {FIELDS} FROM games WHERE black_key != white_key
        ORDER BY player, id
    """)
    directory = defaultdict(list)
    players = 0
    for key, group in groupby(rows, lambda row: row[0]):
        aliases = Counter()
        games = []
        for row in group:
            aliases[row[1]] += 1
            games.append(rated(row[3:], row[2]))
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
    positions, next_moves = {}, {}
    for base, path in indexes.items():
        positions[base] = output.tell()
        moves, remaining = sizes[base]
        next_moves[base] = output.tell() + moves
        with path.open('rb') as source:
            while remaining:
                block = source.read(min(remaining, 1024 * 1024))
                if not block:
                    raise ValueError(f'Truncated index in {path}')
                output.write(block)
                remaining -= len(block)
    # Last 12 bytes identify this format and locate its small top-level index.
    _, size = write_page(output, dict(weeks=weeks, players=players, buckets=buckets, positions=positions,
                                      chess960=chess960, nextMoves=next_moves, stride=STRIDE, block=BLOCK))
    output.write(struct.pack('<I8s', size, b'QKTWIC01'))
    print(f'{players:,} player records. {output.tell():,} bytes.', flush=True)


def main():
    db = sqlite3.connect((DATA / 'twic.sqlite3').as_uri() + '?mode=ro', uri=True)
    db.execute('PRAGMA mmap_size = 2147483648')
    db.execute('BEGIN')
    target = DATA / 'twic.qkdb'
    temp = target.with_suffix('.part')
    with temp.open('wb') as output:
        export(db, output, DATA / 'positions-index')
    db.close()
    temp.replace(target)
    print(f'Open {target} under Games → The Week in Chess.')


if __name__ == '__main__':
    main()
