# DoubleCube feature list

What could come next, as of 2026-12-31. [DESIGN.md](DESIGN.md) and [MATCHMAKING.md](MATCHMAKING.md) explain the planned items in detail. Items marked **idea** are suggestions that aren't in those plans yet.

**Size** compares items with each other: S is small, M medium, L large. It isn't a time estimate.

## Built

- Five computer opponents on our own engine, with hints
- Six-lesson tutorial
- Matches to 1, 3, 5 or 7 points, with the doubling cube and Crawford rule
- Pass and play on one device
- Playing a friend by link or code, with rematches and reconnecting
- Several online matches at once, kept open while you are away
- A player ID made automatically, with no sign-up
- A live count of players online
- Save and resume, a history of the last 20 local games, replays and game review
- Nine color themes, and a theme editor for making your own
- Layouts for desktop, phone portrait and phone landscape
- Browser version on Cloudflare, with a landing page

## Suggested next

1. **Test on real phones and fix what turns up.** Everything so far was tested on a computer.
2. **Turn clock, forfeits and proper resigning.** Without them, an online opponent can stall or leave without losing.
3. **Daily puzzle.** A reason to come back every day, and it needs no other players.
4. **Review for online games.** The feature that sets the game apart doesn't cover friend matches yet.
5. **Find an opponent.** Strangers need number 2 first.

## Fair online play

| Feature | What it does | Size |
|---|---|---|
| ☐ Turn clock | 12 free seconds a turn, then a time bank. Running out loses the match | M |
| ☐ Leaving counts as a loss | Today a match someone leaves ends with no winner | S |
| ☐ Proper resigning | Offer a single game, gammon or backgammon, which the opponent accepts or refuses. Today resigning always costs a single game, so it's a way out of a gammon. This affects computer games too | M |
| ☐ Checkable dice | A "Check these dice" screen proves that nobody steered the rolls | M |
| ☐ Dice statistics | Your real roll distribution, to settle "the dice are rigged" | S |

## Playing other people

| Feature | What it does | Size |
|---|---|---|
| ☐ Find an opponent | Matches you with a stranger while you play the computer. Replaces the old Quick Match | L |
| ☐ Online history, replay and review | The server has to record each game's moves first | M |
| ☐ Reactions | Six preset ones, such as "Nice roll", with a mute button | S |
| ☐ Player profiles | A page with your name, results and settings, on top of today's automatic ID | M |
| ☐ Sign in with Apple or Google | Optional. Moves your matches between devices, and gets them back after clearing a browser | M |
| ☐ Ratings | A visible number for rated matches | M |
| ☐ Friends list | Challenge someone again without a new link | M |
| ☐ Your-turn notifications | Matches already wait for days; this tells you when it's your move while the game is closed | M |
| ☐ Watching games | Watch a match by link, without a seat. By default only people with the link can | M |
| ☐ Clubs and tournaments | Brackets and leagues for groups | L |

## Learning

| Feature | What it does | Size |
|---|---|---|
| ☐ Daily puzzle | One position a day for everyone, with a streak and a result to share | M |
| ☐ Skill trend | Your average mistake per decision over time, independent of luck | S |
| ☐ Luck meter (**idea**) | Shows after a game how much was dice and how much was play | S |
| ☐ Practice your mistakes (**idea**) | Turns the blunders from your own games into puzzles | M |
| ☐ Second set of lessons (**idea**) | Opening moves, priming, back games, and cube decisions by match score | M |
| ☐ Opening trainer (**idea**) | Drills the best play for each opening roll | S |
| ☐ Pip-count trainer (**idea**) | Quick rounds of counting a position | S |
| ☐ Set up any position (**idea**) | Arrange the board, then analyze it or play on from there | M |
| ☐ Import and export games (**idea**) | Common text formats, for use with other backgammon programs | M |

## At the board

| Feature | What it does | Size |
|---|---|---|
| ☐ Automatic rolling | Rolls for you when doubling isn't possible | S |
| ☐ Forced moves played for you | Optional | S |
| ☐ Finish decided races | Offers to skip to the end when the result can't change | S |
| ☐ Haptics | A small tap when checkers land, on phones | S |
| ☐ Richer sounds and dice cup | Checker weight, landings and a shake before rolling | M |
| ☐ Longer matches (**idea**) | 9, 11 or 15 points | S |
| ☐ Money play (**idea**) | Single games with the Jacoby rule and beavers, played for points only | M |

## For everyone

| Feature | What it does | Size |
|---|---|---|
| ☐ Font with more characters | Names in non-Latin scripts may not show in browsers today | S |
| ☐ Accessibility | Larger text, reduced motion, patterns as well as color, full keyboard play | M |
| ☐ Languages (**idea**) | Start by collecting all text in one place | L |
| ☐ Simpler home screen | One large button for the most likely thing, with setup moved into each mode | M |
| ☐ Install from the browser (**idea**) | Adds the web version to a home screen and lets it work offline | S |

## Before an app store release

| Task | Why | Size |
|---|---|---|
| ☐ Real iPhone and Android tests | Neither has been tried, including the engine's speed | M |
| ☐ Invite links that open the app | Today they always open the browser | M |
| ☐ Set up Firebase analytics | The game is ready and asks first. It needs a Firebase project, and the phone apps need its SDK | S |
| ☐ Privacy policy and account deletion | Stores require a policy, and deletion once there are accounts | S |
| ☐ Tips through in-app purchase on iOS | Apple may reject the current outside donation links | M |
| ☐ Name and trademark check | Confirm "DoubleCube" is free to use | S |
| ☐ Store pages | Screenshots, icon sizes and descriptions | S |

## Behind the scenes

| Task | Why | Size |
|---|---|---|
| ☐ Automatic tests on every push | Tests only run by hand today | M |
| ☐ Shared rule tests | Checks that the game and the server agree on every legal move | M |
| ☐ Usage alert and error monitoring | Know about costs and crashes before players report them | S |
| ☐ Update dependencies | Two Dependabot pull requests are open, including Node 20 to 26 | S |
| ☐ Stronger engine | Measure it against established programs, then train further | L |
| ☐ `www.doublecube.gg` | Only the address without `www` is set up | S |

## Not planned

Gambling or coins, energy timers, loot boxes, ads during play, and open text chat. Variants such as Nackgammon wait until the main game is excellent.
