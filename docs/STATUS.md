# Status

Kept up to date by whoever finishes a piece of work. Newest first, and only the last ten entries.

## Waiting for the owner

| What | Why | Blocks |
|---|---|---|
| Google sign-in credentials, made with the garrettbdev account | Only the owner can create them | Sign-in with Google |
| Apple Developer membership and sign-in key | Costs money, and only the owner can create them | Sign-in with Apple, App Store |
| Read and approve a privacy policy | It's a legal text. It has to say that finished online games are kept for good, with the players' names, and that the browser version reports crashes to our own server, also when statistics are off. Once matches have permanent links, also that anyone with the link can see them, names included. A draft will come with the accounts work | Opening sign-in to players |
| The Firebase configuration files for the phone apps: in the DoubleCube project of the Firebase console (garrettbdev account), add an iPhone app and an Android app, both named `codes.beatty.doublecube`, and download `GoogleService-Info.plist` and `google-services.json` to `~/Downloads/doublecube-firebase/` | It needs a sign-in to the console. Checked on 2026-12-31: the files on the Mac belong to other games | Firebase in the phone apps (queue item 1) |
| Decide whether to delete four old test games from the live database. Releases played them, Ann against Bob, before they cleaned up after themselves: `c5bd29fe-2272-4bb5-80a7-6b0b49806f94:1`, `dc930eae-ef55-41ba-8bd7-1cc6ec2901ad:1`, `887f9d86-1687-429a-82c1-a8714a462ba9:1` and `acc57348-f674-464f-af6b-d0c9845b65f5:1` | Deleting stored games can't be undone. Each was stored while a release was checking the live site, and no other games have these names. On 2027-01-01 they were four of the six games there | Nothing. Until then the dashboard counts them |
| Try the game on a real iPhone and Android phone | Nothing has been tested on one | App store releases |

## In progress

| Item | Mostly changes |
|---|---|
| Proper resigning, one permanent link per match, quick chat and checkable dice, one after another | `room.ts`, `rules.ts`, `protocol.ts`, `record.ts` and `api.ts` in `server/src`, `site/src`, the online session, match screens and replay in `unity-client` |

## Finished

- **2027-01-01: Release tests stay out of the live numbers.** A release still plays a game on doublecube.gg and reads it back, then takes it out of the database. Until then, a few seconds, the dashboard counts it. Only the release can do that, with a key it makes for itself, as section 3.12 of `docs/DESIGN.md` describes. Tried against Cloudflare's local runtime, not yet in a real release. If a release fails before its game was stored, the game can still turn up later and stay.
- **2027-01-01: Crash reports from browsers.** When the game crashes, logs an error or can't load in a browser, its page tells our own server, and `npm run errors` lists it with the game's version and commit, the browser and the system. What goes into the log and what is taken out is in section 3.12 of `docs/DESIGN.md`. Tried with a real build in a desktop browser, in which loading failed and then errors were set off by hand.
- **2027-01-01: Levels 1 to 5 instead of named computer opponents.** Players choose a number, and the computer is just called Computer. The strengths are the same. Matches in progress go on, older games in the history show their level, and older links work. Statistics still call the levels by their former names, so that the numbers stay comparable.
- **2027-01-01: A new home page that is the main menu.** Its buttons open the game directly in every mode, such as `/play?mode=puzzle`, and `/play` shows only the board and its menu. Unfinished matches are offered at the top of the page. Menus now have the color of the board, and Midnight is the default theme everywhere. Players who picked a theme keep theirs. The website's icon, the picture in shared links and the emblem in the phone apps have Midnight's colors too. The phone apps keep their title screen. The owner approved the design.
- **2027-01-01: Online games can be replayed and reviewed.** The history screen lists them beside the games against the computer. The list loads when the history is opened, older games follow page by page, and a game that was opened once opens again without a connection. Matches that began before 2027-01-01 may be missing, because nobody noted who played them.
- **2026-12-31: Turn clock.** Whoever invites a friend can switch it on, and matches between strangers always have it. Running out of time loses the match, also for someone who is away. Matches that were already going have no clock. What was decided along the way is in section 8 of `docs/MATCHMAKING.md`. Not tried yet: a real phone, and whether the warning sound is right.
- **2027-01-01: A private dashboard for the owner** at `admin.doublecube.gg`, behind Cloudflare's sign-in. It shows how the game is doing, closes matches and replaces offensive names, on the live site or on staging. It is published by hand from `admin/`, not by the release. Its actions were tried on a real match on staging, and the owner has signed in.
- **2026-12-31: Leaving counts as a loss.** Whoever gives up a match that both players have been in loses it. Both are told why, and so are people watching, and the stored game says so. Matches that were going before this change follow it too.
- **2027-01-01: The server can pair strangers.** It is switched off on doublecube.gg, until the game can ask for it, and on for staging, where every release plays such a match. The game has no button for it yet.
- **2027-01-01: Names in every script.** In browsers, names outside the Latin alphabet were blank. Now the browser draws them with the device's fonts, so the download didn't grow (`WebGL.data.br` stays at 4.3 MB). Names can also be typed in any script, the longest ones fit every layout, and tags in a name no longer change how the text looks.
- **2026-12-31: Daily puzzle.** One position a day for everyone, compared with the best play on the board, with a streak and a result to share. 730 puzzles ship with the game, found by our own engine. The title screen has a button for it beside PASS & PLAY.
- **2027-01-01: Finished online games are stored for good**, in a database. A game waits in its match when the database has trouble. On a self-hosted server they are still lost when it stops.

## Not tested yet

- Typing a name with a real Chinese, Japanese or Korean input method, and typing any name on a real phone. Names were typed in a desktop browser with a test tool.
- The new home page and the addresses that open the game were tried in a desktop browser at desktop and phone sizes, not on a real phone.
- The SHARE WATCH LINK button in the match menu has never been pressed in a test.
- Sharing a daily puzzle through a phone's share sheet. Copying the result was tested with a stand-in for the clipboard.
- No crash report has been read back from Cloudflare's log yet, only from a local copy's. Every release sends one to staging, so after the next release `WORKER=doublecube-staging npm run errors` in `site/` should list "Test of the crash reports".
- Crash reports from Safari, Firefox and phones. Their stacks look different from Chrome's.
- No analytics event has been seen arriving from the live site, only from a local copy.

## Keep in mind

- The Firebase Unity SDK 14.3.0 is on the owner's Mac as `~/Downloads/firebase-unity-sdk-14.3.0/sdk.zip`, downloaded from Google with the owner's approval on 2026-12-31. Only `FirebaseAnalytics` and `FirebaseCrashlytics` are needed. Keep the SDK and the apps' Firebase configuration files out of this public repository, and describe how to install them instead. The iPhone and Android apps may still have to be registered in the Firebase project, which belongs to the garrettbdev account: if that needs a sign-in, ask the owner.
- People can watch matches now. Whatever is added to the match protocol, such as forfeits, clocks and resign offers, has to reach watchers too, and they must never be able to act.
- Cloudflare can't bring back a version from before a Durable Object class was added. So a new class goes out in a release of its own, before the code that uses it. The release that adds `MatchmakerObject` is now the oldest one to return to.

## Problems seen

- The local site (`npx vite --port 5199` in `site/`) can't serve Unity's `.br` files: Cloudflare's local runtime fails in its own Brotli code, and the game doesn't start there. The matches and the API work. Seen on 2026-12-31 on a Mac. doublecube.gg isn't affected. Until it is solved, try a build with `unity-client/Tools/serve-webgl.mjs`.
