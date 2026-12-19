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
- **Review** any game or click a move in the ledger. Select a move to see the position before it, then try another line. Analyze to see the graph, retry mistakes and reveal Stockfish’s preferred continuation. Positive evaluations favor White. Mate scores are separate from pawn scores.
- **Games** lets you search public archives or import a single PGN by pasting text or selecting a file. Review keeps the current game intact. Resume replaces the live position and archives the previous game. Download a PGN or copy it to the clipboard. Import retains the main line and tags, skipping comments, annotations and variations. The importer accepts up to 150 KB and 1,000 half-moves.
- **Progress** tracks completed lessons, computer results, recent accuracy and mistakes by theme. Local and imported games count both sides. Computer games count the human player’s moves.

Board and practice settings include FEN input, board themes, automatic orientation and optional adaptive difficulty. With adaptive strength on, starting another computer game raises or lowers the level by one after scoring at least 2½ or at most ½ out of the last three finished games at that level. A win earns one point and a draw earns half a point.

## Find a player’s games

Open **Games**, check any combination of databases, fill in each selected field and choose **Search games**. The same person can use different usernames on different sites.

| Database | What to enter | How to browse |
| --- | --- | --- |
| [Lichess](https://lichess.org/api#tag/Games/operation/apiGamesUser) | Exact username such as `DrNykterstein` | The latest 20 games load first. Use **Load older games** for another batch. |
| [Chess.com](https://www.chess.com/news/view/published-data-api) | Exact username such as `hikaru` | Start with the latest available month and pick another month from the menu. |
| [Historical tournaments](https://github.com/mainali123/Chess-Dataset/tree/5721c8a71a0f9850d54fe6d5b2d8060abcab1357) | Choose a player or event such as `Fischer` or `World Championship 1972` | The collection covers 47 players and 99 events. Choose an event to find other participants. |

Results show completed standard chess games with White listed first. Filter the loaded games by player, event, year or opening code. For example, search the Fischer collection and filter by `Spassky 1972`. Choose **Review** to step through the moves from the start or **Save** to keep the game in this browser. Returning to **Games** keeps your results until you reload or submit another search.

Search sends the selected usernames to their respective sites and downloads historical PGNs from GitHub on demand. Filtering runs locally. A source can be unavailable, rate limited or blocked in some browsers. The other results stay available. If an account search fails, follow **Open player archive** and import a single PGN from the site.

## Timing and persistence

The clock starts after the first move. Time pauses outside Play, while the page is hidden, and when you stop the computer. A move must arrive before the flag falls to earn increment. Takebacks restore the previous clock snapshot. Resigning or recording a practice draw requires confirmation.

The current game, settings and progress stay in this browser. The library holds 40 games, 100 review summaries and 60 personal exercises. If browser storage is unavailable, the app warns you and keeps new records in memory until you leave. Export games you want to keep. Older saves without clock readings start from the original time control.

## Scoring

Review searches to depth 8 and rechecks up to three large mistakes at depth 11. It grades moves using the change in evaluation from the mover’s perspective, with separate handling for mate, terminal draws and missing scores. Accuracy is a practice estimate based on average exponential loss. Personal exercises return after 1, 2, 4, 8, 16 and then 30 days when solved. An incorrect attempt makes an exercise due again.

## Development

Read [the test guide](docs/TESTING.md) for automated checks and a map of the source files. The site bundles the single-threaded Lite build of [Stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.2) with its [GPLv3 license](docs/STOCKFISH-COPYING.txt). The original embedded chess.js rules library is now in `docs/chess.js`.
