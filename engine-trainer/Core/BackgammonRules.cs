using System;
using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>
    /// Official Backgammon rules engine: dice rolls, legal move generation
    /// (bar re-entry, hitting, exact/overshoot bear-off, must-use-maximum-dice,
    /// higher-die rule), turn execution, and doubling cube mechanics.
    /// </summary>
    public static class BackgammonRules
    {
        private static readonly Random SharedRng = new Random();

        public static (int whiteDie, int blackDie, PlayerColor starter) RollOpening(Random rng = null)
        {
            rng = rng ?? SharedRng;
            int w, b;
            do
            {
                w = rng.Next(1, 7);
                b = rng.Next(1, 7);
            } while (w == b);

            PlayerColor starter = w > b ? PlayerColor.White : PlayerColor.Black;
            return (w, b, starter);
        }

        public static void RollDice(BoardState state, Random rng = null)
        {
            if (state == null) throw new ArgumentNullException(nameof(state));
            rng = rng ?? SharedRng;

            int d1 = rng.Next(1, 7);
            int d2 = rng.Next(1, 7);
            SetDice(state, d1, d2);
        }

        /// <summary>
        /// Sets explicit dice values on the state and transitions to TurnPhase.Moving.
        /// </summary>
        public static void SetDice(BoardState state, int d1, int d2)
        {
            if (state == null) throw new ArgumentNullException(nameof(state));
            state.Dice[0] = d1;
            state.Dice[1] = d2;
            state.RemainingDice.Clear();

            if (d1 == d2)
            {
                state.RemainingDice.Add(d1);
                state.RemainingDice.Add(d1);
                state.RemainingDice.Add(d1);
                state.RemainingDice.Add(d1);
            }
            else
            {
                state.RemainingDice.Add(d1);
                state.RemainingDice.Add(d2);
            }

            state.Phase = TurnPhase.Moving;
        }

        /// <summary>
        /// Returns all legal single moves for the current player given state.RemainingDice,
        /// strictly enforcing bar re-entry, bear-off rules, must-use-maximum-dice, and the higher-die rule.
        /// </summary>
        public static List<Move> GetLegalMoves(BoardState state)
        {
            var result = new List<Move>();
            if (state == null || state.Phase != TurnPhase.Moving || state.RemainingDice.Count == 0)
                return result;

            if (state.CheckWin().HasValue)
                return result;

            var distinctDice = GetDistinctDice(state.RemainingDice);
            var candidateMoves = new List<Move>();
            for (int i = 0; i < distinctDice.Count; i++)
            {
                CollectSingleDieMoves(state, distinctDice[i], candidateMoves);
            }

            if (candidateMoves.Count == 0)
                return result;

            // If only 1 die remains, every single-die move is already maximal.
            if (state.RemainingDice.Count == 1)
            {
                return candidateMoves;
            }

            // Compute maximum total dice usable after each candidate first move using memoized DFS.
            var memo = new Dictionary<string, int>(256);
            var scored = new List<(Move move, int maxMoves)>(candidateMoves.Count);
            int globalMax = 0;

            for (int i = 0; i < candidateMoves.Count; i++)
            {
                Move m = candidateMoves[i];
                BoardState next = state.Clone();
                ApplyMoveUnchecked(next, m);

                int totalUsed;
                if (next.CheckWin().HasValue)
                {
                    // Bearing off the 15th checker wins immediately; treat as maximal.
                    totalUsed = state.RemainingDice.Count;
                }
                else
                {
                    totalUsed = 1 + ComputeMaxMoves(next, memo);
                }

                scored.Add((m, totalUsed));
                if (totalUsed > globalMax)
                    globalMax = totalUsed;
            }

            // Filter to moves achieving globalMax
            var bestMoves = new List<Move>(scored.Count);
            for (int i = 0; i < scored.Count; i++)
            {
                if (scored[i].maxMoves == globalMax)
                    bestMoves.Add(scored[i].move);
            }

            // Higher-die rule: when two different dice exist and at most 1 die can be played,
            // the player MUST play the higher die if possible.
            if (globalMax == 1 && distinctDice.Count >= 2)
            {
                int maxDie = 0;
                for (int i = 0; i < distinctDice.Count; i++)
                {
                    if (distinctDice[i] > maxDie)
                        maxDie = distinctDice[i];
                }

                bool hasHigherDieMove = false;
                for (int i = 0; i < bestMoves.Count; i++)
                {
                    if (bestMoves[i].DieUsed == maxDie)
                    {
                        hasHigherDieMove = true;
                        break;
                    }
                }

                if (hasHigherDieMove)
                {
                    for (int i = bestMoves.Count - 1; i >= 0; i--)
                    {
                        if (bestMoves[i].DieUsed != maxDie)
                            bestMoves.RemoveAt(i);
                    }
                }
            }

            return bestMoves;
        }

        /// <summary>
        /// Returns all complete legal turn move sequences from the current state,
        /// enforcing must-use-maximum-dice and the higher-die rule, deduplicated by resulting board state.
        /// </summary>
        public static List<List<Move>> GetAllLegalTurnSequences(BoardState state)
        {
            var empty = new List<List<Move>>();
            if (state == null || state.Phase != TurnPhase.Moving || state.RemainingDice.Count == 0)
                return empty;

            if (state.CheckWin().HasValue)
                return empty;

            var allTerminal = new List<(List<Move> seq, string finalKey, bool isWin)>();
            var visited = new HashSet<string>();
            var currentPath = new List<Move>(4);

            ExploreSequences(state, currentPath, visited, allTerminal);

            if (allTerminal.Count == 0)
                return empty;

            // Determine maximal effective length (winning immediately counts as using all dice)
            int initialDiceCount = state.RemainingDice.Count;
            int maxEffectiveLen = 0;
            for (int i = 0; i < allTerminal.Count; i++)
            {
                int eff = allTerminal[i].isWin ? initialDiceCount : allTerminal[i].seq.Count;
                if (eff > maxEffectiveLen)
                    maxEffectiveLen = eff;
            }

            if (maxEffectiveLen == 0)
                return empty;

            // Check higher-die rule if maxEffectiveLen == 1 with 2+ distinct dice
            var distinctDice = GetDistinctDice(state.RemainingDice);
            int requiredDie = -1;
            if (maxEffectiveLen == 1 && distinctDice.Count >= 2)
            {
                int maxDie = 0;
                for (int i = 0; i < distinctDice.Count; i++)
                {
                    if (distinctDice[i] > maxDie)
                        maxDie = distinctDice[i];
                }

                for (int i = 0; i < allTerminal.Count; i++)
                {
                    var entry = allTerminal[i];
                    int eff = entry.isWin ? initialDiceCount : entry.seq.Count;
                    if (eff == 1 && entry.seq.Count == 1 && entry.seq[0].DieUsed == maxDie)
                    {
                        requiredDie = maxDie;
                        break;
                    }
                }
            }

            // Filter and deduplicate by resulting board position key
            var results = new List<List<Move>>();
            var seenFinalStates = new HashSet<string>();

            for (int i = 0; i < allTerminal.Count; i++)
            {
                var entry = allTerminal[i];
                int eff = entry.isWin ? initialDiceCount : entry.seq.Count;
                if (eff != maxEffectiveLen)
                    continue;

                if (requiredDie > 0 && entry.seq.Count == 1 && entry.seq[0].DieUsed != requiredDie)
                    continue;

                if (seenFinalStates.Add(entry.finalKey))
                {
                    results.Add(entry.seq);
                }
            }

            return results;
        }

        /// <summary>
        /// Returns every destination a single checker on <paramref name="from"/> can legally reach this turn,
        /// as the sequence of moves that gets it there. When several sequences reach the same destination,
        /// the one with the fewest moves wins, then the one with the fewest hits along the way.
        /// </summary>
        public static List<List<Move>> GetCheckerRoutes(BoardState state, int from)
        {
            var bestByDestination = new Dictionary<int, List<Move>>();
            if (state != null)
                ExploreCheckerRoutes(state, from, new List<Move>(4), bestByDestination);
            return new List<List<Move>>(bestByDestination.Values);
        }

        private static void ExploreCheckerRoutes(
            BoardState state,
            int from,
            List<Move> path,
            Dictionary<int, List<Move>> bestByDestination)
        {
            List<Move> legal = GetLegalMoves(state);
            for (int i = 0; i < legal.Count; i++)
            {
                Move move = legal[i];
                if (move.From != from) continue;

                path.Add(move);
                if (!bestByDestination.TryGetValue(move.To, out List<Move> best) || IsBetterRoute(path, best))
                    bestByDestination[move.To] = new List<Move>(path);

                if (!move.IsBearOff)
                {
                    BoardState next = state.Clone();
                    ApplyMove(next, move);
                    ExploreCheckerRoutes(next, move.To, path, bestByDestination);
                }
                path.RemoveAt(path.Count - 1);
            }
        }

        private static bool IsBetterRoute(List<Move> candidate, List<Move> current)
        {
            if (candidate.Count != current.Count)
                return candidate.Count < current.Count;

            int candidateHits = CountHits(candidate);
            int currentHits = CountHits(current);
            if (candidateHits != currentHits)
                return candidateHits < currentHits;

            // Same shape: spend the smallest die first so larger dice stay available (matters when bearing off).
            return candidate[0].DieUsed < current[0].DieUsed;
        }

        private static int CountHits(List<Move> moves)
        {
            int hits = 0;
            for (int i = 0; i < moves.Count; i++)
            {
                if (moves[i].IsHit) hits++;
            }
            return hits;
        }

        public static void ApplyMove(BoardState state, Move move)
        {
            if (state == null) throw new ArgumentNullException(nameof(state));

            ApplyMoveUnchecked(state, move);

            WinInfo? win = state.CheckWin();
            if (win.HasValue)
            {
                state.Winner = win;
                state.Phase = TurnPhase.GameOver;
                state.RemainingDice.Clear();
            }
        }

        /// <summary>Gives up the current game.</summary>
        public static void Resign(BoardState state, PlayerColor player, WinType type = WinType.Normal)
        {
            if (state == null) throw new ArgumentNullException(nameof(state));
            if (state.Phase == TurnPhase.GameOver) return;

            state.Winner = new WinInfo(player.Opponent(), type, Resignation.Factor(type) * state.DoublingCube);
            state.Phase = TurnPhase.GameOver;
            state.RemainingDice.Clear();
        }

        public static void EndTurn(BoardState state)
        {
            if (state == null) throw new ArgumentNullException(nameof(state));
            if (state.Phase == TurnPhase.GameOver)
                return;

            state.CurrentTurn = state.CurrentTurn.Opponent();
            state.RemainingDice.Clear();
            state.Dice[0] = 0;
            state.Dice[1] = 0;
            state.Phase = TurnPhase.WaitingForRoll;
        }

        public static bool CanOfferDouble(BoardState state, PlayerColor player)
        {
            if (state == null)
                return false;
            if (!state.CubeEnabled)
                return false;
            if (state.Phase != TurnPhase.WaitingForRoll)
                return false;
            if (state.CurrentTurn != player)
                return false;
            if (state.DoublingCube >= 64)
                return false;
            if (state.CubeOwner.HasValue && state.CubeOwner.Value != player)
                return false;
            return true;
        }

        public static bool OfferDouble(BoardState state)
        {
            if (state == null || !CanOfferDouble(state, state.CurrentTurn))
                return false;

            state.Phase = TurnPhase.DoubleOffered;
            return true;
        }

        public static void RespondDouble(BoardState state, bool accept)
        {
            if (state == null) throw new ArgumentNullException(nameof(state));
            if (state.Phase != TurnPhase.DoubleOffered)
                return;

            if (accept)
            {
                state.DoublingCube *= 2;
                state.CubeOwner = state.CurrentTurn.Opponent();
                state.Phase = TurnPhase.WaitingForRoll;
            }
            else
            {
                // Declining player resigns the game for the current (pre-double) cube value.
                state.Winner = new WinInfo(state.CurrentTurn, WinType.Normal, state.DoublingCube);
                state.Phase = TurnPhase.GameOver;
                state.RemainingDice.Clear();
            }
        }

        // ------------------------------------------------------------------
        // Internal Helpers
        // ------------------------------------------------------------------

        private static void ApplyMoveUnchecked(BoardState state, Move move)
        {
            PlayerColor player = state.CurrentTurn;
            PlayerColor opponent = player.Opponent();
            int sign = player == PlayerColor.White ? 1 : -1;

            // Remove checker from source
            if (move.IsBarEntry)
            {
                if (player == PlayerColor.White)
                    state.WhiteBar--;
                else
                    state.BlackBar--;
            }
            else
            {
                state.Points[move.From] -= sign;
            }

            // Place checker at destination
            if (move.IsBearOff)
            {
                if (player == PlayerColor.White)
                    state.WhiteOff++;
                else
                    state.BlackOff++;
            }
            else
            {
                if (move.IsHit || state.CountAt(move.To, opponent) == 1)
                {
                    state.Points[move.To] = 0;
                    if (opponent == PlayerColor.White)
                        state.WhiteBar++;
                    else
                        state.BlackBar++;
                }

                state.Points[move.To] += sign;
            }

            // Consume one matching die
            int dieIdx = state.RemainingDice.IndexOf(move.DieUsed);
            if (dieIdx >= 0)
            {
                state.RemainingDice.RemoveAt(dieIdx);
            }
        }

        private static void CollectSingleDieMoves(BoardState state, int die, List<Move> output)
        {
            PlayerColor player = state.CurrentTurn;
            PlayerColor opponent = player.Opponent();
            int dir = player == PlayerColor.White ? 1 : -1;

            // Rule 1: Mandatory bar re-entry first
            if (state.GetBarCount(player) > 0)
            {
                int from = player == PlayerColor.White ? Move.WhiteBar : Move.BlackBar;
                int to = from + dir * die; // White: die-1 (0..5), Black: 24-die (18..23)
                int oppCount = state.CountAt(to, opponent);
                if (oppCount <= 1)
                {
                    output.Add(new Move(from, to, die, isHit: oppCount == 1, isBearOff: false, isBarEntry: true));
                }
                return;
            }

            bool canBearOff = state.AllInHomeBoard(player);

            for (int i = 0; i < 24; i++)
            {
                if (state.CountAt(i, player) <= 0)
                    continue;

                int to = i + dir * die;

                if (to >= 0 && to < 24)
                {
                    int oppCount = state.CountAt(to, opponent);
                    if (oppCount <= 1)
                    {
                        output.Add(new Move(i, to, die, isHit: oppCount == 1, isBearOff: false, isBarEntry: false));
                    }
                }
                else if (canBearOff)
                {
                    if (player == PlayerColor.White)
                    {
                        if (to == Move.WhiteOff)
                        {
                            output.Add(new Move(i, Move.WhiteOff, die, isHit: false, isBearOff: true, isBarEntry: false));
                        }
                        else if (to > Move.WhiteOff && !HasWhiteCheckerBehindInHome(state, i))
                        {
                            output.Add(new Move(i, Move.WhiteOff, die, isHit: false, isBearOff: true, isBarEntry: false));
                        }
                    }
                    else
                    {
                        if (to == Move.BlackOff)
                        {
                            output.Add(new Move(i, Move.BlackOff, die, isHit: false, isBearOff: true, isBarEntry: false));
                        }
                        else if (to < Move.BlackOff && !HasBlackCheckerBehindInHome(state, i))
                        {
                            output.Add(new Move(i, Move.BlackOff, die, isHit: false, isBearOff: true, isBarEntry: false));
                        }
                    }
                }
            }
        }

        private static bool HasWhiteCheckerBehindInHome(BoardState state, int point)
        {
            // White home is 18..23; "behind" (further from 24) means lower index in 18..(point-1)
            for (int j = 18; j < point; j++)
            {
                if (state.Points[j] > 0)
                    return true;
            }
            return false;
        }

        private static bool HasBlackCheckerBehindInHome(BoardState state, int point)
        {
            // Black home is 0..5; "behind" (further from -1) means higher index in (point+1)..5
            for (int j = point + 1; j <= 5; j++)
            {
                if (state.Points[j] < 0)
                    return true;
            }
            return false;
        }

        private static int ComputeMaxMoves(BoardState state, Dictionary<string, int> memo)
        {
            if (state.RemainingDice.Count == 0)
                return 0;

            string key = state.GetPositionKey() + "|" + GetDiceKey(state.RemainingDice);
            if (memo.TryGetValue(key, out int cached))
                return cached;

            var distinctDice = GetDistinctDice(state.RemainingDice);
            var moves = new List<Move>();
            for (int i = 0; i < distinctDice.Count; i++)
            {
                CollectSingleDieMoves(state, distinctDice[i], moves);
            }

            if (moves.Count == 0)
            {
                memo[key] = 0;
                return 0;
            }

            int best = 0;
            int targetMax = state.RemainingDice.Count;

            for (int i = 0; i < moves.Count; i++)
            {
                BoardState next = state.Clone();
                ApplyMoveUnchecked(next, moves[i]);

                int sub;
                if (next.CheckWin().HasValue)
                {
                    sub = targetMax;
                }
                else
                {
                    sub = 1 + ComputeMaxMoves(next, memo);
                }

                if (sub > best)
                {
                    best = sub;
                    if (best == targetMax)
                        break; // Early exit: cannot exceed remaining dice count
                }
            }

            memo[key] = best;
            return best;
        }

        private static void ExploreSequences(
            BoardState state,
            List<Move> currentPath,
            HashSet<string> visited,
            List<(List<Move> seq, string finalKey, bool isWin)> terminal)
        {
            if (state.CheckWin().HasValue)
            {
                terminal.Add((new List<Move>(currentPath), state.GetPositionKey(), true));
                return;
            }

            if (state.RemainingDice.Count == 0)
            {
                if (currentPath.Count > 0)
                    terminal.Add((new List<Move>(currentPath), state.GetPositionKey(), false));
                return;
            }

            string visitKey = state.GetPositionKey() + "|" + GetDiceKey(state.RemainingDice);
            if (!visited.Add(visitKey))
                return;

            var distinctDice = GetDistinctDice(state.RemainingDice);
            var moves = new List<Move>();
            for (int i = 0; i < distinctDice.Count; i++)
            {
                CollectSingleDieMoves(state, distinctDice[i], moves);
            }

            if (moves.Count == 0)
            {
                if (currentPath.Count > 0)
                    terminal.Add((new List<Move>(currentPath), state.GetPositionKey(), false));
                return;
            }

            for (int i = 0; i < moves.Count; i++)
            {
                BoardState next = state.Clone();
                ApplyMoveUnchecked(next, moves[i]);
                currentPath.Add(moves[i]);
                ExploreSequences(next, currentPath, visited, terminal);
                currentPath.RemoveAt(currentPath.Count - 1);
            }
        }

        private static List<int> GetDistinctDice(List<int> dice)
        {
            var result = new List<int>(2);
            for (int i = 0; i < dice.Count; i++)
            {
                int d = dice[i];
                if (!result.Contains(d))
                    result.Add(d);
            }
            return result;
        }

        private static string GetDiceKey(List<int> dice)
        {
            if (dice.Count == 0) return "";
            if (dice.Count == 1) return dice[0].ToString();

            // Sort a tiny copy for canonical dice key
            int[] arr = new int[dice.Count];
            for (int i = 0; i < dice.Count; i++)
                arr[i] = dice[i];
            Array.Sort(arr);

            char[] chars = new char[arr.Length];
            for (int i = 0; i < arr.Length; i++)
                chars[i] = (char)('0' + arr[i]);
            return new string(chars);
        }
    }
}
