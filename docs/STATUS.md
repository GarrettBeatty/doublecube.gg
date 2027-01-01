# Status

Kept up to date by whoever finishes a piece of work. Newest first, and only the last ten entries.

## Waiting for the owner

| What | Why | Blocks |
|---|---|---|
| Start the iPhone app in the Simulator once, or ask Claude to while you are at the computer: `npm run ios` in `app/`, then run it in Xcode | The Simulator tools refuse to work when nobody is there | The last part of queue item 1 |
| Open signing in with Google to players: publish the Google Cloud project `doublecube-c9208` under Google Auth Platform, Audience, which needs its Branding page filled in, the privacy policy's address included. Until then only its test users can sign in, which so far is the developer account | It works on staging since 2027-01-01. Both Workers have `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, as secrets. For the live site, `SIGN_IN` in `site/cloudflare.config.ts` stays "off" until the owner says so. The privacy policy it waited for is at `/privacy` since 2027-01-01 | Sign-in with Google (queue items 10a and 10b) |
| Apple Developer membership and sign-in key | Costs money, and only the owner can create them | Sign-in with Apple (queue item 10c), App Store |
| Delete what is left of Google Analytics, if you like: the repository variable `FIREBASE_CONFIG` on GitHub, and the old numbers in Google Analytics. **Keep the DoubleCube project itself** (`doublecube-c9208`): signing in with Google is being set up in it | Nothing uses them since 2027-01-01. Deleting the numbers can't be undone | Nothing |
| Decide whether to delete four old test games from the live database. Releases played them, Ann against Bob, before they cleaned up after themselves: `c5bd29fe-2272-4bb5-80a7-6b0b49806f94:1`, `dc930eae-ef55-41ba-8bd7-1cc6ec2901ad:1`, `887f9d86-1687-429a-82c1-a8714a462ba9:1` and `acc57348-f674-464f-af6b-d0c9845b65f5:1` | Deleting stored games can't be undone. Each was stored while a release was checking the live site, and no other games have these names. On 2027-01-01 they were four of the six games there | Nothing. Until then the dashboard counts them |
| Say when strangers are paired on doublecube.gg. Everything is built, and on staging it is on. To switch it on, set `FIND_OPPONENT` to "on" for the live site too, in `site/cloudflare.config.ts` | On 2027-01-01 the owner decided that limits against spam, the house rules and a pressure test come first. The limits and the pressure test are done. The owner then put the house rules on hold, so whether strangers are paired without them is the owner's call | Find an opponent (queue item 11), and ratings after it |
| Check that the GNU Backgammon analysis works in `/board?mode=analyze`, once `300b618` is live. On 2027-01-01 the live site and staging both reported it as switched on, so the deployment and its settings seem done | No analysis was tried in the automatic run that noticed this | Optional GNU Backgammon 2-ply deep analysis in `/board?mode=analyze` |
| Try the game on a real iPhone and Android phone | Nothing has been tested on one | App store releases |

## In progress



## Finished

- **2027-01-01: A privacy policy, and chat only between the players.** The policy is at `/privacy` (`site/landing/privacy.html`), linked from the home page, `/sign-in` and the game's menu. The owner approved it. Whoever changes what is stored, sent or shown to others has to change it too. What is said in a match's chat now only goes to the two players, not to people watching. Passed all checks. The page was looked at in a desktop browser at desktop and phone sizes.
- **2027-01-01: An Android app, and crash reports from both phone apps.** `app/android` is a new project beside the iPhone's, for test builds, and `npm run android` updates it. The script for crash reports is now part of every build of the game, so the website and both apps have it. Tried in the Android emulator: the game opens, its statistics arrived in Traks, and two test errors arrived in the live site's log. The iPhone app was only built, not started, because an automatic run can't use the Simulator.
- **2027-01-01: Anonymous statistics in Traks instead of Google Analytics.** The game no longer asks after the first match. It sends that it was opened, matches begun and ended, and reviews opened, without any ID, and has a switch in the menu. Who said no before stays off. Nothing is loaded from Google any more. Passed all checks, with tests for what is sent and when nothing may be.
- **2027-01-01: Releases get past staging again.** Two releases in a row (`66a2016` and `7b6cd33`) stopped there, because a test expected the exact answer about who is online, and staging now also says that it has GNU Backgammon. The test now allows the optional parts that a server has switched on, sign-in included. Players noticed nothing: the live site kept the version before.
- **2027-01-01: Optional GNU Backgammon container service.** Added a separate Cloudflare Containers Worker in `gnubg/` wrapping stock Debian `gnubg -t` (scales to zero after 2 minutes, max 2 instances, protected by `X-Gnubg-Key`), a rate-limited `/api/analyze/gnubg` proxy in `site/src/worker.ts` (off until `GNUBG_URL` and `GNUBG_KEY` are set), and a *GNU Backgammon (2-ply)* card in `/board?mode=analyze` when enabled. Passed Python unit tests, `server/` and `site/` typechecks and tests, `app/` build, and `site/` dry-run deploy.
- **2027-01-01: Standalone analysis and practice board.** Added `/board?mode=analyze` (linked from *New game* and from an *Analyze* button in game replays) running 100% on the device: play both sides, roll or pick any dice, view live top-5 plays and cube decisions, switch to *Test myself* to grade moves without seeing rankings first, edit board positions/scores/cube, and share or load standard XGIDs and `#xgid=...` links. Passed `app/` typechecks, tests, build, and `site/` check.
- **2027-01-01: Matches between strangers start near their players.** Confirmed on staging that the turn clock added no delay, and that stranger matches were slow because `MatchmakerObject` created them in its own region (~90–125 ms ping RTT from Miami vs. ~12–28 ms for friends). `MatchmakerObject` now derives a coarse Cloudflare `locationHint` from `request.cf` (never storing coordinates or cities) and passes it when creating the match, picking a midpoint when players are far apart. Passed typechecks, Node.js tests, and Cloudflare's local runtime tests.
- **2027-01-01: Games against the computer have a link.** They run on the server, which also works out the computer's moves, so others can watch and the player can come back from *My games*. Without a connection the device plays alone, as before. Tried in a desktop browser on Cloudflare's local runtime: a whole match at level 5 with someone watching, coming back, giving up, the review, and the way out when the server refuses.
- **2027-01-01: The review's graph, as in chess.** White is above the middle line and Black below. Blunders and turning points are easy to land on. Tried in a desktop browser with four games, at the sizes of a computer and of phones both ways round.
- **2027-01-01: Less waiting.** The dice roll by themselves when doubling isn't possible, and forced moves are played, in every mode. Each has a switch in the menu. Tried against the computer and between two browsers online, at desktop and phone sizes. Not tried: a match with a clock, and one between strangers.

## Not tested yet

- Analysis board (`/board?mode=analyze`) in a real browser at desktop and phone sizes (position editor touch interactions, dice picker, XGID share/load).

- A whole match at level 5 on the real Cloudflare. Every release plays four turns of it on staging, and the first one passed.
- Matches against the computer on a real phone, in Safari and Firefox, and when the connection is lost in the middle of one.
- The new game review and its practice on a real phone, in Safari and Firefox, and how long a review takes on a slow phone now that every replay starts one. Also dragging a finger along its line.
- Signing in with the real Google. On 2027-01-01 the owner signed in on staging, in a browser on a computer, and the server stored it. In the Claude app's built-in browser the owner didn't get through, and it isn't known why. Left: a second device that gets the same matches, signing out, deleting a profile that signed in, and someone who isn't a test user. Also on a real phone, and in Safari and Firefox.
- Typing a name with a real Chinese, Japanese or Korean input method, and typing any name on a real phone. Names were typed in a desktop browser with a test tool.
- *My games* on a real phone, and in Safari and Firefox. Also its list after deleting a profile.
- The new home page and the addresses that open the game were tried in a desktop browser at desktop and phone sizes, not on a real phone.
- Finding an opponent: two real games against each other, a browser tab that goes to the background during a search, the phone apps, and the phone landscape layout. Moving checkers wasn't tried in portrait, only how it looks. NOT NOW, when an opponent was found, leaves them waiting for up to 30 seconds.
- Typing in the chat on a real phone: whether the keyboard leaves the box in view, and whether its Enter key sends.
- Opening a match's link on a real phone, and the list of games of a match with more than one game.
- Sharing a daily puzzle through a phone's share sheet. Copying the result was tested with a stand-in for the clipboard.
- Crash reports from Safari, Firefox, the iPhone app and real phones. Their stacks look different from Chrome's. For the iPhone app the log will say "unknown browser on iPhone", because it doesn't call itself Safari.
- The Android app beyond its first screen: playing, online play, links, sound, vibration, the keyboard, landscape and Android's back button. Nor its release build, which is made smaller and could behave differently.
- Statistics from the iPhone app, and the goals in Traks. From the Android app, `day_played` and `match_start` arrived on 2027-01-01. Traks accepted test events (`connection_test`) with the addresses that the website, the iPhone app and an Android app have, and on 2027-01-01 a page view, `day_played` and `match_start` arrived from Firefox on doublecube.gg. `match_end` and `review_open` haven't been seen yet. Six goals are set up in Traks: first match started, first match finished, match finished, came back the next day, came back after a week, and review opened. Its code shows that they match `first_match` sent as true or false, but no real event has counted for a goal yet. Don't make funnels there: the visit's ID changes each time the page loads.

## Keep in mind

- Store secrets with `npx wrangler secret put <name> --name <Worker>`, not in Cloudflare's dashboard. Anything deployed from the dashboard stops every later release, because `cf deploy` won't replace it. If that happens, compare the newest versions first, then start the release by hand once with `gh workflow run publish.yml --ref main -f override=true`. Secrets are kept. This happened on 2027-01-01 with Google's secrets.
- For signing in in the phone apps (queue item 10b): a sign-in that the website didn't ask for comes back to `/board#sign-in=CODE`, or `#sign-in=failed` (`server/src/sign-in.ts`). That has to lead to the app there, and the game doesn't read it yet: only the website's `/sign-in` does.
- Before signing in goes live, remind the owner to change the support address that Google shows players, from the developer account's Gmail address to `support@doublecube.gg`. The owner chose on 2027-01-01 to do that later. It needs Email Routing in Cloudflare, which adds mail records to the domain, and a Google account with that address that has access to the project `doublecube-c9208`. Google only offers the address of whoever is signed in, or of a Google Group they manage.
- Before signing in goes live, compare the buttons in the game and on `/sign-in` with Google's branding rules. They are plain buttons, without Google's logo.
- Traks (`analytics.doublecube.gg`) was installed by the owner from traks.dev, and is not part of this repository or its releases. Its address and key are in `app/src/statistics.ts`. If it stops working, the game goes on without it.
- People can watch matches now. Whatever is added to the match protocol, such as forfeits, clocks and resign offers, has to reach watchers too, and they must never be able to act.
- Cloudflare can't bring back a version from before a Durable Object class was added. So a new class goes out in a release of its own, before the code that uses it. The release that adds `MatchmakerObject` is now the oldest one to return to.

## Problems seen

- Both phone apps still have Capacitor's own picture as their icon and while they start, and are called "DoubleCube Trial".
- Two errors in the live site's log from 2027-01-01, 21:44 UTC, with the game `app+2720d07` are tests, not crashes.
- The live site's log has one real crash from 2027-01-01, 02:31 UTC, in Chrome on Android: "Maximum call stack size exceeded" while loading. It was in the Unity game, which is gone.
- Matches against the computer now use the same daily allowance of Cloudflare's free plan as online ones. One costs about half as much, because the computer's turn is stored in one go. How much exactly hasn't been measured.
- The release's online tests now make exactly as many players and matches as one address may in a minute (10). One more, and they fail.
- The object that counts who is online stays awake, and so costs something, for as long as a few people have the game open. It uses far more than all matches together, which only matters on Cloudflare's free plan ([PRESSURE.md](PRESSURE.md)). Checking in less often wouldn't help much once there are more people.
- One person can take all 50 places for watching a match, by opening it 50 times. Then nobody else can watch; the players notice nothing. Seen in the code while adding limits.
- Someone can still get around the limit for one player by making new players, up to 10 a minute for each address. Only a limit over a longer time for each address would stop that, and it could also hit schools and offices that share one.
- With the game open in two tabs, signing in or out in one doesn't reach the other until it is reloaded. The old tab can then save over what the new one saved, as with everything else the game keeps in a browser. Found by reading the code, not tried.
- For some seconds after a release that raises `PROTOCOL_VERSION`, a match can still run on the version before, and then refuses players with the new game. Reloading helps. The release's own tests wait for that, and get more tries.
