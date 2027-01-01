using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;
using DoubleCube.Core;
using DoubleCube.Network;
using DoubleCube.Services;
using DoubleCube.Sessions;
using DoubleCube.UI;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Shows the current match and passes input to it. Everything here works from the session's state and
    /// events, without knowing whether the match is local, online, or a recording.
    /// </summary>
    public partial class GameController
    {
        private const float GameOverDelay = 1.1f;

        // Shown behind the menus
        private readonly BoardState _idleState = new BoardState();

        private MatchSession _session;

        // The finished game a replay was opened from, to go back to afterwards
        private MatchSession _sessionBehindReplay;

        private List<Move> _legalMoves = new List<Move>();
        private int? _selectedFrom;
        private List<List<Move>> _selectedRoutes = new List<List<Move>>();

        // Moves made this turn, for showing the next player what changed
        private readonly List<Move> _movesThisTurn = new List<Move>();
        private Coroutine _gameOverCoroutine;
        private bool _wasToldToHurry;

        public BoardState State => _session?.State ?? _idleState;

        private bool CanAct => _session != null && _session.CanAct;

        // ------------------------------------------------------------------
        // Opening & Leaving
        // ------------------------------------------------------------------

        private void OpenSession(MatchSession session)
        {
            CloseSession();
            if (!(session is ServerSession)) _net.Disconnect();
            _session = session;
            _session.Happened += HandleSessionEvent;
        }

        private void CloseSession()
        {
            StopGameOverDelay();
            DetachSession()?.Close();
            _sessionBehindReplay?.Close();
            _sessionBehindReplay = null;
        }

        private MatchSession DetachSession()
        {
            ClearHint();
            StopReviewing();
            MatchSession session = _session;
            if (session != null) session.Happened -= HandleSessionEvent;
            _session = null;
            _selectedFrom = null;
            _legalMoves.Clear();
            return session;
        }

        private void HandleReturnToMenu()
        {
            _audio.PlayUiClick();
            if (_sessionBehindReplay != null)
            {
                ReturnToFinishedGame();
                return;
            }

            bool wasReplay = _session is ReplaySession;
            bool wasLesson = _session is TutorialSession;
            if (_session is OnlineSession online && online.Match.IsOver) _givenUp.Add(online.RoomCode);
            CloseSession();
            WebPage.ShowHomeUrl(); // The link to a match stays while watching, so that reloading returns to it.
            _net.Disconnect(); // Also stops opening a match that hasn't answered yet.
            _hud.SetNotice(null);
            _hud.HideConnectionDialog();
            _boardView.SetHighlights(null, null, PlayerColor.White);
            ClearMoveTrail();
            ShowTitleScreen();
            if (wasReplay) ShowHistory();
            if (wasLesson) ShowLessonList();
        }

        private void HandleLeaveRequested()
        {
            AskBeforeLeaving(LeaveLabel, HandleReturnToMenu);
        }

        /// <summary>Leaving the board is harmless, except while the clock runs.</summary>
        private void AskBeforeLeaving(string label, System.Action leave)
        {
            if (!(_session is OnlineSession online) || !online.IsTimed)
            {
                leave();
                return;
            }
            _hud.ShowConfirm("LEAVE THE BOARD?", "The clock keeps running while you're away, and running out of time loses the match.",
                label, leave);
        }

        private void HandleWatchLastGame()
        {
            OpenLastGame(playing: true);
        }

        private void HandleReviewLastGame()
        {
            OpenLastGame(playing: false);
            HandleReviewClicked();
        }

        private void OpenLastGame(bool playing)
        {
            ReplaySession replay = _session?.LastRecord != null ? ReplaySession.Create(_session.LastRecord) : null;
            if (replay == null) return;

            _audio.PlayUiClick();
            _sessionBehindReplay = DetachSession();
            _session = replay;
            _session.Happened += HandleSessionEvent;
            replay.Begin(playing);
        }

        private void ReturnToFinishedGame()
        {
            DetachSession();
            _session = _sessionBehindReplay;
            _sessionBehindReplay = null;
            _session.Happened += HandleSessionEvent;

            ClearMoveTrail();
            SyncBoard(animate: false);
            RefreshTurnState();
            ShowGameResult();
        }

        // ------------------------------------------------------------------
        // Session Events
        // ------------------------------------------------------------------

        private void HandleSessionEvent(SessionEvent e)
        {
            // Nothing about the game changed, so leave whatever the player is doing alone.
            if (e.Type == SessionEventType.WatchersChanged)
            {
                _hud.SetWatcherCount(((ServerSession)_session).OtherWatchers);
                return;
            }

            _selectedFrom = null;
            ClearHint();
            float messageTime = 2.4f;

            switch (e.Type)
            {
                case SessionEventType.GameStarted:
                    ShowGame();
                    if (State.Dice[0] > 0) AnimateRoll();
                    if (_session.Match.GameNumber == 1 && !(_session is WatchSession)) TrackMatchStart();
                    messageTime = 3f;
                    break;

                case SessionEventType.GameRestored:
                    ShowGame();
                    break;

                case SessionEventType.Rolled:
                    SyncBoard(animate: true);
                    AnimateRoll();
                    // Online, a roll that can't move also ends the turn.
                    if (State.CurrentTurn != e.Player) ShowMoveTrail(e.Player);
                    break;

                case SessionEventType.Moved:
                    _boardView.ClearLastMoves();
                    _movesThisTurn.AddRange(e.Moves);
                    PlayMoveSound(e.Moves);
                    SyncBoard(animate: true);
                    break;

                case SessionEventType.Undone:
                    if (e.WholeTurn) _movesThisTurn.Clear();
                    else if (_movesThisTurn.Count > 0) _movesThisTurn.RemoveAt(_movesThisTurn.Count - 1);
                    SyncBoard(animate: true);
                    break;

                case SessionEventType.TurnEnded:
                    _audio.PlayTurnChime();
                    SyncBoard(animate: true);
                    ShowMoveTrail(e.Player);
                    break;

                case SessionEventType.DoubleOffered:
                    if (!_session.IsLocalPlayer(e.Player)) _audio.PlayTurnChime();
                    if (_session.MustAnswerDouble) _hud.ShowDoubleOffer(_session.NameOf(e.Player), State.DoublingCube * 2, HintsAllowed);
                    break;

                case SessionEventType.DoubleTaken:
                    _hud.HideDoubleOffer();
                    SyncBoard(animate: true);
                    break;

                case SessionEventType.GameOver:
                    HandleGameOver(e);
                    break;

                case SessionEventType.Jumped:
                    ClearMoveTrail();
                    SyncBoard(animate: true);
                    break;

                case SessionEventType.Updated:
                    SyncBoard(animate: true);
                    break;

                case SessionEventType.Refused:
                    _boardView.ReturnDroppedChecker();
                    break;

                case SessionEventType.ConnectionLost:
                    _hud.CloseNonBlockingModals();
                    _boardView.ReturnDroppedChecker();
                    break;

                case SessionEventType.MatchAborted:
                    if (_session is OnlineSession ended) ClearMatch(ended.RoomCode);
                    _hud.CloseNonBlockingModals();
                    bool isVictory = e.IsMatchWon && _session.IsLocalPlayer(e.Player);
                    if (isVictory)
                    {
                        _audio.PlayVictory();
                        _celebration.Play();
                    }
                    _hud.ShowConnectionDialog(isVictory ? "YOU WIN THE MATCH!" : "MATCH ENDED", e.Message, LeaveLabel);
                    RefreshTurnState();
                    return;
            }

            RefreshTurnState();
            ShowDecisionOnScreen();
            if (!string.IsNullOrEmpty(e.Message))
            {
                _hud.ShowToast(e.Message, messageTime);
            }
            else if (e.Type == SessionEventType.Moved && CanAct && _legalMoves.Count == 0 && State.RemainingDice.Count > 0)
            {
                _hud.ShowToast("No more legal moves. End your turn.", 2.2f);
            }
        }

        private void ShowGame()
        {
            StopGameOverDelay();
            ClearMoveTrail();
            _hud.CloseNonBlockingModals();
            _hud.HideConnectionDialog();
            _hud.ShowMatchHUD();
            SyncBoard(animate: false);
        }

        private void AnimateRoll()
        {
            _audio.PlayDiceRoll();
            _boardView.PlayDiceRollAnimation(State.Dice[0], State.Dice[1]);
        }

        private void HandleGameOver(SessionEvent e)
        {
            SyncBoard(animate: true);
            _hud.HideDoubleOffer();
            if (e.Repeated)
            {
                ShowGameResult();
                return;
            }

            _hud.HidePauseMenu();
            _hud.HideConfirm();
            if (_session.IsLocalPlayer(e.Player))
            {
                _audio.PlayVictory();
                _celebration.Play();
            }
            else
            {
                _audio.PlayTurnChime();
            }
            StopGameOverDelay();
            _gameOverCoroutine = StartCoroutine(ShowGameOverAfterDelay());
        }

        /// <summary>Leaves a moment to see the final position before covering it with the result.</summary>
        private IEnumerator ShowGameOverAfterDelay()
        {
            yield return new WaitForSeconds(GameOverDelay);
            ShowGameResult();

            if (!_session.Match.IsOver || _session is WatchSession) yield break;

            WinInfo win = State.Winner.Value;
            AnalyticsService.Instance.TrackMatchEnd(AnalyticsMode, win.Winner.ToString(), win.Type.ToString(), _session.MoveCount);
            AdsService.Instance.ShowPostMatchInterstitialIfAllowed();
        }

        private void ShowGameResult()
        {
            WinInfo win = State.Winner.Value;
            _hud.ShowGameOver(win, _session.Match, _session.NameOf(win.Winner),
                _session.NameOf(PlayerColor.White), _session.NameOf(PlayerColor.Black), canReplay: _session.LastRecord != null, isWatching: _session is WatchSession, matchLoss: _session.MatchLoss);
        }

        private void StopGameOverDelay()
        {
            if (_gameOverCoroutine != null) StopCoroutine(_gameOverCoroutine);
            _gameOverCoroutine = null;
        }

        private string AnalyticsMode => _session.Mode == GameMode.VsAI ? "vs_ai"
                                      : _session.Mode == GameMode.OnlineMultiplayer ? "online"
                                      : "local";

        private void TrackMatchStart()
        {
            string detail = _session is ComputerSession computer ? ComputerLevel.StatisticsName(computer.Level)
                          : _session.Mode == GameMode.OnlineMultiplayer ? "multiplayer"
                          : "none";
            AnalyticsService.Instance.TrackMatchStart(AnalyticsMode, detail);
        }

        // ------------------------------------------------------------------
        // Buttons
        // ------------------------------------------------------------------

        private void HandleRollClicked()
        {
            if (CanAct && State.Phase == TurnPhase.WaitingForRoll) _session.Roll();
        }

        private void HandleUndoClicked()
        {
            if (!CanAct || State.Phase != TurnPhase.Moving || !_session.CanUndo) return;
            _audio.PlayUiClick();
            _session.Undo();
        }

        private void HandleEndTurnClicked()
        {
            if (!CanAct || State.Phase != TurnPhase.Moving) return;

            if (_legalMoves.Count > 0) _hud.ShowToast("You must play all legal dice before ending your turn.", 2f);
            else _session.EndTurn();
        }

        private void HandleDoubleClicked()
        {
            if (!CanAct || !BackgammonRules.CanOfferDouble(State, State.CurrentTurn)) return;
            _audio.PlayUiClick();
            _session.OfferDouble();
        }

        private void HandleDoubleResponse(bool accept)
        {
            _audio.PlayUiClick();
            _hud.HideDoubleOffer();
            ClearHint();
            if (_session != null && _session.MustAnswerDouble) _session.RespondDouble(accept);
        }

        private void HandleResignRequested()
        {
            if (_session == null || _session is ReplaySession || _session is WatchSession || State.Phase == TurnPhase.GameOver) return;

            string winner = _session.NameOf(_session.Resigner.Opponent());
            int points = State.DoublingCube;
            _hud.ShowConfirm("RESIGN GAME?", $"{winner} will score {points} point{(points == 1 ? "" : "s")}.", "RESIGN", () =>
            {
                if (_session != null && State.Phase != TurnPhase.GameOver) _session.Resign();
            });
        }

        private void HandleContinueClicked()
        {
            _audio.PlayUiClick();
            _hud.HideGameOver();
            _session?.Continue();
        }

        private void HandleReplayStep(int direction)
        {
            (_session as ReplaySession)?.Step(direction);
        }

        private void HandleReplayPlayPause()
        {
            _audio.PlayUiClick();
            (_session as ReplaySession)?.TogglePlaying();
        }

        private void HandleReplaySeek(int stop)
        {
            (_session as ReplaySession)?.JumpTo(stop);
        }

        // ------------------------------------------------------------------
        // Board Input
        // ------------------------------------------------------------------

        /// <summary>The dice roll when it's time to, and afterwards swap order to choose which one a quick move uses.</summary>
        private void HandleDiceClicked()
        {
            if (State.Phase == TurnPhase.WaitingForRoll)
            {
                HandleRollClicked();
                return;
            }

            if (!CanMoveCheckers() || State.RemainingDice.Count != 2 || State.Dice[0] == State.Dice[1]) return;
            State.SwapDice();
            _audio.PlayUiClick();
            SyncBoard(animate: false);
            RefreshTurnState();
        }

        private bool CanMoveCheckers()
        {
            return CanAct && State.Phase == TurnPhase.Moving && !_hud.IsAnyModalOpen();
        }

        private void HandleBoardLocationClicked(int location)
        {
            if (!CanMoveCheckers()) return;

            // Clicking an already-selected checker plays it with the left die, or the other one if that can't move it
            if (_selectedFrom == location)
            {
                Move? quickMove = FindQuickMoveFrom(location);
                if (quickMove.HasValue) PlayRoute(new List<Move> { quickMove.Value });
                else Deselect();
                return;
            }

            // If a source is selected, check if clicked location is a valid destination
            if (_selectedFrom.HasValue)
            {
                List<Move> route = FindSelectedRouteTo(location);
                if (route != null)
                {
                    PlayRoute(route);
                    return;
                }
            }

            // Otherwise, check if clicked location is a valid source
            if (HasMoveFrom(location))
            {
                _audio.PlayUiClick();
                SelectSource(location);
            }
            else
            {
                int? from = _selectedFrom;
                if (from.HasValue) Deselect();
                ExplainIllegalMove(from, location);
            }
        }

        private void HandleDragStarted(int from)
        {
            if (!CanMoveCheckers() || !HasMoveFrom(from)) return;
            SelectSource(from);
        }

        private void HandleCheckerDropped(int from, int? to)
        {
            List<Move> route = CanMoveCheckers() && _selectedFrom == from && to.HasValue
                ? FindSelectedRouteTo(to.Value)
                : null;

            if (route != null)
            {
                PlayRoute(route);
                return;
            }

            _boardView.ReturnDroppedChecker();
            Deselect();
            if (to.HasValue && to != from) ExplainIllegalMove(from, to.Value);
        }

        private void SelectSource(int from)
        {
            _selectedFrom = from;
            _selectedRoutes = BackgammonRules.GetCheckerRoutes(State, from);
            _boardView.SetHighlights(from, _legalMoves, State.CurrentTurn, _selectedRoutes);
        }

        private void Deselect()
        {
            _selectedFrom = null;
            _boardView.SetHighlights(null, _legalMoves, State.CurrentTurn);
        }

        private void PlayRoute(List<Move> route)
        {
            // No more input until the session reports the move, which online takes a moment.
            _selectedFrom = null;
            _legalMoves.Clear();
            _boardView.SetHighlights(null, null, State.CurrentTurn);
            _session.Play(route);
        }

        private bool HasMoveFrom(int from)
        {
            for (int i = 0; i < _legalMoves.Count; i++)
            {
                if (_legalMoves[i].From == from) return true;
            }
            return false;
        }

        private List<Move> FindSelectedRouteTo(int to)
        {
            for (int i = 0; i < _selectedRoutes.Count; i++)
            {
                List<Move> route = _selectedRoutes[i];
                if (route[route.Count - 1].To == to) return route;
            }
            return null;
        }

        private Move? FindQuickMoveFrom(int from)
        {
            Move? other = null;
            for (int i = 0; i < _legalMoves.Count; i++)
            {
                Move m = _legalMoves[i];
                if (m.From != from) continue;
                if (m.DieUsed == State.Dice[0]) return m;
                other = m;
            }
            return other;
        }

        private void HandleKeyboardShortcuts()
        {
            Keyboard kb = Keyboard.current;
            if (kb == null) return;

            if (kb.escapeKey.wasPressedThisFrame && _hud.IsAnyModalOpen())
            {
                _hud.GoBack();
                return;
            }

            if (_session == null || _hud.IsAnyModalOpen()) return;

            if (kb.escapeKey.wasPressedThisFrame)
            {
                _hud.ShowPauseMenu();
            }
            else if (_session is ReplaySession replay)
            {
                if (kb.spaceKey.wasPressedThisFrame) HandleReplayPlayPause();
                else if (kb.leftArrowKey.wasPressedThisFrame) replay.Step(-1);
                else if (kb.rightArrowKey.wasPressedThisFrame) replay.Step(1);
            }
            else if (_session is TutorialSession)
            {
                if (kb.spaceKey.wasPressedThisFrame || kb.enterKey.wasPressedThisFrame || kb.numpadEnterKey.wasPressedThisFrame) HandleLessonPrimary();
            }
            else if (_session is PuzzleSession)
            {
                HandlePuzzleKeys(kb);
            }
            else if (kb.spaceKey.wasPressedThisFrame)
            {
                // Space does whichever comes next: roll, or end the turn.
                if (State.Phase == TurnPhase.WaitingForRoll) HandleRollClicked();
                else if (_legalMoves.Count == 0) HandleEndTurnClicked();
            }
            else if (kb.hKey.wasPressedThisFrame)
            {
                HandleHintClicked();
            }
            else if (kb.zKey.wasPressedThisFrame)
            {
                HandleUndoClicked();
            }
            else if (kb.enterKey.wasPressedThisFrame || kb.numpadEnterKey.wasPressedThisFrame)
            {
                HandleEndTurnClicked();
            }
        }

        // ------------------------------------------------------------------
        // Drawing
        // ------------------------------------------------------------------

        private void UpdateSession()
        {
            if (_session == null) return;

            // A replay waits while something covers the board; a live match can't.
            if (!(_session is ReplaySession) || !_hud.IsAnyModalOpen()) _session.Tick(Time.unscaledDeltaTime);

            _hud.SetNotice(_reviewNotice ?? _session.Notice);
            ShowClock();
            string reconnecting = _session.ReconnectingMessage;
            if (reconnecting != null) _hud.ShowConnectionDialog("CONNECTION LOST", reconnecting, LeaveLabel);
        }

        private void ShowClock()
        {
            MatchClock clock = _session.Clock;
            float now = Time.realtimeSinceStartup;
            _hud.ShowClock(clock, now);

            bool mustHurry = clock != null && clock.IsShort(now) && _session.IsLocalPlayer(clock.Running.Value);
            if (mustHurry && !_wasToldToHurry)
            {
                _audio.PlayTurnChime();
                _hud.ShowToast("You're almost out of time!", 4f);
            }
            _wasToldToHurry = mustHurry;
        }

        /// <summary>Redraws the board from the side of whoever should be sitting at the bottom.</summary>
        private void SyncBoard(bool animate)
        {
            _boardView.SetFlipped(IsBlackAtBottom());
            _boardView.SyncBoard(State, animate);
        }

        private bool IsBlackAtBottom()
        {
            return _flipBoardForBlack && _session != null && _session.NearSide == PlayerColor.Black;
        }

        private void RefreshTurnState()
        {
            bool canAct = CanAct;
            bool isMoving = State.Phase == TurnPhase.Moving;
            _legalMoves = isMoving && canAct ? BackgammonRules.GetLegalMoves(State) : new List<Move>();
            _boardView.SetHighlights(_selectedFrom, _legalMoves, State.CurrentTurn);

            var replay = _session as ReplaySession;
            _hud.UpdateMatchHUD(new MatchHudModel
            {
                State = State,
                Match = _session.Match,
                WhiteName = _session.NameOf(PlayerColor.White),
                BlackName = _session.NameOf(PlayerColor.Black),
                WhiteFullName = _session.FullNameOf(PlayerColor.White),
                BlackFullName = _session.FullNameOf(PlayerColor.Black),
                BlackAtBottom = IsBlackAtBottom(),
                IsLocalTurn = canAct,
                CanUndo = isMoving && _session.CanUndo,
                CanEndTurn = isMoving && _legalMoves.Count == 0,
                OffersHints = HintsAllowed || replay != null,
                CanHint = canAct && (!isMoving || _legalMoves.Count > 0),
                CanDouble = BackgammonRules.CanOfferDouble(State, State.CurrentTurn),
                Replay = replay == null ? null : new ReplayHudModel
                {
                    Stop = replay.Stop,
                    LastStop = replay.LastStop,
                    IsPlaying = replay.IsPlaying,
                    CanReview = _reviewCoroutine == null
                },
                Lesson = DescribeLesson() ?? DescribePuzzle(),
                IsOnline = _session is OnlineSession,
                IsWatching = _session is WatchSession,
                WatcherCount = _session is ServerSession served ? served.OtherWatchers : 0
            });
            ShowLessonOnBoard();
            ShowPuzzleOnBoard();
        }

        private void ClearMoveTrail()
        {
            _movesThisTurn.Clear();
            _boardView.ClearLastMoves();
        }

        /// <summary>Hands the finished turn's moves to the board, so the next player can see what changed.</summary>
        private void ShowMoveTrail(PlayerColor mover)
        {
            _boardView.ShowLastMoves(_movesThisTurn, mover);
            _movesThisTurn.Clear();
        }

        /// <summary>Makes one sound for the whole route: the hit, if there was one.</summary>
        private void PlayMoveSound(IReadOnlyList<Move> route)
        {
            Move move = route[route.Count - 1];
            for (int i = 0; i < route.Count; i++)
            {
                if (route[i].IsHit) move = route[i];
            }

            if (move.IsHit) _audio.PlayHit();
            else if (move.IsBearOff) _audio.PlayBearOff();
            else _audio.PlayCheckerMove();
        }
    }
}
