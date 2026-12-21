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
- **Practice** includes 19 tactical exercises, 12 opening lines and eight endgames against Stockfish. You can also train your own lines, review personal mistakes or solve puzzles from imported games. Opening practice teaches one selected line. A deviation can be a perfectly good chess move.
- **Review** shows White and Black side by side. Select a move to see the position before it. Try a continuation on the board, annotate it or turn it into a lesson. A visit to Games keeps your current variation intact.
- **Games** lets you search public archives, open a local TWIC file and manage your own collections. **Review** preserves the live game. **Resume** replaces the live position and archives your previous game.
- **Progress** separates your own accuracy and computer results from imported study games. Local games count both sides. Computer games count your moves. First-move accuracy tracks first attempts without hints by theme in line and puzzle practice.

Board and practice settings include FEN input, board themes, automatic orientation and optional adaptive difficulty. With adaptive strength on, starting another computer game raises or lowers the level by one after scoring at least 2½ or at most ½ out of the last three finished games at that level in the same variant. A win earns one point and a draw earns half a point.

### Chess960

Open **Play → Standard chess · Choose Chess960**, choose **Chess960** and select **Start new game**. Leave the number blank for a fresh random layout or enter 0–959 to preview and repeat a layout. Number 518 uses the familiar starting order. Both the computer and two-player modes support Chess960. **Rematch** keeps the exact starting position and switches colors. Choose the variant in **Progress** to see its results and accuracy.

To castle, select the king and then its rook, or press the castling button that shows both destinations. This works even when the king stays on its square or moves just one square. Chess960 PGNs need a starting FEN. The reader accepts KQkq for the outer rooks or explicit rook file letters. Exported Chess960 games use file letters and the usual O-O and O-O-O notation.

### Set up a position

Choose **Set up position** in Play or Review. Start with the current position, the initial board, an empty board or a pasted FEN. Select a piece and tap a square to place it. Tap a matching piece again or choose **Erase** to remove it. Set the turn, variant, castling rights, en passant target and move counters. Clear rights when a king or rook has moved. The editor checks the position before opening it.

**Analyze in Review** starts live analysis while preserving your Play board. **Play position** uses your current opponent, color and clock settings. **Find games** fills in the position and variant in Games so you can choose a database and filters.

### Check an endgame

In Play or Review, **Check tablebase** appears for ongoing positions with seven pieces or fewer and no castling rights. Only that action sends the position to the [Lichess tablebase](https://github.com/lichess-org/lila-tablebase#http-api). It requires a network connection. Moves are grouped by outcome for the side to move, including special 50-move-rule cases. Select a move to play it or try it in Review. The lookup includes the halfmove clock and omits repetition history.

## Study a game

1. In **Review**, choose **Annotate**. A note or drawing belongs to the displayed position. A symbol such as `!` or `?!` applies to the move that produced it. Select the next move in the score or step forward to annotate the previous move.
2. Right-click to mark a square or drag with the right mouse button to draw an arrow. On a phone, choose **Draw** and tap two squares. Tap the same square twice to highlight it. Repeat a drawing to remove it.
3. Play a variation and choose **Save notes & line**. Select a move in a saved line to revisit it or branch there. **Remove line** keeps moves and notes shared with other lines. With Live Stockfish on, **Save PV** keeps up to six half-moves of a suggested line. **Annotated PGN** exports comments, symbols, nested variations and colored arrows and squares.
4. **Train this line** saves the path through the current position in **Practice → My lines**. Pick White or Black before saving. **Make a puzzle** asks Stockfish for a best move and adds the current position to **Game puzzles**. **Due now only** filters scheduled exercises. Use **Remove lesson** to remove a custom exercise without deleting its source game.
5. **Play from here** starts a computer game from the displayed board, including a variation. Choose your color, strength and clock. In Play, **Restart this position** returns to that starting setup. A new game starts a fresh repetition history.

## Explore a position with Stockfish

Switch on **Live Stockfish** at any position, including the starting board. The evaluation bar follows the best line. Stockfish defaults to three legal moves, each with a score and a continuation of up to six half-moves. Under **Engine settings**, choose one to five lines, enable arrows and set depth or time limits. Zero leaves that limit open. The lines update as the search goes deeper. A positive score favors White and a negative score favors Black, even when you flip the board. For example, `+0.60` favors White by about six tenths of a pawn and `−M1` means Black can force mate in one move.

- In **Play**, selecting a line **plays its first move in your game**. The clock and computer opponent work as usual. The lines are read-only while the computer owns the turn or the game is over.
- In **Review**, selecting a line starts a variation and keeps the recorded game intact. Use **Undo line** to step back or **Reset line** to return to the recorded position. Live analysis can run alongside **Analyze this game**. Try moves once grading stops or finishes. Switching off live analysis restores the report evaluation.
- In **Games**, Stockfish follows the **Position (FEN)** field as you edit it. With the field empty it shows the starting position for a search, or the Play board when browsing saved games. **Progress** shows the paused Play position. Both views are read-only.

Live analysis runs locally while the page is visible. It starts off, switches off when you change tabs in the app and is unavailable in **Practice**.

## Find a player’s games

Open **Games** and select the arrow beside a database. All four start closed. Opening one closes the previous database and clears its results. Fill in the search fields, add optional filters and choose **Search games**.

| Database | What to enter | How to browse |
| --- | --- | --- |
| [The Week in Chess](#the-week-in-chess) | A surname or FIDE ID, or leave blank for all players | Open your local `twic.qkdb` and search all indexed weeks or one issue. |
| [Historical tournaments](https://github.com/mainali123/Chess-Dataset/tree/5721c8a71a0f9850d54fe6d5b2d8060abcab1357) | Choose a player or event such as `Fischer` or `World Championship 1972` | The collection covers 47 players and 99 events. Choose an event to find other participants. |
| [Chess.com](https://www.chess.com/news/view/published-data-api) | Exact username such as `hikaru` | All available months load automatically, newest first. Choose a month in the results to go straight to it. |
| [Lichess](https://lichess.org/api#tag/Games/operation/apiGamesUser) | Exact username such as `DrNykterstein` | The full public history streams in automatically, newest first. Months appear in the menu as games arrive. |

Chess.com and Lichess searches cover completed games with a recorded result and PGN. The default is standard chess. For Chess960, use **Position, ratings & color → Variant → Chess960** before searching. To see all layouts leave the position blank. For next moves, enter a starting number and choose **Set position**, paste a FEN or use the board in Play or Review. You can browse matches while the history loads. For large accounts, choose **Stop loading** to pause and **Resume loading** to continue. A failed download leaves the results so far available. Resuming continues from the last batch or retries the missing month.

Use **All months** above the game summary to narrow a search or restore the full date range. Chess.com uses its archive months, Lichess uses the UTC start date and TWIC and historical collections use the recorded PGN date. On Chess.com, choosing one month pauses the other downloads after the current request. Returning to **All months** continues with the remaining months. Games without a known month stay in the full results. A historical collection with only years offers **All years** instead.

Results list White first. Filter the games by player, event, year or opening code. For example, search the Fischer collection and filter by `Spassky 1972`. Choose **Review** to step through the moves or **Save** to keep the game in this browser. Returning to **Games** keeps your results until you close the database, reload or submit another search.

Under **Saved searches & downloads**, save a named set of search fields. Load it and choose **Search games** to run it again. Reopen your local TWIC file before loading a TWIC search. Completed Chess.com months, Lichess histories and historical collections are cached for 24 hours in this browser. **Refresh search** bypasses the cache and **Clear downloads** removes it without deleting saved games.

**Download matching PGNs** exports the whole filtered selection once loading finishes, including matches beyond the visible pages. Where the browser supports a file picker, selections over 5,000 games stream directly to disk. Other browsers assemble a single download and can run out of space on very large selections. Narrow by issue or date on those devices.

Account searches send the username to the selected site. Historical searches download PGNs from GitHub on demand. Filtering runs locally. A source can be unavailable, rate limited or blocked in some browsers. If an account search fails, follow **Open player archive** and import a single PGN from the site.

### Explore openings and prepare for an opponent

Open **Games → Opening explorer & opponent preparation**. Choose **My saved games** to study your computer games, or enter your exact PGN name to study named games in the library. For an opponent, search for the player, apply any filters, and select **Current search results**. When the archive finishes loading or you stop it, choose **Build explorer**. The snapshot includes matches beyond the first page. Rebuild after changing filters or downloading more games.

- Choose the layout and the player’s color. Compare all dates in the selection with the past 12 months. Only scores with a complete date enter the recent group.
- Follow the first ten moves per side in the recorded order. The player’s results appear alongside their choices and the replies they faced. The move share uses games that continued from that point. Scores below 40% in at least three games are flagged for study.
- **Results by opening** uses PGN opening names or ECO codes, falling back to the first four half-moves. Choose an opening to visit its most common starting line. When review data is available, select a flagged mistake to return to the preceding position.
- **Study with Stockfish** opens the line in Review for analysis, annotation or training. **Play against this repertoire** gives you the opposite color and samples the player’s moves according to how often they appeared after that sequence. Stockfish continues once the line runs out. The simulation ends on reload.

### Read the game summary

The summary above the games updates as you filter. It covers all matching pages. The bar shows White wins, draws and Black wins. When the searched player’s side is known, you also see wins, draws and losses from that player’s perspective across both colors. A score counts a win as one point and a draw as half a point. Result percentages exclude games with no recorded result. Each side’s average uses only the ratings available for that side.

The summary and next moves use the same dates and filters as the games list. Totals marked **so far** are partial while a search is running, paused or interrupted. TWIC counts matches across the entire selected archive or issue in the background. Loading more TWIC matches leaves the completed summary unchanged.

**Next moves** ranks the moves played from the searched position. Leave the position blank to see White’s opening moves. For each move, the table shows the game count, its share of all filtered games, White wins, draws and Black wins. For example, after `1.e4` you can compare how often Black played `c5` or `e5` and how those games finished.

Select a move in **Next moves** to advance the search board. The database, player, month or year, text and rating filters stay in effect. Use **Back**, **Forward** or a move above the results to revisit any position in the line. Live Stockfish follows the board.

Each game contributes once, using the first time the position occurred. Games that end at that position and games with no usable move are counted separately. They still count toward the total used for **Share**. Games without a recorded result contribute to move counts only.

### Search by position, rating or color

1. Play a line on the board or navigate to a position in Review. In **Games → Position, ratings & color**, choose **Use play board** or **Use review board**. You can also paste a FEN with four or six fields. The **Find this position in Games** button in Review copies the position, including any variation you are exploring.
2. Choose a database. TWIC can search every indexed issue without a player name. Chess.com and Lichess check the account history automatically. Historical checks the selected player or event collection.
3. Optionally choose a named player’s color, the game result and minimum or maximum ratings for each side. Limits include the endpoints. A missing rating only excludes a game if that side has a rating limit. Ratings come from the original game and may use different scales across sites.
4. Add White and Black names independently, an inclusive date range, tournament, ECO prefix or move-count range. Partial dates match overlapping periods. Length counts move pairs, including an incomplete final pair.
5. Choose **Search games**. The preview shows the position you searched for. Choose **Review** to open a game at the first occurrence. **Clear filters** removes the position and rating, color and result limits for the next search.

Search follows the main line. Different move orders can reach the same position. The pieces, side to move, castling rights and available legal en passant captures must match. The move counters are ignored. For example, to find wins by Magnus Carlsen as Black after 1.e4 e5, play those moves, use the play board, enter TWIC ID `1503014`, choose **Black** and **Black wins**, then search.

## The Week in Chess

Mark Crowther publishes [weekly PGN downloads](https://theweekinchess.com/twic) and an [older archive](https://theweekinchess.com/twic-archive-2). TWIC specifies personal use and [asks online projects to contact the publisher](https://theweekinchess.com/). Keep the data private. The downloaded files and derived databases are ignored by Git and live outside the web root.

1. Open [Games](http://localhost:8000/?tab=games) and expand **The Week in Chess**.
2. Choose `twic-data/twic.qkdb` from this checkout. The page reads portions of the file on demand. It sends no TWIC searches or games to a server. Select the file again after a reload or update.
3. Search for a surname such as `Carlsen` or a FIDE ID such as `1503014`. The suggestions show game counts. Select a suggestion to narrow the search to one player record. Type an opponent, event, year or ECO code in the results filter.
4. To browse a week, leave the player and position blank and choose an issue. **Download week PGN** exports the full week for import into ChessBase, even when the screen is filtered. With no player or filters, **All issues** searches the entire archive. The newest numbered issue is labeled **Latest** beneath **All issues**.

The default position index covers standard games it can replay. Without a position, the default TWIC search includes all variants. Select **Standard only** to exclude tagged Chess960 games or **Chess960** to search just those games. A separate directory links each Chess960 game to its starting FEN. Searching a later Chess960 position replays candidate scores locally, so a player or issue filter can speed it up. Position queries and archive-wide searches without a player display up to 500 matches at a time, newest issue first. Choose **Load more matches** to continue. The text filter also searches matches beyond that batch. For older database files, rebuild the browser copy to enable positions, ratings and player colors.

The index groups spelling variants by FIDE ID. When an ID is missing it groups by recorded name, so two people may share a record and one player may have several records. The archive retains each published appearance, including incomplete games and repeated scores. Review and Save validate each selected game using the PGN importer. For a score with an illegal move, missing setup or conflicting result, choose **Download original PGN** to open the record elsewhere.

### Build or update the private files

Run this from the repository root with Python 3.10 or later and a C++17 compiler such as GCC or Clang (`c++` by default, configurable with `CXX`). These tools are only needed to build the archive. No Python packages or API keys are needed.

```sh
python3 tools/update_twic.py
```

The first run downloads the weekly ZIPs from issue 920 through the latest issue. Issues 920–1675 use about 10 GiB locally, including a roughly 4.7 GB portable database. Allow extra space for a temporary copy during updates. Later runs skip existing ZIPs, update changed issues in SQLite, reuse unchanged position indexes and rebuild the portable file when necessary. Re-run after an interrupted download. To stop at a specific issue, add `--last 1675`. Already indexed issues are retained.

| Local file | Contents |
| --- | --- |
| `twic-data/zips/` | Original PGN ZIPs, checked before each new file is installed |
| `twic-data/twic.sqlite3` | Issue counts, player and game metadata with indexes for both colors, and compressed PGN blocks |
| `twic-data/positions-index/` | Reusable position indexes in groups of 64 issues and the compiled indexer |
| `twic-data/twic.qkdb` | Portable database containing a player directory, Chess960 starting positions, standard positions, next moves, move counts, ratings, summaries by player and issue, and compressed PGN blocks |

Older files without move counts still support length filters by reading PGNs. To add the Chess960 directory and refresh game lengths and next moves, run `python3 tools/export_twic.py` from the repository root. It rebuilds the browser copy from SQLite without downloading anything. Reopen the updated `twic-data/twic.qkdb` in Games. Copy just this file to any other device you use for searches.

The indexer uses [chess-library v0.9.12](https://github.com/Disservin/chess-library/tree/e6ef6b7a54a38534864f4cdafe8354162cd3e23e). Its MIT license is included in [the bundled header](tools/vendor/chess.hpp).

## Timing and persistence

Before playing, choose **Play → Clock → Custom…** to set minutes, seconds and the increment per move for both players. Seconds and increments accept up to three decimal places. For a 7½-minute game with a two-second increment, enter 7 minutes, 30 seconds and 2 seconds, then choose **Set clock**. With zero starting time and a positive increment, each player starts with one increment. Choose **No clock** for untimed play.

The clock starts after the first move. Time pauses outside Play, while the page is hidden, and when you stop the computer. A move must arrive before the flag falls to earn increment. Takebacks restore the previous clock snapshot. Resigning or recording a practice draw requires confirmation.

Play automatically claims threefold repetition and the fifty-move rule. Imported games may continue beyond those claim opportunities. Closing an older tab leaves a newer current game intact. If you play in the older tab, its moves are saved separately. Undo after resuming a saved game also creates a branch.

## Personal library and backups

**Games → Import games** accepts pasted PGN or a file up to 50 MB. Each game is limited to 150,000 characters and 1,000 main-line half-moves. Use PGN headers to separate games. A single game opens in Review. A batch import reports duplicates and unreadable scores. A collection can be assigned on import or changed on a saved game. Search by name or event, select a collection or look up a main-line position from Play, Review or a FEN.

The library migrates older saves to IndexedDB and shows 40 games at a time. **Show more saved games** loads another page. Available browser storage determines capacity. The most recent 100 review summaries and 60 automatically generated exercises are retained. Explicitly created puzzles are separate from that exercise limit. If storage is unavailable, a warning appears and changes may last only for this session.

Use **Games → Library backup & restore** for a JSON copy of saved games, the current board, analysis reports, settings, progress, lessons and saved searches. The backup excludes the TWIC file and cached downloads. Restore validates the backup and asks for confirmation before merging games and replacing the current board, settings and progress. Conflicting games are kept separately. Use **All saved games · PGN** to transfer scores and annotations to other chess software.

## Scoring

By default, full-game review searches to depth 8 and rechecks up to three large mistakes at depth 11. **Game analysis settings** changes the depth and seconds per position. Use the graph markers, arrow keys or critical-moment buttons to revisit mistakes. Reports reopen with the matching saved score. Stockfish grades moves using the change in evaluation from the mover’s perspective, with separate handling for mate, terminal draws and missing scores. Accuracy is a practice estimate based on average exponential loss. Personal exercises return after 1, 2, 4, 8, 16 and then 30 days when solved. An incorrect attempt makes an exercise due again.

Open **Game phases & highlights** after analysis for White and Black accuracy by phase. Opening covers moves 1–10. Endgame takes precedence once ten pieces or fewer remain. The remaining moves are middlegame. Turning points cross an advantage threshold of 1.5 pawns with at least that much evaluation loss. Select any flagged move to inspect it.

A brilliant candidate is a heuristic. The review rechecks up to three promising material offers, comparing the engine’s two leading moves. It flags a best move when a legal capture could gain at least two points of material after an immediate recapture, the engine still rates the resulting position as roughly equal or better for the mover, and the alternative scores at least a pawn worse. Reanalyze an older saved report to calculate new highlights.

## Development

Read [the test guide](docs/TESTING.md) for automated checks and a map of the source files. The site bundles the single-threaded Lite build of [Stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.2) with its [GPLv3 license](docs/STOCKFISH-COPYING.txt). The original embedded chess.js rules library is now in `docs/chess.js`.
