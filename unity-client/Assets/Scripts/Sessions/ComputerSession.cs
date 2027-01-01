using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Services;

namespace DoubleCube.Sessions
{
    /// <summary>One person, playing White, against the computer.</summary>
    public sealed class ComputerSession : LocalSession
    {
        private const PlayerColor Computer = PlayerColor.Black;

        private readonly ComputerPlayer _computer;
        private readonly int _opponentIndex;

        /// <summary>The index of the computer's level (<see cref="ComputerLevel"/>).</summary>
        public int Level => _opponentIndex;

        public override GameMode Mode => GameMode.VsAI;
        public override PlayerColor NearSide => PlayerColor.White;
        public override PlayerColor Resigner => PlayerColor.White;
        protected override int SavedOpponent => _opponentIndex;
        protected override string OpponentDetail => ComputerLevel.Describe(_opponentIndex);

        /// <param name="opponentIndex">A place in <see cref="Opponent.All"/>.</param>
        public ComputerSession(MonoBehaviour host, MatchState match, int opponentIndex, LocalGame game = null)
            : base(host, match, game)
        {
            _opponentIndex = opponentIndex;
            _computer = new ComputerPlayer(EngineHost.ForOpponents, Opponent.FromIndex(opponentIndex));
        }

        public override string NameOf(PlayerColor color)
        {
            return color == Computer ? ComputerLevel.Computer : "You";
        }

        public override string FullNameOf(PlayerColor color)
        {
            return color == Computer ? ComputerLevel.FullName(_opponentIndex) : "You";
        }

        public override bool IsLocalPlayer(PlayerColor color)
        {
            return color != Computer;
        }

        protected override void ContinuePlay()
        {
            bool computersTurn = State.CurrentTurn == Computer;
            if (State.Phase == TurnPhase.DoubleOffered)
            {
                if (!computersTurn) Run(ConsiderDouble());
            }
            else if (computersTurn)
            {
                Run(TakeTurn());
            }
        }

        private IEnumerator TakeTurn()
        {
            yield return new WaitForSeconds(0.55f);

            if (State.Phase == TurnPhase.WaitingForRoll)
            {
                if (BackgammonRules.CanOfferDouble(State, Computer))
                {
                    _computer.StartCube(State, Match);
                    while (EngineHost.WorkForAFrame(_computer.Step)) yield return null;
                    if (_computer.OffersDouble)
                    {
                        OfferDouble();
                        yield break;
                    }
                }

                Game.Roll();
                Save();
                Raise(SessionEventType.Rolled, Computer);
            }

            // Think while the dice are still rolling.
            float diceSettled = Time.time + 0.68f;
            _computer.StartMoves(State, Match);
            while (EngineHost.WorkForAFrame(_computer.Step) || Time.time < diceSettled) yield return null;

            List<Move> plan = _computer.Moves;
            if (plan.Count == 0)
            {
                // Nothing to say when an offer to resign came in after the last move.
                if (State.RemainingDice.Count > 0) Raise(SessionEventType.Updated, Computer, $"Computer rolled {State.Dice[0]}-{State.Dice[1]}: No legal moves.");
                yield return new WaitForSeconds(0.95f);
                EndTurn();
                yield break;
            }

            foreach (Move move in plan)
            {
                Play(new[] { move });
                if (State.Phase == TurnPhase.GameOver) yield break;
                yield return new WaitForSeconds(0.45f);
            }

            yield return new WaitForSeconds(0.3f);
            EndTurn();
        }

        protected override void ConsiderResign()
        {
            Run(JudgeResign());
        }

        private IEnumerator JudgeResign()
        {
            Raise(SessionEventType.Updated, Computer, "Computer is considering your offer...");
            float answerTime = Time.time + 0.75f;
            _computer.StartResign(State, Match, ResignOffer.Value.Type, Computer);
            while (EngineHost.WorkForAFrame(_computer.Step) || Time.time < answerTime) yield return null;

            bool accept = _computer.AcceptsResign;
            AnswerResign(accept, accept ? null : "Computer refuses, and plays on to win more.");
        }

        private IEnumerator ConsiderDouble()
        {
            Raise(SessionEventType.Updated, Computer, "Computer is considering your double...");
            float answerTime = Time.time + 0.75f;
            _computer.StartCube(State, Match);
            while (EngineHost.WorkForAFrame(_computer.Step) || Time.time < answerTime) yield return null;

            bool accept = _computer.TakesDouble;
            AnswerDouble(accept, accept
                ? $"Computer accepted! Cube is now {State.DoublingCube * 2}x."
                : "Computer dropped the double!");
        }
    }
}
