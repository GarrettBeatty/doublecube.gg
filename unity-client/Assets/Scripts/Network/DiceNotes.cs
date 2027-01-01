using System;
using System.Collections.Generic;
using UnityEngine;

namespace DoubleCube.Network
{
    /// <summary>
    /// The hashes of dice that this device was shown before their games began, and the random number it added to each.
    /// Only with them can the check after the game tell that the server didn't choose its secret later.
    /// </summary>
    public static class DiceNotes
    {
        private const string Key = "obg_dice_notes";
        private const int MaxNotes = 60;

        /// <summary>This device's number for the dice with that hash. It is made up and noted the first time.</summary>
        public static string SeedFor(string hash)
        {
            string seed = Find(hash);
            if (seed != null) return seed;

            List<string> notes = Load();
            // All but six of its 128 bits are random.
            seed = Guid.NewGuid().ToString("N");
            notes.Add($"{hash}:{seed}");
            if (notes.Count > MaxNotes) notes.RemoveRange(0, notes.Count - MaxNotes);
            PlayerPrefs.SetString(Key, string.Join(",", notes));
            PlayerPrefs.Save();
            return seed;
        }

        /// <summary>Returns null when this device never saw the hash, or too long ago.</summary>
        public static string Find(string hash)
        {
            foreach (string note in Load())
            {
                if (note.StartsWith(hash + ":", StringComparison.Ordinal)) return note.Substring(hash.Length + 1);
            }
            return null;
        }

        private static List<string> Load()
        {
            return new List<string>(PlayerPrefs.GetString(Key, "").Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries));
        }
    }
}
