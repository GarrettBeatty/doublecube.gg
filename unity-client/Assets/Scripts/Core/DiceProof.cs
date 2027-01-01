using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

namespace DoubleCube.Core
{
    /// <summary>
    /// What the dice of an online game followed from, revealed after the game. The server fixes its secret before the
    /// game and shows only the hash, and each player's device adds a random number. The server does the same calculation
    /// (dice.ts), and stored games depend on it, so it must never change.
    /// </summary>
    [Serializable]
    public class DiceProof
    {
        /// <summary>SHA-256 of the secret's text, in hexadecimal digits. The players' devices got it before the game.</summary>
        public string hash;
        public string secret;

        /// <summary>What the players' devices added. Empty when nothing arrived in time.</summary>
        public string whiteSeed;
        public string blackSeed;

        /// <summary>False in local games and older online ones.</summary>
        public bool Exists => !string.IsNullOrEmpty(secret);

        /// <summary>Whether these are the rolls that follow from the secret and both numbers, and the secret fits its hash.</summary>
        public bool Explains(IReadOnlyList<GameEvent> events)
        {
            if (!Exists || Hash(secret) != hash) return false;

            bool isOpening = true;
            using (IEnumerator<int> dice = Dice().GetEnumerator())
            {
                foreach (GameEvent e in events)
                {
                    if (e.type != GameEventType.Roll) continue;
                    int first = Next(dice);
                    int second = Next(dice);
                    // The opening roll has one die of each player, White's first, and is repeated while they are equal.
                    while (isOpening && first == second)
                    {
                        first = Next(dice);
                        second = Next(dice);
                    }
                    if (isOpening && e.player != (first > second ? PlayerColor.White : PlayerColor.Black)) return false;
                    if (Math.Max(e.a, e.b) != Math.Max(first, second) || Math.Min(e.a, e.b) != Math.Min(first, second)) return false;
                    isOpening = false;
                }
            }
            return true;
        }

        /// <summary>All dice of the game, in the order they are thrown. They never end.</summary>
        public IEnumerable<int> Dice()
        {
            for (int block = 0; ; block++)
            {
                foreach (byte value in Sha256($"{secret}:{whiteSeed}:{blackSeed}:{block}"))
                {
                    // From 252 on, some numbers would come up more often.
                    if (value < 252) yield return value % 6 + 1;
                }
            }
        }

        /// <summary>Everything needed to check the dice with other tools.</summary>
        public string Describe(IReadOnlyList<GameEvent> events)
        {
            IEnumerable<string> rolls = events.Where(e => e.type == GameEventType.Roll).Select(e => $"{e.a}-{e.b}");
            return "DoubleCube, dice of one game\n"
                + $"Hash, known before the game: {hash}\n"
                + $"Secret: {secret}\n"
                + $"White's number: {whiteSeed}\n"
                + $"Black's number: {blackSeed}\n"
                + $"Rolls: {string.Join(" ", rolls)}\n"
                + "How to check them: https://github.com/GarrettBeatty/doublecube.gg/blob/main/docs/DESIGN.md#27-fair-dice";
        }

        public static string Hash(string text)
        {
            return string.Concat(Sha256(text).Select(value => value.ToString("x2")));
        }

        private static byte[] Sha256(string text)
        {
            // Made directly, because SHA256.Create looks the class up by its name, which a build may have left out.
            using (var sha = new SHA256Managed()) return sha.ComputeHash(Encoding.UTF8.GetBytes(text));
        }

        private static int Next(IEnumerator<int> dice)
        {
            dice.MoveNext();
            return dice.Current;
        }
    }
}
