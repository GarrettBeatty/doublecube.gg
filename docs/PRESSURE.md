# Pressure test

`server/tests/pressure.ts` plays many matches at once, each with people watching, and measures how long an action takes to reach everyone. Players take about as long as people do, connections ping as the game does, and every player's game checks in with the lobby.

```bash
cd server
SERVER_URL=https://doublecube-staging.beatty.workers.dev npm run pressure -- --matches 40 --watchers 5
```

`--think` is the average time before each action in milliseconds (1500), and `--seconds` how long it goes on once everyone is there (120). It refuses to run against the live site. It keeps to the limits for one visitor, so 40 matches take about five minutes to begin. At the end it ends its matches and deletes its players. Their finished games stay in staging's database, without names.

**Before running it against staging:**

- Check that no release is running, because releases play there too: `gh run list --workflow publish.yml --limit 1`
- Staging and the live site share one Cloudflare account and its allowance. If that is the free plan, using up the day's allowance stops the live site too. See "What gives way first".

## Results of 2027-01-01

Times in milliseconds, from sending an action until the answer is there. "Ping" is answered by Cloudflare without the match, so it is only the way there and back.

| Where | Matches | Watchers in each | Connections | Actions a second | Ping, half / 95% | Players, half / 95% / 99% | Watchers, half / 95% / 99% | Worst |
|---|---|---|---|---|---|---|---|---|
| Staging | 1 | 50, the most allowed | 52 | 1 | 12 / 18 | 14 / 20 / 52 | 18 / 24 / 54 | 164 |
| Staging | 40 | 5 | 280 | 26 | 19 / 30 | 22 / 34 / 50 | 22 / 34 / 48 | 1956 |
| One computer | 200 | 5 | 1,400 | 133 | 0 / 3 | 2 / 6 / 12 | 2 / 6 / 12 | 25 |
| One computer | 20 | 50 | 1,040 | 97 | 1 / 7 | 3 / 11 / 20 | 4 / 12 / 21 | 71 |
| One computer | 800 | 5 | 5,600 | 528 | 4 / 21 | 8 / 43 / 210 | 8 / 44 / 211 | 413 |
| One computer | 320 to 470 | 5 | 2,200 to 3,300 | 500 to 700 | not noted | 10, rising to 500 / 850 / 970 | the same | 1,147 |

"One computer" is Cloudflare's local runtime on a Mac, where all matches share one process. In the last row players took 0.4 seconds instead of 1.5, and the run was stopped before all 800 matches had begun.

No connection was lost and no action went missing in any run. The worst time in the 40 matches came in the last 15 seconds, when pings took up to a second too, so it was probably the way there. That run also overlapped with a release by mistake. The release succeeded.

## What gives way first

1. **On staging, nothing did.** The limits for one visitor end the test first: one address can begin 10 matches or players and open 80 connections a minute. So this doesn't show how much Cloudflare can take, only that 40 matches are no strain. Every match is an object of its own, so more matches should spread out. That is expected, not measured.
2. **On one computer, the process that runs all matches.** At about 600 actions a second it was busy all the time. Every action then took longer and longer, up to a second, but none was lost. People who take 1.5 seconds for each action would need about 900 matches at once for that. Cloudflare doesn't put all matches in one process.
3. **On Cloudflare's free plan, the daily allowance.** See the next part.

### What it uses

Cloudflare's own numbers for staging while the two tests ran, about 5,500 actions:

| | Used | Free plan, a day |
|---|---|---|
| Rows written | 6,400, a little over one for each action | 100,000 |
| Time awake, all matches | 4 GB-s, because they sleep between actions | 13,000 GB-s |
| Time awake, the lobby | 38 GB-s in seven and a half minutes | the same 13,000 GB-s |

- A game takes about 200 actions, so about 200 rows. The free plan's rows are enough for about **450 games a day**.
- **The lobby object costs far more than all matches together.** It is awake for as long as a few people have the game open, since each checks in every 30 seconds. It doesn't matter how many. Awake all day, that is about 11,000 of the free plan's 13,000 GB-s, which the whole account shares, and another project on it already uses about 11,000. So on the free plan, people being around all day would use up the allowance before the matches do.
- On the paid plan neither matters: it includes 50 million rows and 400,000 GB-s a month.

## Not tested

- More than one visitor address against staging, and so hundreds of matches at Cloudflare
- Many people looking for an opponent at the same time
- Many games ending at the same moment, which all write to the database
