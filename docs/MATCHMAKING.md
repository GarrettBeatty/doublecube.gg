# Playing someone online

**Status: proposal.** Nothing here is built yet. It details sections 2.3, 3.3 and 3.4 of [DESIGN.md](DESIGN.md).

## The idea

Two ways to find an opponent, and neither should ever leave you staring at a spinner:

1. **Invite a friend** with a link. It works from day one, even if nobody else is playing.
2. **Find an opponent.** While the search runs, you play the computer. The search is only as good as the number of people around, so the game has to be honest about that.

**Build the invite first.** It needs no crowd, it brings in new players, and it uses the same match server that finding an opponent needs.

## 1. The online screen

Today's screen asks for a server address and has five controls of equal weight. The new one:

```
              PLAY ONLINE
   Playing as  Robin  ✎

   Match to   [1] [3] [5] [7]

   [ FIND AN OPPONENT ]
   [ INVITE A FRIEND  ]

   Have a code?  [ ______ ]  JOIN
```

- The name and match length are remembered. The first time, a name is suggested, so nobody has to type before playing.
- The server address moves to Settings, in development builds only.

## 2. Inviting a friend

**The person inviting**

1. Taps *Invite a friend*. The match exists straight away.
2. Sees the link `doublecube.gg/j/K7M4QX`, with **Share** (phones) or **Copy link** (computers), and the code in large letters for reading aloud.
3. Can stay, play the computer, or close the app. The invite lasts **24 hours** and shows on the home screen as *Waiting for your friend*, with a cancel button.

**The friend**

1. Opens the link. A small page appears at once, while the game loads behind it: *"Robin invited you to a match to 3."*
2. Confirms a name and taps **JOIN**. No account, no install.

**When both are there,** the match starts. If the inviter is away, the friend sees *"Robin isn't here yet"* and can wait or play the computer. Neither player's clock runs until both have arrived.

| What can go wrong | What the friend sees |
|---|---|
| Someone already took the seat | "This match already has two players." + *Play someone else* |
| Expired or cancelled | "This invite is no longer open." + *Invite them instead* |
| Mistyped code | "No match with that code." The text stays, ready to correct |
| They open their own link | They return to their own seat. They can't join themselves |
| Old app version | "Please update to play online." |

## 3. Finding an opponent

1. Tap *Find an opponent*. A small bar appears: *Looking for an opponent · 0:07 · Cancel*.
2. Offer *Play Marlow while you wait*. The bar stays on top of that game.
3. After 20 seconds without a match, say so plainly: *"Nobody else is looking right now. We'll keep trying while you play."*
4. When someone is found: a sound, and *"Found Sam!"* with a 5-second countdown. The computer game is saved to continue later.
5. Someone who doesn't make a move or roll in the first 30 seconds is taken to be away. The match is cancelled without a loss for either, and the other player goes back to the front of the search.

**Match length splits a small crowd into four smaller ones.** So the lengths here are "any of these", with 3 and 5 switched on by default. Two players get the shortest length they both accept.

**Later, with ratings:** begin with similar ratings and accept a wider range as the wait grows. Until then, whoever has waited longest goes first.

## 4. Starting, ending and coming back

- **Start:** both names, the match length, and the opening roll that decides who begins.
- **End:** *Rematch*, *Review game*, *New opponent*. A rematch needs both players, and shows when the other one has asked or left.
- **Dropped connection:** the seat is held and rejoined automatically, as today.
- **Closed the app:** the home screen's large button becomes *Continue vs Sam*.
- **One live match at a time.** Starting a search with an invite open is fine. Whichever comes first wins, and the other is cancelled after asking.

## 5. How it works on Cloudflare

| Piece | Job |
|---|---|
| **Worker** | Serves the game and the invite page, passes each request on, limits how often one address can create or try codes |
| **Match object**, one per match | Seats, rules, event log, invite expiry. Its name is the code, so finding a match needs no lookup table |
| **Matchmaker object**, one in total | The list of people searching. Pairs two, creates their match, hands each a seat, and forgets them |

- **Codes:** six characters without look-alikes (no 0/O, 1/I/L). That's 31 letters and digits, about 890 million codes. With a limit on attempts, guessing an open invite isn't practical.
- **The code only gets you an empty seat.** Returning to a seat needs the secret token kept on that device. The token never appears in a link.
- **Creating a code** fails if that match object is already in use, and tries another.
- **Searching** keeps one socket open to the matchmaker. Closing it leaves the search, so nobody is matched with a person who has gone.
- **One matchmaker is enough** for a long time: it only holds a list and pairs people. It can be split by region if that ever changes.
- **Game review** needs the server to send the finished game's event log to both players. The match object keeps that log anyway.

## 6. Build order

1. Match object with the existing rules, and create, join and rejoin.
2. Invite link, invite page, and the new online screen. **Friends can play here.**
3. Matchmaker, the search bar, and playing the computer while waiting.
4. Rematch, new opponent, and reviewing online games.

The turn clock and forfeits (phase 5 in DESIGN.md) should come before *Find an opponent* opens to the public. Friends can manage without them; strangers can't.

## 7. To decide

| Question | Recommendation |
|---|---|
| Invite links before finding strangers? | Yes. |
| Match lengths when searching | "Any of these", with 3 and 5 on |
| Play the computer while waiting? | Yes. It's what makes a quiet server bearable |
| How long an invite lasts | 24 hours |
| Show how many people are online? | Not until the number is encouraging |
