using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Services;

namespace DoubleCube.UI
{
    /// <summary>What the replay controls show.</summary>
    public sealed class ReplayHudModel
    {
        public int Stop;
        public int LastStop;
        public bool IsPlaying;
        public bool CanReview;
        /// <summary>Whether the recording shows what its dice followed from.</summary>
        public bool HasDiceProof;
    }

    /// <summary>The list of finished games.</summary>
    public partial class GameHUD
    {
        public const int HistoryRowsPerPage = 5;

        private sealed class HistoryRow
        {
            public Button Button;
            public Text Title;
            public Text Details;
        }

        public event Action OnOpenHistoryClicked;
        public event Action<HistoryGame> OnHistoryGameClicked;

        /// <summary>Tells how many games the list has up to the end of the page that came on screen.</summary>
        public event Action<int> OnHistoryPageShown;
        public event Action OnWatchLastGameClicked;

        /// <summary>One step back (-1) or forward (1).</summary>
        public event Action<int> OnReplayStep;
        public event Action OnReplayPlayPause;
        public event Action<int> OnReplaySeek;

        private const string OwnHistoryTitle = "GAME HISTORY";

        private GameObject _historyModal;
        private Text _historyTitle;
        private readonly List<HistoryRow> _historyRows = new List<HistoryRow>();
        private Text _historyMessage;
        private Text _historyStatus;
        private Text _historyPageText;
        private Button _historyNewerButton;
        private Button _historyOlderButton;
        private IReadOnlyList<HistoryGame> _historyGames = Array.Empty<HistoryGame>();
        private SkillHistory _historySkill = new SkillHistory();
        private int _historyPage;

        private int HistoryPageCount => Mathf.Max(1, (_historyGames.Count + HistoryRowsPerPage - 1) / HistoryRowsPerPage);

        private void BuildHistoryModal()
        {
            _historyModal = CreateFullscreenDimmer("HistoryModal", Palette.ScrimDark);
            RectTransform card = CreateRoundedCard(_historyModal.transform, "HistoryCard", new Vector2(680f, 740f), Palette.PanelCard, Palette.Accent, 2.2f);
            _historyTitle = CreateText(card, "HistoryTitle", OwnHistoryTitle, 32, FontStyle.Bold, Palette.AccentBright,
                new Vector2(0f, 322f), new Vector2(600f, 46f), TextAnchor.MiddleCenter);
            ShrinkToFit(_historyTitle, 16);
            CreateDivider(card, "HistoryDivider", new Vector2(0f, 286f), 600f);

            for (int i = 0; i < HistoryRowsPerPage; i++)
            {
                int row = i;
                Button button = CreateButton(card, $"BtnHistoryGame{i}", "", new Vector2(0f, 232f - i * 92f), new Vector2(620f, 82f),
                    Palette.ButtonDark, Palette.TextCream, 19, () => OnHistoryGameClicked?.Invoke(_historyGames[_historyPage * HistoryRowsPerPage + row]),
                    outlineColor: Palette.ButtonLight);
                _historyRows.Add(new HistoryRow
                {
                    Button = button,
                    Title = CreateText(button.transform, "Title", "", 19, FontStyle.Bold, Palette.TextCream,
                        new Vector2(0f, 15f), new Vector2(580f, 28f), TextAnchor.MiddleLeft),
                    Details = CreateText(button.transform, "Details", "", 16, FontStyle.Normal, Palette.TextMuted,
                        new Vector2(0f, -16f), new Vector2(580f, 26f), TextAnchor.MiddleLeft)
                });
                ShrinkToFit(_historyRows[i].Title, 11);
                ShrinkToFit(_historyRows[i].Details, 10);
            }

            _historyMessage = CreateText(card, "HistoryMessage", "", 20, FontStyle.Normal, Palette.TextCream,
                new Vector2(0f, 40f), new Vector2(560f, 90f), TextAnchor.MiddleCenter);

            _historyStatus = CreateText(card, "HistoryStatus", "", 17, FontStyle.Normal, Palette.TextMuted,
                new Vector2(0f, -193f), new Vector2(620f, 26f), TextAnchor.MiddleCenter);
            ShrinkToFit(_historyStatus, 10);

            _historyNewerButton = CreateButton(card, "BtnHistoryNewer", "NEWER", new Vector2(-225f, -232f), new Vector2(170f, 48f),
                Palette.ButtonMid, Palette.TextCream, 17, () => ShowHistoryPage(_historyPage - 1), outlineColor: Palette.ButtonLight);
            _historyPageText = CreateText(card, "HistoryPage", "", 17, FontStyle.Normal, Palette.TextMuted,
                new Vector2(0f, -232f), new Vector2(200f, 30f), TextAnchor.MiddleCenter);
            _historyOlderButton = CreateButton(card, "BtnHistoryOlder", "OLDER", new Vector2(225f, -232f), new Vector2(170f, 48f),
                Palette.ButtonMid, Palette.TextCream, 17, () => ShowHistoryPage(_historyPage + 1), outlineColor: Palette.ButtonLight);

            CreateButton(card, "BtnCloseHistory", "CLOSE", new Vector2(0f, -312f), new Vector2(260f, 54f),
                Palette.Accent, Palette.PanelCard, 20, HideHistory, outlineColor: Palette.AccentBright);
            _historyModal.SetActive(false);
        }

        public bool IsHistoryOpen => _historyModal != null && _historyModal.activeSelf;

        /// <param name="games">Finished games, newest first.</param>
        /// <param name="title">Whose games they are, unless they're the player's own.</param>
        public void ShowHistory(IReadOnlyList<HistoryGame> games, string title = null)
        {
            _historyTitle.text = title ?? OwnHistoryTitle;
            _historyGames = games;
            _historySkill = SkillStore.Load();
            ShowHistoryPage(Mathf.Min(_historyPage, HistoryPageCount - 1));
            _historyModal.SetActive(true);
        }

        public void HideHistory()
        {
            _historyModal.SetActive(false);
        }

        /// <summary>A line below the list, about games that are still on their way.</summary>
        public void SetHistoryStatus(string status)
        {
            _historyStatus.text = status;
        }

        /// <summary>Shows a message in place of the list until it is opened again.</summary>
        public void ShowHistoryMessage(string message)
        {
            foreach (HistoryRow row in _historyRows) row.Button.gameObject.SetActive(false);
            _historyMessage.text = message;
        }

        private void ShowHistoryPage(int page)
        {
            _historyPage = page;
            for (int i = 0; i < _historyRows.Count; i++)
            {
                int index = page * HistoryRowsPerPage + i;
                bool used = index < _historyGames.Count;
                _historyRows[i].Button.gameObject.SetActive(used);
                if (!used) continue;
                _historyRows[i].Title.text = DescribePlayers(_historyGames[index]) + DescribeScore(_historyGames[index]);
                _historyRows[i].Details.text = DescribeResult(_historyGames[index]);
            }

            _historyMessage.text = _historyGames.Count == 0 ? "Games you finish appear here, ready to replay." : "";
            bool hasPages = HistoryPageCount > 1;
            _historyPageText.text = hasPages ? $"{page + 1} / {HistoryPageCount}" : "";
            _historyNewerButton.gameObject.SetActive(hasPages);
            _historyOlderButton.gameObject.SetActive(hasPages);
            SetButtonInteractable(_historyNewerButton, page > 0);
            SetButtonInteractable(_historyOlderButton, page < HistoryPageCount - 1);
            OnHistoryPageShown?.Invoke((page + 1) * HistoryRowsPerPage);
        }

        private static string DescribePlayers(HistoryGame game)
        {
            if (game.Online != null) return $"You vs {game.NameOf(game.Online.Color.Opponent())}  ·  Online";
            return $"{game.Record.FullNameOf(PlayerColor.White)} vs {game.Record.FullNameOf(PlayerColor.Black)}";
        }

        /// <summary>Only for games that have been reviewed.</summary>
        private string DescribeScore(HistoryGame game)
        {
            int? score = _historySkill.ScoreOf(game.Record.finishedAt);
            return score.HasValue ? $"  ·  Score {score}" : "";
        }

        private static string DescribeResult(HistoryGame entry)
        {
            GameRecord game = entry.Record;
            string when = DateTimeOffset.FromUnixTimeSeconds(game.finishedAt).LocalDateTime.ToString("d MMM HH:mm", CultureInfo.InvariantCulture);
            string matchLoss = game.DescribeMatchLoss(entry.Online?.Color);
            if (matchLoss != null) return $"{matchLoss.TrimEnd('.')}  ·  {when}";

            string winner = entry.NameOf(game.winner);
            string type = game.winType == WinType.Gammon ? "a gammon, " : game.winType == WinType.Backgammon ? "a backgammon, " : "";
            string match = game.matchLength > 1 ? $"  ·  Game {game.gameNumber}, match to {game.matchLength}" : "";
            return $"{winner} won {type}{game.points} point{(game.points == 1 ? "" : "s")}{match}  ·  {when}";
        }
    }
}
