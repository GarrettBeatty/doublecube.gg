# DoubleCube

An open-source, cross-platform 2D Backgammon game built with **Unity 6 (URP)** and an authoritative **TypeScript** match server that runs on **Cloudflare** or on your own machine with **Node.js**.

**Website:** [doublecube.gg](https://doublecube.gg)

## Features

- **Play Anywhere**: Designed for **Android**, **iOS**, **WebGL**, and **Desktop (macOS/Windows/Linux)** from a single Unity client.
- **3 Game Modes**:
  - **vs Computer** — Five levels of difficulty, from 1, which moves and hopes, to 5, which plays the best move it can find. They share one neural network that taught itself by playing, and runs entirely on your device.
  - **Local Pass & Play** — Two players on the same device.
  - **Play a Friend Online** — Send a link such as `doublecube.gg/j/ABCD2345`, or read out its code. The link always leads to the same match: afterwards it opens the replay and review, for anyone who has it. No account needed. The invite stays open for a day, and you can play the computer while you wait. Have as many as 20 matches going at once: **Online Matches** lists them, with your turns on top. The server rolls the dice and checks every move.
  - **Watch a Match** — Once both players have joined, the same link lets anyone who has it watch live. Players can share it again from the match menu, and see how many are watching.
- **Full Official Backgammon Rules**:
  - 24-point standard layout, opening roll, doubles (4 moves), mandatory bar re-entry, blot hitting, exact/overshoot bearing off, must-use-both-dice & higher-die-only enforcement, per-turn undo, doubling cube (2–64), and Normal / Gammon / Backgammon scoring.
- **Learn to Play**: Six short lessons on the real board, from the first move to the doubling cube. You make the moves, wrong ones get a friendly explanation, and your progress is saved. New players are asked if they'd like to start there.
- **Hints**: In local games, ask for the best play, whether to double, or whether to accept a double, along with your chance of winning.
- **Match Play**: 1, 3, 5, or 7-point matches in every mode, with the Crawford rule.
- **Drag & Drop or Click**: Drag a checker straight to any legal destination, including moves that use several dice, with a dotted preview of its path. The board can turn to Black's side for Pass & Play and online games. Tap the dice to swap which one is played first, and see your opponent's last move traced on the board.
- **Made for Every Screen**: Separate layouts for desktop, phone landscape, and phone portrait.
- **Pick Up Where You Left Off**: Unfinished local matches are saved automatically and can be resumed from My games on the website, or the title screen on phones. Online matches stay open while either player is away, and end after three days without a move. A dropped connection comes back by itself.
- **Game History & Replays**: Your online games are listed beside the last 50 local ones, which are kept on the device. Online games you have opened can be watched again without a connection. Play them back, step through them either way, or drag to any point.
- **Your Profile**: Change the name others see, and see how many online matches and games you have won. Deleting your profile takes your name out of every finished online game, which your opponents keep. Find it at the bottom of the home page, or under Settings in the game.
- **Game Review**: After a game, or from any replay, see which of your decisions were good and which cost you the most, with your play and the best one drawn on the board. Each review gives you a score, tells you whether the dice or your mistakes mattered more, and shows how your score is developing over time.
- **Daily Puzzle**: One position a day, the same for everyone. Find the best play, see it next to yours on the board, keep your streak going, and share how close you were without giving the answer away. It works offline.
- **Themes**: Nine looks for the board and menus, from Midnight, the default, to High Contrast. Or make up to six of your own: pick the eight main colors and see them on the board as you go. Find them under Settings.
- **Tactile Parlor Aesthetic**: Warm walnut wood, emerald baize felt, ivory & ebony checkers, brushed brass accents, URP post-processing, and procedural wooden audio.
- **Open-Source Friendly Monetization & Telemetry Hooks**:
  - Voluntary **Support / Donate** modal (links to GitHub; add your own tip pages in `DonationService.cs`) + ready-to-wire Unity IAP tip-jar interface.
  - Privacy-respecting **Firebase Analytics & Crashlytics** adapters (`#if FIREBASE_ANALYTICS`, `#if FIREBASE_CRASHLYTICS`) off until the player agrees.
  - Optional **AdMob** adapter (`#if ADMOB_ENABLED`) automatically disabled for supporters.

## Repository Layout

```
doublecube/
├── unity-client/     # Unity 6000.7.1f1 URP 2D client (Desktop, WebGL, Android, iOS)
├── server/           # The match server: rules, seats and API, plus the self-hosted Node.js version
├── shared/           # Cases that the game's and the server's rules must judge the same way
├── app/              # The game without Unity, which will replace unity-client/ (TypeScript, Capacitor). See docs/PARITY.md
├── engine-trainer/   # Trains and measures the backgammon engine, and finds the daily puzzles (C#, with its own copy of the engine and the rules)
├── site/             # doublecube.gg on Cloudflare: the browser build and the same match server
├── admin/            # The owner's private dashboard, a separate site on Cloudflare
├── docs/             # Game design, technical architecture and feature list
├── LICENSE           # MIT License
└── README.md
```

## Quick Start

### 1. Run the Match Server

```bash
cd server
npm install
npm test
npm run dev
```

The server listens on `http://localhost:8080`, which is where the Unity Editor looks for it. This version keeps matches in memory, so they end when it stops. The Cloudflare version in `site/` stores them. Both run the same match code, and the same online tests check either one:

```bash
cd site && npm install && npx vite --port 5199
cd server && SERVER_URL=http://localhost:5199 npm test
```

`npm run pressure` plays many matches at once against staging or a local server. Read [docs/PRESSURE.md](docs/PRESSURE.md) first.

To self-host with Docker:

```bash
cd server
docker build -t doublecube-server .
docker run -p 8080:8080 doublecube-server
```

### 2. Open & Play the Unity Client

1. Open `unity-client/` in **Unity 6000.7.1f1** (or run `unity open unity-client`).
2. Open `Assets/Scenes/Main.unity` (or run **DoubleCube → Build Main Scene** in the Unity menu bar).
3. Press **Play**!

### 3. Build for the Browser or iPhone

In Unity, use the **DoubleCube → Build** menu. Builds go to `unity-client/Builds/`, which Git ignores.

To play a browser build locally, serve it with the included script, because ordinary file servers don't send the headers Unity's compressed files need:

```bash
node unity-client/Tools/serve-webgl.mjs
```

Then open `http://localhost:8090`.

### 4. Publish to doublecube.gg

The home page (`site/landing/`) is at the home address and the game at `/board`. The home page is the main menu: its buttons open the game in a mode, such as `/board?mode=puzzle`. [docs/DESIGN.md](docs/DESIGN.md) lists these addresses. The site is static files plus one small script, served by Cloudflare. The Unity game, which it replaces, is only at `/play?unity` any more. Make a WebGL build first, then:

```bash
cd app && npm ci && npm run build && cd ..
cd site
npm install
npx cf auth login     # once per computer
npm run check         # prepares and checks the files without publishing
npm run deploy:staging   # a separate copy, to try things out
npm run deploy
```

#### Automatically

`.github/workflows/publish.yml` does the same on every push to `main`: it tests the server and both games, and builds them, one of them with Unity. Then it publishes to a staging site, `doublecube-staging` on workers.dev, and plays online matches there. Only if that works does it publish to doublecube.gg. If the live site then fails its check, the previous version comes back. `.github/workflows/watch.yml` checks the live site every hour. When nothing in `unity-client/` or `shared/` changed, the last tested build is used again, which skips most of the wait.

For a copy of your own, change the two addresses in the workflow. It needs these repository secrets (**Settings → Secrets and variables → Actions**), and skips the game until they are all there:

| Secret | What it is |
|---|---|
| `UNITY_EMAIL`, `UNITY_PASSWORD` | A Unity account with a free Personal license. It has to sign in with a password and without two-factor authentication, so make one just for this |
| `CLOUDFLARE_API_TOKEN` | A token made from Cloudflare's **Edit Cloudflare Workers** template, limited to this account and domain |
| `CLOUDFLARE_ACCOUNT_ID` | The account's ID, shown in the Cloudflare dashboard |

When updating Unity, change the version in the workflow's `IMAGE` too.

Finished online games go to a Cloudflare D1 database. For a copy of your own, create two with `npx cf d1 create --name <name>`, put their IDs in `site/cloudflare.config.ts`, and run `npx cf d1 migrations apply <ID>` for each.

`site/cloudflare.config.ts` also holds the domain, which must be in the Cloudflare account you sign in to.

### 5. The Owner's Dashboard

`admin/` is a private site that shows how the game is doing, and can close a match or replace an offensive name. It is a Worker of its own and publishes separately from the game. Its address, `admin.doublecube.gg`, is behind Cloudflare Access, which is free for up to 50 people. Setting it up for a copy of your own:

1. Change the address in `admin/cloudflare.config.ts`, and the databases and staging address if yours differ.
2. Apply the migrations in `site/migrations/` to both databases, as above.
3. **Before publishing**, open **Zero Trust → Access controls → Applications** in the Cloudflare dashboard and add a self-hosted application for the address, with one policy: allow, for your own email address only.
4. Save these three as JSON in a file outside the repository, and publish with them. Later, `npm run deploy` is enough.

   | Secret | What it is |
   |---|---|
   | `ACCESS_TEAM_DOMAIN` | `https://<your team>.cloudflareaccess.com`, from Zero Trust's settings |
   | `ACCESS_AUDIENCE` | The application's Audience (AUD) tag |
   | `OWNER_EMAIL` | The address you sign in with |

   ```bash
   cd admin
   npm install
   npm test
   npx cf deploy --secrets-file <file>
   ```

5. Delete the file, and open the address in a private window. You should only see Cloudflare's sign-in.

Without all three secrets, the dashboard refuses everyone. The switch at the top chooses between the live site and staging.

`npm run try` tests the actions on a real match on staging. It publishes a copy that can't reach the live site and only accepts a key made for that run, and deletes it at the end. `npm run try -- --local` does the same on your computer, after `npx cf d1 migrations apply <staging database ID> --local` in `site/`.

## Enabling Optional SDKs (Firebase, Crashlytics, AdMob)

To keep the open-source repository lightweight and free of proprietary binaries, third-party SDK integrations are gated behind Scripting Define Symbols in **Project Settings → Player → Scripting Define Symbols**:

| Feature | SDK to Import | Define Symbol |
|---|---|---|
| Google Analytics (Firebase) | Firebase Analytics Unity SDK + `google-services.json` / `GoogleService-Info.plist` | `FIREBASE_ANALYTICS` |
| Crash Reporting | Firebase Crashlytics Unity SDK | `FIREBASE_CRASHLYTICS` |
| Optional Ads | Google Mobile Ads (AdMob) Unity Plugin | `ADMOB_ENABLED` |

The iPhone and Android SDKs start collecting by themselves. Turn that off in the app's own settings (`FIREBASE_ANALYTICS_COLLECTION_ENABLED` = `NO` in `Info.plist`, `firebase_analytics_collection_enabled` = `false` in `AndroidManifest.xml`), so that nothing is sent before the player agrees.

The browser version needs no define symbol. Save the web app's configuration from the Firebase console as `site/firebase.config.json`, which Git ignores, and `npm run deploy` adds analytics to the game's page. Without that file there are none. For automatic publishing, put the same JSON in a GitHub repository variable named `FIREBASE_CONFIG`.

## License

MIT — see [LICENSE](LICENSE).
