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
        private const int HintDepth = 2;
        private const float HintTime = 9f;

        private TurnAnalyzer _hintAnalyzer;
        private Coroutine _hintCoroutine;
        private bool _hintShown;

        /// <summary>Hints would be cheating against another person online.</summary>
        private bool HintsAllowed => _session is LocalSession;

        private void HandleHintClicked()
        {
            if (!HintsAllowed || _hintCoroutine != null || !(CanAct || _session.MustAnswerDouble)) return;
            if (State.Phase == TurnPhase.Moving && _legalMoves.Count == 0) return;

            _audio.PlayUiClick();
            _hintShown = true;
            _hintAnalyzer = _hintAnalyzer ?? new TurnAnalyzer(EngineHost.Brain);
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

            _hintAnalyzer.StartPlays(State, _session.Match, Opponent.Professor, HintDepth);
            while (EngineHost.WorkForAFrame(_hintAnalyzer.Step)) yield return null;
            _hintCoroutine = null;

            RankedPlay best = _hintAnalyzer.Plays[0];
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

            _hintAnalyzer.StartPosition(State, _session.Match, HintDepth);
            while (EngineHost.WorkForAFrame(_hintAnalyzer.Step)) yield return null;
            _hintCoroutine = null;

            Chances chances = _hintAnalyzer.Position;
            CubeAdvice advice = CubeAdvice.For(State, _session.Match, chances);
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
