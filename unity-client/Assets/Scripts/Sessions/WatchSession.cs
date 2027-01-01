using DoubleCube.Core;
using DoubleCube.Network;

namespace DoubleCube.Sessions
{
    /// <summary>A match between two others, seen from White's side. Nobody here can do anything in it.</summary>
    public sealed class WatchSession : ServerSession
    {
        private string _whiteName = "White";
        private string _blackName = "Black";
        private bool _hasWelcomed;

        public override GameMode Mode => GameMode.Watching;
        public override int OtherWatchers => Net.WatcherCount > 0 ? Net.WatcherCount - 1 : 0;
        public override string ReconnectingMessage => Net.IsReconnecting ? "Reconnecting..." : null;

        public WatchSession(BackgammonNetClient net) : base(net)
        {
        }

        public override void Close()
        {
            base.Close();
            Net.Disconnect();
        }

        public override string NameOf(PlayerColor color) => color == PlayerColor.White ? _whiteName : _blackName;
        public override bool IsLocalPlayer(PlayerColor color) => false;

        /// <summary>Puts the result away. The next game shows up by itself once both players are ready.</summary>
        public override void Continue()
        {
            Raise(SessionEventType.Updated, NearSide, Match.IsOver ? "Waiting to see if they play again..." : "Waiting for the next game...");
        }

        public void ShowGame(string whiteName, string blackName, bool isNew, SerializedBoardState serialized, SerializedMatchState match)
        {
            _whiteName = whiteName;
            _blackName = blackName;
            if (isNew)
            {
                string crawford = match.isCrawfordGame ? " Crawford game, no doubling." : "";
                ShowNewGame(serialized, match, match.gameNumber == 1 ? "They're playing again!" : $"Game {match.gameNumber}.{crawford}");
                return;
            }
            ShowCurrentGame(serialized, match, _hasWelcomed ? "You're back." : $"You're watching {whiteName} play {blackName}.");
            _hasWelcomed = true;
        }

        protected override string DescribeDoubleOffer(PlayerColor by, int newValue)
        {
            return $"{NameOf(by)} offers to double to {newValue}×.";
        }

        protected override string DescribeClosing(bool playerLeft, PlayerColor? winner)
        {
            return winner.HasValue ? $"{NameOf(winner.Value.Opponent())} left, so {NameOf(winner.Value)} wins the match."
                 : Match.IsOver ? "The players have left."
                 : playerLeft ? "One of the players left, so the match is over."
                 : "Nobody played for three days, so this match has ended.";
        }
    }
}
