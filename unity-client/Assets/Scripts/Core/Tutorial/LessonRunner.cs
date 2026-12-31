using System;
using System.Collections.Generic;

namespace DoubleCube.Core
{
    /// <summary>
    /// Takes a player through one lesson: sets up each step, judges what they do, and says so.
    /// What is legal comes from <see cref="BackgammonRules"/>; this only decides whether it's what was asked for.
    /// </summary>
    public sealed class LessonRunner
    {
        /// <summary>After this many wrong tries, showing the answer is kinder than another nudge.</summary>
        public const int TriesBeforeHelp = 2;

        private BoardState _start;
        private int _wrongTries;

        public Lesson Lesson { get; }
        public int StepIndex { get; private set; }
        public LessonStep Step => Lesson.Steps[StepIndex];
        public BoardState State { get; private set; }

        /// <summary>The step's task is done, and the player has yet to go on.</summary>
        public bool IsStepDone { get; private set; }

        /// <summary>The last step is behind us.</summary>
        public bool IsFinished { get; private set; }

        /// <summary>A comment on what just happened, or null.</summary>
        public string Feedback { get; private set; }
        public bool IsFeedbackPositive { get; private set; }

        public bool NeedsHelp => _wrongTries >= TriesBeforeHelp;

        /// <summary>The player has done something in this step that can be taken back.</summary>
        public bool CanRetry => IsStepDone || State.GetPositionKey() != _start.GetPositionKey();

        public bool CanGoBack => CanRetry || StepIndex > 0;

        public LessonRunner(Lesson lesson, int stepIndex = 0)
        {
            Lesson = lesson;
            Enter(stepIndex >= 0 && stepIndex < lesson.Steps.Count ? stepIndex : 0);
        }

        // ------------------------------------------------------------------
        // What the player does. Each returns false, changing nothing on the board, when it isn't what was asked for.
        // ------------------------------------------------------------------

        public bool Roll()
        {
            if (IsStepDone) return false;
            // Rolling would throw away the chance to double, so say that instead.
            if (Step.Kind == LessonStepKind.Double) return Refuse(Step.Nudge);
            if (Step.Kind != LessonStepKind.Roll) return false;
            Finish();
            return true;
        }

        public bool Play(IReadOnlyList<Move> route)
        {
            if (IsStepDone || Step.Kind != LessonStepKind.Move) return false;

            BoardState after = State.Clone();
            foreach (Move move in route)
            {
                if (!BackgammonRules.GetLegalMoves(after).Contains(move)) return Refuse(Step.Nudge);
                BackgammonRules.ApplyMove(after, move);
            }
            List<Move> rest = FindRest(after);
            if (rest == null) return Refuse(Step.Nudge);

            State = after;
            Feedback = null;
            _wrongTries = 0;
            if (rest.Count == 0) Finish();
            return true;
        }

        public bool EndTurn()
        {
            if (IsStepDone || Step.Kind != LessonStepKind.EndTurn) return false;
            Finish();
            return true;
        }

        public bool OfferDouble()
        {
            if (IsStepDone || Step.Kind != LessonStepKind.Double) return false;
            Finish();
            return true;
        }

        public bool Choose(int answer)
        {
            if (IsStepDone || Step.Kind != LessonStepKind.Choice) return false;
            if (answer != Step.RightAnswer) return Refuse(Step.Nudge);
            Finish();
            return true;
        }

        /// <summary>Lets Black do what a Watch step says. The dice come first, so they can be seen before the moves.</summary>
        public void RollForBlack()
        {
            if (Step.Kind == LessonStepKind.Watch && Step.Dice.HasValue && !IsStepDone) StartBlackTurn(State, Step);
        }

        public IReadOnlyList<Move> FinishWatching()
        {
            return Step.Kind == LessonStepKind.Watch && !IsStepDone ? Finish() : new List<Move>();
        }

        /// <summary>Explains why something that isn't a legal move doesn't work.</summary>
        public void ExplainIllegalMove(int from, int to)
        {
            Refuse(MoveExplainer.WhyNot(State, from, to));
        }

        // ------------------------------------------------------------------
        // Getting around
        // ------------------------------------------------------------------

        /// <summary>True when finishing this step leads straight into the next, because the board stays as it is.</summary>
        public bool FlowsIntoNext => Step.Kind != LessonStepKind.Read && Step.Kind != LessonStepKind.Watch
                                     && StepIndex + 1 < Lesson.Steps.Count && !Lesson.Steps[StepIndex + 1].HasPosition;

        /// <summary>Goes on to the next step, which begins as if this one was done even when it's skipped.</summary>
        public void Continue()
        {
            if (StepIndex + 1 >= Lesson.Steps.Count)
            {
                IsFinished = true;
                return;
            }

            // What was said about this step still helps when the next one follows directly.
            string praise = IsStepDone && FlowsIntoNext ? Feedback : null;
            Enter(StepIndex + 1);
            Feedback = praise;
            IsFeedbackPositive = true;
        }

        /// <summary>Starts this step over, or goes to the one before when there is nothing to start over.</summary>
        public void Back()
        {
            Enter(CanRetry || StepIndex == 0 ? StepIndex : StepIndex - 1);
        }

        /// <summary>The moves that would complete a Move step from here.</summary>
        public List<Move> Solve()
        {
            return Step.Kind == LessonStepKind.Move && !IsStepDone ? FindRest(State) : null;
        }

        private void Enter(int index)
        {
            StepIndex = index;
            IsStepDone = false;
            IsFinished = false;
            Feedback = null;
            _wrongTries = 0;
            _start = StateAtStart(Lesson, index);
            State = _start.Clone();
        }

        private List<Move> Finish()
        {
            // The player's own moves are on the board already.
            List<Move> moves = Step.Kind == LessonStepKind.Move ? new List<Move>() : Complete(State, Step);
            IsStepDone = true;
            Feedback = Step.Praise;
            IsFeedbackPositive = true;
            return moves;
        }

        private bool Refuse(string reason)
        {
            _wrongTries++;
            Feedback = reason;
            IsFeedbackPositive = false;
            return false;
        }

        // ------------------------------------------------------------------
        // Working out positions
        // ------------------------------------------------------------------

        /// <summary>The position a step begins with, played forward from the last one that was written down.</summary>
        public static BoardState StateAtStart(Lesson lesson, int index)
        {
            int set = index;
            while (!lesson.Steps[set].HasPosition) set--;
            BoardState state = LessonNotation.ReadPosition(lesson.Steps[set]);
            for (int i = set; i < index; i++)
            {
                LessonStep step = lesson.Steps[i];
                if (step.Kind == LessonStepKind.Watch && step.Dice.HasValue) StartBlackTurn(state, step);
                Complete(state, step);
            }
            return state;
        }

        /// <summary>Does what a step asks for, and returns the moves that took.</summary>
        private static List<Move> Complete(BoardState state, LessonStep step)
        {
            var moves = new List<Move>();
            switch (step.Kind)
            {
                case LessonStepKind.Roll:
                    BackgammonRules.SetDice(state, step.Dice.Value.Item1, step.Dice.Value.Item2);
                    break;

                case LessonStepKind.Move:
                case LessonStepKind.Watch:
                    if (step.BlackAccepts) BackgammonRules.RespondDouble(state, true);
                    if (step.Kind == LessonStepKind.Watch && step.Play == null) break;
                    moves = FindPlay(state, step);
                    if (moves == null) throw new InvalidOperationException($"\"{step.Play}\" isn't legal in \"{step.Text}\".");
                    foreach (Move move in moves) BackgammonRules.ApplyMove(state, move);
                    break;

                case LessonStepKind.EndTurn:
                    BackgammonRules.EndTurn(state);
                    break;

                case LessonStepKind.Double:
                    BackgammonRules.OfferDouble(state);
                    break;

                case LessonStepKind.Choice:
                    BackgammonRules.RespondDouble(state, step.RightAnswer == 0);
                    break;
            }
            return moves;
        }

        private static void StartBlackTurn(BoardState state, LessonStep step)
        {
            if (state.CurrentTurn == PlayerColor.White) BackgammonRules.EndTurn(state);
            BackgammonRules.SetDice(state, step.Dice.Value.Item1, step.Dice.Value.Item2);
        }

        /// <summary>The moves still missing after the player got to this position, or null if it's off the asked-for track.</summary>
        private List<Move> FindRest(BoardState state)
        {
            if (Step.Play == null) return AnyPlay(state);

            BoardState target = _start.Clone();
            List<Move> asked = FindPlay(target, Step);
            foreach (Move move in asked) BackgammonRules.ApplyMove(target, move);
            int made = _start.RemainingDice.Count - state.RemainingDice.Count;
            // Winning clears the dice, so then only the position can tell.
            if (state.Phase == TurnPhase.GameOver) return state.GetPositionKey() == target.GetPositionKey() ? new List<Move>() : null;
            return FindWayTo(state, target.GetPositionKey(), asked.Count - made);
        }

        /// <summary>The step's play as legal moves in an order that works, or null if there is none.</summary>
        private static List<Move> FindPlay(BoardState state, LessonStep step)
        {
            if (step.Play == null) return AnyPlay(state);
            var found = new List<Move>();
            return Order(state, LessonNotation.ReadPlay(step.Play, state.CurrentTurn), found) ? found : null;
        }

        private static List<Move> AnyPlay(BoardState state)
        {
            List<List<Move>> plays = BackgammonRules.GetAllLegalTurnSequences(state);
            return plays.Count > 0 ? plays[0] : new List<Move>();
        }

        private static bool Order(BoardState state, List<(int from, int to)> missing, List<Move> found)
        {
            if (missing.Count == 0) return true;
            foreach (Move move in BackgammonRules.GetLegalMoves(state))
            {
                int index = missing.IndexOf((move.From, move.To));
                if (index < 0) continue;

                BoardState next = state.Clone();
                BackgammonRules.ApplyMove(next, move);
                var rest = new List<(int, int)>(missing);
                rest.RemoveAt(index);
                found.Add(move);
                if (Order(next, rest, found)) return true;
                found.RemoveAt(found.Count - 1);
            }
            return false;
        }

        private static List<Move> FindWayTo(BoardState state, string position, int moves)
        {
            if (moves < 0) return null;
            if (state.GetPositionKey() == position) return new List<Move>();
            if (moves == 0) return null;
            foreach (Move move in BackgammonRules.GetLegalMoves(state))
            {
                BoardState next = state.Clone();
                BackgammonRules.ApplyMove(next, move);
                List<Move> rest = FindWayTo(next, position, moves - 1);
                if (rest == null) continue;
                rest.Insert(0, move);
                return rest;
            }
            return null;
        }
    }
}
