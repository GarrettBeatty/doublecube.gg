using System;
using System.Collections.Generic;
using DoubleCube.Core;

namespace DoubleCube.Sessions
{
    /// <summary>The numbers are written to saved matches, so only ever add to the end.</summary>
    public enum GameMode
    {
        VsAI = 0,
        LocalPassAndPlay = 1,
        OnlineMultiplayer = 2,
        Replay = 3,
        Tutorial = 4,
        Watching = 5,
        Puzzle = 6
    }

    public enum SessionEventType
    {
        /// <summary>A new game begins, usually with an opening roll already made.</summary>
        GameStarted,

        /// <summary>A game in progress is back on screen, after a break or a reconnect.</summary>
        GameRestored,

        Rolled,
        Moved,
        Undone,
        TurnEnded,
        DoubleOffered,
        DoubleTaken,
        GameOver,

        /// <summary>The player offers to lose the game. The other one has to answer before play goes on.</summary>
        ResignOffered,

        /// <summary>The offer to resign is off the table, and the game goes on.</summary>
        ResignRefused,

        /// <summary>The position was replaced by another one from the same game.</summary>
        Jumped,

        /// <summary>Something small changed, or there is only a message to show.</summary>
        Updated,

        /// <summary>The last action was refused, so the board has to go back to how it was.</summary>
        Refused,

        ConnectionLost,

        /// <summary>The player said something, which is the message.</summary>
        ChatReceived,

        /// <summary>Somebody started or stopped watching.</summary>
        WatchersChanged,

        /// <summary>The match can't go on. The message says why.</summary>
        MatchAborted
    }

    /// <summary>Something that just happened in a session. The session's state already includes it.</summary>
    public sealed class SessionEvent
    {
        public SessionEventType Type;

        /// <summary>Whoever did it.</summary>
        public PlayerColor Player;

        /// <summary>Moved: the moves made, in order.</summary>
        public IReadOnlyList<Move> Moves;

        /// <summary>Undone: true when the whole turn was taken back rather than one move.</summary>
        public bool WholeTurn;

        /// <summary>GameOver: true when this result was already announced once.</summary>
        public bool Repeated;

        /// <summary>MatchAborted: true when that gives the match to <see cref="Player"/>.</summary>
        public bool IsMatchWon;

        /// <summary>Optional text to show the player.</summary>
        public string Message;
    }

    /// <summary>
    /// A match being played or watched. It accepts player actions and reports what happens as events;
    /// whoever draws the match doesn't need to know where the other player is.
    /// Actions that don't apply to a kind of session do nothing.
    /// </summary>
    public abstract class MatchSession
    {
        public event Action<SessionEvent> Happened;

        public abstract GameMode Mode { get; }
        public abstract BoardState State { get; }
        public MatchState Match { get; protected set; }

        /// <summary>The time both players have left, or null when nobody has to hurry.</summary>
        public virtual MatchClock Clock => null;

        /// <summary>Why the whole match was lost without being played out, as a sentence, or null when it wasn't.</summary>
        public string MatchLoss { get; protected set; }

        /// <summary>Checker moves made since the match began.</summary>
        public int MoveCount { get; protected set; }

        /// <summary>The recording of the game that just ended, or null when there is none.</summary>
        public GameRecord LastRecord { get; protected set; }

        public abstract string NameOf(PlayerColor color);

        /// <summary>The name on the player's card, which has room for the computer's level.</summary>
        public virtual string FullNameOf(PlayerColor color) => NameOf(color);

        /// <summary>True when this color is played by someone on this device.</summary>
        public abstract bool IsLocalPlayer(PlayerColor color);

        /// <summary>True when someone on this device may roll, move or double right now.</summary>
        public virtual bool CanAct => !ResignOffer.HasValue && (State.Phase == TurnPhase.WaitingForRoll || State.Phase == TurnPhase.Moving)
                                      && IsLocalPlayer(State.CurrentTurn);

        public bool MustAnswerDouble => State.Phase == TurnPhase.DoubleOffered && IsLocalPlayer(State.CurrentTurn.Opponent());

        /// <summary>The offer to resign that waits for an answer, or null.</summary>
        public ResignOffer? ResignOffer { get; protected set; }

        public bool MustAnswerResign => ResignOffer.HasValue && IsLocalPlayer(ResignOffer.Value.By.Opponent());

        public virtual bool CanUndo => false;

        /// <summary>The player whose side of the board belongs at the bottom of the screen.</summary>
        public virtual PlayerColor NearSide => PlayerColor.White;

        /// <summary>Who gives up when the resign button is used.</summary>
        public virtual PlayerColor Resigner => PlayerColor.White;

        /// <summary>A message to keep on screen for as long as it applies, or null.</summary>
        public virtual string Notice => null;

        /// <summary>Set while our own connection is being restored.</summary>
        public virtual string ReconnectingMessage => null;

        public virtual void Roll() { }
        public virtual void Play(IReadOnlyList<Move> route) { }
        public virtual void Undo() { }
        public virtual void EndTurn() { }
        public virtual void OfferDouble() { }
        public virtual void RespondDouble(bool accept) { }
        /// <summary>Offers to lose the game. It ends at once when the opponent couldn't win more.</summary>
        public virtual void Resign(WinType type) { }

        /// <summary>Accepts the offer to resign, or refuses it. Whoever made it can only refuse, which takes it back.</summary>
        public virtual void RespondResign(bool accept) { }

        /// <summary>Moves on from a finished game: to the next game, or to a rematch once the match is decided.</summary>
        public virtual void Continue() { }

        public virtual void Tick(float deltaTime) { }

        /// <summary>Stops everything the session is doing. It can't be used afterwards.</summary>
        public virtual void Close() { }

        protected void Raise(SessionEvent e)
        {
            Happened?.Invoke(e);
        }

        protected void Raise(SessionEventType type, PlayerColor player, string message = null)
        {
            Raise(new SessionEvent { Type = type, Player = player, Message = message });
        }
    }
}
