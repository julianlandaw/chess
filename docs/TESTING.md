# Quiet Knight tests

The tests use Node.js 22 or later, Python 3.10 or later, a C++17 compiler (`c++` or `CXX`) and Chrome or Chromium. No npm install is required. Run both commands from the repository root.

```sh
node tests/rules.mjs
node tests/browser.mjs
```

The browser suite launches `google-chrome` by default. Set `CHROME_BIN` to another Chrome or Chromium executable when needed. To save screenshots, set `SHOT_DIR` to an existing directory. The runner uses a temporary browser profile, serves only static assets from `docs/` on a loopback port, and closes its browser and server on completion. It uses the bundled engine. The GitHub Actions workflow runs the same checks on pushes and pull requests.

After a local TWIC export, run `node tests/twic-local.mjs` to check game IDs and length metadata across all weeks, sample a PGN from each indexed week, check the Chess960 directory when present and look up the position after 1.e4 e5 in the latest issue. The optional first argument selects another portable database. This check reads private data locally and is separate from CI.

For the in-page checks, serve `docs/` over HTTP and open [tests.html](tests.html). The headless smoke URL is [index.html?selftest=1](index.html?selftest=1). The body should have `data-selftest="passed"`.

## What to check

- Chess960 tests cover all 960 starts, castling through check, king and rook swaps, stationary pieces, disappearing rights, annotations and separate progress. Chrome plays against the bundled engine, grades castling and searches a numbered starting layout in the TWIC fixture.
- The editor tests place pieces at phone width, reject a missing king, flip the board and analyze a setup without changing Play. A simulated Lichess lookup checks rate limits, the mover’s perspective and clearing results after a move.
- Opening tests cover distinct player colors, name variants, dates, frequency-weighted replies, filtered TWIC and personal games, live engine study and Stockfish taking over after a deviation. Review tests check turning points, accuracy by phase and engine confirmation of sacrifice candidates.

- Rules tests exercise playable setups, complete solution lines, FEN and PGN round trips, game results, custom clocks and increments with simulated timestamps, scoring, alternate moves, scheduling and difficulty adjustment.
- Study tests cover annotated PGN round trips, variations after the final move, board drawings, saved engine lines, custom play from a review position, report persistence and training a Black repertoire. The browser test opens a second tab and verifies safe closing, resumes and branches a saved game, imports over 40 scores, restores a backup and simulates conflicting games and storage failures.
- Browser tests cover real engine play and analysis, checkmate, an imported Black-to-move position, paired review moves, custom clock setup, persistence, timeouts, a delayed engine reply, promotion, keyboard and drag input, practice playback cancellation and responsive widths.
- Live Stockfish tests check that each update uses a consistent depth, Black’s scores use White’s perspective and navigation drops stale lines. Browser checks cover timed moves, computer replies, undo and redo, loaded FENs, game grading, variations, forced moves, mate and stalemate. They also check the Games position filter, read-only analysis in Progress, the phone layout, exclusion from Practice and worker cleanup on tab changes or when the page is hidden.
- Phone tests enable Stockfish in Play and Review from a scrolled page. They check all 64 squares and all 32 starting pieces at mobile pixel density, with three or five lines, a custom board size and rotation while the engine runs.
- Archive tests use simulated responses for repeatable checks without sending live requests. They cover the initially collapsed databases, single-source selection, first moves, replies to a selected position, filters, full account histories, month selection, historical year filters, stale requests, failures, review and saving. The opening explorer checks month and filter retention and cache reuse through back and forward navigation. The Lichess tests split records across chunks and check that resuming a stream counts each game once. Chess.com tests check newest-first loading, switching months without downloading them again and retrying a failed month.
- The browser runner uses `tests/twic.py` to build a private temporary archive from synthetic PGNs. It checks duplicate imports, name variants, FIDE IDs, issue selection, block boundaries, review, saving and phone layout. A blank search covers all issues, then a month filter checks a 505-game subset. A 505-game position search checks totals beyond the first batch, including missing ratings, text filters and paging without double counting. The five oldest matches include a game ending at the searched position and a game that repeats it with a different reply. The tests check that only the first reply counts. They also export all 571 matching PGNs, check move counts before repetition removal and exercise a spaced Chess960 variant tag. No TWIC download is needed in CI.
- Use a local TWIC file for a full-size check. Search for the position after 1.e4 e5 without a player, load the next 500 matches, then try a named player, color and rating range. The next-move counts plus any games without a move should add up to the filtered total and remain unchanged when paging. Review should start on the matching board. The rules tests also cover transpositions, castling rights and pinned en passant captures.
- For a live check, open Games and search Lichess, Chess.com and Historical tournaments one at a time. Try `DrNykterstein`, `hikaru` and `World Championship 1972`. Check that the tournament opens at round one. Check the account progress indicator, try a specific month and switch back to all months. Pause large histories when you have enough games for the check. Review a game, return to Games and save it. Check the original game in Play. Automated browsers may be blocked by the two account APIs.
- For a manual review, play `1. f3 e5 2. g4 Qh4#` in Two players. The review should grade the mating move Best. Select the previous move, retry it, explore a different line and return to Play. The original checkmate should still be on the board.
- Check touch dragging, screen-reader announcements, file downloads, clipboard permissions and page visibility on the browsers and devices you ship to.

## Source map

| File | Responsibility |
| --- | --- |
| `index.html`, `style.css`, `enhancements.css`, `study.css` | Markup, board presentation, controls and responsive layout |
| `app.js` | Screen transitions, live play, engine ownership and input routing |
| `game.js`, `clock.js` | Game session, FEN and PGN, outcomes, timekeeping and takebacks |
| `chess960.js`, `editor.js` | Numbered starts, variant rules, game setup and the position editor |
| `openings.js`, `opening-worker.js`, `preparation.js` | Opening samples, tracked results, study and simulation |
| `tablebase.js` | Optional Lichess lookup, legal move validation and outcomes |
| `board.js` | Shared board, keyboard and pointer input, promotion, material |
| `engine-controller.js`, `analysis.js`, `live-stockfish.js` | Worker jobs, live MultiPV updates, score interpretation and review grading |
| `review.js`, `practice.js`, `puzzles.js` | Interactive review, guided practice and lessons |
| `notation.js`, `study.js` | Annotated PGN, saved variations, board marks, training lines, puzzles and Play from here |
| `library.js`, `storage.js`, `vault.js` | Collections, backup and restore, IndexedDB, settings, progress and scheduled exercises |
| `database.js`, `game-search.js` | Public archive requests, historical catalog, results, filters and pagination |
| `game-stats.js`, `twic-worker.js` | Results, ratings and next moves, full TWIC scans and game keys for later batches |
| `positions.js`, `search-worker.js` | Position matching, rating and color filters, and online PGN replay |
| `twic.js` | Local TWIC file selection, player suggestions, issue and position search and PGN retrieval |
| `tools/*twic.py` | Personal TWIC downloads, incremental SQLite indexing and portable export |
| `tools/build_positions.py`, `tools/positions.cpp` | Replay standard games and index positions and first continuations for each group of TWIC issues |
| `self-tests.js`, `tests.js` | In-page checks and their results |
| `chess.js`, `stockfish-19-lite-single.*` | Bundled third-party rules and engine files |
