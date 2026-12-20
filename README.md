# Quiet Knight

Quiet Knight is a browser chessboard for playing against Stockfish, playing locally with another person and studying your own games. The engine and pieces run locally. The app uses browser storage and needs no account or build step.

## Run locally

From the repository root, run the following command and open [Quiet Knight](http://localhost:8000/).

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Use HTTP or HTTPS so the browser can load the Stockfish web worker and WebAssembly file. The contents of `docs/` can also be served directly by a static host.

## Play and learn

- **Play** a two-player or computer game. Select a piece and destination, drag it, or navigate with the arrow keys and use Enter or Space. U and R undo and redo, F flips the board, and Escape clears the selection. Choose Q, R, B or N when promoting.
- **Practice** includes 13 tactical exercises, eight opening lines, five endgames against Stockfish and personal exercises. Openings teach one selected line per variation. A deviation can be a perfectly good chess move.
- **Review** any game or click a move in the ledger. Each numbered row shows White on the left and Black on the right. Select either move to see the position before it, then try another line. Analyze to see the graph, retry mistakes and reveal Stockfish’s preferred continuation. Positive evaluations favor White. Mate scores are separate from pawn scores.
- **Games** lets you search public archives or import a single PGN by pasting text or selecting a file. Review keeps the current game intact. Resume replaces the live position and archives the previous game. Download a PGN or copy it to the clipboard. Import retains the main line and tags, skipping comments, annotations and variations. The importer accepts up to 150 KB and 1,000 half-moves.
- **Progress** tracks completed lessons, computer results, recent accuracy and mistakes by theme. Local and imported games count both sides. Computer games count the human player’s moves.

Board and practice settings include FEN input, board themes, automatic orientation and optional adaptive difficulty. With adaptive strength on, starting another computer game raises or lowers the level by one after scoring at least 2½ or at most ½ out of the last three finished games at that level. A win earns one point and a draw earns half a point.

## Explore a position with Stockfish

Switch on **Live Stockfish** at any position, including the starting board. The evaluation bar follows the best line. Stockfish shows up to three legal moves, each with a score and a continuation of up to six half-moves. The lines update as the search goes deeper. A positive score favors White and a negative score favors Black, even when you flip the board. For example, `+0.60` favors White by about six tenths of a pawn and `−M1` means Black can force mate in one move.

- In **Play**, selecting a line **plays its first move in your game**. The clock and computer opponent work as usual. The lines are read-only while the computer owns the turn or the game is over.
- In **Review**, selecting a line starts a variation and keeps the recorded game intact. Use **Undo line** to step back or **Reset line** to return to the recorded position. Live analysis can run alongside **Analyze this game**. Try moves once grading stops or finishes. Switching off live analysis restores the report evaluation.
- In **Games**, Stockfish follows the **Position (FEN)** field as you edit it. Clear the field to see the Play board. **Progress** shows the paused Play position. Both views are read-only.

Live analysis runs locally while the page is visible. It starts off, switches off when you change tabs in the app and is unavailable in **Practice**.

## Find a player’s games

Open **Games** and select the arrow beside a database. All four start closed. Opening one closes the previous database and clears its results. Fill in the search fields, add optional filters and choose **Search games**.

| Database | What to enter | How to browse |
| --- | --- | --- |
| [The Week in Chess](#the-week-in-chess) | A surname or FIDE ID, or leave blank for all players | Open your local `twic.qkdb` and search all indexed weeks or one issue. |
| [Historical tournaments](https://github.com/mainali123/Chess-Dataset/tree/5721c8a71a0f9850d54fe6d5b2d8060abcab1357) | Choose a player or event such as `Fischer` or `World Championship 1972` | The collection covers 47 players and 99 events. Choose an event to find other participants. |
| [Chess.com](https://www.chess.com/news/view/published-data-api) | Exact username such as `hikaru` | All available months load automatically, newest first. Choose a month in the results to go straight to it. |
| [Lichess](https://lichess.org/api#tag/Games/operation/apiGamesUser) | Exact username such as `DrNykterstein` | The full public history streams in automatically, newest first. Months appear in the menu as games arrive. |

Chess.com and Lichess searches cover completed standard games with a recorded result and PGN. You can browse matches while the history loads. For large accounts, choose **Stop loading** to pause and **Resume loading** to continue. A failed download leaves the results so far available. Resuming continues from the last batch or retries the missing month.

Use **All months** above the game summary to narrow a search or restore the full date range. Chess.com uses its archive months, Lichess uses the UTC start date and TWIC and historical collections use the recorded PGN date. On Chess.com, choosing one month pauses the other downloads after the current request. Returning to **All months** continues with the remaining months. Games without a known month stay in the full results. A historical collection with only years offers **All years** instead.

Results list White first. Filter the games by player, event, year or opening code. For example, search the Fischer collection and filter by `Spassky 1972`. Choose **Review** to step through the moves or **Save** to keep the game in this browser. Returning to **Games** keeps your results until you close the database, reload or submit another search.

Account searches send the username to the selected site. Historical searches download PGNs from GitHub on demand. Filtering runs locally. A source can be unavailable, rate limited or blocked in some browsers. If an account search fails, follow **Open player archive** and import a single PGN from the site.

### Read the game summary

The summary above the games updates as you filter. It covers all matching pages. The bar shows White wins, draws and Black wins. When the searched player’s side is known, you also see wins, draws and losses from that player’s perspective across both colors. A score counts a win as one point and a draw as half a point. Result percentages exclude games with no recorded result. Each side’s average uses only the ratings available for that side.

The summary and next moves use the same dates and filters as the games list. Totals marked **so far** are partial while a search is running, paused or interrupted. TWIC counts matches across the entire selected archive or issue in the background. Loading more TWIC matches leaves the completed summary unchanged.

**Next moves** ranks the moves played from the searched position. Leave the position blank to see White’s opening moves. For each move, the table shows the game count, its share of all filtered games, White wins, draws and Black wins. For example, after `1.e4` you can compare how often Black played `c5` or `e5` and how those games finished.

Each game contributes once, using the first time the position occurred. Games that end at that position and games with no usable move are counted separately. They still count toward the total used for **Share**. Games without a recorded result contribute to move counts only.

### Search by position, rating or color

1. Play a line on the board or navigate to a position in Review. In **Games → Position, ratings & color**, choose **Use play board** or **Use review board**. You can also paste a FEN with four or six fields. The **Find this position in Games** button in Review copies the position, including any variation you are exploring.
2. Choose a database. TWIC can search every indexed issue without a player name. Chess.com and Lichess check the account history automatically. Historical checks the selected player or event collection.
3. Optionally choose a named player’s color, the game result and minimum or maximum ratings for each side. Limits include the endpoints. A missing rating only excludes a game if that side has a rating limit. Ratings come from the original game and may use different scales across sites.
4. Choose **Search games**. The preview shows the position you searched for. Choose **Review** to open a game at the first occurrence. **Clear filters** removes the position and rating, color and result limits for the next search.

Search follows the main line. Different move orders can reach the same position. The pieces, side to move, castling rights and available legal en passant captures must match. The move counters are ignored. For example, to find wins by Magnus Carlsen as Black after 1.e4 e5, play those moves, use the play board, enter TWIC ID `1503014`, choose **Black** and **Black wins**, then search.

## The Week in Chess

Mark Crowther publishes [weekly PGN downloads](https://theweekinchess.com/twic) and an [older archive](https://theweekinchess.com/twic-archive-2). TWIC specifies personal use and [asks online projects to contact the publisher](https://theweekinchess.com/). Keep the data private. The downloaded files and derived databases are ignored by Git and live outside the web root.

1. Open [Games](http://localhost:8000/?tab=games) and expand **The Week in Chess**.
2. Choose `twic-data/twic.qkdb` from this checkout. The page reads portions of the file on demand. It sends no TWIC searches or games to a server. Select the file again after a reload or update.
3. Search for a surname such as `Carlsen` or a FIDE ID such as `1503014`. The suggestions show game counts. Select a suggestion to narrow the search to one player record. Type an opponent, event, year or ECO code in the results filter.
4. To browse a week, leave the player and position blank and choose an issue. **Download week PGN** exports the full week for import into ChessBase, even when the screen is filtered. With no player or filters, **All issues** searches the entire archive. The newest issue appears first in the week menu.

Position searches skip Chess960 and games the indexer cannot replay. Player and week searches still include those records. Position queries and archive-wide searches without a player display up to 500 matches at a time, newest issue first. Choose **Load more matches** to continue. The text filter also searches matches beyond that batch. For older database files, rebuild the browser copy to enable positions, ratings and player colors.

The index groups spelling variants by FIDE ID. When an ID is missing it groups by recorded name, so two people may share a record and one player may have several records. The archive retains each published appearance, including incomplete games and repeated scores. Review and Save validate each selected game using the standard PGN importer. For Chess960 or a score without playable moves, choose **Download original PGN** to open the record elsewhere.

### Build or update the private files

Run this from the repository root with Python 3.10 or later and a C++17 compiler such as GCC or Clang (`c++` by default, configurable with `CXX`). These tools are only needed to build the archive. No Python packages or API keys are needed.

```sh
python3 tools/update_twic.py
```

The first run downloads the weekly ZIPs from issue 920 through the latest issue. Issues 920–1675 use about 10 GiB locally, including a 4.64 GB portable database. Allow extra space for a temporary copy during updates. Later runs skip existing ZIPs, update changed issues in SQLite, reuse unchanged position indexes and rebuild the portable file when necessary. Re-run after an interrupted download. To stop at a specific issue, add `--last 1675`. Already indexed issues are retained.

| Local file | Contents |
| --- | --- |
| `twic-data/zips/` | Original PGN ZIPs, checked before each new file is installed |
| `twic-data/twic.sqlite3` | Issue counts, player and game metadata with indexes for both colors, and compressed PGN blocks |
| `twic-data/positions-index/` | Reusable position indexes in groups of 64 issues and the compiled indexer |
| `twic-data/twic.qkdb` | Portable database containing a player directory, positions, next moves, ratings, summaries by player and issue, and compressed PGN blocks |

To add next moves to an older database, run `python3 tools/export_twic.py` from the repository root. It rebuilds the browser copy from SQLite without downloading anything. Reopen the updated `twic-data/twic.qkdb` in Games. Copy just this file to any other device you use for searches.

The indexer uses [chess-library v0.9.12](https://github.com/Disservin/chess-library/tree/e6ef6b7a54a38534864f4cdafe8354162cd3e23e). Its MIT license is included in [the bundled header](tools/vendor/chess.hpp).

## Timing and persistence

Before playing, choose **Play → Clock → Custom…** to set minutes, seconds and the increment per move for both players. Seconds and increments accept up to three decimal places. For a 7½-minute game with a two-second increment, enter 7 minutes, 30 seconds and 2 seconds, then choose **Set clock**. With zero starting time and a positive increment, each player starts with one increment. Choose **No clock** for untimed play.

The clock starts after the first move. Time pauses outside Play, while the page is hidden, and when you stop the computer. A move must arrive before the flag falls to earn increment. Takebacks restore the previous clock snapshot. Resigning or recording a practice draw requires confirmation.

The current game, settings and progress stay in this browser. The library holds 40 games, 100 review summaries and 60 personal exercises. If browser storage is unavailable, the app warns you and keeps new records in memory until you leave. Export games you want to keep. Older saves without clock readings start from the original time control.

## Scoring

Full-game review searches to depth 8 and rechecks up to three large mistakes at depth 11. It grades moves using the change in evaluation from the mover’s perspective, with separate handling for mate, terminal draws and missing scores. Accuracy is a practice estimate based on average exponential loss. Personal exercises return after 1, 2, 4, 8, 16 and then 30 days when solved. An incorrect attempt makes an exercise due again.

## Development

Read [the test guide](docs/TESTING.md) for automated checks and a map of the source files. The site bundles the single-threaded Lite build of [Stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.2) with its [GPLv3 license](docs/STOCKFISH-COPYING.txt). The original embedded chess.js rules library is now in `docs/chess.js`.
