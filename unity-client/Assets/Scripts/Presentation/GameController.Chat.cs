using System;
using System.Collections.Generic;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Sessions;

namespace DoubleCube.Presentation
{
    /// <summary>Saying ready-made phrases in an online match, and not hearing the opponent's.</summary>
    public partial class GameController
    {
        private const string MutedKey = "obg_muted_matches";
        private const int MaxMuted = 20;

        private void WireChatEvents(bool subscribe)
        {
            if (subscribe)
            {
                _hud.OnChatClicked += HandleChatClicked;
                _hud.OnChatPhraseClicked += HandleChatPhrase;
                _hud.OnMuteClicked += HandleMuteClicked;
                _hud.OnCheckDiceClicked += HandleCheckDice;
            }
            else
            {
                _hud.OnChatClicked -= HandleChatClicked;
                _hud.OnChatPhraseClicked -= HandleChatPhrase;
                _hud.OnMuteClicked -= HandleMuteClicked;
                _hud.OnCheckDiceClicked -= HandleCheckDice;
            }
        }

        private void HandleChatClicked()
        {
            if (!(_session is OnlineSession online)) return;
            _audio.PlayUiClick();
            _hud.ShowChatPhrases(online.NameOf(online.NearSide.Opponent()), LoadMuted().Contains(online.RoomCode));
        }

        private void HandleChatPhrase(QuickChat phrase)
        {
            _audio.PlayUiClick();
            (_session as OnlineSession)?.Say(phrase);
        }

        /// <summary>Only this device knows about it, and only for this match.</summary>
        private void HandleMuteClicked()
        {
            if (!(_session is OnlineSession online)) return;
            _audio.PlayUiClick();
            List<string> muted = LoadMuted();
            bool isMuted = !muted.Remove(online.RoomCode);
            if (isMuted) muted.Add(online.RoomCode);
            if (muted.Count > MaxMuted) muted.RemoveAt(0);
            PlayerPrefs.SetString(MutedKey, string.Join(",", muted));
            PlayerPrefs.Save();
            string name = online.NameOf(online.NearSide.Opponent());
            if (isMuted) _hud.HideChatBubbles();
            _hud.ShowToast(isMuted ? $"You won't see what {name} says in this match." : $"You see what {name} says again.");
        }

        private void HandleChatReceived(PlayerColor by, string text)
        {
            bool isOpponent = _session is OnlineSession && !_session.IsLocalPlayer(by);
            if (isOpponent && LoadMuted().Contains(((OnlineSession)_session).RoomCode)) return;
            _hud.ShowChatBubble(by, text);
            if (isOpponent) _audio.PlayUiClick();
        }

        private static List<string> LoadMuted()
        {
            return new List<string>(PlayerPrefs.GetString(MutedKey, "").Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries));
        }
    }
}
