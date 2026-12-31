using System;
using System.Diagnostics;
using UnityEngine;
using DoubleCube.Engine;

namespace DoubleCube.Services
{
    /// <summary>Loads the engine's trained brain, and lets it think without holding up the screen.</summary>
    public static class EngineHost
    {
        // Leaves most of a 60-per-second frame to everything else. Web pages can't use a second thread.
        private const double FrameBudgetMs = 6.0;

        private static Brain _brain;

        public static Brain Brain => _brain ?? (_brain = Brain.FromBytes(Resources.Load<TextAsset>("Engine/brain").bytes));

        /// <summary>Repeats a small piece of work for a moment. Call it once a frame until it returns false.</summary>
        /// <param name="step">Does one piece, and returns false when there's nothing left to do.</param>
        public static bool WorkForAFrame(Func<bool> step)
        {
            var clock = Stopwatch.StartNew();
            while (step())
            {
                if (clock.Elapsed.TotalMilliseconds >= FrameBudgetMs) return true;
            }
            return false;
        }
    }
}
