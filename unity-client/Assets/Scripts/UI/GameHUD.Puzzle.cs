using System;
using UnityEngine;
using UnityEngine.UI;
using DoubleCube.Core;
using DoubleCube.Presentation;

namespace DoubleCube.UI
{
    /// <summary>The daily puzzle's button on the title screen. The puzzle itself uses the tutorial's instruction panel.</summary>
    public partial class GameHUD
    {
        public event Action OnPuzzleClicked;

        private Button _puzzleButton;
        private Text _puzzleButtonLabel;

        private void BuildPuzzleButton(Transform parent, Vector2 pos, Vector2 size)
        {
            _puzzleButton = CreateButton(parent, "BtnPuzzle", "", pos, size,
                Palette.ButtonGo, Palette.TextCream, 18, () => OnPuzzleClicked?.Invoke(), outlineColor: Palette.ButtonGoEdge);
            _puzzleButtonLabel = _puzzleButton.GetComponentInChildren<Text>();
        }

        /// <param name="isDone">Whether today's is answered. The button then steps back, but still shows the answer.</param>
        public void ShowPuzzleEntry(int streak, bool isDone)
        {
            string details = isDone ? "Done today" : "";
            if (streak > 1) details += $"{(isDone ? "  ·  " : "")}{streak} days in a row";
            _puzzleButtonLabel.text = details == "" ? "DAILY PUZZLE" : $"DAILY PUZZLE\n<size=13>{details}</size>";
            _puzzleButton.image.Paint(isDone ? Palette.ButtonDark : Palette.ButtonGo);
            _puzzleButton.GetComponent<Outline>().Paint(isDone ? Palette.ButtonLight : Palette.ButtonGoEdge);
        }
    }
}
