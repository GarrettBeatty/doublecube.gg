using System;
using System.Collections.Generic;
using System.Text;

namespace DoubleCube.Core
{
    /// <summary>
    /// Complete mutable state of a Backgammon game.
    /// Points[0..23]: positive = White checkers (moving 0->23, bearing off to 24);
    ///                negative = Black checkers (moving 23->0, bearing off to -1).
    /// </summary>
    public class BoardState
    {
        public int[] Points = new int[24];
        public int WhiteBar;
        public int BlackBar;
        public int WhiteOff;
        public int BlackOff;

        public PlayerColor CurrentTurn = PlayerColor.White;
        public int[] Dice = new int[2];
        public List<int> RemainingDice = new List<int>(4);

        public int DoublingCube = 1;
        public PlayerColor? CubeOwner;
        /// <summary>False when doubling is not allowed this game (Crawford game or 1-point match).</summary>
        public bool CubeEnabled = true;
        public TurnPhase Phase = TurnPhase.WaitingForRoll;
        public WinInfo? Winner;

        public BoardState()
        {
        }

        public void ResetStandard()
        {
            Array.Clear(Points, 0, Points.Length);

            // White (+) moves 0 -> 23, home board 18..23
            Points[0] = 2;
            Points[11] = 5;
            Points[16] = 3;
            Points[18] = 5;

            // Black (-) moves 23 -> 0, home board 0..5
            Points[23] = -2;
            Points[12] = -5;
            Points[7] = -3;
            Points[5] = -5;

            WhiteBar = 0;
            BlackBar = 0;
            WhiteOff = 0;
            BlackOff = 0;

            CurrentTurn = PlayerColor.White;
            Dice[0] = 0;
            Dice[1] = 0;
            RemainingDice.Clear();

            DoublingCube = 1;
            CubeOwner = null;
            CubeEnabled = true;
            Phase = TurnPhase.WaitingForRoll;
            Winner = null;
        }

        /// <summary>Only changes which die is shown first, and so which one a quick move uses.</summary>
        public void SwapDice()
        {
            (Dice[0], Dice[1]) = (Dice[1], Dice[0]);
        }

        public void PutHighDieFirst()
        {
            if (Dice[0] < Dice[1]) SwapDice();
        }

        public BoardState Clone()
        {
            var copy = new BoardState
            {
                WhiteBar = WhiteBar,
                BlackBar = BlackBar,
                WhiteOff = WhiteOff,
                BlackOff = BlackOff,
                CurrentTurn = CurrentTurn,
                DoublingCube = DoublingCube,
                CubeOwner = CubeOwner,
                CubeEnabled = CubeEnabled,
                Phase = Phase,
                Winner = Winner
            };

            Array.Copy(Points, copy.Points, 24);
            copy.Dice[0] = Dice[0];
            copy.Dice[1] = Dice[1];
            copy.RemainingDice.AddRange(RemainingDice);
            return copy;
        }

        public int CountAt(int point, PlayerColor color)
        {
            if (point < 0 || point >= 24)
                return 0;

            int val = Points[point];
            if (color == PlayerColor.White)
                return val > 0 ? val : 0;
            return val < 0 ? -val : 0;
        }

        public int GetBarCount(PlayerColor color)
        {
            return color == PlayerColor.White ? WhiteBar : BlackBar;
        }

        public int GetOffCount(PlayerColor color)
        {
            return color == PlayerColor.White ? WhiteOff : BlackOff;
        }

        public bool AllInHomeBoard(PlayerColor color)
        {
            if (GetBarCount(color) > 0)
                return false;

            if (color == PlayerColor.White)
            {
                // White home board is 18..23; no White checkers allowed on 0..17
                for (int i = 0; i < 18; i++)
                {
                    if (Points[i] > 0)
                        return false;
                }
                return true;
            }
            else
            {
                // Black home board is 0..5; no Black checkers allowed on 6..23
                for (int i = 6; i < 24; i++)
                {
                    if (Points[i] < 0)
                        return false;
                }
                return true;
            }
        }

        public int GetPipCount(PlayerColor color)
        {
            int pips = 0;
            if (color == PlayerColor.White)
            {
                pips += WhiteBar * 25;
                for (int i = 0; i < 24; i++)
                {
                    if (Points[i] > 0)
                        pips += Points[i] * (24 - i);
                }
            }
            else
            {
                pips += BlackBar * 25;
                for (int i = 0; i < 24; i++)
                {
                    if (Points[i] < 0)
                        pips += (-Points[i]) * (i + 1);
                }
            }
            return pips;
        }

        public WinInfo? CheckWin()
        {
            if (WhiteOff >= 15)
            {
                WinType type = DetermineWinType(PlayerColor.White);
                int multiplier = type == WinType.Backgammon ? 3 : (type == WinType.Gammon ? 2 : 1);
                return new WinInfo(PlayerColor.White, type, multiplier * DoublingCube);
            }

            if (BlackOff >= 15)
            {
                WinType type = DetermineWinType(PlayerColor.Black);
                int multiplier = type == WinType.Backgammon ? 3 : (type == WinType.Gammon ? 2 : 1);
                return new WinInfo(PlayerColor.Black, type, multiplier * DoublingCube);
            }

            return null;
        }

        private WinType DetermineWinType(PlayerColor winner)
        {
            PlayerColor loser = winner.Opponent();
            if (GetOffCount(loser) > 0)
                return WinType.Normal;

            // Loser has borne off 0 checkers -> Gammon or Backgammon
            if (GetBarCount(loser) > 0)
                return WinType.Backgammon;

            // Check if loser has any checker remaining in winner's home board
            if (winner == PlayerColor.White)
            {
                for (int i = 18; i < 24; i++)
                {
                    if (Points[i] < 0)
                        return WinType.Backgammon;
                }
            }
            else
            {
                for (int i = 0; i < 6; i++)
                {
                    if (Points[i] > 0)
                        return WinType.Backgammon;
                }
            }

            return WinType.Gammon;
        }

        /// <summary>
        /// Produces a compact canonical key for checker positions (board + bars + borne off).
        /// Used for deduplicating equivalent resulting board states.
        /// </summary>
        internal string GetPositionKey()
        {
            var sb = new StringBuilder(64);
            for (int i = 0; i < 24; i++)
            {
                sb.Append(Points[i]);
                sb.Append(',');
            }
            sb.Append(WhiteBar).Append(',');
            sb.Append(BlackBar).Append(',');
            sb.Append(WhiteOff).Append(',');
            sb.Append(BlackOff);
            return sb.ToString();
        }
    }
}
