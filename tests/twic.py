"""Exercise the actual builder and produce a small, synthetic browser fixture."""

from pathlib import Path
import sys
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from export_twic import export
from index_twic import connect, index_issue, index_players


def game(white, black, wk, bk, year, round_no):
    return f'''[Event "Quiet Knight Open"]
[Site "Test"]
[Date "{year}.01.01"]
[Round "{round_no}"]
[White "{white}"]
[Black "{black}"]
[WhiteFideId "{wk}"]
[BlackFideId "{bk}"]
[WhiteElo "2280"]
[BlackElo "2395"]
[ECO "C20"]
[Result "1-0"]

1. e4 e5 2. Nf3 1-0'''


def build(output):
    with tempfile.TemporaryDirectory() as d:
        db = connect(Path(d) / 'fixture.sqlite3')
        zip_path = Path(d) / 'twic.zip'
        with zipfile.ZipFile(zip_path, 'w') as z:
            games = [game('Café,A', 'Bishop,B', 12345, 54321, 2012, i + 1) for i in range(65)]
            games[0] = games[0].replace(
                '[ECO', '[Variant "chess 960"]\n[SetUp "1"]\n'
                '[FEN "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w KQkq - 0 1"]\n[ECO',
            ).replace('Nf3', 'Nd3')
            text = '\n\n\t'.join(games).replace('Open"]', 'Open"] ').replace('\n', '\r\n')
            z.writestr('a.PGN', text.encode('cp1252'))
        assert index_issue(db, 920, zip_path) == 65
        assert index_issue(db, 920, zip_path) == 0
        index_players(db)
        # Five draws sit beyond the first 500 results in newest-first searches.
        with zipfile.ZipFile(zip_path, 'w') as z:
            scores = []
            for i in range(505):
                pgn = game('Rook,R', 'Knight,N', 60001, 60002, 2013, i + 1)
                pgn = pgn.replace('e4 e5', 'd4 d5').replace('2395', '1900')
                if i < 5:
                    pgn = (pgn.replace('Quiet Knight Open', 'Spring Finals').replace('1-0', '1/2-1/2')
                           .replace('2280', '2000').replace('1900', '?').replace('d5', 'Nf6'))
                    if i == 0:
                        pgn = pgn.replace(' Nf6 2. Nf3', '')
                    if i == 1:
                        # Revisit the board after d4 and play a different reply.
                        pgn = pgn.replace('2. Nf3', '2. Nf3 Ng8 3. Ng1 d5')
                scores.append(pgn)
            z.writestr('c.pgn', '\n\n'.join(scores))
        assert index_issue(db, 921, zip_path) == 505
        with zipfile.ZipFile(zip_path, 'w') as z:
            z.writestr('b.pgn', game('Bishop,B', 'Cafe,Alice', 54321, 12345, 2026, 1))
        assert index_issue(db, 1675, zip_path) == 1
        assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
        assert db.execute('SELECT count(*) FROM scores').fetchone() == (11,)
        assert db.execute("SELECT count(*) FROM games WHERE white_key='12345' OR black_key='12345'").fetchone() == (66,)
        with output.open('wb') as stream:
            export(db, stream, Path(d) / 'index')
        db.close()


if __name__ == '__main__':
    build(Path(sys.argv[1]))
