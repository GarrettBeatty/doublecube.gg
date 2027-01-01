using System;

namespace DoubleCube.Engine
{
    /// <summary>
    /// A computer opponent's strength and character. All of them hear the same opinion from the engine.
    /// The weaker ones misjudge it a little, each in their own way, so close decisions go wrong often and
    /// obvious ones rarely: much like people.
    /// </summary>
    public sealed class Opponent
    {
        public string Name { get; private set; }
        public string Description { get; private set; }

        /// <summary>How long they think.</summary>
        public Effort Effort { get; private set; }

        /// <summary>The typical size of their misjudgements, in points.</summary>
        public float Blur { get; private set; }

        /// <summary>The worst play they would ever consider, compared with the best one, in points.</summary>
        public float WorstMistake { get; private set; } = 0.5f;

        // How much each habit adds to a play's score, in points
        private float _running;
        private float _hitting;
        private float _blocking;
        private float _safety;

        /// <summary>How much they overrate their winning chances when deciding to double or to take.</summary>
        public float Hope { get; private set; }

        /// <summary>How much their feeling for winning chances wobbles in cube decisions.</summary>
        public float CubeBlur { get; private set; }

        /// <summary>The full engine: no habits and no mistakes of its own.</summary>
        public static readonly Opponent Professor = new Opponent
        {
            Name = "The Professor",
            Description = "Plays the best move it can find. Every time.",
            Effort = Effort.Full
        };

        /// <summary>From weakest to strongest. Saved matches store the position in this list.</summary>
        public static readonly Opponent[] All =
        {
            new Opponent
            {
                Name = "Pip", Description = "Learned the rules last week. Moves and hopes.",
                Blur = 0.38f, WorstMistake = 1.3f, _running = 0.5f, CubeBlur = 0.15f
            },
            new Opponent
            {
                Name = "Marlow", Description = "Always in a hurry. Leaves checkers exposed.",
                Blur = 0.14f, WorstMistake = 0.8f, _running = 0.9f, _safety = -0.05f, Hope = 0.03f, CubeBlur = 0.08f
            },
            new Opponent
            {
                Name = "Odette", Description = "Patient and careful, especially with the cube.",
                Blur = 0.07f, WorstMistake = 0.4f, _safety = 0.05f, Hope = -0.05f, CubeBlur = 0.03f
            },
            new Opponent
            {
                Name = "Bastian", Description = "Hits, blocks and doubles at every chance.",
                Effort = Effort.Quick, Blur = 0.012f, WorstMistake = 0.2f, _hitting = 0.04f, _blocking = 0.02f, Hope = 0.03f, CubeBlur = 0.01f
            },
            Professor
        };

        private Opponent() { }

        /// <summary>Their name in web addresses, such as "odette". The home page makes the same ones (site/landing.mjs).</summary>
        public string Slug => Name.Replace("The ", "").ToLowerInvariant();

        /// <summary>The place in <see cref="All"/> of the opponent with this name in an address, or -1.</summary>
        public static int IndexOfSlug(string slug) => Array.FindIndex(All, opponent => opponent.Slug == slug);

        public static Opponent FromIndex(int index)
        {
            return All[Math.Max(0, Math.Min(All.Length - 1, index))];
        }

        /// <summary>How much more, or less, they like a play than they should.</summary>
        /// <param name="cells">The positions after the play, with the opponent's own checkers in the first half.</param>
        public float Misjudge(sbyte[] cells, int start, Random rng)
        {
            float extra = Blur > 0f ? Blur * Wobble(rng) : 0f;
            if (_running != 0f) extra -= _running * Pips(cells, start) / 100f;
            if (_hitting != 0f) extra += _hitting * cells[start + Cells.Side + Cells.Bar];
            if (_blocking != 0f) extra += _blocking * Math.Max(0, LongestBlock(cells, start) - 2);
            if (_safety != 0f) extra -= _safety * ExposedCheckers(cells, start);
            return extra;
        }

        /// <summary>Their feeling for a position when the cube is in question.</summary>
        public Chances Feel(in Chances chances, Random rng)
        {
            return chances.Shifted(Hope + (CubeBlur > 0f ? CubeBlur * Wobble(rng) : 0f));
        }

        /// <summary>A bell-shaped random number, mostly between -1 and 1.</summary>
        private static float Wobble(Random rng)
        {
            double sum = 0;
            for (int i = 0; i < 6; i++) sum += rng.NextDouble() - 0.5;
            return (float)(sum * 1.414);
        }

        private static int Pips(sbyte[] cells, int start)
        {
            int pips = 0;
            for (int i = 1; i <= Cells.Bar; i++) pips += i * cells[start + i];
            return pips;
        }

        private static int LongestBlock(sbyte[] cells, int start)
        {
            int longest = 0, current = 0;
            for (int i = 1; i <= 24; i++)
            {
                current = cells[start + i] >= 2 ? current + 1 : 0;
                longest = Math.Max(longest, current);
            }
            return longest;
        }

        /// <summary>Lone checkers that a single die could hit.</summary>
        private static int ExposedCheckers(sbyte[] cells, int start)
        {
            int exposed = 0;
            for (int i = 1; i <= 24; i++)
            {
                if (cells[start + i] != 1) continue;
                for (int from = Math.Max(0, i - 6); from < i; from++)
                {
                    if (cells[start + Cells.Side + 25 - from] == 0) continue;
                    exposed++;
                    break;
                }
            }
            return exposed;
        }
    }
}
