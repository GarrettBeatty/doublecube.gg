# Engine trainer

Teaches DoubleCube's backgammon engine by letting it play itself, and measures how good it has become.
The game's engine is TypeScript (`server/src/engine`, and `app/src/engine` for what only the game needs). The C# in `Core/` and `Engine/` is the same engine and the same rules, kept because training needs the speed.
After a change to either engine or to the brain, run `cases` and `reviews` as below, and then the tests in `app/`, which hold the two to the same answers.

```bash
./run.sh cases "$PWD/../app/tests/engine-cases.json"
./run.sh reviews "$PWD/../app/tests/review-cases.json"
```

Nothing comes from another backgammon program: no code, weights, or tables. The engine starts out knowing only the rules.

## Running it

`run.sh` uses the .NET 10 SDK if it's installed. On a Mac it otherwise uses the copy that comes with Unity.

```bash
./run.sh                                  # list every command
./run.sh verify                           # check the fast move generator against the game's rules
./run.sh match runs/new.bin hard          # single games against the old hand-written AI
./run.sh tournament 5 hard 400 5  # 5-point matches with the doubling cube, as in the game
```

Training files go in `runs/`, which Git ignores. To ship a new brain, copy it to `server/data/brain.bin`.

## Finding daily puzzles

```bash
./run.sh puzzles ../app/data/daily.txt 365   # add a year of new ones to the end
./run.sh check-puzzles ../app/data/daily.txt
```

It takes positions from slightly careless games the engine plays against itself, and keeps the ones where a single play
is clearly best and the two casual levels, 2 and 3, miss it about half the time or more. Each answer is
checked by playing it and its rivals out 2,592 times with the same dice. A year of puzzles takes about three minutes.

The game judges answers with the shipped brain. So after shipping a new one, run `check-puzzles`, and replace the puzzles
it lists that are still to come.

## How it learns

The engine is a neural network with one hidden layer. It sees how many checkers each player has on every point,
and answers with five chances: winning, and winning or losing a gammon or a backgammon. A second, smaller network
takes over once the players have passed each other.

1. **Self-play.** It plays itself, and after each game it nudges its answer for every position toward what came next.
   This is the method TD-Gammon proved in the 1990s.
2. **Looking ahead.** The same, but it learns from the average over all 21 possible next rolls instead of the one that
   happened. That removes most of the luck, so it can learn finer differences.

```bash
./run.sh learn runs/new.bin --hidden 256 --race-hidden 64 --minutes 4 --lambda 0.6 --rate 0.02 --end-rate 0.002
./run.sh learn runs/new.bin --minutes 16 --look-ahead --wander 0.03 --rate 0.008 --end-rate 0.0005
```

3. **More of the same**, which made the engine a little stronger and then stopped helping.

```bash
./run.sh learn runs/new.bin --minutes 7 --lambda 0.3 --rate 0.01 --end-rate 0.001
./run.sh learn runs/new.bin --minutes 14 --look-ahead --wander 0.05 --rate 0.004 --end-rate 0.0002
```

These settings trained the shipped brain, in about 40 minutes on an Apple M5 Pro. The first two steps used 7 threads
and the third 11. Runs aren't repeatable down to the last digit, because the threads all teach one network at once.

## Results

The shipped brain, on 2026-12-31. "Hard", "Medium" and "Easy" are the game's old hand-written AI, kept in `Classic/`.

| Match-up | Result |
|---|---|
| Engine, not looking ahead, against Hard | wins 78.6%, +0.99 points a game (±0.02, 20,000 games) |
| Level 5 against Hard, first to 5 | wins 90% (±3%) |
| Level 5 against level 4 | wins 58% (±5%) |
| Level 4 against level 3 | wins 72% (±4%) |
| Level 3 against level 2 | wins 88% (±3%) |
| Level 2 against level 1 | wins 90% (±3%) |
| Level 3 against Hard | wins 75% (±4%) |
| Level 2 against Medium | wins 38% (±5%) |
| Pip against Easy | wins 86% (±3%) |

A network half the size was 0.02 points a game weaker, so a much bigger one probably wouldn't gain much.
