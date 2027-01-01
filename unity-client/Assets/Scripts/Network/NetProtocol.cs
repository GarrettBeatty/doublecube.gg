using System;
using DoubleCube.Core;

namespace DoubleCube.Network
{
    public static class NetProtocol
    {
        /// <summary>Has to match the server's. A server that has moved on asks the player to update.</summary>
        public const int Version = 5;

        public static PlayerColor ParsePlayerColor(string value, PlayerColor fallback = PlayerColor.White)
        {
            if (string.Equals(value, "black", StringComparison.OrdinalIgnoreCase))
            {
                return PlayerColor.Black;
            }
            if (string.Equals(value, "white", StringComparison.OrdinalIgnoreCase))
            {
                return PlayerColor.White;
            }
            return fallback;
        }

        public static PlayerColor? ParseCubeOwner(string value)
        {
            if (string.Equals(value, "white", StringComparison.OrdinalIgnoreCase))
            {
                return PlayerColor.White;
            }
            if (string.Equals(value, "black", StringComparison.OrdinalIgnoreCase))
            {
                return PlayerColor.Black;
            }
            return null;
        }

        public static TurnPhase ParseTurnPhase(string value)
        {
            if (string.IsNullOrEmpty(value))
            {
                return TurnPhase.WaitingForRoll;
            }

            switch (value.ToLowerInvariant())
            {
                case "roll":
                    return TurnPhase.WaitingForRoll;
                case "move":
                    return TurnPhase.Moving;
                case "double_response":
                    return TurnPhase.DoubleOffered;
                case "game_over":
                    return TurnPhase.GameOver;
                default:
                    return TurnPhase.WaitingForRoll;
            }
        }

        public static WinType ParseWinType(string value)
        {
            if (string.IsNullOrEmpty(value))
            {
                return WinType.Normal;
            }

            switch (value.ToLowerInvariant())
            {
                case "gammon":
                    return WinType.Gammon;
                case "backgammon":
                    return WinType.Backgammon;
                case "normal":
                    return WinType.Normal;
                default:
                    return WinType.None;
            }
        }
    }

    [Serializable]
    public class SerializedMove
    {
        public int from;
        public int to;
    }

    [Serializable]
    public class SerializedResignOffer
    {
        public string by;
        public string winType;
    }

    [Serializable]
    public class SerializedBoardState
    {
        public int[] points;
        public int whiteBar;
        public int blackBar;
        public int whiteOff;
        public int blackOff;
        public string turn;
        public int[] dice;
        public int[] remainingDice;
        public int doublingCube;
        public string cubeOwner;
        public bool cubeEnabled;
        public bool pendingDouble;
        public string turnPhase;
        public SerializedMove[] legalMoves;
        /// <summary>Set while a player offers to resign. Empty otherwise.</summary>
        public SerializedResignOffer resignOffer;

        public ResignOffer? GetResignOffer()
        {
            if (resignOffer == null || string.IsNullOrEmpty(resignOffer.by)) return null;
            return new ResignOffer(NetProtocol.ParsePlayerColor(resignOffer.by), NetProtocol.ParseWinType(resignOffer.winType));
        }

        /// <summary>
        /// Hydrates an DoubleCube.Core.BoardState instance from this serialized snapshot.
        /// </summary>
        public void ApplyTo(BoardState target)
        {
            if (target == null)
            {
                throw new ArgumentNullException(nameof(target));
            }

            if (target.Points == null || target.Points.Length != 24)
            {
                target.Points = new int[24];
            }
            else
            {
                Array.Clear(target.Points, 0, 24);
            }

            if (points != null)
            {
                int count = Math.Min(points.Length, 24);
                Array.Copy(points, target.Points, count);
            }

            target.WhiteBar = whiteBar;
            target.BlackBar = blackBar;
            target.WhiteOff = whiteOff;
            target.BlackOff = blackOff;

            target.CurrentTurn = NetProtocol.ParsePlayerColor(turn);

            if (target.Dice == null || target.Dice.Length != 2)
            {
                target.Dice = new int[2];
            }
            target.Dice[0] = (dice != null && dice.Length > 0) ? dice[0] : 0;
            target.Dice[1] = (dice != null && dice.Length > 1) ? dice[1] : 0;

            target.RemainingDice.Clear();
            if (remainingDice != null)
            {
                for (int i = 0; i < remainingDice.Length; i++)
                {
                    target.RemainingDice.Add(remainingDice[i]);
                }
            }

            target.DoublingCube = doublingCube > 0 ? doublingCube : 1;
            target.CubeOwner = NetProtocol.ParseCubeOwner(cubeOwner);
            target.CubeEnabled = cubeEnabled;

            TurnPhase parsedPhase = NetProtocol.ParseTurnPhase(turnPhase);
            if (pendingDouble && parsedPhase != TurnPhase.GameOver)
            {
                parsedPhase = TurnPhase.DoubleOffered;
            }
            target.Phase = parsedPhase;
            target.Winner = target.Phase == TurnPhase.GameOver ? target.CheckWin() : null;
        }
    }

    [Serializable]
    public class SerializedMatchState
    {
        public int length;
        public int whiteScore;
        public int blackScore;
        public int gameNumber;
        public bool isCrawfordGame;

        public MatchState ToMatchState()
        {
            return MatchState.FromSnapshot(length, whiteScore, blackScore, gameNumber, isCrawfordGame);
        }
    }

    // =========================================================================
    // HTTP
    // =========================================================================

    /// <summary>
    /// Who the player is, made up by the server when they first play online.
    /// Sent with every request as "Authorization: Bearer {playerId}.{secret}".
    /// </summary>
    [Serializable]
    public class PlayerCredentials
    {
        public string playerId;
        public string secret;
    }

    /// <summary>How the player has done in their finished online games.</summary>
    [Serializable]
    public class PlayerResults
    {
        public int games;
        public int gamesWon;
        /// <summary>Matches that were decided.</summary>
        public int matches;
        public int matchesWon;
        /// <summary>What the player signs in with, such as "google". Null where nobody can sign in.</summary>
        public string[] signedInWith;
    }

    /// <summary>The answer to asking for a sign-in.</summary>
    [Serializable]
    public class SignInStart
    {
        /// <summary>The provider's page.</summary>
        public string url;
        /// <summary>Handed in with the code that comes back through the browser.</summary>
        public string ticket;
    }

    [Serializable]
    public class FinishSignInRequest
    {
        public string ticket;
        public string code;
    }

    /// <summary>The player's own matches.</summary>
    [Serializable]
    public class MatchList
    {
        public OnlineMatch[] matches;
    }

    [Serializable]
    public class PresenceRequest
    {
        public string session;
    }

    [Serializable]
    public class PresenceInfo
    {
        public int playersOnline;
        /// <summary>Whether this server pairs strangers.</summary>
        public bool findsOpponents;
        /// <summary>What players can sign in with here. Null where they can't.</summary>
        public string[] signInWith;
    }

    [Serializable]
    public class CreateMatchRequest
    {
        public string playerName;
        public int matchLength;
        public bool hasClock;
    }

    [Serializable]
    public class EmptyRequest
    {
    }

    [Serializable]
    public class JoinMatchRequest
    {
        public string playerName;
        /// <summary>The hash of the first game's dice, from the invitation, and what this device adds to them.</summary>
        public string diceHash;
        public string diceSeed;
    }

    /// <summary>The answer to creating or joining a match, which adds it to the player's matches. The token proves whose seat it is.</summary>
    [Serializable]
    public class SeatGrant
    {
        public string roomCode;
        public string seatToken;
    }

    /// <summary>What anyone with the code may know about a match.</summary>
    [Serializable]
    public class MatchInfo
    {
        public string roomCode;
        public string hostName;
        public int matchLength;
        /// <summary>Whether the second seat is free. Once it's taken, the same code lets others watch.</summary>
        public bool isOpen;
        /// <summary>Empty while the second seat is free.</summary>
        public string guestName;
        public bool hasClock;
        /// <summary>Whether it has been played to the end.</summary>
        public bool isOver;
        /// <summary>The hash of the first game's dice, while the second seat is free.</summary>
        public string nextDiceHash;
    }

    /// <summary>A finished game as anyone with the link to its match sees it.</summary>
    [Serializable]
    public class SharedGame
    {
        /// <summary>Its place among all games of the match, from 1 on.</summary>
        public int number;
        /// <summary>Without its events when it comes from a list.</summary>
        public GameRecord record;
    }

    [Serializable]
    public class SharedGameList
    {
        public SharedGame[] games;
    }

    [Serializable]
    public class ApiError
    {
        public string code;
        public string message;
    }

    // =========================================================================
    // Server -> Client Envelope
    // =========================================================================

    [Serializable]
    public class ServerEnvelope
    {
        public string type;
        public string roomCode;
        public int matchLength;
        public string playerColor;
        public string opponentName;
        public SerializedBoardState state;
        public SerializedMatchState match;
        public string lastEvent;
        public SerializedMove move;
        public bool opponentIsHere;
        public bool bothArrived;
        public bool isHere;
        public bool opponentLeft;
        public string whiteName;
        public string blackName;
        public bool isNewGame;
        public int count;
        public string by;
        public int newValue;
        public string winner;
        public string winType;
        public int pointsAwarded;
        public string endedBy;
        public int number;
        public string text;
        public string nextDiceHash;
        /// <summary>How long a stranger has left to come to the match, in a "waiting" message that also has their name.</summary>
        public int startMs;
        /// <summary>Who wasn't there when a match between strangers was called off: you or opponent. Empty otherwise.</summary>
        public string calledOff;
        public SerializedClock clock;
        public string code;
        public string message;
    }

    // =========================================================================
    // Client -> Server Requests
    // =========================================================================

    [Serializable]
    public class HelloRequest
    {
        public string type = "hello";
        public int protocol = NetProtocol.Version;
        public string seatToken;
    }

    /// <summary>Looks for an opponent, over a connection of its own.</summary>
    [Serializable]
    public class SearchRequest
    {
        public string type = "search";
        public int protocol = NetProtocol.Version;
        public string playerId;
        public string secret;
        public string playerName;
        public int[] matchLengths;
        public int waitedMs;
    }

    /// <summary>What the server answers to a search.</summary>
    [Serializable]
    public class QueueEnvelope
    {
        public string type;
        public string roomCode;
        public string seatToken;
        public string opponentName;
        public int matchLength;
        public string code;
        public string message;
    }

    [Serializable]
    public class WatchRequest
    {
        public string type = "watch";
        public int protocol = NetProtocol.Version;
    }

    [Serializable]
    public class LeaveMatchRequest
    {
        public string type = "leave_match";
    }

    [Serializable]
    public class RollDiceRequest
    {
        public string type = "roll_dice";
    }

    [Serializable]
    public class MakeMoveRequest
    {
        public string type = "make_move";
        public int from;
        public int to;
    }

    [Serializable]
    public class UndoTurnRequest
    {
        public string type = "undo_turn";
    }

    [Serializable]
    public class EndTurnRequest
    {
        public string type = "end_turn";
    }

    [Serializable]
    public class OfferDoubleRequest
    {
        public string type = "offer_double";
    }

    [Serializable]
    public class RespondDoubleRequest
    {
        public string type = "respond_double";
        public bool accept;
    }

    [Serializable]
    public class ResignRequest
    {
        public string type = "resign";
        public string winType;
    }

    [Serializable]
    public class DiceSeedRequest
    {
        public string type = "dice_seed";
        public string hash;
        public string seed;
    }

    [Serializable]
    public class ChatRequest
    {
        public string type = "chat";
        public string text;
    }

    [Serializable]
    public class RespondResignRequest
    {
        public string type = "respond_resign";
        public bool accept;
    }

    [Serializable]
    public class NextGameRequest
    {
        public string type = "next_game";
    }

    [Serializable]
    public class RematchRequest
    {
        public string type = "rematch";
    }

    [Serializable]
    public class PingRequest
    {
        public string type = "ping";
    }
}
