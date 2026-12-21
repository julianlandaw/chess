"""Build position postings in bounded batches. Reuse unchanged batches on weekly updates."""

import gzip
import os
from pathlib import Path
import sqlite3
import subprocess
import zlib

from fetch_twic import DATA
from index_twic import STRIDE

TOOLS = Path(__file__).resolve().parent
GROUP = 64


def compile_indexer(folder):
    exe = folder / ('positions.exe' if os.name == 'nt' else 'positions')
    src = TOOLS / 'positions.cpp'
    if not exe.exists() or exe.stat().st_mtime < max(src.stat().st_mtime, (TOOLS / 'vendor/chess.hpp').stat().st_mtime):
        subprocess.run([os.environ.get('CXX', 'c++'), '-std=c++17', '-O3', '-DNDEBUG',
                        str(src), '-o', str(exe)], check=True)
    return exe


def build(db, folder):
    folder.mkdir(parents=True, exist_ok=True)
    exe = compile_indexer(folder)
    batches = {}
    for number, crc in db.execute('SELECT number,zip_crc FROM issues ORDER BY number'):
        batches.setdefault(number // GROUP * GROUP, []).append((number, crc))
    for base, checksums in batches.items():
        target = folder / f'{base}.idx'
        stamp = target.with_suffix('.stamp')
        version = 'lengths-1-' + str(zlib.crc32(str(checksums).encode()))
        if (target.exists() and stamp.exists() and stamp.read_text() == version
                and target.stat().st_mtime >= exe.stat().st_mtime):
            continue
        print(f'Indexing positions for issues {checksums[0][0]}–{checksums[-1][0]}', flush=True)
        temp = target.with_suffix('.part')
        with temp.open('wb') as stream, subprocess.Popen(
            [str(exe)], stdin=subprocess.PIPE, stdout=stream
        ) as process:
            with process.stdin as pipe:
                for first, blob in db.execute(
                    'SELECT first_id,pgn_gzip FROM scores WHERE first_id>=? AND first_id<? ORDER BY first_id',
                    (base * STRIDE, (base + GROUP) * STRIDE),
                ):
                    for i, pgn in enumerate(gzip.decompress(blob).split(b'\0')):
                        pipe.write(str(first + i - base * STRIDE).encode() + b'\n' + pgn + b'\0')
            if process.wait():
                raise RuntimeError(f'Position indexer exited with {process.returncode}')
        temp.replace(target)
        stamp.write_text(version)
    return {base: folder / f'{base}.idx' for base in batches}


if __name__ == '__main__':
    build(sqlite3.connect(DATA / 'twic.sqlite3'), DATA / 'positions-index')
