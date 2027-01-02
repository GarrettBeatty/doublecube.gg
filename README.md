# DoubleCube

An open-source backgammon game for the browser, written in **TypeScript**. Its match server decides the dice and the legal moves, and runs on **Cloudflare** or on your own machine with **Node.js**. The same game can be packaged as a phone app with **Capacitor**.

**Website:** [doublecube.gg](https://doublecube.gg)

## Features

- **Play Anywhere**: In any current browser, on a computer or a phone, with nothing to install. The iPhone app is in the works.
- **3 Game Modes**:
  - **vs Computer** — Five levels of difficulty, from 1, which moves and hopes, to 5, which plays the best move it can find. They share one neural network that taught itself by playing, and runs on our server, or on your device when there is no connection. Every match has a link, for others to watch and for you to come back to.
  - **Local Pass & Play** — Two players on the same device.
  - **Play a Friend Online** — Send a link such as `doublecube.gg/j/ABCD2345`, or read out its code. The link always leads to the same match: afterwards it opens the replay and review, for anyone who has it. No account needed. The invite stays open for a day, and you can play the computer while you wait. Have as many as 20 matches going at once: **My games** lists them, with your turns on top. The server rolls the dice and checks every move.
  - **Watch a Match** — Once both players have joined, the same link lets anyone who has it watch live. Players can share it again from the match menu, and see how many are watching.
- **Full Official Backgammon Rules**:
  - 24-point standard layout, opening roll, doubles (4 moves), mandatory bar re-entry, blot hitting, exact/overshoot bearing off, must-use-both-dice & higher-die-only enforcement, per-turn undo, doubling cube (2–64), and Normal / Gammon / Backgammon scoring.
- **Learn to Play**: Six short lessons on the real board, from the first move to the doubling cube. You make the moves, wrong ones get a friendly explanation, and your progress is saved.
- **Hints**: In local games, ask for the best play, whether to double, or whether to accept a double, along with your chance of winning.
- **Match Play**: 1, 3, 5, or 7-point matches in every mode, with the Crawford rule.
- **Drag & Drop or Click**: Drag a checker straight to any legal destination, including moves that use several dice, with a dotted preview of its path. The board can turn to Black's side for Pass & Play and online games. Tap the dice to swap which one is played first, and see your opponent's last move traced on the board.
- **Less Waiting**: The dice roll by themselves when you can't double, and moves you have no choice about are played for you. Each can be switched off in the menu.
- **Made for Every Screen**: Separate layouts for desktop, phone landscape, and phone portrait.
- **Pick Up Where You Left Off**: Unfinished local matches are saved automatically and can be resumed from My games. Online matches stay open while either player is away, and end after three days without a move. A dropped connection comes back by itself.
- **Game History & Replays**: Your online games are listed beside the last 50 local ones, which are kept on the device. Online games you have opened can be watched again without a connection. Play them back, step through them either way, or drag to any point.
- **Your Profile**: Change the name others see, and see how many online matches and games you have won. Deleting your profile takes your name out of every finished online game, which your opponents keep. Find it at the bottom of the home page.
- **Game Review**: After a game, or from any replay, see which of your decisions were good and which cost you the most, with your play and the better one drawn on the board. A graph shows who was winning from roll to roll, White above the line and Black below, with your mistakes and the game's turning points marked on it. *Practice* takes you back to each mistake to find the better move yourself, with a hint if you want one. Each review gives you a score, tells you whether the dice or your mistakes mattered more, and shows how your score is developing over time.
- **Daily Puzzle**: One position a day, the same for everyone. Find the best play, see it next to yours on the board, keep your streak going, and share how close you were without giving the answer away. It works offline.
- **Themes**: Nine looks for the board and menus, from Midnight, the default, to High Contrast. Or make up to six of your own: pick the eight main colors and see them on the board as you go. Pick one in the game's menu. Your own are made in the settings, which open from your profile and from the bottom of every page.
- **Wooden Sounds**: Calculated in the browser, so there is nothing to download.
- **Private**: Statistics are anonymous and can be switched off, and there are no ads.

## Repository Layout

```
doublecube/
├── app/              # The game: board, computer opponent, lessons, puzzles, and the iPhone and Android projects (Capacitor)
├── server/           # The match server: rules, seats and API, plus the self-hosted Node.js version
├── engine-trainer/   # Trains and measures the backgammon engine, and finds the daily puzzles (C#, with its own copy of the engine and the rules)
├── site/             # doublecube.gg on Cloudflare: the website's pages, the game and the same match server
├── admin/            # The owner's private dashboard, a separate site on Cloudflare
├── docs/             # Game design, technical architecture and feature list
├── LICENSE           # MIT License
└── README.md
```

## Quick Start

You need Node.js 26.

### 1. Run the Match Server

```bash
cd server
npm install
npm test
npm run dev
```

The server listens on `http://localhost:8080`. This version keeps matches in memory, so they end when it stops. The Cloudflare version in `site/` stores them. Both run the same match code, and the same online tests check either one:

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

### 2. Run the Game

```bash
cd server && npm install     # the game uses its rules
cd ../app
npm install
npm run dev
```

Then open `http://localhost:5210`. Everything but online play works there. `npm run check` runs the tests, which play against the real server.

To try the whole site with online play, as it will be on Cloudflare:

```bash
cd app && npm run build
cd ../site
npm install
npm run check
npx vite --port 5199
```

### 3. Build the Phone Apps

`npm run ios` in `app/` puts the current version into the Xcode project in `app/ios`. Open that in Xcode and run it.

`npm run android` does the same for the Android Studio project in `app/android`. To build it without opening Android Studio (on a Mac, with the Android SDK in its usual place):

```bash
cd app && npm run android && cd android
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk
./gradlew assembleDebug     # makes app/build/outputs/apk/debug/app-debug.apk
```

### 4. Publish to doublecube.gg

The home page (`site/landing/`) is at the home address and the game at `/board`. The home page is the main menu: its buttons open the game in a mode, such as `/board?mode=puzzle`. [docs/DESIGN.md](docs/DESIGN.md) lists these addresses. The site is static files plus one small script, served by Cloudflare. Older links to `/play` lead to the same thing there. Build the game, then publish:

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

`.github/workflows/publish.yml` does the same on every push to `main`: it builds the game, publishes it to a staging site, `doublecube-staging` on workers.dev, and plays online matches there. At the same time it tests the server and the game, so staging can have a version that fails a test. Only if all of that works does it publish to doublecube.gg. If the live site then fails its check, the previous version comes back. `.github/workflows/watch.yml` checks the live site every hour.

For a copy of your own, change the two addresses in the workflow. It needs these repository secrets (**Settings → Secrets and variables → Actions**), and publishes nothing until both are there:

| Secret | What it is |
|---|---|
| `CLOUDFLARE_API_TOKEN` | A token made from Cloudflare's **Edit Cloudflare Workers** template, limited to this account and domain |
| `CLOUDFLARE_ACCOUNT_ID` | The account's ID, shown in the Cloudflare dashboard |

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

## Analytics

The game on doublecube.gg and in the phone apps sends anonymous numbers to [Traks](https://traks.dev), which runs in the owner's Cloudflare account: the dashboard is at `analytics.doublecube.gg`. What is sent is in `app/src/statistics.ts`. Traks' own script isn't used, because it would send page addresses, and those can hold invite codes. Staging, local copies and other websites send nothing. To use your own, change the two addresses and the key in that file.

## License

MIT — see [LICENSE](LICENSE).
