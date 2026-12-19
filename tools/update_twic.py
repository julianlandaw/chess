"""Refresh a personal TWIC library through the latest available issue."""

import export_twic
import fetch_twic
import index_twic


def main():
    first, last = fetch_twic.main()
    index_twic.build(first, last)
    target = fetch_twic.DATA / 'twic.qkdb'
    database = fetch_twic.DATA / 'twic.sqlite3'
    if target.exists() and target.stat().st_mtime_ns >= database.stat().st_mtime_ns:
        print('The portable database is up to date.')
    else:
        export_twic.main()


if __name__ == '__main__':
    main()
