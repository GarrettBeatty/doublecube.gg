using System;
using System.Collections;
using UnityEngine;
using DoubleCube.Core;
using DoubleCube.Engine;
using DoubleCube.Services;
using DoubleCube.Sessions;

namespace DoubleCube.Presentation
{
    /// <summary>Hints: what the engine would do in the player's place, and how the player stands.</summary>
    public partial class GameController
    {
        private const float HintTime = 9f;

        private IAnalyst _hintAnalyst;
        private Coroutine _hintCoroutine;
        private bool _hintShown;

        /// <summary>Hints would be cheating against another person online.</summary>
        private bool HintsAllowed => _session is LocalSession;

        private void HandleHintClicked()
        {
            if (_session is ReplaySession)
            {
                HandleReviewClicked();
                return;
            }
            if (!HintsAllowed || _hintCoroutine != null || !(CanAct || _session.MustAnswerDouble)) return;
            if (State.Phase == TurnPhase.Moving && _legalMoves.Count == 0) return;

            _audio.PlayUiClick();
            _hintShown = true;
            _hintAnalyst = _hintAnalyst ?? EngineHost.ForAdvice.CreateAnalyst();
            _hintCoroutine = StartCoroutine(State.Phase == TurnPhase.Moving ? ShowBestPlay() : ShowCubeAdvice());
        }

        /// <summary>Forgets the hint, because it no longer fits the position.</summary>
        private void ClearHint()
        {
            if (_hintCoroutine != null) StopCoroutine(_hintCoroutine);
            _hintCoroutine = null;
            if (!_hintShown) return;
            _hintShown = false;
            _boardView.ClearHint();
            _hud.HideToast();
        }

        private IEnumerator ShowBestPlay()
        {
            _hud.ShowToast("Thinking...", HintTime);
            yield return null;

            _hintAnalyst.StartPlays(State, _session.Match, Effort.Full);
            while (EngineHost.WorkForAFrame(_hintAnalyst.Step)) yield return null;
            _hintCoroutine = null;

            RankedPlay best = _hintAnalyst.Plays[0];
            _boardView.ShowHint(best.Moves, State.CurrentTurn);
            _hud.ShowToast($"Best: {PlayNotation.Describe(best.Moves, State.CurrentTurn)}  ·  {Percent(best.Chances.Win)} to win", HintTime);
        }

        /// <summary>Whether to double before rolling, or whether to accept a double.</summary>
        private IEnumerator ShowCubeAdvice()
        {
            bool isAnswer = _session.MustAnswerDouble;
            Action<string> show = text =>
            {
                if (isAnswer) _hud.ShowDoubleAdvice(text);
                else _hud.ShowToast(text, HintTime);
            };
            show("Thinking...");
            yield return null;

            _hintAnalyst.StartPosition(State, _session.Match, Effort.Full);
            while (EngineHost.WorkForAFrame(_hintAnalyst.Step)) yield return null;
            _hintCoroutine = null;

            Chances chances = _hintAnalyst.Position;
            CubeAdvice advice = _hintAnalyst.Advice;
            if (isAnswer)
            {
                show($"{(advice.ShouldTake ? "Accept" : "Drop")}: you'd win {Percent(1f - chances.Win)} of games from here.");
            }
            else if (!BackgammonRules.CanOfferDouble(State, State.CurrentTurn))
            {
                show($"Roll the dice  ·  {Percent(chances.Win)} to win");
            }
            else
            {
                string text = advice.IsTooGood ? "Don't double, play on for a gammon"
                            : !advice.ShouldDouble ? "Don't double yet"
                            : advice.ShouldTake ? "Double, and expect them to accept"
                            : "Double, they should drop";
                show($"{text}  ·  {Percent(chances.Win)} to win");
            }
        }

        private static string Percent(float chance)
        {
            // Nothing is certain until it has happened.
            return $"{Mathf.Clamp(Mathf.RoundToInt(chance * 100f), 1, 99)}%";
        }
    }
}
