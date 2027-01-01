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
- A profile with your name and online results, which you can delete from inside the game
- Giving up a match counts as losing it
- Resigning a single game, gammon or backgammon, which the opponent or the computer can refuse
- A turn clock, as an option against friends: 12 free seconds a turn, then a time bank
- One link per match for good, which afterwards opens its replays and reviews
- Chat in online matches, where players can type anything, and a way to mute the opponent
- Dice in online games that anyone can check after the game
- Limits on how many matches someone can start and how much a connection can send, against spam
- Watching a match live, by the same link that invited the players
- A live count of players online
- Save and resume, a history of online games and the last 20 local ones, replays and game review
- A score, a luck meter and a skill trend in game review
- Crash reports from browsers, in our own server's log
- Releases take their own test games out of the database again
- Finished online games stored for good, with every move, in the form that replays use
- Shared rule tests, which keep the game and the server in agreement
- A daily puzzle, with a streak and a result to share
- Nine color themes, and a theme editor for making your own
- Layouts for desktop, phone portrait and phone landscape
- Browser version on Cloudflare, with a home page that is the main menu and opens the game directly in any mode
- Player names in every script the device has a font for, in the browser version
- `www.doublecube.gg` leads to the same page on `doublecube.gg`
- Automatic tests, builds and publishing on every push to `main`, by way of a staging site, with a return to the previous version if the live site breaks

## Queue

Work from the top. Later on 2027-01-01 the owner put accounts next, as item A. On 2027-01-01 the owner put A to C first, so that strangers can be paired after them, and then D and E, about the dice. On 2026-12-31 the owner put online play ahead of the remaining learning features. An item leaves this list when it is live, and moves to "Built".

| # | Item | Done when |
|---|---|---|
| A | **Profile, sign-in and account pages on the website** | The name, online results and deleting the profile are on a page of the website, which opens without loading the game, and the link at the bottom of the home page leads there. On the website, *Sign in* at the top right leads to a page with *Continue with Google* and *Keep playing without an account*. Signed in, it shows the player's name and leads to the account: name, sign out, delete. *My games* says when games are only in this browser. All of it only shows where the server offers sign-in, so it can be built before item 10a. The designs are on the canvas "DoubleCube home page ideas", page "Accounts and games" |
| A2 | **Invite a friend on the website** | *Play a friend* makes the link, shares it and waits for the friend on the website. The board opens once the friend has joined. The screens in the game stay for the phone apps |
| B | **House rules page** | A short page of conduct and terms, linked from the home page and the game. The text goes live when the owner has approved it |
| C | **Pressure test** | A script plays many matches with watchers at once against staging. What the server can take, and what gave way first, is written down |
| D | **"How our dice work" page** | A short page in plain language, linked from the home page and from CHECK THESE DICE. It says how online dice are made and checked, and also what the check can't show, and that games against the computer and pass and play have ordinary random dice. See [DESIGN.md](DESIGN.md), section 2.7 |
| E | **Dice statistics** | Players see how often they rolled each number and doubles, next to what is expected, and whether the difference is normal for that many rolls. Online and local games are counted apart |
| 1 | **Firebase in the phone apps** | Analytics and crash reports from test builds for iPhone and Android arrive in the Firebase console, and nothing is sent before the player agrees. The browser version, its download size and a fresh copy of the repository without the SDK must keep building. See "Keep in mind" in STATUS.md |
| 10a | **Sign in with Google: switch it on** | Players sign in from YOUR PROFILE in the browser version, and a second device shows the same matches and history. It is built, see [DESIGN.md](DESIGN.md), section 3.9, and a draft of the privacy policy is in [PRIVACY.md](PRIVACY.md). **Waits for the owner**, see [STATUS.md](STATUS.md) |
| 10b | **Sign in with Google in the phone apps** | The same in test builds for iPhone and Android, where the browser has to lead back to the app |
| 10c | **Sign in with Apple** | The same with Apple. Deleting a profile also tells Apple to end the sign-in, which Apple asks for. **Waits for the owner**, see [STATUS.md](STATUS.md) |
| 11 | **Find an opponent: switch it on** | Strangers are paired on doublecube.gg, as in [MATCHMAKING.md](MATCHMAKING.md), section 3. It is built, and on for staging. **Waits for the owner**, see [STATUS.md](STATUS.md) |
| 12 | **Ratings** | Rated matches change both ratings once, and searching prefers similar ones |

Work that touches different files can go on at the same time, in sessions of its own. Work in progress is listed in [STATUS.md](STATUS.md).

Updating dependencies and fixing problems that players can see may go ahead of the queue.

## Fair online play

| Feature | What it does | Size |
|---|---|---|
| ☐ Clean names from the start (**idea**) | Turn away rude names as they are typed, instead of only replacing them later in the dashboard. DESIGN.md's fair-play table plans the word filter; the queue has none | S |
| ☐ Report a match (**idea**) | A button in the match menu brings a match to the dashboard's attention, with the reason, so the owner sees it with the board still there | S |

## Playing other people

| Feature | What it does | Size |
|---|---|---|
| ☐ Find an opponent | Matches you with a stranger while you play the computer. Done, and switched off on doublecube.gg | M |
| ☐ Sign in with Apple or Google | Optional. Moves your matches between devices, and gets them back after clearing a browser. Google in the browser version is done, and switched off | M |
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
| ☐ Past puzzles (**idea**) | Play any day's puzzle you missed in the last fortnight, with your streak shown as a small calendar | S |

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
| ☐ Load the game early | *New game* loads the game's files in the background, so that the board appears sooner. Measure the wait before and after, and leave it out when the browser asks to save data | S |
| ☐ The board as part of the website's page | See the direction in [DESIGN.md](DESIGN.md), section 2.2. Start with the top bar, then the menu, then the score and buttons | L |
| ☐ Arabic and Hebrew names in the phone apps | The browser version draws every script. The apps use the system's fonts, but Unity neither joins Arabic letters nor turns right-to-left text around | S |
| ☐ Accessibility | Larger text, reduced motion, patterns as well as color, full keyboard play | M |
| ☐ Languages (**idea**) | Start by collecting all text in one place | L |
| ☐ Simpler home screen in the phone apps | One large button for the most likely thing, with setup moved into each mode. In browsers the home page does this already | M |
| ☐ Install from the browser (**idea**) | Adds the web version to a home screen and lets it work offline | S |
| ☐ Send feedback (**idea**) | One button that tells the owner what broke or what a player wants, with the game's version, and the match code when it is about a match. Nothing else is asked for | S |

## Before an app store release

| Task | Why | Size |
|---|---|---|
| ☐ Real iPhone and Android tests | Neither has been tried, including the engine's speed | M |
| ☐ A closed test with real people | TestFlight and Google Play internal testing for a few weeks before the store pages go up. Fix what the testers report | M |
| ☐ Chat that the stores accept | Players can type anything to each other. Both stores then ask for a filter, a way to report and block people, and someone who acts on reports. The owner put this off until the apps are due | M |
| ☐ Invite links that open the app | Today they always open the browser | M |
| ☐ Analytics in the phone apps | The browser version has it, and asks first. The phone apps still need the Firebase SDK | S |
| ☐ Privacy policy | Stores require one. Deleting a profile is built | S |
| ☐ Menus outside Unity in the phone apps | See the direction in [DESIGN.md](DESIGN.md), section 2.2. Starts with a small test on a real iPhone: one page, the board behind it, and back | L |
| ☐ Tips through in-app purchase on iOS | Apple may reject the current outside donation links | M |
| ☐ Name and trademark check | Confirm "DoubleCube" is free to use | S |
| ☐ Store pages | Screenshots, icon sizes and descriptions | S |

## Behind the scenes

| Task | Why | Size |
|---|---|---|
| ☐ Stronger engine | Measure it against established programs, then train further | L |
| ☐ A page for when things are down (**idea**) | If the live check ever fails between two versions, people should see "back shortly" instead of a browser error | S |

## Not planned

Gambling or coins, energy timers, loot boxes, and ads during play. Variants such as Nackgammon wait until the main game is excellent.
