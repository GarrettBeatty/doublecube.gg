using System.Collections.Generic;
using DoubleCube.Core;

namespace DoubleCube.Engine
{
    /// <summary>How long an engine should think. Each engine decides for itself what that means.</summary>
    public enum Effort
    {
        /// <summary>A first impression of every play.</summary>
        Glance = 0,
        Quick = 1,
        Full = 2
    }

    /// <summary>
    /// A backgammon engine. The opponents, hints and game review only know engines through this,
    /// so another one can take over by implementing it and being listed in EngineHost.
    /// </summary>
    public interface IEngine
    {
        string Name { get; }

        /// <summary>Creates something that can work on one question at a time.</summary>
        IAnalyst CreateAnalyst();
    }

    /// <summary>
    /// Answers questions about positions. Ask one, call <see cref="Step"/> until it returns false, then read the
    /// answer. An engine that works elsewhere, such as on a server, returns true from Step until its answer is in.
    /// </summary>
    public interface IAnalyst
    {
        /// <summary>Asks for a ranking of the ways to play the dice that are left.</summary>
        /// <param name="alsoJudge">
        /// Moves that finish the turn, whose play must be in the ranking however bad it is. May be null.
        /// </param>
        void StartPlays(BoardState board, MatchState match, Effort effort, IReadOnlyList<Move> alsoJudge = null);

        /// <summary>Asks how the player about to roll stands, and what that means for doubling.</summary>
        void StartPosition(BoardState board, MatchState match, Effort effort);

        /// <summary>Does a few thousandths of a second of work. Returns false once the answer is ready.</summary>
        bool Step();

        /// <summary>
        /// The answer to <see cref="StartPlays"/>, best first. Plays that are clearly worse may be left out, except
        /// at <see cref="Effort.Glance"/>. A roll that can't be played gives one play without moves.
        /// </summary>
        IReadOnlyList<RankedPlay> Plays { get; }

        /// <summary>The answer to <see cref="StartPosition"/>.</summary>
        Chances Position { get; }

        /// <summary>The doubling side of the answer to <see cref="StartPosition"/>.</summary>
        CubeAdvice Advice { get; }
    }

    /// <summary>One way to play a roll, and what it leads to.</summary>
    public class RankedPlay
    {
        public List<Move> Moves;
        public Chances Chances;

        /// <summary>
        /// How good it is at the current match score, where 1 is a certain plain win and -1 a certain plain loss.
        /// Differences between plays are what matters.
        /// </summary>
        public float Score;
    }

    public static class AnalystExtensions
    {
        /// <summary>Works without a break until the answer is ready.</summary>
        public static void Finish(this IAnalyst analyst)
        {
            while (analyst.Step()) { }
        }
    }
}
