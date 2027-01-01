using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Network;

namespace DoubleCube.Sessions
{
    /// <summary>A match against someone on another device. Actions are only requests to the server.</summary>
    public sealed class OnlineSession : ServerSession
    {
        private string _opponentName = "Opponent";

        // Short interruptions aren't worth mentioning.
        private const float AwayNoticeDelay = 6f;
        private float _opponentAwayTime;

        public override GameMode Mode => GameMode.OnlineMultiplayer;
        public override bool CanAct => Net.IsConnected && base.CanAct;
        public override bool CanUndo => State.RemainingDice.Count < (State.Dice[0] == State.Dice[1] ? 4 : 2);
        public override PlayerColor NearSide => Net.LocalColor;
        public override PlayerColor Resigner => Net.LocalColor;
        public override int OtherWatchers => Net.WatcherCount;

        public string OpponentName => _opponentName;

        public override string Notice => base.Notice ?? StartNotice ?? (!IsOpponentAway ? null
            : Clock == null ? $"{_opponentName} isn't here right now. The match is saved, so you can come back later."
            : Net.BothArrived ? $"{_opponentName} isn't here right now. The clock keeps running."
            : $"{_opponentName} isn't here yet. The clock starts when they are.");

        /// <summary>Strangers have to show that they are there before the match counts.</summary>
        private string StartNotice
        {
            get
            {
                float? left = State.Phase == TurnPhase.GameOver ? null : Clock?.StartsWithin(Time.realtimeSinceStartup);
                if (!left.HasValue) return null;
                string time = MatchClock.Format(MatchClock.WholeSeconds(left.Value));
                return base.CanAct ? $"Your first turn: play within {time}." : $"Waiting for {_opponentName}'s first turn...  {time}";
            }
        }

        public override string ReconnectingMessage => !Net.IsReconnecting ? null
            : Clock == null ? "Reconnecting...\nYour match is saved, so you can also come back later."
            : Net.BothArrived ? "Reconnecting...\nThe clock keeps running."
            : "Reconnecting...";

        private bool IsOpponentAway => _opponentAwayTime >= AwayNoticeDelay && !Match.IsOver;

        public OnlineSession(BackgammonNetClient net) : base(net)
        {
        }

        public override void Close()
        {
            base.Close();
            // The match stays open for later, unless there's nothing left to play.
            if (Match != null && Match.IsOver) Net.Leave();
            else Net.Disconnect();
        }

        /// <summary>Whether a player who goes away now could run out of time.</summary>
        public bool IsTimed => Clock != null && Net.BothArrived && !Match.IsOver;

        /// <summary>Whether leaving now gives the match to the opponent.</summary>
        public bool IsLostByLeaving => Net.BothArrived && !Match.IsOver;

        /// <summary>Ends the match for both players. The session still has to be closed.</summary>
        public void GiveUp() => Net.Leave();

        public override string NameOf(PlayerColor color)
        {
            return IsLocalPlayer(color) ? "You" : _opponentName;
        }

        public override bool IsLocalPlayer(PlayerColor color)
        {
            return color == Net.LocalColor;
        }

        // ------------------------------------------------------------------
        // Actions
        // ------------------------------------------------------------------

        public override void Roll() => Net.SendRollDice();
        public override void Undo() => Net.SendUndoTurn();
        public override void EndTurn() => Net.SendEndTurn();
        public override void OfferDouble() => Net.SendOfferDouble();
        public override void RespondDouble(bool accept) => Net.SendRespondDouble(accept);
        public override void Resign(WinType type) => Net.SendResign(type);
        public override void RespondResign(bool accept) => Net.SendRespondResign(accept);

        public void Say(string text) => Net.SendChat(text);

        public override void Play(IReadOnlyList<Move> route)
        {
            for (int i = 0; i < route.Count; i++)
            {
                Net.SendMove(route[i].From, route[i].To);
            }
        }

        public override void Continue()
        {
            if (Match.IsOver) Net.SendRematch();
            else Net.SendNextGame();
            Raise(SessionEventType.Updated, Net.LocalColor, $"Waiting for {_opponentName}...");
        }

        public override void Tick(float deltaTime)
        {
            if (!Net.IsConnected || Net.OpponentIsHere)
            {
                bool wasAway = Net.OpponentIsHere && IsOpponentAway;
                _opponentAwayTime = 0f;
                if (wasAway) Raise(SessionEventType.Updated, Net.LocalColor.Opponent(), $"{_opponentName} is here.");
                return;
            }
            _opponentAwayTime += deltaTime;
        }

        // ------------------------------------------------------------------
        // Messages from the server
        // ------------------------------------------------------------------

        public void StartGame(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            Meet(opponentName);
            string message;
            if (match.gameNumber == 1)
            {
                string color = Net.LocalColor == PlayerColor.White ? "White (light checkers)" : "Black (dark checkers)";
                message = Clock == null
                    ? $"{match.length}-point match vs {_opponentName} started! You are {color}."
                    : $"You are {color}. Each turn has {MatchClock.FreeSecondsPerTurn} free seconds, then your own time runs.";
            }
            else
            {
                string crawford = match.isCrawfordGame ? " Crawford game, no doubling." : "";
                message = $"Game {match.gameNumber} vs {_opponentName}.{crawford}";
            }
            ShowNewGame(serialized, match, message);
        }

        public void RestoreGame(string opponentName, SerializedBoardState serialized, SerializedMatchState match)
        {
            Meet(opponentName);
            ShowCurrentGame(serialized, match, "You're back in the match.");
        }

        private void Meet(string opponentName)
        {
            _opponentName = string.IsNullOrEmpty(opponentName) ? "Opponent" : opponentName;
            _opponentAwayTime = 0f;
        }

        protected override string DescribeDoubleOffer(PlayerColor by, int newValue)
        {
            return IsLocalPlayer(by) ? $"Offered double to {newValue}x. Waiting for {_opponentName}..." : null;
        }

        protected override string DescribeClosing(bool playerLeft, PlayerColor? winner)
        {
            return winner.HasValue ? $"{_opponentName} left the match, so you win it."
                 : playerLeft ? $"{_opponentName} left the match."
                 : "Nobody played for three days, so this match has ended.";
        }
    }
}
