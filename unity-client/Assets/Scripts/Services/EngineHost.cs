using System;
using System.Collections.Generic;
using System.Diagnostics;
using UnityEngine;
using DoubleCube.Engine;

namespace DoubleCube.Services
{
    /// <summary>The engines the game can use, and a way to let them think without holding up the screen.</summary>
    public static class EngineHost
    {
        // Leaves most of a 60-per-second frame to everything else. Web pages can't use a second thread.
        private const double FrameBudgetMs = 6.0;

        /// <summary>
        /// Every engine by its ID, created when first needed. To add one, implement IEngine and list it here.
        /// </summary>
        private static readonly Dictionary<string, Lazy<IEngine>> Engines = new Dictionary<string, Lazy<IEngine>>
        {
            [DefaultId] = new Lazy<IEngine>(() => new NeuralEngine(Brain.FromBytes(Resources.Load<TextAsset>("Engine/brain").bytes)))
        };

        private const string DefaultId = "doublecube";

        /// <summary>The engine behind the opponents.</summary>
        public static IEngine ForOpponents => Engines[DefaultId].Value;

        /// <summary>The engine behind hints and game review. It can differ from the opponents' engine.</summary>
        public static IEngine ForAdvice => Engines[DefaultId].Value;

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
