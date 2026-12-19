"""Download The Week in Chess PGNs for personal use, one issue at a time."""

import argparse
import http.client
import io
from pathlib import Path
import re
import sys
import time
import zipfile

DATA = Path(__file__).resolve().parents[1] / 'twic-data'
HOST = 'theweekinchess.com'
HEADERS = {'User-Agent': 'QuietKnight/1.0 (personal PGN library, https://github.com/julianlandaw/chess)'}


def read_pgn(source):
    with zipfile.ZipFile(source) as archive:
        files = [item for item in archive.infolist() if item.filename.lower().endswith('.pgn')]
        if not files or sum(f.file_size for f in files) > 128 * 1024 * 1024:
            raise ValueError('Missing or oversized PGN')
        pgn = b'\n\n'.join(archive.read(f) for f in files)
        if b'[Event "' not in pgn or b'[White "' not in pgn:
            raise ValueError('No PGN headers found')
        return pgn


def download(connection, path):
    for attempt in range(4):
        try:
            connection.request('GET', path, headers=HEADERS)
            response = connection.getresponse()
            data = response.read(32 * 1024 * 1024 + 1)
            if response.status == 200 and len(data) <= 32 * 1024 * 1024:
                return data
            if response.status == 429:
                wait = max(60, int(response.getheader('Retry-After') or 60))
            elif response.status >= 500:
                wait = 3 * (2 ** attempt)
            else:
                raise ValueError(f'{path} returned HTTP {response.status} or exceeded 32 MiB')
            error = f'HTTP {response.status}'
        except (http.client.HTTPException, OSError) as exc:
            wait, error = 3 * (2 ** attempt), str(exc)
        connection.close()
        if attempt == 3:
            raise OSError(f'{path} failed after retries. {error}')
        print(f'{path} {error}. Retrying in {wait}s', flush=True)
        time.sleep(wait)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--first', type=int, default=920)
    parser.add_argument('--last', type=int, help='Default is the latest issue on the TWIC archive page')
    args = parser.parse_args()
    folder = DATA / 'zips'
    folder.mkdir(parents=True, exist_ok=True)
    connection = http.client.HTTPSConnection(HOST, timeout=45)
    last = args.last
    if last is None:
        listing = download(connection, '/twic')
        last = max(map(int, re.findall(rb'/zips/twic(\d+)g\.zip', listing)))
    if not 1 <= args.first <= last:
        parser.error('Expected 1 <= first <= last')
    failed = []
    for number in range(args.first, last + 1):
        dest = folder / f'twic{number}g.zip'
        if dest.exists():
            continue
        started = time.monotonic()
        try:
            data = download(connection, '/zips/' + dest.name)
            read_pgn(io.BytesIO(data))  # includes ZIP CRC checks
            temp = dest.with_suffix('.part')
            temp.write_bytes(data)
            temp.replace(dest)
            print(f'{number}/{last}  {len(data):,} bytes', flush=True)
        except (ValueError, zipfile.BadZipFile, OSError) as exc:
            failed.append(number)
            print(f'Issue {number} failed. {exc}', flush=True)
            if failed[-3:] == [number - 2, number - 1, number]:
                break
        time.sleep(max(0, 1 - (time.monotonic() - started)))
    connection.close()
    if failed:
        sys.exit(f'Failed issues {failed}. Re-run to resume.')
    print(f'Issues {args.first} through {last} downloaded.')
    return args.first, last


if __name__ == '__main__':
    main()
