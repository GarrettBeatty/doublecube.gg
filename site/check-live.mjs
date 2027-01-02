// Checks that a published site answers as it should: node check-live.mjs [address]
const site = process.argv[2] ?? "https://doublecube.gg";
const TRIES = 12;
const WAIT_MS = 10_000;

async function get(path) {
  const response = await fetch(new URL(path, site), { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response;
}

function expect(isTrue, problem) {
  if (!isTrue) throw new Error(problem);
}

async function check() {
  expect((await (await get("/")).text()).includes("/new"), "The landing page doesn't link to the game");

  expect((await (await get("/new")).text()).includes("mode=friend"), "The page for a new game is wrong");
  expect((await (await get("/games")).text()).includes("My games"), "The list of games is missing");

  expect((await (await get("/learn")).text()).includes("lesson=moving"), "The page with the lessons is wrong");

  const profile = await (await get("/profile")).text();
  expect(profile.includes("Your profile"), "The profile is missing");
  const settings = profile.match(/\/assets\/site-settings-[\w-]+\.js/)?.[0];
  expect(settings, "The settings are missing");
  await (await get(settings)).body?.cancel();
  expect((await (await get("/dice")).text()).includes("How our dice work"), "The page about the dice is missing");
  const diceCheck = (await (await get("/check-dice")).text()).match(/\/assets\/site-dice-[\w-]+\.js/)?.[0];
  expect(diceCheck, "The page for checking dice is wrong");
  await (await get(diceCheck)).body?.cancel();
  expect((await (await get("/your-dice")).text()).includes("function tallyOf"), "The dice statistics are missing");
  expect((await (await get("/sign-in")).text()).includes("Continue with Google"), "The page for signing in is missing");

  expect((await (await get("/privacy")).text()).includes("Privacy policy"), "The privacy policy is missing");

  expect((await (await get("/play")).text()).includes("location.replace"), "Older links don't lead anywhere");

  const board = await (await get("/board")).text();
  const boardFiles = board.match(/assets\/[\w.-]+\.(js|css)/g) ?? [];
  expect(boardFiles.length >= 2, "The game's page is wrong");
  for (const file of boardFiles) await (await get(`/${file}`)).body?.cancel();

  expect((await (await get("/j/ZZZZZZ")).text()).includes('<base href="/">'), "The invite page is wrong");
  expect(Number.isInteger((await (await get("/api/presence")).json()).playersOnline), "The match server didn't answer");
}

// A new address or release can take a moment to reach every Cloudflare location.
for (let attempt = 1; ; attempt++) {
  try {
    await check();
    console.log(`${site} works.`);
    break;
  } catch (error) {
    console.error(`Try ${attempt}: ${error.message}`);
    if (attempt === TRIES) process.exit(1);
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
}
