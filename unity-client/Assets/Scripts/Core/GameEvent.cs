using System;

namespace DoubleCube.Core
{
    /// <summary>What can happen in a game. The numbers are written to saved games, so only ever add to the end.</summary>
    public enum GameEventType
    {
        Roll = 0,
        Move = 1,
        Undo = 2,
        EndTurn = 3,
        Double = 4,
        Take = 5,
        Drop = 6,
        Resign = 7
    }

    /// <summary>
    /// One entry in a game's log. Replaying a game's events in order rebuilds it exactly.
    /// Fields are short-named and public because games are stored as JSON.
    /// </summary>
    [Serializable]
    public struct GameEvent
    {
        public GameEventType type;
        public PlayerColor player;

        /// <summary>Roll: first die. Move: starting point. Resign: 2 for a gammon, 3 for a backgammon, and 0 or 1 for a single game.</summary>
        public int a;

        /// <summary>Roll: second die. Move: destination.</summary>
        public int b;

        /// <summary>Move: the die it used.</summary>
        public int die;

        public static GameEvent Of(GameEventType type, PlayerColor player)
        {
            return new GameEvent { type = type, player = player };
        }

        public static GameEvent Roll(PlayerColor player, int die1, int die2)
        {
            return new GameEvent { type = GameEventType.Roll, player = player, a = die1, b = die2 };
        }

        public static GameEvent Move(PlayerColor player, Move move)
        {
            return new GameEvent { type = GameEventType.Move, player = player, a = move.From, b = move.To, die = move.DieUsed };
        }

        public override string ToString()
        {
            return type == GameEventType.Roll || type == GameEventType.Move ? $"{player} {type} {a} {b}" : $"{player} {type}";
        }
    }
}
