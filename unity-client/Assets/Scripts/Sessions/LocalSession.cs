using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Services;

namespace DoubleCube.Sessions
{
    /// <summary>Two people sharing one device. Also the base for playing the computer.</summary>
    public class LocalSession : MatchSession
    {
        private const float AutoPassDelay = 1.35f;

        private readonly MonoBehaviour _host;
        private Coroutine _routine;

        protected LocalGame Game { get; private set; }

        public override GameMode Mode => GameMode.LocalPassAndPlay;
        public override BoardState State => Game.State;
        public override bool CanUndo => Game.CanUndo;
        public override PlayerColor NearSide => State.CurrentTurn;
        public override PlayerColor Resigner => State.CurrentTurn;

        /// <summary>Which computer opponent this is, as stored in a saved match.</summary>
        protected virtual int SavedOpponent => 0;

        /// <param name="host">Runs the session's timed steps.</param>
        /// <param name="game">The game in progress, or null to start one.</param>
        public LocalSession(MonoBehaviour host, MatchState match, LocalGame game = null)
        {
            _host = host;
            Match = match;
            Game = game;
        }

        public static LocalSession FromSave(MonoBehaviour host, SavedMatch saved)
        {
            return (GameMode)saved.mode == GameMode.VsAI
                ? new ComputerSession(host, saved.ToMatchState(), saved.opponent, saved.ToGame())
                : new LocalSession(host, saved.ToMatchState(), saved.ToGame());
        }

        /// <summary>Call once, after subscribing to the session's events.</summary>
        public void Begin()
        {
            if (Game == null)
            {
                StartGame();
            }
            else if (State.Phase == TurnPhase.GameOver)
            {
                // Saved between games: the next one starts fresh.
                Match.StartNextGame();
                StartGame();
            }
            else
            {
                Raise(SessionEventType.GameRestored, State.CurrentTurn);
                if (State.Phase == TurnPhase.DoubleOffered) Raise(SessionEventType.DoubleOffered, State.CurrentTurn);
                ContinuePlay();
            }
        }

        /// <summary>The computer's level, for the recording.</summary>
        protected virtual string OpponentDetail => null;

        public override string NameOf(PlayerColor color)
        {
            return color == PlayerColor.White ? "White" : "Black";
        }

        public override bool IsLocalPlayer(PlayerColor color)
        {
            return true;
        }

        private void StartGame()
        {
            StopRoutine();
            Game = new LocalGame(Match.IsCubeInPlay);
            Game.RollOpening();
            Save();

            string starter = NameOf(State.CurrentTurn);
            string crawford = Match.IsCrawfordGame ? "Crawford game, no doubling. " : "";
            Raise(SessionEventType.GameStarted, State.CurrentTurn,
                $"{crawford}Opening roll {State.Dice[0]}-{State.Dice[1]}: {starter} {(starter == "You" ? "move" : "moves")} first!");
            ContinuePlay();
        }

        public override void Roll()
        {
            Game.Roll();
            Save();
            bool stuck = BackgammonRules.GetLegalMoves(State).Count == 0;
            Raise(SessionEventType.Rolled, State.CurrentTurn,
                stuck ? $"Rolled {State.Dice[0]}-{State.Dice[1]}: No legal moves. Passing turn." : null);
            if (stuck) Run(PassAfterDelay());
        }

        private IEnumerator PassAfterDelay()
        {
            yield return new WaitForSeconds(AutoPassDelay);
            EndTurn();
        }

        public override void Play(IReadOnlyList<Move> route)
        {
            PlayerColor mover = State.CurrentTurn;
            for (int i = 0; i < route.Count; i++)
            {
                Game.Play(route[i]);
                MoveCount++;
            }
            if (State.Phase == TurnPhase.GameOver) RecordResult();
            Save();
            Raise(new SessionEvent { Type = SessionEventType.Moved, Player = mover, Moves = route });
            if (State.Phase == TurnPhase.GameOver) AnnounceResult();
        }

        public override void Undo()
        {
            Game.Undo();
            Save();
            Raise(SessionEventType.Undone, State.CurrentTurn);
        }

        public override void EndTurn()
        {
            PlayerColor mover = State.CurrentTurn;
            StopRoutine();
            Game.EndTurn();
            Save();
            Raise(SessionEventType.TurnEnded, mover);
            ContinuePlay();
        }

        public override void OfferDouble()
        {
            Game.OfferDouble();
            Save();
            Raise(SessionEventType.DoubleOffered, State.CurrentTurn);
            ContinuePlay();
        }

        public override void RespondDouble(bool accept)
        {
            AnswerDouble(accept, accept ? $"Double accepted! Stakes are now {State.DoublingCube * 2}x." : null);
        }

        protected void AnswerDouble(bool accept, string message)
        {
            PlayerColor responder = State.CurrentTurn.Opponent();
            Game.RespondDouble(accept);
            if (!accept)
            {
                RecordResult();
                Save();
                AnnounceResult(message);
                return;
            }
            Save();
            Raise(SessionEventType.DoubleTaken, responder, message);
            ContinuePlay();
        }

        public override void Resign(WinType type)
        {
            PlayerColor player = Resigner;
            if (Resignation.EndsAtOnce(State, player, type, Match.PointsNeeded(player.Opponent())))
            {
                GiveUp(player, type);
                return;
            }
            // Whatever was about to happen waits for the answer. An offer isn't saved: after a break, play goes on.
            StopRoutine();
            ResignOffer = new ResignOffer(player, type);
            Raise(SessionEventType.ResignOffered, player);
            ConsiderResign();
        }

        public override void RespondResign(bool accept)
        {
            AnswerResign(accept, null);
        }

        protected void AnswerResign(bool accept, string message)
        {
            if (!ResignOffer.HasValue) return;
            ResignOffer offer = ResignOffer.Value;
            ResignOffer = null;
            if (accept)
            {
                GiveUp(offer.By, offer.Type, message);
                return;
            }
            Raise(SessionEventType.ResignRefused, offer.By.Opponent(), message);
            ContinuePlay();
        }

        private void GiveUp(PlayerColor player, WinType type, string message = null)
        {
            Game.Resign(player, type);
            RecordResult();
            Save();
            AnnounceResult(message);
        }

        /// <summary>Called when somebody offers to resign, so that an opponent who isn't a person can answer.</summary>
        protected virtual void ConsiderResign()
        {
        }

        public override void Continue()
        {
            if (Match.IsOver)
            {
                Match = new MatchState(Match.Length);
                MoveCount = 0;
            }
            else
            {
                Match.StartNextGame();
            }
            LastRecord = null;
            StartGame();
        }

        public override void Close()
        {
            StopRoutine();
        }

        /// <summary>Called whenever the game waits for a player, so that one who isn't a person can act.</summary>
        protected virtual void ContinuePlay()
        {
        }

        private void RecordResult()
        {
            // The record describes the match as it was when this game began.
            LastRecord = GameRecord.Create(Game, Match, NameOf(PlayerColor.White), NameOf(PlayerColor.Black),
                DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            LastRecord.opponentDetail = OpponentDetail;
            Match.RecordResult(State.Winner.Value);
            LocalGameStore.AddGame(LastRecord);
        }

        private void AnnounceResult(string message = null)
        {
            StopRoutine();
            Raise(SessionEventType.GameOver, State.Winner.Value.Winner, message);
        }

        protected void Save()
        {
            if (Match.IsOver) LocalGameStore.ClearMatch();
            else LocalGameStore.SaveMatch(SavedMatch.ToJson((int)Mode, SavedOpponent, Match, Game));
        }

        protected void Run(IEnumerator routine)
        {
            StopRoutine();
            _routine = _host.StartCoroutine(routine);
        }

        private void StopRoutine()
        {
            if (_routine != null && _host != null) _host.StopCoroutine(_routine);
            _routine = null;
        }
    }
}
