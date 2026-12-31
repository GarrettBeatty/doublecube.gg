using System.Collections.Generic;

namespace DoubleCube.Core
{
    public enum LessonStepKind
    {
        /// <summary>Something to read, with nothing to do but continue.</summary>
        Read,

        /// <summary>The player rolls, and gets the dice the step sets.</summary>
        Roll,

        /// <summary>The player moves checkers.</summary>
        Move,

        EndTurn,

        /// <summary>The player offers a double.</summary>
        Double,

        /// <summary>The player picks one of two answers.</summary>
        Choice,

        /// <summary>Black does something while the player watches.</summary>
        Watch
    }

    /// <summary>
    /// One instruction in a lesson. Places are written with the numbers printed on the board, 24 to 1 the way
    /// White travels, plus "bar" and "off". So "24x2 bar" is three checkers, and "8/4 6/4" is two moves.
    /// </summary>
    public sealed class LessonStep
    {
        public LessonStepKind Kind;

        /// <summary>What to do or know, in one plain sentence or two short ones.</summary>
        public string Text;

        /// <summary>Said once the step is done.</summary>
        public string Praise;

        /// <summary>Said after a legal move or an answer that isn't the one asked for.</summary>
        public string Nudge;

        /// <summary>Both sides' checkers. Leave these out to carry on from the step before.</summary>
        public string White;
        public string Black;

        /// <summary>Whether the doubling cube is on the board. Only read together with a position.</summary>
        public bool Cube;

        /// <summary>The position starts with Black offering a double. Only read together with a position.</summary>
        public bool BlackDoubles;

        /// <summary>Roll and Watch: what comes up. Move: already rolled, together with a position.</summary>
        public (int, int)? Dice;

        /// <summary>
        /// Move: the play that is asked for, in any order. Leave it out to accept every legal play.
        /// Watch: what Black plays, or nothing when Black can't move.
        /// </summary>
        public string Play;

        /// <summary>Watch: Black accepts the player's double.</summary>
        public bool BlackAccepts;

        /// <summary>Choice: the two answers, and which one is right. When Black has offered a double, the first accepts it.</summary>
        public string[] Answers;
        public int RightAnswer;

        /// <summary>Points to draw attention to.</summary>
        public int[] Marks;

        /// <summary>A route to draw, as the points it passes.</summary>
        public int[] Arrow;

        public bool HasPosition => White != null;
    }

    public sealed class Lesson
    {
        /// <summary>Progress is saved under this name, so it must never change.</summary>
        public readonly string Id;
        public readonly string Title;
        public readonly string Summary;
        public readonly IReadOnlyList<LessonStep> Steps;

        public Lesson(string id, string title, string summary, params LessonStep[] steps)
        {
            Id = id;
            Title = title;
            Summary = summary;
            Steps = steps;
        }
    }
}
