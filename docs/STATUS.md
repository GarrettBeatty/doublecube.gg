# Status

Kept up to date by whoever finishes a piece of work. Newest first, and only the last ten entries.

## Waiting for the owner

| What | Why | Blocks |
|---|---|---|
| Google sign-in credentials, made with the garrettbdev account: in the Google Cloud console, an OAuth client of the type "Web application", with the return addresses `https://doublecube.gg/api/sign-in/google/callback` and the same path on the staging address. Its client ID and secret go to Cloudflare, as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` of the Workers `doublecube` and `doublecube-staging`. Never put the secret in the repository | Only the owner can create them. Both parts are built, and need these and `SIGN_IN` set to "on". The tables are in both online databases since 2027-01-01. `SIGN_IN` is in `site/cloudflare.config.ts` | Sign-in with Google (queue items 10a and 10b) |
| Apple Developer membership and sign-in key | Costs money, and only the owner can create them | Sign-in with Apple (queue item 10c), App Store |
| Read and approve a privacy policy. The draft is `docs/PRIVACY.md`, with gaps in [brackets] that only the owner can fill. It also needs a page on the site, and a link to it in the game and in Google's settings | It's a legal text. It has to say that finished online games are kept for good, with the players' names, and that the browser version reports crashes to our own server, also when statistics are off. Also that anyone with the link to a match can see its games, names included, and that chat messages pass through our server to everyone in the match and aren't kept. And that a player can delete their profile: their finished games then stay for the opponents without the name, and backups hold the old data for up to 30 days. And that for players who sign in, we keep Google's ID for them, but neither their e-mail address nor their name. | Opening sign-in to players |
| The Firebase configuration files for the phone apps: in the DoubleCube project of the Firebase console (garrettbdev account), add an iPhone app and an Android app, both named `codes.beatty.doublecube`, and download `GoogleService-Info.plist` and `google-services.json` to `~/Downloads/doublecube-firebase/` | It needs a sign-in to the console. Checked on 2026-12-31: the files on the Mac belong to other games | Firebase in the phone apps (queue item 1) |
| Decide whether to delete four old test games from the live database. Releases played them, Ann against Bob, before they cleaned up after themselves: `c5bd29fe-2272-4bb5-80a7-6b0b49806f94:1`, `dc930eae-ef55-41ba-8bd7-1cc6ec2901ad:1`, `887f9d86-1687-429a-82c1-a8714a462ba9:1` and `acc57348-f674-464f-af6b-d0c9845b65f5:1` | Deleting stored games can't be undone. Each was stored while a release was checking the live site, and no other games have these names. On 2027-01-01 they were four of the six games there | Nothing. Until then the dashboard counts them |
| Say when strangers are paired on doublecube.gg. Everything is built, and on staging it is on. To switch it on, set `FIND_OPPONENT` to "on" for the live site too, in `site/cloudflare.config.ts` | On 2027-01-01 the owner decided that limits against spam, the house rules and a pressure test come first. The limits and the pressure test are done. The owner then put the house rules on hold, so whether strangers are paired without them is the owner's call | Find an opponent (queue item 11), and ratings after it |
| Check that the GNU Backgammon analysis works in `/board?mode=analyze`, once `300b618` is live. On 2027-01-01 the live site and staging both reported it as switched on, so the deployment and its settings seem done | No analysis was tried in the automatic run that noticed this | Optional GNU Backgammon 2-ply deep analysis in `/board?mode=analyze` |
| Try the game on a real iPhone and Android phone | Nothing has been tested on one | App store releases |

## In progress


## Finished

- **2027-01-01: Releases get past staging again.** Two releases in a row (`66a2016` and `7b6cd33`) stopped there, because a test expected the exact answer about who is online, and staging now also says that it has GNU Backgammon. The test now allows the optional parts that a server has switched on, sign-in included. Players noticed nothing: the live site kept the version before.
- **2027-01-01: Optional GNU Backgammon container service.** Added a separate Cloudflare Containers Worker in `gnubg/` wrapping stock Debian `gnubg -t` (scales to zero after 2 minutes, max 2 instances, protected by `X-Gnubg-Key`), a rate-limited `/api/analyze/gnubg` proxy in `site/src/worker.ts` (off until `GNUBG_URL` and `GNUBG_KEY` are set), and a *GNU Backgammon (2-ply)* card in `/board?mode=analyze` when enabled. Passed Python unit tests, `server/` and `site/` typechecks and tests, `app/` build, and `site/` dry-run deploy.
- **2027-01-01: Standalone analysis and practice board.** Added `/board?mode=analyze` (linked from *New game* and from an *Analyze* button in game replays) running 100% on the device: play both sides, roll or pick any dice, view live top-5 plays and cube decisions, switch to *Test myself* to grade moves without seeing rankings first, edit board positions/scores/cube, and share or load standard XGIDs and `#xgid=...` links. Passed `app/` typechecks, tests, build, and `site/` check.
- **2027-01-01: Matches between strangers start near their players.** Confirmed on staging that the turn clock added no delay, and that stranger matches were slow because `MatchmakerObject` created them in its own region (~90–125 ms ping RTT from Miami vs. ~12–28 ms for friends). `MatchmakerObject` now derives a coarse Cloudflare `locationHint` from `request.cf` (never storing coordinates or cities) and passes it when creating the match, picking a midpoint when players are far apart. Passed typechecks, Node.js tests, and Cloudflare's local runtime tests.
- **2027-01-01: Games against the computer have a link.** They run on the server, which also works out the computer's moves, so others can watch and the player can come back from *My games*. Without a connection the device plays alone, as before. Tried in a desktop browser on Cloudflare's local runtime: a whole match at level 5 with someone watching, coming back, giving up, the review, and the way out when the server refuses.
- **2027-01-01: The review's graph, as in chess.** White is above the middle line and Black below. Blunders and turning points are easy to land on. Tried in a desktop browser with four games, at the sizes of a computer and of phones both ways round.
- **2027-01-01: Less waiting.** The dice roll by themselves when doubling isn't possible, and forced moves are played, in every mode. Each has a switch in the menu. Tried against the computer and between two browsers online, at desktop and phone sizes. Not tried: a match with a clock, and one between strangers.
- **2027-01-01: Practice in the game review.** *Practice* in the summary goes back to each bad move, and the player tries to find a better one on the board, with *Hint*, *Show me* and another try. Tried with four games in a desktop browser, for both colors, at the sizes of a computer and of phones both ways round.
- **2027-01-01: A new game review.** The board, a card about each move, the list of moves and a line with the chance to win are on one screen instead of a window of text over the replay. Every replay now reviews itself. Tried with four games in a desktop browser, at the sizes of a computer, a tablet and phones both ways round.
- **2027-01-01: Dice statistics.** The new page `/your-dice`, linked from *My games* and from "How our dice work", shows how often each number and doubles came up, for the player and the other side, and says whether that is normal. Online games, games against the computer and pass and play are counted apart. It counts stored games, so older ones are in it from the start: the latest 500 online, and the 50 that a device keeps. Looked at in a desktop browser at desktop and phone sizes, with made-up games.
- **2027-01-01: "How our dice work".** The new page `/dice` explains in plain language how online dice are made and checked, what the check can't show, and that games on one device have ordinary random dice. *Why DoubleCube?* on the home page and *Check these dice* in a replay lead there. Its instructions for other tools were followed with a separate program, which got the same dice. Looked at in a desktop browser at desktop and phone sizes.

## Not tested yet

- Analysis board (`/board?mode=analyze`) in a real browser at desktop and phone sizes (position editor touch interactions, dice picker, XGID share/load).

- A whole match at level 5 on the real Cloudflare. Every release plays four turns of it on staging, and the first one passed.
- Matches against the computer on a real phone, in Safari and Firefox, and when the connection is lost in the middle of one.
- The new game review and its practice on a real phone, in Safari and Firefox, and how long a review takes on a slow phone now that every replay starts one. Also dragging a finger along its line.
- Signing in with the real Google, which needs the owner's credentials. Also on a real phone, and in Safari and Firefox.
- Typing a name with a real Chinese, Japanese or Korean input method, and typing any name on a real phone. Names were typed in a desktop browser with a test tool.
- *My games* on a real phone, and in Safari and Firefox. Also its list after deleting a profile.
- The new home page and the addresses that open the game were tried in a desktop browser at desktop and phone sizes, not on a real phone.
- Finding an opponent: two real games against each other, a browser tab that goes to the background during a search, the phone apps, and the phone landscape layout. Moving checkers wasn't tried in portrait, only how it looks. NOT NOW, when an opponent was found, leaves them waiting for up to 30 seconds.
- Typing in the chat on a real phone: whether the keyboard leaves the box in view, and whether its Enter key sends.
- Opening a match's link on a real phone, and the list of games of a match with more than one game.
- Sharing a daily puzzle through a phone's share sheet. Copying the result was tested with a stand-in for the clipboard.
- No crash report has been read back from Cloudflare's log yet, only from a local copy's. Every release sends one to staging, so after the next release `WORKER=doublecube-staging npm run errors` in `site/` should list "Test of the crash reports".
- Crash reports from Safari, Firefox and phones. Their stacks look different from Chrome's.
- No analytics event has been seen arriving from the live site, only from a local copy.

## Keep in mind

- For signing in in the phone apps (queue item 10b): a sign-in that the website didn't ask for comes back to `/board#sign-in=CODE`, or `#sign-in=failed` (`server/src/sign-in.ts`). That has to lead to the app there, and the game doesn't read it yet: only the website's `/sign-in` does.
- Before signing in goes live, compare the buttons in the game and on `/sign-in` with Google's branding rules. They are plain buttons, without Google's logo. And `/sign-in` needs the link to the privacy policy that its design has, once that page exists.
- Firebase in the phone apps (queue item 1) needs a Capacitor plugin now. Keep the apps' Firebase configuration files out of this public repository, and describe how to install them instead. The iPhone and Android apps may still have to be registered in the Firebase project, which belongs to the garrettbdev account: if that needs a sign-in, ask the owner.
- People can watch matches now. Whatever is added to the match protocol, such as forfeits, clocks and resign offers, has to reach watchers too, and they must never be able to act.
- Cloudflare can't bring back a version from before a Durable Object class was added. So a new class goes out in a release of its own, before the code that uses it. The release that adds `MatchmakerObject` is now the oldest one to return to.

## Problems seen

- Matches against the computer now use the same daily allowance of Cloudflare's free plan as online ones. One costs about half as much, because the computer's turn is stored in one go. How much exactly hasn't been measured.
- The release's online tests now make exactly as many players and matches as one address may in a minute (10). One more, and they fail.
- The object that counts who is online stays awake, and so costs something, for as long as a few people have the game open. It uses far more than all matches together, which only matters on Cloudflare's free plan ([PRESSURE.md](PRESSURE.md)). Checking in less often wouldn't help much once there are more people.
- One person can take all 50 places for watching a match, by opening it 50 times. Then nobody else can watch; the players notice nothing. Seen in the code while adding limits.
- Someone can still get around the limit for one player by making new players, up to 10 a minute for each address. Only a limit over a longer time for each address would stop that, and it could also hit schools and offices that share one.
- With the game open in two tabs, signing in or out in one doesn't reach the other until it is reloaded. The old tab can then save over what the new one saved, as with everything else the game keeps in a browser. Found by reading the code, not tried.
- For some seconds after a release that raises `PROTOCOL_VERSION`, a match can still run on the version before, and then refuses players with the new game. Reloading helps. The release's own tests wait for that, and get more tries.
