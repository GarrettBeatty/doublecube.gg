# DoubleCube feature list

What could come next, as of 2026-12-31. [DESIGN.md](DESIGN.md) and [MATCHMAKING.md](MATCHMAKING.md) explain the planned items in detail. Items marked **idea** are suggestions that aren't in those plans yet.

**Size** compares items with each other: S is small, M medium, L large. It isn't a time estimate.

## Built

- Five levels of difficulty against the computer, on our own engine, with hints
- Six-lesson tutorial
- Matches to 1, 3, 5 or 7 points, with the doubling cube and Crawford rule
- Pass and play on one device
- Playing a friend by link or code, with rematches and reconnecting
- Several online matches at once, kept open while you are away
- A player ID made automatically, with no sign-up
- Giving up a match counts as losing it
- A turn clock, as an option against friends: 12 free seconds a turn, then a time bank
- Watching a match live, by the same link that invited the players
- A live count of players online
- Save and resume, a history of online games and the last 20 local ones, replays and game review
- A score, a luck meter and a skill trend in game review
- Crash reports from browsers, in our own server's log
- Finished online games stored for good, with every move, in the form that replays use
- Shared rule tests, which keep the game and the server in agreement
- A daily puzzle, with a streak and a result to share
- Nine color themes, and a theme editor for making your own
- Layouts for desktop, phone portrait and phone landscape
- Browser version on Cloudflare, with a home page that is the main menu and opens the game directly in any mode
- Player names in every script the device has a font for, in the browser version
- Automatic tests, builds and publishing on every push to `main`, by way of a staging site, with a return to the previous version if the live site breaks

## Queue

Work from the top. On 2026-12-31 the owner put online play ahead of the remaining learning features. An item leaves this list when it is live, and moves to "Built".

| # | Item | Done when |
|---|---|---|
| 1 | **Firebase in the phone apps** | Analytics and crash reports from test builds for iPhone and Android arrive in the Firebase console, and nothing is sent before the player agrees. The browser version, its download size and a fresh copy of the repository without the SDK must keep building. See "Keep in mind" in STATUS.md |
| 3b | **Keep release tests out of the live numbers** | The game that each release plays on doublecube.gg still proves that games are stored and can be read back, but afterwards it is gone from the database, or never counted in the dashboard. Nobody without the release's own secret can remove or hide a game. Test games from before this (Ann against Bob, stored in the last minute of a release's Publish job) are listed for the owner, who decides about deleting them |
| 6 | **Proper resigning** | A player can offer a single game, gammon or backgammon, and the other accepts or refuses, online and against the computer |
| 7a | **One permanent link per match** | `/j/CODE` stays in the address bar and always leads to the same match: the invite before it starts, the board for its players, the live match for anyone else, and afterwards the replay and review for everyone with the link. `/j/CODE/2` opens its second game. As on Lichess, what you see depends on the match and on who you are. New codes have eight characters and are never used again, and six-character links work as long as they do today. The link alone never lets anyone play as someone else, and finished matches aren't listed anywhere or shown to search engines. The owner agreed that whoever has the link sees both names |
| 7b | **Quick chat** | In an online match, a player can send one of a few ready-made phrases and reactions, such as "Nice roll", and the other player sees it on the board without it getting in the way. Either can mute the other for the match. The server accepts only phrases it knows, limits how often they are sent, and doesn't store them. It changes the match code, so it comes after leaving and the turn clock |
| 8 | **Checkable dice** | "Check these dice" proves that a finished game's rolls were fixed before it began. They already come from secure random numbers |
| 9 | **Player profiles and deletion** | A player can change their name, see their results, and delete their profile from inside the game |
| 10 | **Sign in with Google or Apple** | Signing in on a second device shows the same matches and history. Stays off until the owner has added the credentials and approved the privacy policy |
| 11 | **Find an opponent, the game's part** | Two strangers are paired while they play the computer, as in [MATCHMAKING.md](MATCHMAKING.md), section 3. Someone who was found but is away costs nobody a loss. The server already pairs people; `FIND_OPPONENT` in `site/cloudflare.config.ts` switches it on for doublecube.gg |
| 12 | **Ratings** | Rated matches change both ratings once, and searching prefers similar ones |

Work that touches different files can go on at the same time, in sessions of its own. Resigning, quick chat and checkable dice all change the same match code, so they go one after another. Work in progress is listed in [STATUS.md](STATUS.md).

Updating dependencies and fixing problems that players can see may go ahead of the queue.

## Fair online play

| Feature | What it does | Size |
|---|---|---|
| ☐ Proper resigning | Offer a single game, gammon or backgammon, which the opponent accepts or refuses. Today resigning always costs a single game, so it's a way out of a gammon. This affects computer games too | M |
| ☐ Checkable dice | A "Check these dice" screen proves that nobody steered the rolls | M |
| ☐ Dice statistics | Your real roll distribution, to settle "the dice are rigged" | S |

## Playing other people

| Feature | What it does | Size |
|---|---|---|
| ☐ Find an opponent | Matches you with a stranger while you play the computer. The server's part is done and switched off | M |
| ☐ Quick chat | Ready-made phrases and reactions, such as "Nice roll", with a mute button | S |
| ☐ Typed chat between friends (**idea**) | Only in matches from an invite link, never stored, with mute and report. The owner chose quick chat first | M |
| ☐ Player profiles | A page with your name, results and settings, on top of today's automatic ID | M |
| ☐ Sign in with Apple or Google | Optional. Moves your matches between devices, and gets them back after clearing a browser | M |
| ☐ Ratings | A visible number for rated matches | M |
| ☐ Friends list | Challenge someone again without a new link | M |
| ☐ Your-turn notifications | Matches already wait for days; this tells you when it's your move while the game is closed | M |
| ☐ Clubs and tournaments | Brackets and leagues for groups | L |

## Learning

| Feature | What it does | Size |
|---|---|---|
| ☐ Cube puzzles (**idea**) | Daily puzzles that ask whether to double or accept | S |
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
| ☐ Arabic and Hebrew names in the phone apps | The browser version draws every script. The apps use the system's fonts, but Unity neither joins Arabic letters nor turns right-to-left text around | S |
| ☐ Accessibility | Larger text, reduced motion, patterns as well as color, full keyboard play | M |
| ☐ Languages (**idea**) | Start by collecting all text in one place | L |
| ☐ Simpler home screen in the phone apps | One large button for the most likely thing, with setup moved into each mode. In browsers the home page does this already | M |
| ☐ Install from the browser (**idea**) | Adds the web version to a home screen and lets it work offline | S |

## Before an app store release

| Task | Why | Size |
|---|---|---|
| ☐ Real iPhone and Android tests | Neither has been tried, including the engine's speed | M |
| ☐ Invite links that open the app | Today they always open the browser | M |
| ☐ Analytics in the phone apps | The browser version has it, and asks first. The phone apps still need the Firebase SDK | S |
| ☐ Privacy policy and account deletion | Stores require a policy, and deletion once there are accounts | S |
| ☐ Tips through in-app purchase on iOS | Apple may reject the current outside donation links | M |
| ☐ Name and trademark check | Confirm "DoubleCube" is free to use | S |
| ☐ Store pages | Screenshots, icon sizes and descriptions | S |

## Behind the scenes

| Task | Why | Size |
|---|---|---|
| ☐ Stronger engine | Measure it against established programs, then train further | L |
| ☐ `www.doublecube.gg` | Only the address without `www` is set up | S |

## Not planned

Gambling or coins, energy timers, loot boxes, ads during play, and open text chat between strangers. Variants such as Nackgammon wait until the main game is excellent.
