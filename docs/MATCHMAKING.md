# Playing someone online

**Status:** inviting a friend is built (steps 1 and 2 in section 6). Finding an opponent is built too, and switched off on doublecube.gg. This details sections 2.3, 3.3 and 3.4 of [DESIGN.md](DESIGN.md).

## The idea

Two ways to find an opponent, and neither should ever leave you staring at a spinner:

1. **Invite a friend** with a link. It works from day one, even if nobody else is playing.
2. **Find an opponent.** While the search runs, you play the computer. The search is only as good as the number of people around, so the game has to be honest about that.

**Build the invite first.** It needs no crowd, it brings in new players, and it uses the same match server that finding an opponent needs.

## 1. The online screen

```
              PLAY ONLINE                            PLAY A FRIEND
   Your name   Robin                      Your name   Robin

   Lengths you would play                 Match to   [1] [3] [5] [7]   Clock [OFF]
   [1] [3] [5] [7]
                                          [ INVITE A FRIEND  ]
   [ FIND AN OPPONENT ]
   [ PLAY A FRIEND    ]  ------------->   Have a code?  [ ______ ]  OPEN
```

- Strangers and friends have a screen each, because lengths are chosen differently and only friends choose about the clock. Where the server doesn't pair strangers, the second screen is the only one.

- The name and match length are remembered. A name is optional, so nobody has to type before playing.
- The server address moves to Settings, in development builds only.

## 2. Inviting a friend

**The person inviting**

1. Taps *Invite a friend*. The match exists straight away.
2. Sees the link `doublecube.gg/j/K7M4QXRT`, with **Share** (phones) or **Copy link** (computers), and the code in large letters for reading aloud.
3. Can stay, play the computer, or close the app. The invite lasts **24 hours** and is listed under *Online matches*, where it can also be cancelled. A message tells them when the friend joins.

**The friend**

1. Opens the link. A small page appears at once, while the game loads behind it: *"Robin invited you to a match to 3."*
2. Confirms a name and taps **JOIN**. No account, no install.

**The match starts when the friend joins.** If the inviter is away, the friend sees *"Robin isn't here right now"* and can wait, or go and do something else. Neither player's clock should run until both have arrived.

| What can go wrong | What the friend sees |
|---|---|
| Someone already took the seat | "This match already has two players." + *Play someone else* |
| Expired or cancelled | "This invite is no longer open." + *Invite them instead* |
| Mistyped code | "No match with that code." The text stays, ready to correct |
| They open their own link | They return to their own seat. They can't join themselves |
| Old app version | "Please update to play online." |

## 3. Finding an opponent

**Built** (`app/src/online/search.ts`, `finder.ts`).

1. Tap *Find an opponent*. The time counts up: *Looking for an opponent · 0:07 · Stop*.
2. Offer *Play the computer*, or going on with the unfinished match if there is one. A small bar stays above the board.
3. After 20 seconds without a match, say so plainly: *"Nobody else is looking right now. We'll keep trying while you play."*
4. When someone is found: a sound, and *"Found Sam!"* with a 5-second countdown. The computer game is saved to continue later.
5. Someone who doesn't open the match within 30 seconds is taken to be away. So is someone who then doesn't move or roll for 30 seconds on their first turn. The match is called off without a loss for either, and the other player goes on searching, with the time they had waited before.

**A match between strangers counts once both have played** (`start` in `room.ts`). Until then no clock runs, a countdown shows how long the player has, and leaving costs nothing. The first game begins once both are there, which is also when their devices add to its dice.

**A browser tab in the background stays in the search for a few minutes,** and its title says when someone is found. Browsers slow such tabs down, and phones stop them, so that the server misses them in the end. The search goes on with its place in line when the player returns, and from page to page in the same tab, unless they were away from the game for over two minutes.

**How long someone has waited** comes from their own device, so the server believes at most ten minutes.

**Match length splits a small crowd into four smaller ones.** So the lengths here are "any of these", with 3 and 5 switched on by default. Two players get the shortest length they both accept.

**Later, with ratings:** begin with similar ratings and accept a wider range as the wait grows. Until then, whoever has waited longest goes first.

## 4. Starting, ending and coming back

- **Start:** both names, the match length, and the opening roll that decides who begins.
- **End:** *Rematch*, *Review game*, *New opponent*. A rematch needs both players, and shows when the other one has asked or left.
- **Dropped connection:** the game reconnects by itself, and the seat stays taken in the meantime.
- **Closed the app:** it opens the match that was on screen.
- **Leaving loses the match (built).** Whoever gives up a match loses it, and the other player gets all the points that were left to win. Both are told so, at once or in their list of matches. It counts from the moment both players have been in the match. So cancelling an invite, or giving up on a friend who never showed up, costs nothing, and neither does leaving a match that is over. Losing the connection or closing the page isn't leaving.
- **Several matches at a time (built).** A match against a friend stays open when either player leaves the screen, and ends after three days without a move. *Online matches* lists up to 20, with your turns first. Going to the main menu never ends a match; *Give up match* does.
- **Matches against strangers** always have a turn clock (section 8). Both players expect to finish those in one sitting.

## 5. How it works on Cloudflare

| Piece | Job |
|---|---|
| **Worker** | Serves the game and the invite page, passes each request on, limits how often one address can create or try codes |
| **Match object**, one per match | Seats, rules, event log, invite expiry. Its name is the code, so finding a match needs no lookup table |
| **Matchmaker object**, one in total | The list of people searching. Pairs two, creates their match, hands each a seat, and forgets them |

- **Codes:** eight characters without look-alikes (no 0/O, 1/I/L). That's 31 letters and digits, about 850 billion codes. With a limit on attempts, guessing one isn't practical. A code belongs to its match for good: the match's object remembers that it was used, and the stored games are found by it (`GET /api/matches/{code}/games`). Six-character codes are from before that, and can be used again.
- **The code only gets you an empty seat.** Returning to a seat needs the secret token kept on that device. The token never appears in a link.
- **Creating a code** fails if that match object is already in use, and tries another.
- **Searching** keeps one socket open to the matchmaker. Closing it leaves the search, so nobody is matched with a person who has gone.
- **The messages** are at the end of `protocol.ts`. The first one is `search`, with the player's ID and secret, a name, and the lengths they accept. Someone who has waited before adds `waitedMs`. The answers are `searching`, then `opponent_found` with the code, a seat token, the opponent's name and the length, or `error`. The server closes the socket after the last two.
- **The code** is in `server/src/matchmaker.ts`, and `site/src/matchmaker-object.ts` hosts it. Searching again, from another window or after losing the connection, ends the earlier search and keeps its place in line.
- **The switch** is `FIND_OPPONENT` in `site/cloudflare.config.ts`: on for staging and local copies, off on doublecube.gg, where `/ws/queue` answers 404. The Node server always has it on. `findsOpponents` in the answer of `/api/presence` tells the game and the home page, which otherwise don't mention strangers.
- **One matchmaker is enough** for a long time: it only holds a list and pairs people. It can be split by region if that ever changes.
- **Game review** needs the server to send the finished game's event log to both players. The match object keeps that log anyway.

## 6. Build order

1. Match object with the existing rules, and create, join and rejoin.
2. Invite link, invite page, and the new online screen. **Friends can play here.**
3. Matchmaker, the search bar, playing the computer while waiting, and calling off when someone found is away. **Done.**
4. Rematch and reviewing online games (done). *New opponent* in the result of a match is still to come.

The turn clock and forfeits, which had to come before *Find an opponent* opens to the public, are built.

## 7. To decide

| Question | Recommendation |
|---|---|
| Invite links before finding strangers? | Yes. |
| Match lengths when searching | "Any of these", with 3 and 5 on |
| Play the computer while waiting? | Yes. It's what makes a quiet server bearable |
| How long an invite lasts | 24 hours |
| Show how many people are online? | **Built:** shown from five players up |

## Watching a match

The invite link also becomes the watch link: once both seats are taken, opening it offers to watch instead of join. Only people who were given the link can watch. Players can copy it again from the match menu, and everyone sees how many are watching.

- **Server:** a new client message `watch` (with the protocol version) instead of `hello`. Connections get a third place, `"watchers"`, beside the two seats. The room answers with `watching` (both names, state, match), sends it again for each new game, and passes on `state_update`, `double_offered`, `game_over` and `match_closed`. `watchers` carries the count. At most 50 per match, and they can never act.
- **Compatibility:** only additions, so the protocol version and stored matches stay as they are.
- **HTTP:** `MatchInfo` gains `guestName`, empty while the seat is free.
- **Game:** a `WatchSession` that shares its message handling with `OnlineSession` through a common base class. Nobody is local, so all actions are off. The invite stays in the address bar while watching, so reloading returns to the match.

## 8. The turn clock

**Built.** Matches between friends have no clock unless whoever invites switches *Turn clock* on. Matches from *Find an opponent* always have one. A match keeps what it began with, rematches included.

- **Time:** every turn has 12 free seconds. After that the player's bank runs: 2 minutes for every point the match is played to, for the whole match. Running out loses the match, and the winner gets all the points that were left.
- **Whose time runs:** whoever has to roll, move or answer a double. Each time that changes, the next player gets new free seconds. Taking moves back doesn't.
- **When it starts:** once both players have been in the match, and between strangers once both have played. Until then nobody loses anything, by leaving or by time.
- **Being away doesn't stop it.** Losing the connection, closing the page or going to the main menu leaves the clock running. The game warns before going to the menu, and shows the right time on return.
- **Between two games** nobody's time runs. The next game begins by itself after 30 seconds, or at once when both are ready, so nobody can stall there.
- **After running out of time** the match stays open for a rematch, with full clocks, like any match that was played to the end.
- **The server decides,** by its own time (`server/src/clock.ts`). It wakes up at the deadline even when nobody is connected, and a move that arrives later doesn't count. A release or a restart in the middle of a turn changes nothing, because what is stored is when the turn began.
- **Messages** carry what is left, in milliseconds, instead of a time of day, since two devices never agree on that. The game counts down from there for display only. Matches without a clock leave the field out.
- **On screen:** each player's card shows the bank, with the free seconds beside it. It is gray at first, gold once the bank runs, and red from 20 seconds left, when the player also hears a chime and sees a warning. People watching see the same, and can't touch it.
