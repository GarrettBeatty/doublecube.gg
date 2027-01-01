# Moving the game out of Unity

**Done on 2027-01-01.** Unity's project is in the Git history up to commit `e15dbf8`. This list stays as a record of what the game has to keep, and of what was left out on purpose.

On 2027-01-01 the owner tried the board in `app/`, liked it, and decided that the whole game moves there: one set of web pages for the website and, by way of Capacitor, for the phone apps. Nothing that the Unity game can do may get lost on the way. This list was made from every button, message, setting and shortcut in the Unity project. Tick something only when it works in `app/` and has been tried, and add what turns out to be missing.

**How it goes**

- Unity stays live until a mode is ticked completely. Then that mode's address on the website opens the new version, and the others still open Unity.
- Rules come from `server/src`, never from a second copy. What is ported from C# keeps its tests: port those too.
- Something may be left out on purpose, but only with a reason in the last section, and if players would miss it, only after asking the owner.

## 1. The board, and pass and play: on the website at `/board`

- [x] Dragging, and tapping a checker and then where it goes, with several dice in one go
- [x] A second tap plays the checker with the first die, and tapping the dice swaps them
- [x] Marks for what can move, where it can go (fainter for several dice) and what would be hit (red)
- [x] Dotted lines for the other player's last move, red for a hit
- [x] Numbers on high stacks and on the bar, pip counts, score, whose turn it is
- [x] Undo one move at a time, and turns that pass by themselves when nothing can move
- [x] The cube with take and drop, by button or by tapping it, and the Crawford rule
- [x] Resigning a single game, gammon or backgammon, which the other player can refuse
- [x] The board turns to Black's side on Black's turn, with a setting for it
- [x] Sounds by the same formulas, their volume, confetti, and a pause before the result
- [x] Matches to 1, 3, 5 and 7, and going on after closing the page
- [x] Keys: Space and Enter, Z, Escape
- [x] Upright phone, phone on its side, desktop
- [x] Starting from *New game* with the chosen length, and the warning about an unfinished match there
- [ ] The board read aloud and played by keyboard. Unity never had it, but a web page can

## 2. The computer: on the website at `/board`

- [x] The engine in TypeScript (`app/src/engine`, with `brain.bytes` as it is), in a worker so that the board never stutters. `app/tests/engine-cases.json` has what the C# engine decides in 150 positions, written by `engine-trainer/run.sh cases`, and the tests hold this one to it
- [x] Five levels with the same settings, and the same pauses between its moves
- [x] It doubles, answers doubles, and accepts or refuses resignations
- [x] HINT for a play, for a double, and for answering one
- [x] Level and length from the address (`/board?mode=computer&level=3&length=5`), resuming, and the line on *My games* about the unfinished match

## 3. Finished games

- [x] The last local games are kept, now 50 instead of 20, and *My games* lists them
- [x] Replay of games from this device: play, pause, step, drag the bar, arrow keys
- [x] Review: each mistake with the better play drawn on the board, a score, the luck meter, the skill trend
- [x] Review right after a game
- [x] Replay and review for online games by their link
- [x] *Check these dice* in the menu of an online replay

## 4. Themes and settings

- [x] Nine themes, in the board's menu, and the theme chosen in Unity comes along
- [x] The theme editor: up to six own themes, color codes, deleting one. Colors are chosen with the browser's own picker instead of three sliders, and the board itself shows them
- [x] One place for settings: the board's menu, including sharing statistics

## 5. Lessons

- [x] Six lessons with their texts, marks on the board, SHOW ME, SKIP, BACK and explanations of wrong moves
- [x] Progress, the next lesson, and the first game at the end. Progress made in Unity comes along
- [x] The same lesson IDs, at `/board?mode=learn&lesson=hitting`, where the home page now leads

## 6. Daily puzzle

- [x] The same puzzle on the same day, with the answer explained
- [x] The streak, and a result to share that gives nothing away

## 7. Online

- [x] Playing a friend: name, length, clock, making the link, sharing it, waiting, cancelling. This is queue item A2
- [x] Joining by link or code, and links that explain when a match is full, over or gone
- [x] Moves at once on this side, corrected by the server, and protocol version 5
- [x] Reconnecting, going on after closing the page, and several matches at once with a note when a friend joins
- [x] The turn clock, its warning, and the question before leaving while it runs
- [x] Chat, with muting
- [x] Rematch, next game, giving up the match, doubles and resignations
- [x] Watching by link, sharing the watch link, and how many watch
- [x] Our part of the dice, and keeping the notes that prove them
- [x] Finding an opponent: lengths, searching while doing something else, STOP, and calling off a match that nobody starts

## 8. Before Unity can go

- [x] Themes, settings, the answer about statistics, the skill trend, lessons and puzzle answers move over from Unity's IndexedDB (`app/src/import.ts`), tried with what the Unity game saved in a browser
- [x] The unfinished match and the finished games on a device move over the same way (`app/src/unity-games.ts`), tried with what the Unity game saved in a browser. Where a match was begun in the new game already, both are in *My games*. The dice notes are done, and the server knows who sits in which online match
- [x] Crash reports to our own log
- [x] Statistics only after a yes, with the same events (`app/src/statistics.ts`). The answer counts for both games while there are two
- [x] *Settings* at the bottom of the home page opens the new game's menu
- [x] The release tests and publishes `app/` with the website
- [x] The website's tools no longer read C# files. `site/landing.mjs` takes the colors and lessons from `app/`
- [x] Old `/play` addresses lead to the same thing in the new game (`site/prepare.mjs`). Until Unity is removed, `/play?unity` still opens its game, to compare the two
- [x] The engine trainer has its own copy of the C# engine and rules (`engine-trainer/`), and gives the same answers as before. The brain and the puzzles are in `app/data/`. Unity keeps its own copies until it goes, so a new brain or new puzzles before then go to both places
- [x] Checked in Firefox on a computer and in Safari on a simulated iPhone: every mode, with an online match between the two. Safari on a computer has the same engine, but nobody has looked at it there
- [x] A real iPhone and a real Android phone. The owner tried it on both on 2027-01-01, before the computer was added
- [x] Every mode is live on the new version. The owner decided on 2027-01-01 not to wait a few days more before removing Unity

## 9. Removing Unity (last)

The owner has agreed to this, once everything above is ticked and the new version is live and working.

- [x] Delete `unity-client/`, and what only it uses in `shared/`, `site/` and the tests
- [x] Take the Unity build, its cache and its checks out of `publish.yml`
- [ ] Delete the secrets `UNITY_EMAIL` and `UNITY_PASSWORD` on GitHub with `gh secret delete`, after a release without Unity has gone live. The owner asked for this on 2027-01-01. Until then every release needs them. The Cloudflare ones stay
- [x] Rewrite README, CLAUDE.md and DESIGN.md without it

A rollback to a version with Unity has to stay possible until then, so new code must not change what Unity stored.

## Left out on purpose

- The Unity game's ads and supporter switch: placeholders that were never switched on
- Choosing another server in Settings, which was only for development
- The title screen and its welcome question. The website does that job
