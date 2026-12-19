"""Refresh a personal TWIC library through the latest available issue."""

import export_twic
import fetch_twic
import index_twic
from build_positions import TOOLS


def main():
    first, last = fetch_twic.main()
    index_twic.build(first, last)
    target = fetch_twic.DATA / 'twic.qkdb'
    database = fetch_twic.DATA / 'twic.sqlite3'
    sources = [database, TOOLS / 'export_twic.py', TOOLS / 'build_positions.py',
               TOOLS / 'positions.cpp', TOOLS / 'vendor/chess.hpp']
    if target.exists() and target.stat().st_mtime_ns >= max(path.stat().st_mtime_ns for path in sources):
        print('The portable database is up to date.')
    else:
        export_twic.main()


if __name__ == '__main__':
    main()
