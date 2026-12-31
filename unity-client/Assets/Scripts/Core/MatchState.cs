using System;

namespace DoubleCube.Core
{
    /// <summary>
    /// Score of a match played to a fixed number of points, including the Crawford rule:
    /// the first game after a player comes within one point of winning is played without the cube.
    /// </summary>
    public class MatchState
    {
        public static readonly int[] SupportedLengths = { 1, 3, 5, 7 };
        public const int DefaultLength = 3;

        public int Length { get; private set; }
        public int WhiteScore { get; private set; }
        public int BlackScore { get; private set; }
        public int GameNumber { get; private set; } = 1;
        public bool IsCrawfordGame { get; private set; }

        /// <summary>True once the match's single Crawford game is behind us.</summary>
        public bool CrawfordPlayed { get; private set; }

        public MatchState(int length = DefaultLength)
        {
            if (!IsSupportedLength(length))
                throw new ArgumentOutOfRangeException(nameof(length), length, "Unsupported match length.");
            Length = length;
        }

        /// <summary>Rebuilds a match from a snapshot. Online, the server decides which game is the Crawford game.</summary>
        public static MatchState FromSnapshot(int length, int whiteScore, int blackScore, int gameNumber, bool isCrawfordGame, bool crawfordPlayed = false)
        {
            return new MatchState(length)
            {
                WhiteScore = whiteScore,
                BlackScore = blackScore,
                GameNumber = gameNumber,
                IsCrawfordGame = isCrawfordGame,
                CrawfordPlayed = crawfordPlayed
            };
        }

        public static bool IsSupportedLength(int length)
        {
            return Array.IndexOf(SupportedLengths, length) >= 0;
        }

        public bool IsOver => WhiteScore >= Length || BlackScore >= Length;

        /// <summary>The cube has no meaning in a 1-point match and is out of play in the Crawford game.</summary>
        public bool IsCubeInPlay => Length > 1 && !IsCrawfordGame;

        public int GetScore(PlayerColor color)
        {
            return color == PlayerColor.White ? WhiteScore : BlackScore;
        }

        public int PointsNeeded(PlayerColor color)
        {
            return Math.Max(0, Length - GetScore(color));
        }

        /// <summary>Adds a finished game's points. Scores are capped at the match length.</summary>
        public void RecordResult(WinInfo win)
        {
            if (IsOver) throw new InvalidOperationException("The match is already over.");

            if (win.Winner == PlayerColor.White)
                WhiteScore = Math.Min(Length, WhiteScore + win.Points);
            else
                BlackScore = Math.Min(Length, BlackScore + win.Points);
        }

        public void StartNextGame()
        {
            if (IsOver) throw new InvalidOperationException("The match is already over.");

            GameNumber++;
            CrawfordPlayed |= IsCrawfordGame;
            bool someoneOneAway = PointsNeeded(PlayerColor.White) == 1 || PointsNeeded(PlayerColor.Black) == 1;
            IsCrawfordGame = Length > 1 && someoneOneAway && !CrawfordPlayed;
        }
    }
}
