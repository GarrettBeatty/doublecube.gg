using System;
using System.Collections.Generic;
using DoubleCube.Core;

namespace DoubleCube.Trainer
{
    public enum AIDifficulty
    {
        Easy,
        Medium,
        Hard
    }

    /// <summary>
    /// The game's first AI, with hand-written scoring rules and no learning. The engine replaced it;
    /// it stays here as the opponent to measure new engines against.
    /// </summary>
    public static class BackgammonAI
    {
        private static readonly Random SharedRng = new Random();

        // Approximate probability weights (out of 36 rolls) for hitting at distance 1..12
        // Direct shots 1..6 (including combinations that sum to d) and indirect shots 7..12.
        private static readonly float[] ShotProbability =
        {
            0f,
            11f / 36f, // 1
            12f / 36f, // 2 (2, 1-1)
            14f / 36f, // 3 (3, 1-2, 1-1)
            15f / 36f, // 4 (4, 1-3, 2-2, 1-1)
            15f / 36f, // 5 (5, 1-4, 2-3)
            17f / 36f, // 6 (6, 1-5, 2-4, 3-3, 2-2)
            6f / 36f,  // 7 (1-6, 2-5, 3-4)
            6f / 36f,  // 8 (2-6, 3-5, 4-4, 2-2)
            5f / 36f,  // 9 (3-6, 4-5, 3-3)
            3f / 36f,  // 10 (4-6, 5-5)
            2f / 36f,  // 11 (5-6)
            3f / 36f   // 12 (6-6, 4-4, 3-3)
        };

        public static List<Move> ChooseTurnMoves(BoardState state, AIDifficulty difficulty, Random rng = null)
        {
            if (state == null)
                return new List<Move>();

            rng = rng ?? SharedRng;
            var sequences = BackgammonRules.GetAllLegalTurnSequences(state);
            if (sequences.Count == 0)
                return new List<Move>();
            if (sequences.Count == 1)
                return sequences[0];

            PlayerColor aiColor = state.CurrentTurn;
            var scored = new List<(List<Move> seq, float score)>(sequences.Count);

            for (int i = 0; i < sequences.Count; i++)
            {
                BoardState sim = state.Clone();
                var seq = sequences[i];
                for (int m = 0; m < seq.Count; m++)
                {
                    BackgammonRules.ApplyMove(sim, seq[m]);
                }

                float score = difficulty == AIDifficulty.Hard
                    ? EvaluateHard(sim, aiColor)
                    : EvaluateMedium(sim, aiColor);

                // Tiny random tie-breaker so identical evaluations vary naturally
                score += (float)(rng.NextDouble() * 0.01);
                scored.Add((seq, score));
            }

            // Sort descending by score
            scored.Sort((a, b) => b.score.CompareTo(a.score));

            if (difficulty == AIDifficulty.Easy)
            {
                // Pick randomly among the top ~60% of legal sequences (with occasional suboptimal plays)
                int poolSize = Math.Max(1, (int)Math.Ceiling(scored.Count * 0.6));
                int chosenIndex = rng.Next(0, poolSize);
                return scored[chosenIndex].seq;
            }

            return scored[0].seq;
        }

        public static bool ShouldOfferDouble(BoardState state, PlayerColor aiColor, AIDifficulty difficulty, MatchState match = null)
        {
            if (!BackgammonRules.CanOfferDouble(state, aiColor))
                return false;

            if (match != null)
            {
                // Winning at the current stake already takes the match, so doubling only helps the opponent.
                if (match.PointsNeeded(aiColor) <= state.DoublingCube)
                    return false;

                // Losing at the current stake already loses the match, so doubling costs nothing.
                if (match.PointsNeeded(aiColor.Opponent()) <= state.DoublingCube)
                    return true;
            }

            float advantage = EstimateAdvantage(state, aiColor);

            switch (difficulty)
            {
                case AIDifficulty.Easy:
                    // Easy AI only doubles with a very obvious lead
                    return advantage >= 28f && advantage < 65f;

                case AIDifficulty.Medium:
                    return advantage >= 16f && advantage < 55f;

                case AIDifficulty.Hard:
                    // Double when clearly ahead (~65%+ equity) but not "too good" to double (gammon threat)
                    return advantage >= 13f && advantage < 48f;

                default:
                    return false;
            }
        }

        public static bool ShouldAcceptDouble(BoardState state, PlayerColor aiColor, AIDifficulty difficulty, MatchState match = null)
        {
            if (state == null || state.Phase != TurnPhase.DoubleOffered)
                return false;

            // Dropping would hand the opponent the match, so there is nothing to save by declining.
            if (match != null && match.PointsNeeded(aiColor.Opponent()) <= state.DoublingCube)
                return true;

            float advantage = EstimateAdvantage(state, aiColor);

            switch (difficulty)
            {
                case AIDifficulty.Easy:
                    // Easy AI is somewhat loose and accepts unless far behind
                    return advantage > -30f;

                case AIDifficulty.Medium:
                    return advantage > -22f;

                case AIDifficulty.Hard:
                    // Classic ~25% take point: drop when clearly outclassed
                    return advantage > -19f;

                default:
                    return true;
            }
        }

        // ------------------------------------------------------------------
        // Evaluation Functions
        // ------------------------------------------------------------------

        private static float EvaluateMedium(BoardState state, PlayerColor me)
        {
            WinInfo? win = state.CheckWin();
            if (win.HasValue)
                return win.Value.Winner == me ? 100000f : -100000f;

            PlayerColor opp = me.Opponent();
            float score = 0f;

            // Pip count advantage
            int myPips = state.GetPipCount(me);
            int oppPips = state.GetPipCount(opp);
            score += (oppPips - myPips) * 0.45f;

            // Checkers borne off
            score += state.GetOffCount(me) * 10f;
            score -= state.GetOffCount(opp) * 10f;

            // Bar presence (hitting opponent is great, being on bar is bad)
            score += state.GetBarCount(opp) * 18f;
            score -= state.GetBarCount(me) * 20f;

            bool inContact = HasContact(state);

            // Made points and blots
            for (int i = 0; i < 24; i++)
            {
                int myCount = state.CountAt(i, me);
                if (myCount == 1)
                {
                    if (inContact)
                        score -= 9f;
                }
                else if (myCount >= 2)
                {
                    score += IsHomePoint(i, me) ? 6f : 3.5f;
                }
            }

            return score;
        }

        private static float EvaluateHard(BoardState state, PlayerColor me)
        {
            WinInfo? win = state.CheckWin();
            if (win.HasValue)
            {
                float winBonus = 100000f + win.Value.Points * 1000f;
                return win.Value.Winner == me ? winBonus : -winBonus;
            }

            PlayerColor opp = me.Opponent();
            bool inContact = HasContact(state);
            float score = 0f;

            // 1. Pip count & race efficiency
            int myPips = state.GetPipCount(me);
            int oppPips = state.GetPipCount(opp);
            float pipWeight = inContact ? 0.35f : 1.15f;
            score += (oppPips - myPips) * pipWeight;

            // 2. Bear-off progress
            int myOff = state.GetOffCount(me);
            int oppOff = state.GetOffCount(opp);
            score += (myOff - oppOff) * (inContact ? 10f : 14f);

            // 3. Home board strength & bar penalties
            int myHomeMade = CountHomeMadePoints(state, me);
            int oppHomeMade = CountHomeMadePoints(state, opp);

            int oppBar = state.GetBarCount(opp);
            int myBar = state.GetBarCount(me);

            // Hitting opponent is much stronger when our home board is closed
            score += oppBar * (14f + myHomeMade * 4.5f);
            score -= myBar * (16f + oppHomeMade * 4.5f);

            if (!inContact)
            {
                // Pure race / bear-off efficiency: prefer smooth distribution in home board,
                // penalize deep wastage or gaps on high home points.
                score += EvaluateBearOffEfficiency(state, me);
                score -= EvaluateBearOffEfficiency(state, opp) * 0.5f;
                return score;
            }

            // 4. Blot exposure weighted by direct/indirect opponent shots and pip loss if hit
            score -= EvaluateBlotRisk(state, me, opp, oppHomeMade);
            score += EvaluateBlotRisk(state, opp, me, myHomeMade) * 0.35f;

            // 5. Prime length bonus (consecutive made points)
            score += EvaluatePrimeBonus(state, me, opp);
            score -= EvaluatePrimeBonus(state, opp, me) * 0.7f;

            // 6. Home-board point weights & anchor bonus
            for (int i = 0; i < 24; i++)
            {
                int myCount = state.CountAt(i, me);
                if (myCount >= 2)
                {
                    if (IsHomePoint(i, me))
                    {
                        score += GetHomePointWeight(i, me);
                    }
                    else if (IsHomePoint(i, opp))
                    {
                        // Defensive anchor in opponent's home board
                        score += GetAnchorWeight(i, opp);
                    }
                    else
                    {
                        score += 2.2f;
                    }

                    // Mild penalty for over-stacking (>5 checkers on a single point reduces flexibility)
                    if (myCount > 5)
                        score -= (myCount - 5) * 1.4f;
                }
            }

            return score;
        }

        private static bool HasContact(BoardState state)
        {
            if (state.WhiteBar > 0 || state.BlackBar > 0)
                return true;

            int minWhite = 24;
            int maxBlack = -1;

            for (int i = 0; i < 24; i++)
            {
                if (state.Points[i] > 0 && i < minWhite)
                    minWhite = i;
                if (state.Points[i] < 0 && i > maxBlack)
                    maxBlack = i;
            }

            // White moves 0->23, Black moves 23->0. Contact exists iff some White checker is behind some Black checker.
            return minWhite < maxBlack;
        }

        private static float EvaluateBlotRisk(BoardState state, PlayerColor target, PlayerColor attacker, int attackerHomeMade)
        {
            float risk = 0f;
            int attackerBar = state.GetBarCount(attacker);
            float homeDangerFactor = 1f + attackerHomeMade * 0.18f;

            for (int i = 0; i < 24; i++)
            {
                if (state.CountAt(i, target) != 1)
                    continue;

                float hitProb = 0f;

                // Check attacker bar shots (entering into target's home board)
                if (attackerBar > 0)
                {
                    int distFromBar = attacker == PlayerColor.White ? (i + 1) : (24 - i);
                    if (distFromBar >= 1 && distFromBar <= 6)
                        hitProb += ShotProbability[distFromBar];
                }

                // Check attacker checkers on board that can hit point i
                // White attacks forward (+), Black attacks backward (-)
                int attackDir = attacker == PlayerColor.White ? 1 : -1;
                for (int d = 1; d <= 12; d++)
                {
                    int src = i - attackDir * d;
                    if (src < 0 || src >= 24)
                        continue;

                    if (state.CountAt(src, attacker) > 0)
                    {
                        hitProb += ShotProbability[d];
                    }
                }

                if (hitProb > 0f)
                {
                    // Cap combined probability approximation at 0.95
                    if (hitProb > 0.95f) hitProb = 0.95f;

                    // Progress lost if hit (pips from bar = distance already traveled)
                    int progressPips = target == PlayerColor.White ? (i + 1) : (24 - i);
                    float lossValue = (6f + progressPips * 0.55f) * homeDangerFactor;
                    risk += hitProb * lossValue;
                }
            }

            return risk;
        }

        private static float EvaluatePrimeBonus(BoardState state, PlayerColor me, PlayerColor opp)
        {
            int longest = 0;
            int current = 0;
            int longestEnd = -1;

            for (int i = 0; i < 24; i++)
            {
                if (state.CountAt(i, me) >= 2)
                {
                    current++;
                    if (current > longest)
                    {
                        longest = current;
                        longestEnd = i;
                    }
                }
                else
                {
                    current = 0;
                }
            }

            if (longest < 3)
                return 0f;

            float baseBonus;
            switch (longest)
            {
                case 3: baseBonus = 5f; break;
                case 4: baseBonus = 13f; break;
                case 5: baseBonus = 24f; break;
                default: baseBonus = 38f; break; // 6-prime!
            }

            // Extra bonus if opponent actually has checkers trapped behind the prime
            int primeStart = longestEnd - longest + 1;
            int trapped = state.GetBarCount(opp);
            if (me == PlayerColor.White)
            {
                // Opponent (Black) moves 23->0, so trapped checkers are at index > longestEnd
                for (int i = longestEnd + 1; i < 24; i++)
                {
                    if (state.Points[i] < 0)
                        trapped += -state.Points[i];
                }
            }
            else
            {
                // Opponent (White) moves 0->23, so trapped checkers are at index < primeStart
                for (int i = 0; i < primeStart; i++)
                {
                    if (state.Points[i] > 0)
                        trapped += state.Points[i];
                }
            }

            return trapped > 0 ? baseBonus * (1f + Math.Min(trapped, 3) * 0.25f) : baseBonus * 0.4f;
        }

        private static float EvaluateBearOffEfficiency(BoardState state, PlayerColor me)
        {
            if (!state.AllInHomeBoard(me))
                return 0f;

            float bonus = 0f;
            int start = me == PlayerColor.White ? 18 : 0;
            int end = me == PlayerColor.White ? 23 : 5;

            for (int i = start; i <= end; i++)
            {
                int count = state.CountAt(i, me);
                if (count > 0)
                {
                    // Prefer checkers spread evenly and avoid excess stacking on the 1-point
                    int pipDist = me == PlayerColor.White ? (24 - i) : (i + 1);
                    if (pipDist == 1 && count > 2)
                        bonus -= (count - 2) * 1.2f;
                }
            }

            return bonus;
        }

        private static int CountHomeMadePoints(BoardState state, PlayerColor color)
        {
            int count = 0;
            int start = color == PlayerColor.White ? 18 : 0;
            int end = color == PlayerColor.White ? 23 : 5;
            for (int i = start; i <= end; i++)
            {
                if (state.CountAt(i, color) >= 2)
                    count++;
            }
            return count;
        }

        private static bool IsHomePoint(int point, PlayerColor color)
        {
            return color == PlayerColor.White
                ? (point >= 18 && point <= 23)
                : (point >= 0 && point <= 5);
        }

        private static float GetHomePointWeight(int point, PlayerColor color)
        {
            // pipDist: 6 = 6-point, 5 = 5-point (most valuable), 4 = 4-point, ..., 1 = 1-point (least valuable)
            int pipDist = color == PlayerColor.White ? (24 - point) : (point + 1);
            switch (pipDist)
            {
                case 5: return 7.5f;
                case 4: return 6.5f;
                case 6: return 6.0f;
                case 3: return 5.0f;
                case 2: return 3.5f;
                default: return 2.0f;
            }
        }

        private static float GetAnchorWeight(int point, PlayerColor opp)
        {
            // Opponent's 5-point and 4-point are the golden defensive anchors
            int oppPipDist = opp == PlayerColor.White ? (24 - point) : (point + 1);
            switch (oppPipDist)
            {
                case 5: return 8.0f;
                case 4: return 6.5f;
                case 3: return 4.5f;
                case 2: return 3.0f;
                default: return 2.0f;
            }
        }

        private static float EstimateAdvantage(BoardState state, PlayerColor me)
        {
            // Combines Hard board evaluation with a pip-race component for cube decisions
            float myScore = EvaluateHard(state, me);
            float oppScore = EvaluateHard(state, me.Opponent());
            return (myScore - oppScore) * 0.5f;
        }
    }
}
