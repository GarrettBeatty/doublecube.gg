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
  expect((await (await get("/")).text()).includes("/play"), "The landing page doesn't link to the game");

  expect((await (await get("/new")).text()).includes("mode=friend"), "The page for a new game is wrong");
  expect((await (await get("/games")).text()).includes("My games"), "The list of games is missing");

  expect((await (await get("/profile")).text()).includes("Your profile"), "The profile is missing");
  expect((await (await get("/sign-in")).text()).includes("Continue with Google"), "The page for signing in is missing");

  const game = await (await get("/play")).text();
  const files = [...new Set(game.match(/Build\/[\w.-]+/g))];
  expect(files.length >= 4, `The game's page names ${files.length} files, not 4`);
  for (const file of files) {
    const response = await get(`/${file}`);
    await response.body?.cancel();
    if (file.endsWith(".br")) expect(response.headers.get("content-encoding") === "br", `${file} isn't marked as compressed`);
  }

  const board = await (await get("/board")).text();
  const boardFiles = board.match(/assets\/[\w.-]+\.(js|css)/g) ?? [];
  expect(boardFiles.length >= 2, "The new game's page is wrong");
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
