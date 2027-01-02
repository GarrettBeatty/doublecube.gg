# DoubleCube: Game Design and Technical Architecture

Status: proposal, 2026-12-31. Items marked **Exists** are in the code today; everything else is planned.

## 1. What we're making

**DoubleCube is the backgammon board that is fair, calm, and makes you better.**

Most people who want to play backgammon online meet the same three problems: they don't trust the dice, the app is loud and full of coins, and nobody explains why they lost. Those are our three openings.

| Pillar | What it means in practice |
|---|---|
| **Fair** | Dice anyone can check after the game. The server decides every online move. No paid advantage. |
| **Calm** | A beautiful wooden board, quick to start, no coins, no pop-ups during play. |
| **Teaches** | Hints, a review after each game, and a rating that shows you improving. |

**Who it's for**, in priority order:

1. **The casual player** who knows the rules and wants a good game in five minutes.
2. **The improver** who wants to know which move was the mistake.
3. **The learner** who has seen a board but never knew the rules.
4. **Friends** who want to play each other without making accounts.

**Not doing:** gambling or coin stakes, energy timers, loot boxes, or variants (Nackgammon, Acey-Deucey) before the main game is excellent.

## 2. The player's experience

### 2.1 First five minutes

1. The app opens straight to the board. No sign-up, no permission prompts.
2. One question: **"Have you played backgammon before?"** (Planned for the phone apps. On the website the home page offers the lessons instead.)
   - *No* → the interactive tutorial (2.6).
   - *I know the rules* → a 1-point game against an easy opponent.
   - *I play* → the home screen.
3. After the first game, the review shows one good move and one to improve. This is the moment the app sets itself apart.

### 2.2 Home page and home screen

**In browsers, the home page is the main menu (exists).** `doublecube.gg` (`site/landing/`) offers every way to play, and each button opens the game directly in it. The game at `/board` is only the board and its menu. The website is for choosing what to do, and the game for the board: the name and the links at the top lead back to the website, and so does leaving a puzzle, lesson or replay. With nothing to go on with, `/board` leads to *New game*.

| Address | Opens |
|---|---|
| `/board` | The unfinished match on this device, else *New game* |
| `/board?mode=earlier` | The unfinished match from before the game moved here, where another one was begun since. The two change places |
| `/board?mode=computer&level=3&length=3` | Begins a match against the computer, at level 1 to 5, which then has the address `/j/{code}` like every online match. Older links name the level, such as `opponent=odette` |
| `/board?mode=local&length=3` | Pass and play |
| `/board?mode=analyze` | Standalone analysis & practice board (live top-5 plays, cube advice, *Test myself*, position editor, and XGID import/share via `#xgid=...`) |
| `/check-dice#…` | Checks the dice of one game, whose numbers are after the `#` and so never reach the server. Without them, there is a box to paste them into |
| `/board?mode=friend` | A new invite for a friend. Making it also copies the link. The matches that are still open are in *My games* |
| `/board?mode=opponent` | Finding an opponent. The New game page only links to it where the server pairs strangers |
| `/board?mode=puzzle` | Today's puzzle |
| `/board?mode=learn&lesson=hitting` | One lesson, by its ID in `app/src/lessons/lessons.ts`, without one it leads to `/learn` |
| `/board?mode=replay&game=1798813498` | A game played on this device, by the time it ended. Closing it returns to *My games* |
| `/board?mode=replay&online=…` | An online game from before games had links, by its ID in the player's list |
| `/profile#settings` | The settings, which open on top of the profile. `/board?mode=settings` leads there, for older links |
| `/play` | Older links. They lead to the same thing above, by the same names (`site/landing/play.html`) |
| `/j/ABCD2345` | One match, for good: the invite, then the board for its players and the live match for anyone else, and afterwards its games, to replay and review |
| `/j/ABCD2345/2` | Its second game |

- What is left out is what was played last, and anything unknown is ignored (`app/src/play.ts`). Starting a match asks first when another one is unfinished.
- The game takes the choices out of the address once it has read them, so reloading goes on with the match instead of starting another.
- While an online match, its invite or one of its games is on screen, the address bar shows its `/j/` link. The Worker answers these links with the page of `/board` and puts the names into its link preview. `app/src/online/start.ts` decides what a link opens.
- The link shows a finished match to whoever has it, both names included, but never lets anyone play as someone else. Finished matches aren't listed anywhere, and search engines are asked to leave them out. Codes with six letters, from before links were permanent, work until their match is closed.
- The website reads what the game keeps in the browser's `localStorage` under `doublecube.`: a line about the unfinished match, the finished games on this device, the level and length chosen last, and who the player is online, with the secret. What the Unity game saved, which was the live one until January 2027, comes along once, when the game first opens after that (`app/src/import.ts`). Until then the website lists the copies that Unity left. Only pages of this site can read any of it. The website sends the secret to our own server only, in a header, and nothing from there goes to analytics.
- The home page has one button, *Play*, next to the board (above it on phones), and nothing else to choose. It leads to *New game* (`/new`, `site/landing/new.html`), which has every way to play: the computer with its level and match length, a friend, an opponent, pass and play, and a field for a friend's code. The player also picks White, Black or a random color, which is the usual choice. It counts for the computer and for a friend's invite. With strangers it is always by chance. A rematch swaps the colors, but who picked one against the computer keeps it. It isn't at `/play`, because older links to the game have that address. On 2027-01-01 the owner chose this over a board-first page and over having the choices on the home page, which was too much.
- The bar at the top has *Play*, the daily puzzle, the lessons and *My games*, with the number of matches that wait for the player's move. On phones it leaves out the lessons, which are further down the home page and at the bottom of every page.
- *Learn* (`/learn`) has the next lesson on top, a card for each lesson with how much of it is done, and the daily puzzle. In lessons, *All lessons* leads back here. The phone apps have no website around them, so there it opens a list over the board.
- A lesson and the daily puzzle look like a match: in wide windows, a panel beside the board has the question, the result and the buttons. Elsewhere the question is above the board and the buttons are below it.
- Below the first screen, for those who scroll, are the six lessons and *Why DoubleCube?*. Every page has the same links at the bottom, among them the privacy policy, which the game's menu only has in the phone apps. *Support us on GitHub* there goes straight to it. Once there are tip pages, give them a page on the website.
- *My games* (`/games`, `site/landing/games.html`) is a page of its own. Each open match is a card with a big picture of its board, the ones that wait for the player first and outlined, and six at most until the player asks for all. Below are the finished games from the server and from this device by date, with the last results as dots. Totals and the average score are only on the profile. Without any games, it leads to a game with the computer, an invite for a friend and the lessons. Each opens in the game, and closing a recording returns to the page. Someone who played before this page existed sees their games there once the game has been open again.
- *Your profile* (`/profile`) has the name, the results, the puzzle streak, a line of the scores in reviewed games, a link to the settings, and deleting the profile, without loading the game. What is only kept in the browser, such as scores, shows only there. Where the server offers sign-in, it also has signing out, *Sign in* or the player's name is at the top right of every page, and `/sign-in` leads to Google. On phones, that takes the puzzle's place in the bar, so the puzzle is at the bottom of the home page too.
- Who the player is and their name can change on both sides, so the copies `doublecube.player` and `doublecube.name` count for the game too: it reads them when it starts, and who the player is before every request. An empty text means nobody, and a missing one that nobody has written yet, so the game keeps its own.
- What the pages share is in `base.css` and `player.js`. `landing.mjs` puts both into each page, so that it arrives as one file.
- *Find an opponent* shows up after *Play a friend* once `/api/presence` says that the server pairs strangers.

**Decided on 2027-01-01: no game engine.** The game began in Unity. It is mostly a website, though, and Unity runs in a browser as a sealed box, which made every step toward one website hard. Now the board is a plain web page that uses the server's own rules, and Capacitor packages the same files as phone apps. Capacitor and not React Native, because we have to draw the board ourselves either way, and the website's pages can be used as they are. [PARITY.md](PARITY.md) lists what came along, and what was left out on purpose.

**What the phone apps need (from the owner, 2027-01-01).** They must feel like native apps:

- It must feel like a native app: screens open at once and without a connection, swiping back works, there is haptic feedback and the phone's own share sheet, and nothing looks like a browser.
- Apple turns down apps that are only a website, so its rules need a look first.

Their home screen, as planned: one large button that does the most likely thing, with everything else below it.

```
            DOUBLECUBE
   [ CONTINUE vs Robin · 2–1 · your turn ]   ← only when something is unfinished
   [ PLAY ONLINE ]
   [ PLAY THE COMPUTER ]
   [ PLAY A FRIEND ]        → share a link, or pass and play
   Daily puzzle · day 12 streak
   ─────────────────────────
   Profile      Learn      Settings
```

Match length and difficulty move off the home screen into each mode's own setup, and remember the last choice.

### 2.3 Ways to play

| Mode | Details | State |
|---|---|---|
| Computer | Five levels of difficulty (2.5) | **Exists** |
| Quick Match | 1, 3, 5 or 7 points; rated or casual | The server's part exists, switched off ([MATCHMAKING.md](MATCHMAKING.md)) |
| Friend by link | `doublecube.gg/j/ABCD2345` opens the browser, and later the app | **Exists**, in the browser |
| Pass and play | Board turns for each player | **Exists** |
| Daily puzzle | One position a day, the same for everyone (2.6) | **Exists** |
| Play by turns | Days per move, with notifications | Later |

How inviting a friend and finding an opponent should work in detail: [MATCHMAKING.md](MATCHMAKING.md) (proposal).

### 2.4 At the board

**Exists:** drag or tap to move, multi-dice moves, path preview, undo, tap dice to swap, tap cube to double, last-move trace, hints, four screen layouts, save and resume, reconnect.

**To add:**

- **Turn clock** (online). Each turn has a free 12 seconds, then draws from a bank of 2 minutes per match point. The clock is only prominent when you're into your bank. Running out loses the match. **Exists**, as an option in matches between friends; [MATCHMAKING.md](MATCHMAKING.md), section 8, has the details.
- **Proper resigning** (**exists**). You offer to lose a single game, a gammon or a backgammon, and the opponent accepts or plays on. Nothing else happens until they answer, and the clock runs for them. You can take the offer back. An offer that the opponent couldn't improve on ends the game at once: a backgammon, whatever wins them the match, or a single game once you have borne off a checker. What was refused or taken back can't be offered again in the same turn, so offers can't be used to stall. A double has to be answered first. The computer plays on when that is worth clearly more to it.
- **Leaving counts.** Giving up a match on purpose loses it (**exists**). Losing the connection or closing the page isn't leaving: the seat stays taken.
- **Less waiting.** The dice roll by themselves when doubling isn't possible, and forced moves are played for you (**both exist**, `app/src/automatic.ts`, each with a switch in the menu that is on at first). A move is forced when it is the only one, or when every way to play the rest ends in the same position. A turn without any choice also ends by itself. Once the player has made a move of their own, or taken one back, ending the turn is up to them. Nothing happens by itself while the page is in the background or a menu is open, nor before a match between strangers counts, because a first turn that plays itself would start the match for someone who isn't there. Still to come: an offer to finish races that can no longer change.
- **Beside the board** (**exists**). In wide windows (900 pixels, and half again as wide as high) the opponent, the chat, the player and the buttons are in a panel beside the board, which gets the whole height. The player is at the bottom, with either color. The cards there also say how many pips someone is ahead. The highlighted card is the only sign of whose turn it is: the owner didn't want a line of text for it. Above the board are the website's links, as on every page of the game where the window has room for them (800 pixels), and a gear opens the menu. In other large windows everything is as wide as the board. Phones have everything below each other, or beside the board when on their side. The owner chose this on 2027-01-01.
- **After a match** (**exists**). The board stays, also for a player who gives up, and the question over it offers to analyze the last game that had moves in it.
- **Chat** (**exists**). In online matches, players type anything in a small box, up to 200 characters at once. In wide windows it is always open beside the board. Elsewhere an icon opens it, and the game goes on beside it. While the box is closed, what someone says shows on their card for some seconds, and the icon gets a dot. Only the two players see what is said: the server doesn't send it to people watching (the owner decided this on 2027-01-01). Each player can mute the other for the match, which only their own device knows. The server passes messages on, five in ten seconds at most, and neither stores nor logs them. It only remembers the latest ones with the two players' open connections (50 messages, less when they are long): whoever reloads the page gets them back from the other one's connection, and once neither is connected they are gone (the owner decided this on 2027-01-01). On Cloudflare they are in the socket's attachment, which lasts while the match sleeps and ends with the socket. Nothing filters the words. The owner decided on free text on 2027-01-01, for the website first. What the app stores ask of it is in the [roadmap](ROADMAP.md).
- **Feel.** Checker weight and landing sounds, haptics on phones, and a dice cup shake.
- **Accessibility.** Scalable text, reduced motion, patterns as well as color for highlights, and full keyboard play.

### 2.5 The computer's levels

Players choose a number from 1 to 5, with a word beside it. All five levels use the same engine (3.6), made weaker by a controlled amount, so they make *human* mistakes instead of random ones.

**Exists.** The last column is how often each one beats the level above it in a 5-point match (400 matches each).

| Level | Word | Plays like | For | Beats the one above |
|---|---|---|---|---|
| 1 | Beginner | A first-week beginner | Learners | |
| 2 | Casual | Races, leaves blots | Casual players | 90% |
| 3 | Intermediate | Solid, cautious with the cube | Most players | 88% |
| 4 | Advanced | Aggressive, primes and attacks | Improvers | 72% |
| 5 | Expert | Full strength | Anyone who dares | 58% |

Each one misjudges positions by a set amount and has its own habits, such as liking to run or to hit. So they get close decisions wrong often and obvious ones rarely, as people do. Until January 2027 the levels were characters: Pip, Marlow, Odette, Bastian and The Professor. The game still knows those names, for three reasons: older games in the history get their level from them, older links have them, and the statistics go on using them in `match_start`, so that old and new numbers can be compared.

### 2.6 Learning

- **Tutorial:** six short interactive lessons. Moving, blocking, hitting and entering, bearing off, gammons, and the doubling cube. **Built.** Blocking comes second because entering from the bar depends on it.
  - Each step sets up a position and dice, gives one instruction, and waits for the player to do it on the real board. A legal move that isn't the one asked for is put back with a friendly nudge, an illegal one with the reason, and after two tries the answer is drawn. Steps can be retried, skipped or shown.
  - Progress is saved per lesson on the device. Lessons can be done in any order, resumed and replayed. The last one leads to a 1-point game against level 1.
  - Lessons are data in `app/src/lessons/lessons.ts`. `LessonRunner` judges them with the ordinary rules code, and tests check that every position is complete and every play is legal. To add a lesson, add it to that file.
- **Hints** (computer games and casual pass and play only): the best move, with a one-line reason such as "makes your 5-point". Never available in online games.
- **Game review:** every decision marked *best*, *good*, *mistake* or *blunder*, with your move in red and the better one in green on the board. **Built** (`app/src/engine/review.ts`, `app/src/review-panel.ts`). It takes a quick look at every decision and a full one at any it finds fault with. Losing less than 0.01 counts as *best*, 0.04 as *good* and 0.1 as a *mistake*, where 1 is a plain win compared with an even game.
  - **One screen**, as the owner chose on 2027-01-01: the board, what the review says about this move, all moves, and a line with the chance to win from roll to roll, with the mistakes on it. The engine's best plays are part of what the review says, the player's own among them, and trying one makes the review give way to the analysis board's panels. The moves are in two columns, one for each player. *Next mistake*, under the board, leads through them, and a finger on the line goes anywhere. Every replay reviews itself in the background, which takes a few seconds. A finished game opens at its end, with the summary, and only plays when asked to (the owner, 2027-01-01).
  - **Words beside a mistake** say only what can be seen, such as "the better move hits a checker". The engine has numbers and no reasons, so never present such a difference as the reason.
  - **The line** is the chance to win the game, and what a mistake costs is a part of the chance to win the match. As in chess, White's side is above the middle and Black's below, whoever is looking. Marks on it are mistakes, blunders and *turning points*: up to four turns that changed the chance by 10% or more, which is about the biggest change in a usual game. A mouse or finger that comes close to a mark lands on it, from further away for blunders and turning points. The keyboard and the arrows reach every step.
  - **Practice** (`app/src/practice.ts`) goes back to each bad move, and the player looks for a better one on the board. A try is judged at the score of the match, as the review does, and anything *good* or *best* counts as found. The hint says what the better move achieves, or one of its steps. Doubles are left out: with two choices, knowing that one was wrong gives the answer away.
  - **Not built:** why a game was won or lost, which needs the opponent's moves reviewed too.
- **Daily puzzle:** find the best play for one roll, then see yours next to it on the board. **Built** (`app/src/puzzle/`, `app/src/daily-puzzle.ts`). Puzzles about the cube could follow.
  - **The day** is the date on the player's own calendar, so a new puzzle comes at midnight where they are, and everyone with the same date has the same one. Number 1 was 2026-12-31.
  - **The puzzles** are 730 lines in `app/data/daily.txt`, enough until the end of 2028, after which they start over. Only add to the end of that file, or people with different versions get different puzzles on the same day. `engine-trainer` finds them: one play has to lead the rest by more than a mistake, still do so when played out thousands of times, and be missed often by casual opponents.
  - **The answer** is judged on the device by the engine, with the same verdicts as game review. A gammon counts double. The first answer is the one that counts.
  - **The streak** is the number of days in a row with an answer, right or wrong. It's worked out from the answers, which are all kept on the device. So a clock set wrong and put right again loses nothing, and flying west doesn't break it.
  - **Sharing** gives the number, a row of squares for how close it was, and the streak, but never the play.
- **Skill trend:** average error per decision over time. It improves as you do, even when the dice are against you. **Built** (`app/src/engine/skill.ts`): each reviewed game gets a score from 0 to 100, where 100 is the engine's own play. The review compares your last games with the ones before. Only reviewed games against the computer or online, with at least five decisions count, and the last 100 are kept on the device.
- **Luck:** a roll's luck is how much better its best play is than the average over all 21 rolls. **Built**: the review sets it against what your mistakes cost, both as a chance of winning the match. The opening roll is left out.

### 2.7 Fair dice

Complaints about dice are the loudest ones in online backgammon, so we make them checkable:

1. Before the game, the server makes up a secret and shows the players its hash (SHA-256). For the first game that is in the invitation, and for every other one it comes with the game before.
2. Then each player's device adds a random number of its own. A device that is too slow or too old adds nothing, and the game doesn't wait for it.
3. Every roll is computed from the secret, both numbers and its place in the game.
4. The secret is stored with the finished game. *Check these dice*, in its replay, recomputes every roll on the player's own device, and also looks whether that device had noted the hash before the game.

**Exists**, in online games that began after 2027-01-01. Neither the server nor a player can steer a roll without the check failing. The server does know the coming rolls, so it must never log, report or send the secret during a game. What the check can't show someone who only has the link is when the hash was published: that takes one of the two devices. Strangers who are paired get the hash when they open the match, and their first game waits up to three seconds for their numbers.

The page `/dice` (`site/landing/dice.html`) explains all this to players, including what follows. When something here changes, change it there too.

To check a game with other tools, press *Copy the numbers* and compute:

- The hash is the SHA-256 of the secret's text, as 64 hexadecimal digits.
- The dice come from the SHA-256 of `secret:white's number:black's number:block`, with block 0, 1, 2 and so on. Each byte below 252 gives one die, its remainder when divided by 6, plus 1. Bytes from 252 on are skipped.
- Each roll takes the next two dice. In the opening roll the first is White's and the second Black's, and equal dice are thrown again.

The calculation is in `server/src/dice.ts`, which the game uses too (`app/src/online/check-dice.ts`), with cases in `server/tests/cases/dice-cases.json`. Stored games depend on it, so it must never change. When an older version of the server began a game or went on with it, its rolls don't follow from the secret, and the game is stored without these numbers.

**How the dice of one game fell (exists).** `/check-dice` begins with one answer. "These dice were fair" is only for a device that had the hash before the game and whose own number is in the dice. Others read that the rolls match. Then it says who had the better luck, by the points rolled, and how often fair games are as far apart. Everything else is folded: every roll, how the check works, and two pictures. The owner chose this layout from three on 2027-01-01. One picture marks how often each number and doubles came up, with the zone where 95 of 100 fair results are. The other shows the game among 100 fair ones, from even to uneven. `app/src/fair-dice.ts` plays thousands of games of the same length with fair dice in the browser for them, always with the same random numbers, so that a game gets the same picture each time.

**Your dice (exists).** The page `/your-dice` (`site/landing/your-dice.html`) shows how often each number and doubles came up, for the player and the other side, and whether that is normal. The profile links to it. `server/src/rolls.ts` counts and judges. For online games the server does it (`GET /api/rolls`, the latest 500 games), and for games on the device the page runs the same functions. Nothing extra is stored. It calls dice uncommon when fair ones are that uneven in fewer than 5 of 100 cases, and rare below 1. It says nothing with fewer than 60 dice.

### 2.8 Reasons to come back

Daily puzzle and streak, a visible rating, the skill trend, unfinished matches, and rematches with recent opponents. Notifications only for things you asked for: your turn, or a friend's challenge.

### 2.9 Money

Free and open source, without ads during play.

- **Tip jar** and a **supporter pack** of cosmetic boards, checkers and dice.
- **iOS:** tips should go through in-app purchase. The current donation links open external sites, which Apple may reject, so check the rules before submitting.
- No ads: they earn little at small scale and work against "calm".

## 3. Architecture

### 3.1 The central idea: one event log

A game is a **list of events**. Everything else is derived from it.

```jsonc
{ "n": 0, "t": "start", "length": 5, "game": 1, "crawford": false }
{ "n": 1, "t": "roll",  "p": "white", "dice": [6, 3] }
{ "n": 2, "t": "move",  "p": "white", "from": 0, "to": 6 }
{ "n": 3, "t": "end",   "p": "white" }
{ "n": 4, "t": "double","p": "black", "value": 2 }
```

The same list drives live play, animation, saving, reconnecting, undo, history, replay, review and the dice check. Local games use the same format, so review and replay work offline.

Undo is an event too. The history screen hides undone moves; the log keeps them.

**Exists for local games** (`app/src/history.ts`, `app/src/timeline.ts`). Field names there differ from the example above, and match details sit beside the list instead of in a `start` event. **Also exists on the server** (`record.ts`), which writes the same `GameRecord` format. Moves that were taken back are left out there. When somebody loses the whole match by leaving it or running out of time, the last game's record says so in `endedBy` (`left` or `time`), ends with a resignation, and gives the winner the points that were missing. A match left between two games gets a record of the next game, with only its opening roll. Finished games go to the database (3.5). Nothing sends them to players yet.

### 3.2 Overview

```
 The game in app/ (browsers, and phone apps by Capacitor)
   │ HTTPS  /api/*                 │ WebSocket
   ▼                               ▼
 ┌──────────────────── Cloudflare Worker ────────────────────┐
 │ routing · login · API · static files (website and game)   │
 └───┬───────────────────┬──────────────────────┬────────────┘
     ▼                   ▼                      ▼
 Matchmaker DO      Match DO (one per match)    D1
 pairs players      rules · clocks · seats      players · ratings
                    SQLite event log ─────────► finished games
                                                R2 (planned): old game logs
```

DO = Durable Object: a small single-threaded server with its own database. Each match gets one, so matches can't affect each other.

### 3.3 Match Durable Object

**Exists**, in a simpler form. `server/src/room.ts` holds the whole match and knows nothing about where it runs. `site/src/match-object.ts` hosts it on Cloudflare, and `server/src/index.ts` on Node. The match is stored as one snapshot after every change, which includes the current game's events.

**Its tables**

| Table | Holds |
|---|---|
| `match` | Length, score, status, settings, dice commitment |
| `seats` | Color, player, token hash, clock bank, whether they are connected |
| `events` | The event log |
| `deadlines` | Upcoming seat, clock and cleanup times |

**Rules it follows**

- Save the event first, then tell the players. A crash can never lose a move someone has seen.
- State is rebuilt by replaying events, so the object can sleep at any time.
- Use Cloudflare's hibernating WebSockets. No `setTimeout` or `setInterval`; both prevent sleep.
- An object has only one alarm, so it's always set to the earliest row in `deadlines`. Alarms can fire twice, so handlers must check before acting.
- The client's ping is answered by the platform's automatic reply without waking the object. The time of the last reply shows whether a connection is dead.
- When a match ends, its result is written to D1 with the match ID as key, and retried until it succeeds. The object's own storage is deleted after seven days.

### 3.4 Connecting

**Exists.** Quick Match is switched off on doublecube.gg, until the owner switches it on. The address of each request identifies the match:

| Step | Request |
|---|---|
| First time online | `POST /api/players` → player ID and secret |
| Your results | `GET /api/profile` → finished games and decided matches, and how many of each you won |
| Your dice | `GET /api/rolls` → how often each number came up in your latest 500 games, for you and for your opponents |
| Delete your profile | `DELETE /api/players` → the player is gone for good, see 3.9 |
| Sign in | `POST /api/sign-in` → an address to open and a ticket. `POST /api/sign-in/finish` with the ticket and the code from the browser → player ID and secret, see 3.9 |
| Your matches | `GET /api/matches` → each match with its score, whose turn it is, and your seat token |
| Invite a friend | `POST /api/matches` → code and seat token |
| Look up a code | `GET /api/matches/{code}` → host, length and whether a seat is free |
| Quick Match | `WS /ws/queue` → code and seat token when paired |
| Join | `POST /api/matches/{code}/join` → seat token |
| Play or rejoin | `WS /ws/match/{code}`, first message carries the token |
| Finished games | `GET /api/games` → the player's latest 20, without moves. `?after={id}` gives the ones before that game |
| One finished game | `GET /api/games/{id}` → the same with its moves, for the replay |

Playing and rejoining become the same step, which simplifies the client. Tokens go in a message, never in the URL, because URLs end up in logs.

**Several matches at once.** A game is connected to one match at a time, and closing the connection leaves the match open. A player object, one per player, only stores which seats that player holds. The list asks each match how it's going, so nothing has to be kept in sync. The game asks again every 15 seconds while the player has matches.

**Players online.** Every open game checks in every 30 seconds with a random ID, and one lobby object counts them. It saves the list at most every 5 seconds. The number appears on the home page from five players up.

Every connection starts with `{ "type": "hello", "protocol": 4, "seatToken": "…" }`. Older apps get a clear "please update" message. Once there are app store releases, the server should support the previous protocol too. App stores roll updates out slowly, so this matters from the first release.

### 3.5 Shared data (D1)

**Exists:** `games` and `game_players`, and for signing in `identities` and `sign_ins`, in one database for the live site and one for staging. `site/migrations/` has the exact tables. Each game is one row with its whole record as JSON, which names both players and holds the score and every move. `game_players` finds a player's games.

**Reading them.** Players only get games they played in, with the color they had. Any other game gets the same answer as one that doesn't exist, and the opponent's ID is never sent. The list leaves out the moves, which a game asks for when someone opens it. The device remembers the newest 100 in the list and the moves of up to 20 opened games, so those open without a connection. A self-hosted Node server keeps the last 1,000 games in memory.

The match keeps a finished game itself until the database has it, and tries again every five minutes. Storing one twice changes nothing. The rest below is the plan:

```sql
players        (id, display_name, secret_hash, created_at, deleted_at)
ratings        (player_id, rating, experience, updated_at)
matches        (id, length, rated, winner_color, ended_reason, ended_at)
match_players  (match_id, color, player_id, score, rating_before, rating_after, error_rate)
puzzle_results (day, player_id, score)                   -- if streaks should follow a player; the puzzles ship with the app
friends        (player_id, friend_id, status)
```

- A D1 database holds at most 10 GB, which is over a million games at about 8 KB each. Old records can move to R2 without changing the API.

### 3.6 The engine

This is the most valuable piece to build, because **five features depend on it**: strong opponents, hints, review, puzzles and the skill trend. The first AI scored positions with hand-tuned points. That was fine for casual play, but it couldn't say how *likely* you are to win, which review and cube advice need.

**Exists:** a small neural network trained by playing itself, the method that TD-Gammon proved on backgammon in the 1990s.

- **In:** the position. **Out:** the chance of winning, and of winning or losing a gammon or backgammon.
- **Size:** 270 KB. It is TypeScript (`server/src/engine`, shared by the server and the game). On a device it works in a web worker, so the board never waits for it. It reads `server/data/brain.bin`.
- **Speed:** the deepest look ahead takes about 60 ms in a desktop browser. It hasn't been timed on a real phone yet.
- **Training:** `engine-trainer/` has the engine and the rules once more in C#, because training needs the speed. It writes down what its engine decides (`app/tests/engine-cases.json`) and what its game review says (`review-cases.json`), and the tests in `app/` hold the two to the same answers, so what's measured is what ships. After a change to either engine or to the brain, write both files again. Its README has the commands and results.
- **Strength:** Level 5 and hints look two rolls ahead, level 4 one, and the others none.
- **Cube decisions:** from the win chances plus a match-score table, both worked out from the rules.
- **Hints:** the best play drawn on the board, whether to double, and whether to accept. Local games only.
- **License:** GNU Backgammon is GPL. Don't copy its code, weights or tables into this MIT project. Comparing results against it as a separate program is fine.

It runs **on the device**, so analysis is free, private and works offline. Only the computer's moves in a match with a link come from the server (3.15). If ranked cheating becomes a problem, the server can analyze suspicious games later.

**Strength so far:** in 20,000 single games it won 79% against the old Hard AI and gained 0.99 points a game, even without looking ahead. Level 5 won 90% of 5-point matches against it. The old AI now lives in the trainer as the yardstick. How it compares with established programs such as GNU Backgammon hasn't been measured.

### 3.7 The game

`app/` is a web page without a framework, built with Vite. `main.ts` reads the address and starts one of the screens, each of which loads only when it is needed:

```
board.ts         draws the board and takes drags, taps and keys; knows no rules
play.ts          pass and play, and the computer without a connection
online/          start.ts: what a /j/ link opens      match.ts: the match
                 server-game.ts: own moves before the server has answered
                 search.ts: looks for an opponent, from page to page in the same tab
analyze.ts       analysis board, replay, review and branching
learn.ts         lessons/     one lesson at a time
daily-puzzle.ts  puzzle/
settings.ts, theme-editor.ts    the same choices on every screen, in the game's menu and on the website
site-settings.ts                the website's settings
engine/          network, search, cube decisions, review: in a worker
feel.ts          sounds and haptics
```

Rules, match score and dice come straight from `server/src`. What the game keeps on the device is in `localStorage` under `doublecube.board.`, apart from what it shares with the website (2.2).

**Themes.** A theme is eight colors, in `app/src/themes.ts`. They are CSS variables, and the page behind the board gets its color from them. The first one in the list, Midnight, is used until the player picks one, in the game and on the website. Each page of the website, and the game's, has the code for it in its head (`site/landing.mjs` takes it from `themes.ts`), so that no other colors show first. A very dark accent is shown lighter, as links and buttons couldn't be read with it. To make another one the default, move it to the front. The emblem (`emblem.jpg` and `icon.png` in `site/landing/`) is a picture in Midnight's colors and has to be recolored separately. Tests check that every built-in theme can be read and played. Players make their own in the website's settings, or in the phone apps in the game's menu.

**The website's settings.** *Settings*, at the bottom of every page and on the profile, opens them on top of that page. They are a second entry of the game's build, `app/src/site-settings.ts`, so that the choices, themes and sounds are the game's own code. `site/prepare.mjs` writes its address into the pages, and it only loads when someone opens it. A theme changes the whole page at once, and a small board shows the colors that the page doesn't have.

**The phone apps.** `npm run ios` puts the current version into the project in `app/ios`, which Xcode builds, and `npm run android` into the one in `app/android`, which Android Studio or Gradle builds. Both have the same files as the website and use doublecube.gg for online play.

### 3.8 Keeping the rules as they are

**Exists.** The server and the game use the same rules, `server/src/rules.ts`. `server/tests/cases/rules-cases.json` holds 3,000 positions with their legal moves, 20 whole games, and cases for the value of a win and the score of a match. The server's tests run it, and a mismatch stops the release, so the rules can't change by accident. After a deliberate change, `npm run make-rules-cases` in `server/` writes it again, and the engine trainer's own copy has to follow.

### 3.9 Accounts

1. **First online match (exists):** the server creates a player ID and a secret, kept on the device. No screen, no typing. The server stores only a hash of the secret.
2. **Optional sign-in** with Apple or Google links to that ID, so progress moves between devices. For Google in the browser version it **exists** and is switched on. Until the project is published at Google, only its test users get in.
3. **Deletion** from inside the app removes the profile and how the player signed in. Finished games stay for the opponent, showing "Deleted player". **Exists.**

**The profile (exists)** is a page of the website, with the player's name and online results. The name is kept on the device and sent with each new match, so a new one counts from the next match on. Results are counted from the stored games each time. A match counts once it is decided, also when someone left it.

**How deletion works.** Each of the player's matches gives up their seat first: the match is lost if it was really on, and the name and the player's ID go. Then the name goes from their stored games, along with the rows in `game_players` that say they played. The player object goes last, so if anything fails on the way, the player still exists and can try again. Three places can still hold something:

- Cloudflare's backups of the database, for up to 30 days.
- `admin_log`, if the owner once replaced the player's name.
- Games from matches that began before 2027-01-01, where nobody noted who played.

**How signing in works.** It goes through the browser, on every kind of device. The game gets a ticket and an address at Google, and opens the address. Google sends the browser back to the server, which asks Google who it was and sends the browser on to whoever asked, the game or the website's `/sign-in`, with a code. Only ticket and code together finish the sign-in, once and within ten minutes. So nobody can talk someone else into signing in for them: the code arrives in that person's browser, and the ticket stays in the game that asked.

- **What is kept:** Google's own ID for the person. The server doesn't ask for the e-mail address or the name.
- **The first time,** the player stays who they are, and the identity is linked to them.
- **On another device,** the device becomes that player with a secret of its own. Its matches and finished games move over, and the player it was before is deleted. This can't be undone, so the game has to say so before. If that player signs in with something else, they stay as they are instead.
- **Signing out** makes the device forget the player, along with the name, the matches and the games on it. Playing online again makes a new player. The server isn't told, and the device's secret is gone with it.
- **Up to ten devices** can be signed in besides the first. After that, the one that signed in first has to do it again.

A match that ends while the database can't be reached, in the same moment as its player moves over, can be missing from their history.

A player who never signs in and loses their phone loses their history. The app should say so once, after they have something worth keeping.

### 3.10 Ratings

The FIBS formula, backgammon's long-standing standard. It accounts for match length, and new players' ratings move faster at first. Only rated online matches count. Matchmaking starts with close ratings and widens as you wait; after 20 seconds, offer a computer game while the search continues.

### 3.11 Cheating and abuse

| Risk | Answer |
|---|---|
| Illegal moves, forged dice | Server decides both. **Exists** |
| Predictable dice | Secure random numbers. **Exists.** The scheme in 2.7 will let players check them |
| Stalling, quitting, dodging a gammon | Clock, forfeits, resignation offers |
| Using an engine | Compare error rate with rating; review by hand before acting |
| Farming rating with a second account | Limit rated games against the same opponent |
| Spam and floods | **Exists.** One visitor address can make 10 matches or players a minute, and look up 80 codes; an IPv6 network counts as one address. One player can have 20 matches open and start 40 in an hour, left ones included. A connection is closed when it sends more than 500 messages at once, or keeps sending more than 10 a second. Chat takes 5 messages in 10 seconds. Nobody meets these in normal play (`server/src/limits.ts`, `players.ts`, and `site/cloudflare.config.ts`) |
| Offensive names | Word filter, report button. The owner can replace a name in a match and in stored games (3.14). **Exists** |

### 3.12 Running it

- **Environments:** local, staging (a separate copy with its own matches and players) and production. Every release goes through staging.
- **`www.doublecube.gg`** sends everyone to the same page on `doublecube.gg`, because browsers keep saved games separately for every address. It is a redirect rule and a DNS record in the Cloudflare zone, not part of this repository.
- **On every change:** the tests of the server and of the game, and a scripted online match.
- **Watch:** matches started and finished, reconnect success, rule rejections (should be near zero; a rise means the client and server disagree), failed D1 writes, and crashes.
- **Crashes in browsers and phone apps.** **Exists.** `site/crashes.js`, which the game's build puts on its page (`app/vite.config.ts`), sends errors to `POST /api/crashes`, and the server writes each as one line in its log, where `npm run errors` finds it. It catches what the page itself throws, scripts that can't be loaded, and what the game logs as an error.
  - The report holds the message, the places in the code, the commit it was built from, and whether the game was still loading. The server adds the kind of browser and system. No player ID goes with it.
  - The server takes out addresses, invite codes, IDs, tokens, email addresses and everything in quotes, which could be a name (`server/src/crashes.ts`). It does this itself, because anyone can send it anything.
  - At most 5 reports for each time the page is opened, 10 a minute from one visitor, 60 a minute altogether at each Cloudflare location, and 4 KB each.
  - Reports don't wait for the player's answer about statistics, because they aren't statistics, and a crash while loading comes before the question.
- **Product numbers:** finished first games, players returning after a day and a week, and how often reviews are opened. They go to Traks in our own Cloudflare account, without asking, because they are anonymous: no ID of a player or device, and no page address. The device works out by itself whether a match is its first and roughly how many days ago it began, and only sends that. Traks adds the type of device and the rough location, and counts a day's visitors with a code made from the IP address and browser that changes daily; it doesn't keep the address. The website's settings have a switch, and in the phone apps the game's menu. Without a connection, up to 50 events wait on the device.
- **Backups:** D1 can be restored to any minute in the last 30 days on the paid plan, 7 on free.

**Games played by releases.** The release plays a game on staging and on the live site, and then removes it with `DELETE /api/games/{id}`, so that it isn't counted. That needs a key, which each release makes for itself. The site only gets the key's hash (`RELEASE_KEY_HASH`), and nobody keeps the key. It also only works for a player who was in the game. Any other request gets the same answer as an address that doesn't exist, and so does every request on a site published by hand (`site/src/release-tests.ts`). The key also tells the tests when to begin: right after a release, some requests and matches still reach the version before, so they wait until the new one has answered five times in a row.

### 3.13 Cost

Measured on staging on 2027-01-01 ([PRESSURE.md](PRESSURE.md)): a match writes a little over one row for each action, and a game has about 200 actions. The free plan allows 100,000 Durable Object rows written per day, which is roughly **450 online games a day**. The lobby object, which counts who is online, is awake whenever a few people are around. Awake all day, it would use most of the free plan's allowance of time, which all projects on the account share. The paid plan starts at $5 a month and includes 50 million rows a month. Computer games, reviews and hints cost nothing, since they run on the device.

### 3.14 The owner's dashboard

**Exists** in `admin/`, as a separate Worker, so that a mistake in the game's site can't open it. README.md explains how to set it up.

- **Getting in takes two checks.** Cloudflare Access stands in front of the address and lets one email address through. The Worker then checks the signed token again on every request, pages included: signature, audience, issuer, expiry and email. When a setting is missing, it refuses everyone. It has no workers.dev or preview address, which would go around Access.
- **Other sites can't use the owner's sign-in.** Everything is a POST that must come from the dashboard's own page. That also keeps names and match codes out of addresses, and so out of logs.
- **It reaches matches through a binding** to the game's Durable Objects. No public address leads to those methods. A match answers with a report of hand-picked values (`server/src/report.ts`), without seat tokens. The dashboard never asks player objects, which hold the hashes of secrets.
- **Staging is a switch on the page.** One address and one sign-in cover both.
- **Every action is noted first, in `admin_log`,** and marked as done or failed afterwards. Replacing a name notes the old name and the games it changed, so it can be put back by hand. Closing a match can't be undone.
- **Server errors are only linked to.** Reading them would need a Cloudflare key inside the Worker.
- Searching by name reads every stored game. That is fine for some hundred thousand of them.

**Left for later:** deleting players or games, blocking a player, undoing a name change with a button, renaming someone in all their open matches at once, a message of its own for players whose match was closed (today they read that nobody played for three days), and server errors on the page.

### 3.15 Matches against the computer

They run on the server like a match between two people, so they have a link, can be watched, and can be gone on with on any device of the same player.

- **The computer has the second seat.** `MatchRoom` plays for it (`playComputer`) with the engine in `server/src/engine`, which the game uses too. It does its whole turn as soon as the player's ends. So the match is stored once for that turn, and nothing has to wake up later. The game shows the turn step by step (`app/src/online/pace.ts`).
- **The dice** are like those between two people: the game begins once the player's device has added its number, and the replay can check them.
- **Nobody waits,** so there is no clock, leaving is no loss, and a match stays for 30 days. A player's list keeps the latest five, and they don't count towards the 20 matches with people or the results in the profile.
- **Without the server,** the device plays alone as before (`app/src/play.ts`). That's so without a connection, when the server takes over five seconds, and beyond the limits for new matches. Such a match has no link. Matches that began on the device also go on there.
- **Going back to a version from before this** leaves these matches standing still, without losing them.

## 4. Build order

For a checklist of everything that could come next, see [ROADMAP.md](ROADMAP.md).

Each phase ends with something playable. Sizes are relative to each other, not calendar estimates.

| # | Phase | Contains | Size | Done when |
|---|---|---|---|---|
| 0 | **Lock in** | Commit current work, real bundle IDs, browser and phone builds, CI | S | The current game runs on a real phone and in a browser |
| 1 | **Foundations** (done) | Event log, session split, replay of local games | M | All modes play as before, and any local game can be replayed |
| 2 | **Engine** (done, except timing on a real phone) | Training tool, five levels of difficulty, hints | L | Beats today's Hard AI convincingly, and answers quickly on a phone |
| 3 | **Learning** (done) | Game review, tutorial, daily puzzle, skill trend | L | A new player can go from the rules to a reviewed game |
| | **→ Public beta, without online play** | | | |
| 4 | **Cloudflare** (done; strangers are paired on staging only, until the owner switches it on) | Worker, Match and Matchmaker objects, new connection flow, shared rule vectors | L | An online match survives a deploy mid-game |
| 5 | **Fair play** | Turn clock, forfeits, resignation offers, checkable dice | M | Nobody can stall, dodge a loss, or steer a roll |
| 6 | **Identity** | Anonymous players, D1, online history | M | Finish an online game, reopen the app, replay and review it |
| | **→ Online beta** | | | |
| 7 | **Compete** | Ratings, rated matchmaking, sign-in, friends | M | Ratings settle, and progress moves between devices |
| | **→ 1.0 on the app stores** | | | |
| 8 | **Later** | Play by turns, clubs, tournaments, cosmetics, spectating | | |

Why this order:

- **Online play now comes first** (changed 2026-12-31). The queue in [ROADMAP.md](ROADMAP.md) has the current order. The original reasoning was:
- **Learning first.** It works for a single player from day one, while online play needs enough people around to find a match.
- **Foundations before the engine**, because review and replay both read the event log.
- **The first beta barely needs a server.** Games, reviews and the skill trend are kept on the device, and puzzles ship with the app, chosen by date. Only playing a friend uses the server, and that works without a crowd.
- **Fair play before matching strangers.** Stalling and dodged gammons would drive off the first players.
- **Ratings last.** They need fair play, identity and enough players to match.

## 5. Decisions to make

| Decision | Recommendation |
|---|---|
| Lead with online play or with learning? | **Decided:** learning first, and since 2026-12-31 online play. |
| Which platform launches first? | **Decided:** the browser, since a link is the easiest way to invite someone. Then iOS and Android. |
| Ads? | Leave them off. |
| Self-hosting? | The README promises a Node and Docker server. **Done:** the rules and match code are free of Cloudflare imports, and both hosts pass the same tests. |
| Is "DoubleCube" available? | Check app stores and trademarks before phase 0 sets the bundle IDs. |

## 6. Known gaps today

- On the self-hosted server, matches and players are lost when it restarts.
- A player who clears their browser data loses their online matches, because nothing else says who they are until there is a sign-in.
- The browser build works, and the iPhone build works in the Simulator. The Android build works in the emulator. No real phone has been tried.
