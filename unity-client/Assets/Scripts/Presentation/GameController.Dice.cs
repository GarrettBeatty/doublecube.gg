using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Sessions;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    /// <summary>"Check these dice" in the recording of an online game: recomputes every roll on this device.</summary>
    public partial class GameController
    {
        private void HandleCheckDice()
        {
            if (!(_session is ReplaySession replay) || !replay.Record.dice.Exists) return;
            _audio.PlayUiClick();
            if (replay.IsPlaying) replay.TogglePlaying();

            GameRecord record = replay.Record;
            bool isFair = record.dice.Explains(record.events);
            // Without a note from before the game, this can't tell when the secret was fixed.
            string title = !isFair ? "THESE DICE DON'T ADD UP" : DiceNotes.Find(record.dice.hash) != null ? "THE DICE ARE FAIR" : "THE DICE MATCH";
            _hud.ShowChoices(title, DescribeDiceCheck(record, isFair), new[]
            {
                new HudChoice("COPY THE NUMBERS", () =>
                {
                    WebPage.Copy(record.dice.Describe(record.events));
                    _hud.ShowToast("Copied, with a link that explains how to check them.");
                }),
                new HudChoice("CLOSE", null)
            }, canDismiss: true);
        }

        private static string DescribeDiceCheck(GameRecord record, bool isFair)
        {
            if (!isFair) return "The rolls of this game don't follow from the numbers that were fixed for it. Please copy them and tell us.";

            string seed = DiceNotes.Find(record.dice.hash);
            if (seed == null)
            {
                return "Every roll follows from the server's secret number. Only the players' own devices can also tell that it was fixed before the game.";
            }
            bool isSeedUsed = seed == record.dice.whiteSeed || seed == record.dice.blackSeed;
            return "Every roll follows from a secret that the server fixed before the game. " + (isSeedUsed
                ? "Your device added a random number after that, so nobody could choose them."
                : "Your device's own random number didn't arrive in time to be added.");
        }
    }
}
