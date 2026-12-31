using System;
using System.Collections.Generic;
using DoubleCube.Core;

namespace DoubleCube.Sessions
{
    /// <summary>One lesson of the tutorial, played on the board like any match.</summary>
    public sealed class TutorialSession : MatchSession
    {
        private const float BeforeBlackActs = 1f;
        private const float BlackThinks = 1.5f;

        private readonly LessonRunner _runner;

        // Counts down to the next thing Black does in a Watch step
        private float _pause;
        private bool _hasBlackRolled;

        public LessonRunner Runner => _runner;
        public override GameMode Mode => GameMode.Tutorial;
        public override BoardState State => _runner.State;

        /// <summary>Black is still doing something.</summary>
        public bool IsWatching => _runner.Step.Kind == LessonStepKind.Watch && !_runner.IsStepDone;

        /// <summary>The player bore off their last checker.</summary>
        public event Action Won;

        /// <summary>The player went on from the last step.</summary>
        public event Action Finished;

        public TutorialSession(Lesson lesson, int step)
        {
            _runner = new LessonRunner(lesson, step);
            Match = new MatchState(1);
        }

        /// <summary>Call once, after subscribing to the session's events.</summary>
        public void Begin()
        {
            ShowStep(SessionEventType.GameRestored);
        }

        public override string NameOf(PlayerColor color)
        {
            return color == PlayerColor.White ? "You" : "Black";
        }

        public override bool IsLocalPlayer(PlayerColor color)
        {
            return color == PlayerColor.White;
        }

        /// <summary>The board only responds while the step asks for something on it.</summary>
        public override bool CanAct => base.CanAct && !_runner.IsStepDone && IsBoardStep(_runner.Step.Kind);

        private static bool IsBoardStep(LessonStepKind kind)
        {
            return kind == LessonStepKind.Roll || kind == LessonStepKind.Move || kind == LessonStepKind.EndTurn || kind == LessonStepKind.Double;
        }

        public override void Roll()
        {
            Report(_runner.Roll(), SessionEventType.Rolled);
        }

        public override void Play(IReadOnlyList<Move> route)
        {
            if (!_runner.Play(route))
            {
                Raise(SessionEventType.Refused, PlayerColor.White);
                return;
            }

            MoveCount += route.Count;
            bool won = State.Phase == TurnPhase.GameOver;
            FlowOn();
            Raise(new SessionEvent { Type = SessionEventType.Moved, Player = PlayerColor.White, Moves = route });
            if (won) Won?.Invoke();
        }

        public override void EndTurn()
        {
            Report(_runner.EndTurn(), SessionEventType.TurnEnded);
        }

        public override void OfferDouble()
        {
            Report(_runner.OfferDouble(), SessionEventType.DoubleOffered);
        }

        /// <summary>Answers a Choice step.</summary>
        public void Choose(int answer)
        {
            Report(_runner.Choose(answer), SessionEventType.Updated);
        }

        public void ExplainIllegalMove(int from, int to)
        {
            _runner.ExplainIllegalMove(from, to);
            Raise(SessionEventType.Refused, PlayerColor.White);
        }

        /// <summary>Goes on to the next step, or past the last one.</summary>
        public void GoOn()
        {
            _runner.Continue();
            if (_runner.IsFinished) Finished?.Invoke();
            else ShowStep(SessionEventType.Jumped);
        }

        public void Back()
        {
            _runner.Back();
            ShowStep(SessionEventType.Jumped);
        }

        public override void Tick(float deltaTime)
        {
            if (!IsWatching) return;
            _pause -= deltaTime;
            if (_pause > 0f) return;

            if (_runner.Step.Dice.HasValue && !_hasBlackRolled)
            {
                _hasBlackRolled = true;
                _pause = BlackThinks;
                _runner.RollForBlack();
                Raise(SessionEventType.Rolled, PlayerColor.Black);
                return;
            }

            bool accepts = _runner.Step.BlackAccepts;
            IReadOnlyList<Move> moves = _runner.FinishWatching();
            if (accepts) Raise(SessionEventType.DoubleTaken, PlayerColor.Black);
            else if (moves.Count > 0) Raise(new SessionEvent { Type = SessionEventType.Moved, Player = PlayerColor.Black, Moves = moves });
            else Raise(SessionEventType.Updated, PlayerColor.Black);
        }

        private void Report(bool isRight, SessionEventType what)
        {
            if (isRight) FlowOn();
            Raise(isRight ? what : SessionEventType.Refused, PlayerColor.White);
        }

        /// <summary>When the board stays as it is, the next instruction comes without having to ask for it.</summary>
        private void FlowOn()
        {
            if (!_runner.IsStepDone || !_runner.FlowsIntoNext) return;
            _runner.Continue();
            PrepareToWatch();
        }

        private void ShowStep(SessionEventType how)
        {
            PrepareToWatch();
            Raise(how, State.CurrentTurn);
            // Dice that come with the position still get thrown, so it's clear they are new.
            if (_runner.Step.Kind == LessonStepKind.Move && _runner.Step.HasPosition) Raise(SessionEventType.Rolled, State.CurrentTurn);
        }

        private void PrepareToWatch()
        {
            _pause = BeforeBlackActs;
            _hasBlackRolled = false;
        }
    }
}
