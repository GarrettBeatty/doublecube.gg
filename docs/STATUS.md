# Status

Kept up to date by whoever finishes a piece of work. Newest first, and only the last ten entries.

## Waiting for the owner

| What | Why | Blocks |
|---|---|---|
| Google sign-in credentials, made with the garrettbdev account | Only the owner can create them | Sign-in with Google |
| Apple Developer membership and sign-in key | Costs money, and only the owner can create them | Sign-in with Apple, App Store |
| Read and approve a privacy policy | It's a legal text. It has to say that finished online games are kept for good, with the players' names, and that the browser version reports crashes to our own server, also when statistics are off. Also that anyone with the link to a match can see its games, names included, and that chat messages pass through our server to everyone in the match and aren't kept. And that a player can delete their profile: their finished games then stay for the opponents without the name, and backups hold the old data for up to 30 days. A draft will come with the accounts work | Opening sign-in to players |
| The Firebase configuration files for the phone apps: in the DoubleCube project of the Firebase console (garrettbdev account), add an iPhone app and an Android app, both named `codes.beatty.doublecube`, and download `GoogleService-Info.plist` and `google-services.json` to `~/Downloads/doublecube-firebase/` | It needs a sign-in to the console. Checked on 2026-12-31: the files on the Mac belong to other games | Firebase in the phone apps (queue item 1) |
| Decide whether to delete four old test games from the live database. Releases played them, Ann against Bob, before they cleaned up after themselves: `c5bd29fe-2272-4bb5-80a7-6b0b49806f94:1`, `dc930eae-ef55-41ba-8bd7-1cc6ec2901ad:1`, `887f9d86-1687-429a-82c1-a8714a462ba9:1` and `acc57348-f674-464f-af6b-d0c9845b65f5:1` | Deleting stored games can't be undone. Each was stored while a release was checking the live site, and no other games have these names. On 2027-01-01 they were four of the six games there | Nothing. Until then the dashboard counts them |
| Decide when strangers are paired on doublecube.gg. Everything is built, and on staging it is on. To switch it on, set `FIND_OPPONENT` to "on" for the live site too, in `site/cloudflare.config.ts` | The roadmap's ideas say that three things should come before it: limits that keep spammers out, a house rules page, and a pressure test. None is in the queue, and strangers can type anything in the chat. So: switch it on now, or queue some of them first? | Find an opponent (queue item 11), and ratings after it |
| Try the game on a real iPhone and Android phone | Nothing has been tested on one | App store releases |

## In progress

- **Sign in with Google or Apple** (queue item 10), since 2027-01-01, on branch `sign-in`. Changes the server's player and profile code, `site/` and the profile screen. It stays switched off.

## Finished

- **2027-01-01: Find an opponent, switched off on doublecube.gg.** PLAY ONLINE looks for a stranger while you play the computer or go on with your match, and opens the match five seconds after finding one. A match between strangers counts once both have played. Before that, someone who isn't there, or leaves, costs nobody a loss, and the other one goes on searching with their place in line. Section 3 of `docs/MATCHMAKING.md` explains it. Tried with a real build in a desktop browser against Cloudflare's local runtime, with a scripted stranger who stayed away, and one who played. The button and the home page's link only appear where the server pairs strangers.
- **2027-01-01: Player profiles and deletion.** YOUR PROFILE in Settings, also linked at the bottom of the home page, shows the player's name and online results, and can delete the profile. Deleting gives up open matches, and replaces the name in finished ones with "Deleted player". Section 3.9 of `docs/DESIGN.md` explains it. Tried in a desktop browser at desktop and portrait size, also deleting in the middle of a match, and the server's part against Cloudflare's local runtime.
- **2027-01-01: Chat with free text.** It replaces the six ready-made phrases. An icon beside the board opens a small box where players type anything. MUTE in the box hides the opponent's messages for this match. Tried in a desktop browser with two players, in all three layouts. A game that was open before the release shows no messages until it is reloaded.
- **2027-01-01: Checkable dice.** CHECK THESE DICE in the replay of an online game recomputes every roll from numbers that were fixed before the game, and the player's device adds one of its own. Section 2.7 of `docs/DESIGN.md` explains it, also for checking with other tools. Older games have no such numbers.
- **2027-01-01: Releases wait until the new version answers everywhere.** The release "Keep the computer from refusing a fair resignation" failed on staging and didn't reach the live site: its test began two seconds after publishing, and a match still ran the version before, which refused the new protocol version. Nothing was wrong with the game. The release's tests now wait first, on staging and on the live site. Tried against Cloudflare's local runtime, not yet in a real release.
- **2026-12-31: One permanent link per match.** `/j/CODE` stays in the address bar and leads to the same match for good, and `/j/CODE/2` to its second game. After an online match, the result offers the replay and the review at once. New codes have eight characters. The version before already understood them, so that going back one version loses no match. Tried in a desktop browser, also at phone size, with two players.
- **2026-12-31: Proper resigning.** A player offers a single game, a gammon or a backgammon, and the opponent accepts or plays on, online and against the computer. Before, resigning always cost a single game, which was a way out of a gammon. Games that were opened before this release have to be reloaded to play online, because they wouldn't understand an offer. Matches in progress go on.
- **2027-01-01: Release tests stay out of the live numbers.** A release still plays a game on doublecube.gg and reads it back, then takes it out of the database. Until then, a few seconds, the dashboard counts it. Only the release can do that, with a key it makes for itself, as section 3.12 of `docs/DESIGN.md` describes. Tried against Cloudflare's local runtime, not yet in a real release. If a release fails before its game was stored, the game can still turn up later and stay.
- **2027-01-01: Crash reports from browsers.** When the game crashes, logs an error or can't load in a browser, its page tells our own server, and `npm run errors` lists it with the game's version and commit, the browser and the system. What goes into the log and what is taken out is in section 3.12 of `docs/DESIGN.md`. Tried with a real build in a desktop browser, in which loading failed and then errors were set off by hand.
- **2027-01-01: Levels 1 to 5 instead of named computer opponents.** Players choose a number, and the computer is just called Computer. The strengths are the same. Matches in progress go on, older games in the history show their level, and older links work. Statistics still call the levels by their former names, so that the numbers stay comparable.

## Not tested yet

- Typing a name with a real Chinese, Japanese or Korean input method, and typing any name on a real phone. Names were typed in a desktop browser with a test tool.
- The new home page and the addresses that open the game were tried in a desktop browser at desktop and phone sizes, not on a real phone.
- The SHARE WATCH LINK button in the match menu has never been pressed in a test.
- The profile screen on a real phone, and in the phone landscape layout.
- Finding an opponent: two real games against each other, a browser tab that goes to the background during a search, the phone apps, and the phone landscape layout. Moving checkers wasn't tried in portrait, only how it looks. NOT NOW, when an opponent was found, leaves them waiting for up to 30 seconds.
- Typing in the chat on a real phone: whether the keyboard leaves the box in view, and whether its Enter key sends.
- Opening a match's link on a real phone, and the list of games of a match with more than one game.
- Sharing a daily puzzle through a phone's share sheet. Copying the result was tested with a stand-in for the clipboard.
- No crash report has been read back from Cloudflare's log yet, only from a local copy's. Every release sends one to staging, so after the next release `WORKER=doublecube-staging npm run errors` in `site/` should list "Test of the crash reports".
- Crash reports from Safari, Firefox and phones. Their stacks look different from Chrome's.
- No analytics event has been seen arriving from the live site, only from a local copy.

## Keep in mind

- The Firebase Unity SDK 14.3.0 is on the owner's Mac as `~/Downloads/firebase-unity-sdk-14.3.0/sdk.zip`, downloaded from Google with the owner's approval on 2026-12-31. Only `FirebaseAnalytics` and `FirebaseCrashlytics` are needed. Keep the SDK and the apps' Firebase configuration files out of this public repository, and describe how to install them instead. The iPhone and Android apps may still have to be registered in the Firebase project, which belongs to the garrettbdev account: if that needs a sign-in, ask the owner.
- People can watch matches now. Whatever is added to the match protocol, such as forfeits, clocks and resign offers, has to reach watchers too, and they must never be able to act.
- Cloudflare can't bring back a version from before a Durable Object class was added. So a new class goes out in a release of its own, before the code that uses it. The release that adds `MatchmakerObject` is now the oldest one to return to.

## Problems seen

- For some seconds after a release that raises `PROTOCOL_VERSION`, a match can still run on the version before, and then refuses players with the new game. Reloading helps. The release's own tests wait for that, and get more tries.
- The local site (`npx vite --port 5199` in `site/`) can't serve Unity's `.br` files: Cloudflare's local runtime fails in its own Brotli code, and the game doesn't start there. The matches and the API work. Seen on 2026-12-31 on a Mac. doublecube.gg isn't affected. Until it is solved, try a build with `unity-client/Tools/serve-webgl.mjs`.
