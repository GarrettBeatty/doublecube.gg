# Status

Kept up to date by whoever finishes a piece of work. Newest first, and only the last ten entries.

## Waiting for the owner

| What | Why | Blocks |
|---|---|---|
| Google sign-in credentials, made with the garrettbdev account | Only the owner can create them | Sign-in with Google |
| Apple Developer membership and sign-in key | Costs money, and only the owner can create them | Sign-in with Apple, App Store |
| Read and approve a privacy policy | It's a legal text. It has to say that finished online games are kept for good, with the players' names. A draft will come with the accounts work | Opening sign-in to players |
| Put the garrettbdev Firebase project on the Blaze plan, if it isn't yet, with a budget alert | The owner chose Firebase for browser crashes on 2026-12-31. [Crashlytics for web](https://firebase.google.com/docs/crashlytics/web/get-started) requires this pay-as-you-go plan, and only the owner can enter payment details | Crash reports from browsers |
| Sign in to the private dashboard once, when its session says it is published | Only the owner can sign in | Calling the dashboard finished |
| Try the game on a real iPhone and Android phone | Nothing has been tested on one | App store releases |

## In progress

| Item | Mostly changes |
|---|---|
| A new home page, and a game page without the main menu | `site/landing/`, `site/landing.mjs`, the title screen and menus in `unity-client/Assets/Scripts/UI` |
| A private dashboard for the owner. Built, and both databases have migration `0002`. Left: the trial on staging, then publishing | New `admin/` folder, small additions to `server/src/room.ts` and `site/src/match-object.ts`, migration `0002` |
| Leaving counts as a loss, then the turn clock | `room.ts`, `protocol.ts`, `record.ts` and `rules.ts` in `server/src`, `site/src/match-object.ts`, the online session and match screen in `unity-client` |
| Online history, replay and review | `server/src/api.ts`, `server/src/index.ts`, `site/src/directory.ts`, `site/src/archive.ts`, `GameHUD.History.cs` and `GameController.Review.cs` in `unity-client` |

## Finished

- **2027-01-01: The server can pair strangers.** It is switched off on doublecube.gg, where strangers need the turn clock and forfeits first, and on for staging, where every release plays such a match. The game has no button for it yet.
- **2027-01-01: Names in every script.** In browsers, names outside the Latin alphabet were blank. Now the browser draws them with the device's fonts, so the download didn't grow (`WebGL.data.br` stays at 4.3 MB). Names can also be typed in any script, the longest ones fit every layout, and tags in a name no longer change how the text looks.
- **2026-12-31: Daily puzzle.** One position a day for everyone, compared with the best play on the board, with a streak and a result to share. 730 puzzles ship with the game, found by our own engine. The title screen has a button for it beside PASS & PLAY.
- **2027-01-01: Finished online games are stored for good**, in a database. A game waits in its match when the database has trouble. On a self-hosted server they are still lost when it stops.
- **2027-01-01: Updated dependencies.** TypeScript 7.1, and Node 26 in the Docker image, the type definitions and the release workflow. Node 26 is the newest long-term support release, until April 2029. No code had to change.
- **2027-01-01: Online games are recorded.** The server writes down every move, and the game's tests replay such records. Players can't see them yet. Games already in progress finish as before, without a record.
- **2027-01-01: Shared rule tests.** They found one disagreement. With a single checker left, the server made players use both dice even when one would win. Now one is enough, as in the game.
- **2026-12-31: Set up for working unattended.** Working rules, this file, an ordered queue, a staging site, a check after every release that brings back the previous version if it fails, an hourly check, and error logs.

## Not tested yet

- Typing a name with a real Chinese, Japanese or Korean input method, and typing any name on a real phone. Names were typed in a desktop browser with a test tool.
- The SHARE WATCH LINK button in the match menu has never been pressed in a test.
- Sharing a daily puzzle through a phone's share sheet. Copying the result was tested with a stand-in for the clipboard.
- No analytics event has been seen arriving from the live site, only from a local copy.

## Keep in mind

- The Firebase Unity SDK 14.3.0 is on the owner's Mac as `~/Downloads/firebase-unity-sdk-14.3.0/sdk.zip`, downloaded from Google with the owner's approval on 2026-12-31. Only `FirebaseAnalytics` and `FirebaseCrashlytics` are needed. Keep the SDK and the apps' Firebase configuration files out of this public repository, and describe how to install them instead. The iPhone and Android apps may still have to be registered in the Firebase project, which belongs to the garrettbdev account: if that needs a sign-in, ask the owner.
- People can watch matches now. Whatever is added to the match protocol, such as forfeits, clocks and resign offers, has to reach watchers too, and they must never be able to act.
- Cloudflare can't bring back a version from before a Durable Object class was added. So a new class goes out in a release of its own, before the code that uses it. The release that adds `MatchmakerObject` is now the oldest one to return to.

## Problems seen

None yet.
