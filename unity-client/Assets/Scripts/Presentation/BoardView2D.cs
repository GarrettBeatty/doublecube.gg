using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem;
using DoubleCube.Core;

namespace DoubleCube.Presentation
{
    /// <summary>
    /// Luxury 2D tabletop Backgammon board presentation built with crisp SDF sprites,
    /// walnut-and-brass framing, woven emerald baize, 30 turned checkers with soft drop
    /// shadows, stack count badges, bouncy 2D dice, sliding brass doubling cube,
    /// glowing legal-move highlights, drag-and-drop with a move-path preview, and New Input System picking.
    /// </summary>
    public class BoardView2D : MonoBehaviour
    {
        // ------------------------------------------------------------------
        // 16:9 Orthographic World Layout (fits cleanly inside orthoSize = 5.4f)
        // Outer frame: 13.74w x 8.00h centered at (0, -0.05) -> Y in [-4.05, +3.95]
        // Leaves generous HUD clearance at top (+4.6..+5.4) and bottom (-5.4..-4.6).
        // ------------------------------------------------------------------
        private const float BoardCenterY = -0.05f;
        private const float FrameWidth = 13.74f;
        private const float FrameHeight = 8.00f;
        private const float RailX = 0.46f;
        private const float RailY = 0.48f;

        private const float PointWidth = 0.90f;
        private const float HalfBoardWidth = 6f * PointWidth; // 5.40
        private const float BarWidth = 0.70f;
        private const float TrayDividerWidth = 0.32f;
        private const float TrayWidth = 1.00f;

        private const float InnerHeight = FrameHeight - 2f * RailY; // 7.04
        private const float HalfInnerH = InnerHeight * 0.5f;        // 3.52
        private const float PointLength = 3.08f;

        private const float CheckerDiameter = 0.76f;
        private const float CheckerRadius = CheckerDiameter * 0.5f; // 0.38
        private const float CheckerSpacingY = 0.59f;
        private const int MaxVisiblePointStack = 5;
        private const int MaxVisibleBarStack = 3;

        private const float LeftRailOuterX = -FrameWidth * 0.5f;                        // -6.87
        private const float LeftHalfMinX = LeftRailOuterX + RailX;                      // -6.41
        private const float LeftHalfMaxX = LeftHalfMinX + HalfBoardWidth;               // -1.01
        private const float BarCenterX = LeftHalfMaxX + BarWidth * 0.5f;                // -0.66
        private const float RightHalfMinX = LeftHalfMaxX + BarWidth;                    // -0.31
        private const float RightHalfMaxX = RightHalfMinX + HalfBoardWidth;             // +5.09
        private const float TrayDividerCenterX = RightHalfMaxX + TrayDividerWidth * 0.5f; // +5.25
        private const float TrayCenterX = RightHalfMaxX + TrayDividerWidth + TrayWidth * 0.5f; // +5.91
        private const float DoublingCubeX = LeftRailOuterX - 0.80f;                     // -7.67

        // Sorting order layers (strictly separated to prevent any Z-fighting)
        private const int SortTabletop = -10;
        private const int SortFrameShadow = -2;
        private const int SortBoardFrame = 0;
        private const int SortBrassTrim = 2;
        private const int SortFelt = 3;
        private const int SortBarAndDivider = 4;
        private const int SortPoints = 5;
        private const int SortPointNumbers = 6;
        private const int SortHoverHighlight = 7;
        private const int SortHighlights = 8;
        private const int SortCheckerShadowBase = 10;
        private const int SortCheckerBase = 12;
        private const int SortCheckerAnimatingShadow = 24;
        private const int SortCheckerAnimating = 25;
        private const int SortLastMove = 21;
        private const int SortPathPreview = 27;
        private const int SortBadgeBg = 29;
        private const int SortBadgeText = 30;
        private const int SortDiceShadow = 34;
        private const int SortDice = 35;
        private const int SortCubeShadow = 34;
        private const int SortCube = 35;
        private const int SortCubeText = 36;
        private const int SortCheckerHeldShadow = 40;
        private const int SortCheckerHeld = 41;

        private const float MoveArcHeight = 0.72f;
        private const float DropArcHeight = 0.08f;
        private const float HitDelay = 0.17f;
        private const float DragThreshold = 0.18f;
        private const float HeldCheckerTimeout = 1.5f;
        private const float CubeScale = 0.84f;
        private const float CubeOnBarScale = 0.62f;

        // World size kept in view: the board alone, or with room for the cube beside it.
        private static readonly Vector2 BoardExtent = new Vector2(FrameWidth + 0.20f, FrameHeight + 0.20f);
        private static readonly Vector2 BoardWithCubeExtent = new Vector2(FrameWidth + 3.0f, FrameHeight + 0.20f);

        public event Action<int> OnLocationClicked;
        public event Action OnDiceClicked;
        public event Action OnCubeClicked;

        /// <summary>A checker was picked up from this location. The listener selects it via SetHighlights to allow the drag.</summary>
        public event Action<int> OnDragStarted;

        /// <summary>
        /// A dragged checker was dropped (from, to); "to" is null off the board. The checker stays where it was
        /// dropped until the next SyncBoard or <see cref="ReturnDroppedChecker"/>.
        /// </summary>
        public event Action<int, int?> OnCheckerDropped;

        private Transform _boardRoot;
        private bool _built;

        private readonly List<CheckerVisual> _whiteCheckers = new List<CheckerVisual>(15);
        private readonly List<CheckerVisual> _blackCheckers = new List<CheckerVisual>(15);

        private readonly StackBadge[] _pointBadges = new StackBadge[24];
        private StackBadge _whiteBarBadge;
        private StackBadge _blackBarBadge;

        private readonly HighlightRing[] _pointHighlights = new HighlightRing[24];
        private HighlightRing _whiteBarHighlight;
        private HighlightRing _blackBarHighlight;
        private HighlightRing _whiteOffHighlight;
        private HighlightRing _blackOffHighlight;
        private HighlightRing _hoverHighlight;

        // 2D Dice
        private DieVisual _die1;
        private DieVisual _die2;
        private bool _diceAnimating;
        private float _diceAnimTimer;
        private const float DiceAnimDuration = 0.54f;
        private float _diceFaceCycleTimer;
        private int _diceTargetVal1 = 1;
        private int _diceTargetVal2 = 1;

        // Brass Doubling Cube
        private Transform _cubeRoot;
        private SpriteRenderer _cubeRenderer;
        private TextMesh _cubeText;
        private Vector3 _cubeTargetPos;

        private PlayerColor _activePlayer = PlayerColor.White;
        private int? _selectedFrom;
        private BoardState _lastState;
        private readonly HashSet<int> _interactiveLocations = new HashSet<int>();
        private readonly HashSet<int> _sourceLocations = new HashSet<int>();
        private readonly Dictionary<int, List<Move>> _routesByDestination = new Dictionary<int, List<Move>>();

        // Flipped = Black's home board sits at the bottom right instead of White's.
        private bool _flipped;

        // Pointer press, drag, and drop
        private int? _pressLocation;
        private Vector2 _pressWorld;
        private InputAction _mousePress;
        private bool _mousePressPending;
        private Vector2 _mousePressScreen;
        private Vector2 _dragWorld;
        private CheckerVisual _dragChecker;
        private CheckerVisual _droppedChecker;
        private float _droppedTimer;

        private MovePathRenderer _pathPreview;
        private int? _previewedDestination;
        private MovePathRenderer _lastMovePath;
        private MovePathRenderer _hintPath;

        // Camera framing
        private Rect _fittedRect;
        private Vector2 _fittedScreen;
        private bool _cubeOnBar;

        private class CheckerVisual
        {
            public Transform Root;
            public SpriteRenderer Body;
            public SpriteRenderer Shadow;
            public Vector3 StartPos;
            public Vector3 TargetPos;
            public Vector3 TargetScale;
            public float AnimTime;
            public float AnimDuration;
            public float ArcHeight;
            public bool IsAnimating;
            public int LogicalLocation;
            public int BaseSortOrder;
            public bool IsTopOfStack;
            public bool IsBorneOff;
        }

        private class StackBadge
        {
            public GameObject Root;
            public SpriteRenderer Bg;
            public TextMesh Label;
        }

        private class HighlightRing
        {
            public GameObject Root;
            public SpriteRenderer Renderer;
            public float BaseScale;
        }

        private class DieVisual
        {
            public Transform Root;
            public SpriteRenderer Body;
            public SpriteRenderer Shadow;
            public Vector3 StartPos;
            public Vector3 EndPos;
            public float TargetAngle;
            public float SpinDir;
            public int CurrentValue;
        }

        private enum LocationKind
        {
            Point,
            BottomBar,
            TopBar,
            BottomOff,
            TopOff,
            Dice,
            Cube
        }

        private class BoardLocationCollider2D : MonoBehaviour
        {
            public LocationKind Kind;
            /// <summary>Point index in the unflipped layout (points only).</summary>
            public int Index;
        }

        private void Awake()
        {
            // Runs as each input event is processed, so a trackpad tap or quick flick that
            // starts and ends within one frame is still seen, at the position where it began.
            _mousePress = new InputAction("MousePress", InputActionType.Button, "<Mouse>/leftButton");
            _mousePress.started += _ =>
            {
                _mousePressPending = true;
                _mousePressScreen = Mouse.current.position.ReadValue();
            };

            BuildBoardIfNeeded();
        }

        private void OnEnable()
        {
            _mousePress.Enable();
        }

        private void OnDisable()
        {
            _mousePress.Disable();
            _mousePressPending = false;
        }

        public void BuildBoardIfNeeded()
        {
            if (_built) return;
            _built = true;

            Camera cam = Camera.main;
            if (cam != null)
            {
                cam.backgroundColor = Palette.GroundWarm;
            }

            var rootGo = new GameObject("BackgammonBoard2D");
            rootGo.transform.SetParent(transform, false);
            rootGo.transform.localPosition = Vector3.zero;
            _boardRoot = rootGo.transform;

            BuildTabletopAndFrame();
            BuildPointsNumbersAndColliders();
            BuildCheckers();
            BuildStackBadges();
            BuildDice();
            BuildDoublingCube();
            BuildHighlights();
            _pathPreview = new MovePathRenderer("PathPreview", _boardRoot, SortPathPreview, BoardCenterY);
            _lastMovePath = new MovePathRenderer("LastMove", _boardRoot, SortLastMove, BoardCenterY);
            _hintPath = new MovePathRenderer("Hint", _boardRoot, SortPathPreview, BoardCenterY);

            var defaultState = new BoardState();
            defaultState.ResetStandard();
            SyncBoard(defaultState, animate: false);
        }

        /// <summary>Shows the board from Black's side. Call before SyncBoard and SetHighlights, which redraw it.</summary>
        public void SetFlipped(bool flipped)
        {
            BuildBoardIfNeeded();
            _flipped = flipped;
        }

        public void SyncBoard(BoardState state, bool animate = true)
        {
            BuildBoardIfNeeded();
            if (state == null) return;

            CancelDrag();
            HidePathPreview();

            _lastState = state.Clone();
            _activePlayer = state.CurrentTurn;

            // Compute target slots for all 15 White checkers
            var whiteTargets = new List<CheckerTarget>(15);
            for (int p = 0; p < 24; p++)
            {
                int count = state.CountAt(p, PlayerColor.White);
                for (int i = 0; i < count; i++)
                {
                    int visualSlot = Mathf.Min(i, MaxVisiblePointStack - 1);
                    whiteTargets.Add(new CheckerTarget
                    {
                        Pos = GetPointCheckerPosition(p, visualSlot),
                        Scale = new Vector3(CheckerDiameter, CheckerDiameter, 1f),
                        Location = p,
                        SortOrder = SortCheckerBase + visualSlot + (i >= MaxVisiblePointStack ? 1 : 0),
                        IsTop = i == count - 1,
                        IsOff = false
                    });
                }
            }
            for (int i = 0; i < state.WhiteBar; i++)
            {
                int visualSlot = Mathf.Min(i, MaxVisibleBarStack - 1);
                whiteTargets.Add(new CheckerTarget
                {
                    Pos = GetBarCheckerPosition(PlayerColor.White, visualSlot),
                    Scale = new Vector3(CheckerDiameter * 0.90f, CheckerDiameter * 0.90f, 1f),
                    Location = Move.WhiteBar,
                    SortOrder = SortCheckerBase + visualSlot + (i >= MaxVisibleBarStack ? 1 : 0),
                    IsTop = i == state.WhiteBar - 1,
                    IsOff = false
                });
            }
            for (int i = 0; i < state.WhiteOff; i++)
            {
                whiteTargets.Add(new CheckerTarget
                {
                    Pos = GetOffCheckerPosition(PlayerColor.White, i),
                    Scale = new Vector3(CheckerDiameter * 0.96f, CheckerDiameter * 0.30f, 1f),
                    Location = Move.WhiteOff,
                    SortOrder = SortCheckerBase + Mathf.Min(i, 12),
                    IsTop = false,
                    IsOff = true
                });
            }

            // Compute target slots for all 15 Black checkers
            var blackTargets = new List<CheckerTarget>(15);
            for (int p = 0; p < 24; p++)
            {
                int count = state.CountAt(p, PlayerColor.Black);
                for (int i = 0; i < count; i++)
                {
                    int visualSlot = Mathf.Min(i, MaxVisiblePointStack - 1);
                    blackTargets.Add(new CheckerTarget
                    {
                        Pos = GetPointCheckerPosition(p, visualSlot),
                        Scale = new Vector3(CheckerDiameter, CheckerDiameter, 1f),
                        Location = p,
                        SortOrder = SortCheckerBase + visualSlot + (i >= MaxVisiblePointStack ? 1 : 0),
                        IsTop = i == count - 1,
                        IsOff = false
                    });
                }
            }
            for (int i = 0; i < state.BlackBar; i++)
            {
                int visualSlot = Mathf.Min(i, MaxVisibleBarStack - 1);
                blackTargets.Add(new CheckerTarget
                {
                    Pos = GetBarCheckerPosition(PlayerColor.Black, visualSlot),
                    Scale = new Vector3(CheckerDiameter * 0.90f, CheckerDiameter * 0.90f, 1f),
                    Location = Move.BlackBar,
                    SortOrder = SortCheckerBase + visualSlot + (i >= MaxVisibleBarStack ? 1 : 0),
                    IsTop = i == state.BlackBar - 1,
                    IsOff = false
                });
            }
            for (int i = 0; i < state.BlackOff; i++)
            {
                blackTargets.Add(new CheckerTarget
                {
                    Pos = GetOffCheckerPosition(PlayerColor.Black, i),
                    Scale = new Vector3(CheckerDiameter * 0.96f, CheckerDiameter * 0.30f, 1f),
                    Location = Move.BlackOff,
                    SortOrder = SortCheckerBase + Mathf.Min(i, 12),
                    IsTop = false,
                    IsOff = true
                });
            }

            AssignCheckerTargets(_whiteCheckers, whiteTargets, animate, _droppedChecker);
            AssignCheckerTargets(_blackCheckers, blackTargets, animate, _droppedChecker);
            _droppedChecker = null;

            UpdateStackBadges(state);
            UpdateDoublingCubeState(state, animate);
            UpdateDiceState(state);
        }

        /// <summary>
        /// Highlights movable checkers, or, once one is selected, everywhere it can go. "routes" lists the ways the
        /// selected checker can travel (see BackgammonRules.GetCheckerRoutes), including moves that use several dice.
        /// </summary>
        public void SetHighlights(int? selectedFrom, List<Move> legalMoves, PlayerColor activePlayer, List<List<Move>> routes = null)
        {
            BuildBoardIfNeeded();
            _selectedFrom = selectedFrom;
            _activePlayer = activePlayer;

            if (_dragChecker != null && selectedFrom != _pressLocation)
                CancelDrag();

            HideAllHighlights();
            HidePathPreview();
            _lastMovePath.SetVisible(!selectedFrom.HasValue);
            _interactiveLocations.Clear();
            _sourceLocations.Clear();
            _routesByDestination.Clear();

            if (legalMoves == null || legalMoves.Count == 0) return;

            for (int i = 0; i < legalMoves.Count; i++)
            {
                _sourceLocations.Add(legalMoves[i].From);
            }

            if (!selectedFrom.HasValue)
            {
                foreach (int src in _sourceLocations)
                {
                    _interactiveLocations.Add(src);
                    ShowHighlight(src, Palette.HighlightSelect);
                }
                return;
            }

            _interactiveLocations.Add(selectedFrom.Value);
            ShowHighlight(selectedFrom.Value, Palette.HighlightSelect);

            if (routes == null) return;
            for (int i = 0; i < routes.Count; i++)
            {
                List<Move> route = routes[i];
                Move last = route[route.Count - 1];
                _routesByDestination[last.To] = route;
                _interactiveLocations.Add(last.To);

                // Destinations that need more than one die are shown fainter than single-die moves.
                Color col = last.IsHit ? Palette.HighlightDanger : Palette.HighlightValid;
                ShowHighlight(last.To, WithAlpha(col, route.Count > 1 ? 0.5f : 1f));
            }
        }

        /// <summary>Points out places on the board. They stay until the highlights are next set.</summary>
        public void ShowMarks(IReadOnlyList<int> points)
        {
            for (int i = 0; i < points.Count; i++) ShowHighlight(points[i], Palette.HighlightSelect);
        }

        /// <summary>Sends a checker the player just dropped back to where it came from.</summary>
        public void ReturnDroppedChecker()
        {
            _droppedChecker = null;
        }

        public void PlayDiceRollAnimation(int d1, int d2)
        {
            BuildBoardIfNeeded();
            _diceTargetVal1 = Mathf.Clamp(d1, 1, 6);
            _diceTargetVal2 = Mathf.Clamp(d2, 1, 6);

            _die1.Root.gameObject.SetActive(true);
            _die2.Root.gameObject.SetActive(true);

            GetDiceRestPositions(_activePlayer, out Vector3 end1, out Vector3 end2);
            _die1.EndPos = end1;
            _die2.EndPos = end2;

            float launchDirX = _activePlayer == PlayerColor.White ? -2.2f : 2.2f;
            _die1.StartPos = end1 + new Vector3(launchDirX, -0.75f, 0f);
            _die2.StartPos = end2 + new Vector3(launchDirX * 0.85f, 0.85f, 0f);

            _die1.TargetAngle = UnityEngine.Random.Range(-14f, 14f);
            _die2.TargetAngle = UnityEngine.Random.Range(-14f, 14f);
            _die1.SpinDir = 1f;
            _die2.SpinDir = -1.15f;

            _die1.Body.color = Palette.WhiteTint;
            _die2.Body.color = Palette.WhiteTint;

            _diceAnimTimer = 0f;
            _diceFaceCycleTimer = 0f;
            _diceAnimating = true;
        }

        // ------------------------------------------------------------------
        // Update Loop: Animations, Hover & Input
        // ------------------------------------------------------------------

        private void Update()
        {
            if (!_built) return;

            UpdateCheckerAnimations();
            UpdateDiceAnimation();
            UpdateDoublingCubeMotion();
            UpdateHighlightPulse();
            HandlePointer();
        }

        /// <summary>
        /// Frames the board inside a screen rectangle (in pixels). When there is no room beside the board,
        /// the doubling cube sits on the bar instead.
        /// </summary>
        public void FitToScreenRect(Rect rect, bool cubeOnBar)
        {
            BuildBoardIfNeeded();
            Camera cam = Camera.main;
            if (cam == null || rect.width <= 1f || rect.height <= 1f) return;

            var screen = new Vector2(cam.pixelWidth, cam.pixelHeight);
            if (rect == _fittedRect && screen == _fittedScreen && cubeOnBar == _cubeOnBar) return;
            _fittedRect = rect;
            _fittedScreen = screen;

            Vector2 extent = cubeOnBar ? BoardExtent : BoardWithCubeExtent;
            float unitsPerPixel = Mathf.Max(extent.x / rect.width, extent.y / rect.height);
            Vector2 offset = (rect.center - screen * 0.5f) * unitsPerPixel;
            cam.orthographicSize = screen.y * 0.5f * unitsPerPixel;
            cam.transform.position = new Vector3(-offset.x, BoardCenterY - offset.y, cam.transform.position.z);

            _cubeOnBar = cubeOnBar;
            if (_lastState != null) UpdateDoublingCubeState(_lastState, animate: false);
        }

        /// <summary>Marks the moves the previous player made, until the board is told otherwise.</summary>
        public void ShowLastMoves(List<Move> moves, PlayerColor mover)
        {
            BuildBoardIfNeeded();
            DrawMoves(_lastMovePath, moves, mover, WithAlpha(Palette.BrassBright, 0.7f), WithAlpha(Palette.HighlightDanger, 0.7f));
        }

        /// <summary>Draws a suggested play.</summary>
        public void ShowHint(List<Move> moves, PlayerColor mover)
        {
            BuildBoardIfNeeded();
            // The last move's arrows would only be confusing next to these.
            _lastMovePath.Clear();
            DrawMoves(_hintPath, moves, mover, Palette.HighlightValid, Palette.HighlightValid);
        }

        // While set, the last move's path belongs to the comparison
        private bool _isComparing;

        /// <summary>Draws the best play, and under it what was played instead when that is given.</summary>
        public void ShowComparison(List<Move> best, List<Move> played, PlayerColor mover)
        {
            ShowHint(best, mover);
            if (played == null) return;
            DrawMoves(_lastMovePath, played, mover, Palette.HighlightDanger, Palette.HighlightDanger);
            _isComparing = true;
        }

        public void ClearHint()
        {
            _hintPath?.Clear();
            if (_isComparing) _lastMovePath.Clear();
            _isComparing = false;
        }

        private void DrawMoves(MovePathRenderer path, List<Move> moves, PlayerColor mover, Color moveColor, Color hitColor)
        {
            path.Clear();
            for (int i = 0; i < moves.Count; i++)
            {
                Move move = moves[i];
                Color color = move.IsHit ? hitColor : moveColor;
                Vector3 end = GetRestingPosition(move.To, mover);
                bool continues = i + 1 < moves.Count && moves[i + 1].From == move.To;
                path.AddLeg(GetRestingPosition(move.From, mover), end, color, withArrow: !continues);
                if (continues) path.AddStop(end, color);
            }
        }

        public void ClearLastMoves()
        {
            _lastMovePath?.Clear();
        }

        private void UpdateCheckerAnimations()
        {
            float dt = Time.deltaTime;
            if (_droppedChecker != null)
            {
                _droppedTimer -= dt;
                if (_droppedTimer <= 0f) _droppedChecker = null;
            }

            float pulse = Mathf.Sin(Time.time * 5.2f) * 0.04f + 0.07f;

            UpdateCheckerList(_whiteCheckers, PlayerColor.White, dt, pulse);
            UpdateCheckerList(_blackCheckers, PlayerColor.Black, dt, pulse);
        }

        private void UpdateCheckerList(List<CheckerVisual> list, PlayerColor color, float dt, float pulse)
        {
            bool isColorActive = color == _activePlayer;

            for (int i = 0; i < list.Count; i++)
            {
                CheckerVisual cv = list[i];
                if (cv.Root == null) continue;

                if (cv == _dragChecker || cv == _droppedChecker)
                {
                    UpdateHeldChecker(cv, dt);
                }
                else if (cv.IsAnimating)
                {
                    cv.AnimTime += dt;
                    float u = Mathf.Clamp01(cv.AnimTime / cv.AnimDuration);
                    float smooth = u * u * (3f - 2f * u);
                    float arc = Mathf.Sin(u * Mathf.PI);

                    Vector3 pos = Vector3.Lerp(cv.StartPos, cv.TargetPos, smooth);
                    pos.y += arc * cv.ArcHeight;
                    cv.Root.localPosition = pos;

                    float scaleLift = 1f + arc * 0.16f;
                    cv.Root.localScale = cv.TargetScale * scaleLift;

                    // Lift shadow offset during parabolic arc
                    if (cv.Shadow != null)
                    {
                        cv.Shadow.transform.localPosition = new Vector3(0.05f + arc * 0.10f, -0.06f - arc * 0.16f, 0f);
                        cv.Shadow.sortingOrder = SortCheckerAnimatingShadow;
                    }
                    cv.Body.sortingOrder = SortCheckerAnimating;

                    if (u >= 1f)
                    {
                        cv.IsAnimating = false;
                        cv.Root.localPosition = cv.TargetPos;
                        cv.Root.localScale = cv.TargetScale;
                        if (cv.Shadow != null)
                        {
                            cv.Shadow.transform.localPosition = new Vector3(0.04f, -0.05f, 0f);
                            cv.Shadow.sortingOrder = SortCheckerShadowBase;
                        }
                        cv.Body.sortingOrder = cv.BaseSortOrder;
                    }
                }
                else
                {
                    bool selectedLift = isColorActive && !cv.IsBorneOff && _selectedFrom.HasValue
                                        && cv.IsTopOfStack && cv.LogicalLocation == _selectedFrom.Value;

                    Vector3 desiredPos = cv.TargetPos;
                    Vector3 desiredScale = cv.TargetScale;

                    if (selectedLift)
                    {
                        desiredPos.y += pulse;
                        desiredScale *= (1.06f + pulse * 0.35f);
                        cv.Body.sortingOrder = SortCheckerAnimating - 1;
                        if (cv.Shadow != null)
                        {
                            cv.Shadow.transform.localPosition = new Vector3(0.07f, -0.10f, 0f);
                        }
                    }
                    else
                    {
                        cv.Body.sortingOrder = cv.BaseSortOrder;
                        if (cv.Shadow != null)
                        {
                            cv.Shadow.transform.localPosition = new Vector3(0.04f, -0.05f, 0f);
                            cv.Shadow.sortingOrder = SortCheckerShadowBase;
                        }
                    }

                    float lerpT = Mathf.Clamp01(dt * 16f);
                    cv.Root.localPosition = Vector3.Lerp(cv.Root.localPosition, desiredPos, lerpT);
                    cv.Root.localScale = Vector3.Lerp(cv.Root.localScale, desiredScale, lerpT);
                }
            }
        }

        private void UpdateHeldChecker(CheckerVisual cv, float dt)
        {
            Vector3 pointer = _boardRoot.InverseTransformPoint(new Vector3(_dragWorld.x, _dragWorld.y, _boardRoot.position.z));
            var lifted = new Vector3(CheckerDiameter * 1.12f, CheckerDiameter * 1.12f, 1f);
            cv.Root.localPosition = Vector3.Lerp(cv.Root.localPosition, pointer, Mathf.Clamp01(dt * 40f));
            cv.Root.localScale = Vector3.Lerp(cv.Root.localScale, lifted, Mathf.Clamp01(dt * 16f));
            cv.Body.sortingOrder = SortCheckerHeld;
            cv.Shadow.sortingOrder = SortCheckerHeldShadow;
            cv.Shadow.transform.localPosition = new Vector3(0.10f, -0.15f, 0f);
        }

        private void UpdateDiceAnimation()
        {
            if (_die1 == null || _die2 == null) return;

            if (_diceAnimating)
            {
                _diceAnimTimer += Time.deltaTime;
                float u = Mathf.Clamp01(_diceAnimTimer / DiceAnimDuration);
                float easeOut = 1f - Mathf.Pow(1f - u, 3f);

                // Bouncy landing curve
                float bounce = Mathf.Abs(Mathf.Sin(u * Mathf.PI * 2.5f)) * (1f - u);

                UpdateSingleDieAnim(_die1, easeOut, bounce, u);
                UpdateSingleDieAnim(_die2, easeOut, bounce * 0.85f, u);

                // Rapid face tumble during first 75% of roll
                if (u < 0.78f)
                {
                    _diceFaceCycleTimer += Time.deltaTime;
                    if (_diceFaceCycleTimer >= 0.055f)
                    {
                        _diceFaceCycleTimer = 0f;
                        int r1 = UnityEngine.Random.Range(1, 7);
                        int r2 = UnityEngine.Random.Range(1, 7);
                        _die1.Body.sprite = SpriteFactory2D.GetDieFaceSprite(r1);
                        _die2.Body.sprite = SpriteFactory2D.GetDieFaceSprite(r2);
                    }
                }
                else
                {
                    _die1.Body.sprite = SpriteFactory2D.GetDieFaceSprite(_diceTargetVal1);
                    _die2.Body.sprite = SpriteFactory2D.GetDieFaceSprite(_diceTargetVal2);
                }

                if (u >= 1f)
                {
                    _diceAnimating = false;
                    _die1.CurrentValue = _diceTargetVal1;
                    _die2.CurrentValue = _diceTargetVal2;
                    _die1.Body.sprite = SpriteFactory2D.GetDieFaceSprite(_diceTargetVal1);
                    _die2.Body.sprite = SpriteFactory2D.GetDieFaceSprite(_diceTargetVal2);
                    _die1.Root.localPosition = _die1.EndPos;
                    _die2.Root.localPosition = _die2.EndPos;
                    _die1.Root.localRotation = Quaternion.Euler(0f, 0f, _die1.TargetAngle);
                    _die2.Root.localRotation = Quaternion.Euler(0f, 0f, _die2.TargetAngle);
                    _die1.Root.localScale = new Vector3(0.76f, 0.76f, 1f);
                    _die2.Root.localScale = new Vector3(0.76f, 0.76f, 1f);
                    _die1.Shadow.transform.localPosition = new Vector3(0.05f, -0.06f, 0f);
                    _die2.Shadow.transform.localPosition = new Vector3(0.05f, -0.06f, 0f);

                    if (_lastState != null)
                        ApplyDiceSpentAlpha(_lastState);
                }
            }
            else if (_lastState != null && _lastState.Phase == TurnPhase.WaitingForRoll)
            {
                // Gentle invite pulse when waiting for roll
                float s = 0.76f + Mathf.Sin(Time.time * 3.8f) * 0.025f;
                _die1.Root.localScale = new Vector3(s, s, 1f);
                _die2.Root.localScale = new Vector3(s, s, 1f);
            }
        }

        private static void UpdateSingleDieAnim(DieVisual die, float easeOut, float bounce, float u)
        {
            Vector3 pos = Vector3.Lerp(die.StartPos, die.EndPos, easeOut);
            pos.y += bounce * 0.65f;
            die.Root.localPosition = pos;

            float scale = 0.76f * (1f + bounce * 0.34f);
            die.Root.localScale = new Vector3(scale, scale, 1f);

            float spin = (1f - easeOut) * 540f * die.SpinDir;
            die.Root.localRotation = Quaternion.Euler(0f, 0f, die.TargetAngle + spin);

            if (die.Shadow != null)
            {
                die.Shadow.transform.localPosition = new Vector3(0.05f + bounce * 0.14f, -0.06f - bounce * 0.22f, 0f);
            }
        }

        private void UpdateDoublingCubeMotion()
        {
            if (_cubeRoot == null) return;
            _cubeRoot.localPosition = Vector3.Lerp(_cubeRoot.localPosition, _cubeTargetPos, Mathf.Clamp01(Time.deltaTime * 8f));
        }

        private void UpdateHighlightPulse()
        {
            float pulse = 1f + Mathf.Sin(Time.time * 4.5f) * 0.055f;
            for (int i = 0; i < 24; i++)
            {
                PulseRing(_pointHighlights[i], pulse);
            }
            PulseRing(_whiteBarHighlight, pulse);
            PulseRing(_blackBarHighlight, pulse);
            PulseRing(_whiteOffHighlight, pulse);
            PulseRing(_blackOffHighlight, pulse);
        }

        private static void PulseRing(HighlightRing ring, float pulse)
        {
            if (ring != null && ring.Root.activeSelf)
            {
                float s = ring.BaseScale * pulse;
                ring.Root.transform.localScale = new Vector3(s, s, 1f);
            }
        }

        private struct PointerSample
        {
            public Vector2 Screen;
            public bool PressedThisFrame;
            public bool IsHeld;
            public bool IsTouch;
            public int TouchId;
        }

        private bool TryReadPointer(out PointerSample sample)
        {
            sample = default;
            bool mousePressed = _mousePressPending;
            _mousePressPending = false;

            if (Touchscreen.current != null)
            {
                var touch = Touchscreen.current.primaryTouch;
                if (touch.press.isPressed || touch.press.wasReleasedThisFrame)
                {
                    sample.PressedThisFrame = touch.press.wasPressedThisFrame;
                    // A fast finger can already have moved by the first frame that sees it.
                    sample.Screen = sample.PressedThisFrame
                        ? touch.startPosition.ReadValue()
                        : touch.position.ReadValue();
                    sample.IsHeld = touch.press.isPressed;
                    sample.IsTouch = true;
                    sample.TouchId = touch.touchId.ReadValue();
                    return true;
                }
            }

            if (Mouse.current != null)
            {
                sample.PressedThisFrame = mousePressed;
                sample.Screen = mousePressed ? _mousePressScreen : Mouse.current.position.ReadValue();
                sample.IsHeld = Mouse.current.leftButton.isPressed;
                return true;
            }

            return false;
        }

        private static bool IsOverUI(in PointerSample pointer)
        {
            if (EventSystem.current == null) return false;
            return pointer.IsTouch
                ? EventSystem.current.IsPointerOverGameObject(pointer.TouchId)
                : EventSystem.current.IsPointerOverGameObject();
        }

        private void HandlePointer()
        {
            Camera cam = Camera.main;
            if (cam == null) return;

            if (!TryReadPointer(out PointerSample pointer))
            {
                CancelDrag();
                UpdateHover(null);
                return;
            }

            Vector2 world = ScreenToBoardWorld(cam, pointer.Screen);

            if (_pressLocation.HasValue)
            {
                if (pointer.IsHeld) ContinuePress(world);
                else EndPress(world);
                return;
            }

            if (IsOverUI(pointer))
            {
                UpdateHover(null);
                return;
            }

            UpdateHover(FindLocationAt(world));
            if (pointer.PressedThisFrame) BeginPress(world);
        }

        private void BeginPress(Vector2 world)
        {
            if (IsOver(LocationKind.Cube, world))
            {
                OnCubeClicked?.Invoke();
                return;
            }

            // The dice can overlap the tips of tall stacks; a checker under the pointer wins.
            if (IsOver(LocationKind.Dice, world) && !IsOverMovableChecker(world))
            {
                OnDiceClicked?.Invoke();
                return;
            }

            int? location = FindLocationAt(world);
            if (!location.HasValue) return;

            if (_sourceLocations.Contains(location.Value))
            {
                // Could be a click or the start of a drag; decided on movement or release.
                _pressLocation = location;
                _pressWorld = world;
            }
            else
            {
                OnLocationClicked?.Invoke(location.Value);
            }
        }

        private void ContinuePress(Vector2 world)
        {
            _dragWorld = world;

            if (_dragChecker == null)
            {
                if ((world - _pressWorld).sqrMagnitude < DragThreshold * DragThreshold) return;

                int from = _pressLocation.Value;
                OnDragStarted?.Invoke(from);
                _dragChecker = _selectedFrom == from ? FindTopChecker(from) : null;
                if (_dragChecker == null)
                {
                    _pressLocation = null;
                    return;
                }
                _dragChecker.IsAnimating = false;
                UpdateStackBadges(_lastState);
            }

            UpdateHover(FindLocationAt(world));
        }

        private void EndPress(Vector2 world)
        {
            // A quick flick can end before any frame saw it move, so check the distance here too.
            ContinuePress(world);
            if (!_pressLocation.HasValue) return;

            int from = _pressLocation.Value;
            _pressLocation = null;

            if (_dragChecker == null)
            {
                OnLocationClicked?.Invoke(from);
                return;
            }

            _dragWorld = world;
            _droppedChecker = _dragChecker;
            _droppedTimer = HeldCheckerTimeout;
            _dragChecker = null;
            OnCheckerDropped?.Invoke(from, FindLocationAt(world));
            UpdateStackBadges(_lastState);
        }

        private void CancelDrag()
        {
            bool wasDragging = _dragChecker != null;
            _dragChecker = null;
            _pressLocation = null;
            if (wasDragging) UpdateStackBadges(_lastState);
        }

        private CheckerVisual FindTopChecker(int location)
        {
            List<CheckerVisual> list = _activePlayer == PlayerColor.White ? _whiteCheckers : _blackCheckers;
            for (int i = 0; i < list.Count; i++)
            {
                if (list[i].IsTopOfStack && !list[i].IsBorneOff && list[i].LogicalLocation == location)
                    return list[i];
            }
            return null;
        }

        private static bool IsOver(LocationKind kind, Vector2 world)
        {
            Collider2D[] hits = Physics2D.OverlapPointAll(world);
            for (int i = 0; i < hits.Length; i++)
            {
                var loc = hits[i].GetComponent<BoardLocationCollider2D>();
                if (loc != null && loc.Kind == kind) return true;
            }
            return false;
        }

        private bool IsOverMovableChecker(Vector2 world)
        {
            int? location = FindLocationAt(world);
            if (!location.HasValue || !_sourceLocations.Contains(location.Value)) return false;
            Vector2 top = _boardRoot.TransformPoint(GetHighlightPosition(location.Value));
            return (world - top).sqrMagnitude <= CheckerRadius * CheckerRadius;
        }

        /// <summary>Returns the board location under a world position, or null. Only the active player's bar and tray count.</summary>
        private int? FindLocationAt(Vector2 world)
        {
            Collider2D[] hits = Physics2D.OverlapPointAll(world);
            for (int i = 0; i < hits.Length; i++)
            {
                var loc = hits[i].GetComponent<BoardLocationCollider2D>();
                if (loc == null || loc.Kind == LocationKind.Dice || loc.Kind == LocationKind.Cube) continue;

                int? logical = ToLogicalLocation(loc);
                if (logical.HasValue) return logical;
            }
            return null;
        }

        private int? ToLogicalLocation(BoardLocationCollider2D loc)
        {
            bool activeAtBottom = IsAtBottom(_activePlayer);
            bool activeIsWhite = _activePlayer == PlayerColor.White;
            switch (loc.Kind)
            {
                case LocationKind.Point:
                    return FlipPoint(loc.Index);
                case LocationKind.BottomBar:
                case LocationKind.TopBar:
                    if (activeAtBottom != (loc.Kind == LocationKind.BottomBar)) return null;
                    return activeIsWhite ? Move.WhiteBar : Move.BlackBar;
                case LocationKind.BottomOff:
                case LocationKind.TopOff:
                    if (activeAtBottom != (loc.Kind == LocationKind.BottomOff)) return null;
                    return activeIsWhite ? Move.WhiteOff : Move.BlackOff;
                default:
                    return null;
            }
        }

        private void UpdateHover(int? location)
        {
            UpdatePathPreview(location);

            if (!location.HasValue || !_interactiveLocations.Contains(location.Value))
            {
                HideHoverHighlight();
                return;
            }

            _hoverHighlight.Root.transform.localPosition = GetHighlightPosition(location.Value);
            _hoverHighlight.Renderer.color = WithAlpha(Palette.BrassBright, 0.55f);
            _hoverHighlight.Root.SetActive(true);
        }

        private void HideHoverHighlight()
        {
            if (_hoverHighlight != null && _hoverHighlight.Root.activeSelf)
            {
                _hoverHighlight.Root.SetActive(false);
            }
        }

        private Vector2 ScreenToBoardWorld(Camera cam, Vector2 screenPos)
        {
            float zDist = Mathf.Abs(cam.transform.position.z - _boardRoot.position.z);
            Vector3 world = cam.ScreenToWorldPoint(new Vector3(screenPos.x, screenPos.y, zDist));
            return new Vector2(world.x, world.y);
        }

        // ------------------------------------------------------------------
        // Move-Path Preview
        // ------------------------------------------------------------------

        private void UpdatePathPreview(int? destination)
        {
            if (destination == _previewedDestination) return;
            HidePathPreview();

            if (!destination.HasValue || !_routesByDestination.TryGetValue(destination.Value, out List<Move> route)) return;
            _previewedDestination = destination;

            Vector3 start = GetHighlightPosition(route[0].From);
            for (int i = 0; i < route.Count; i++)
            {
                Move move = route[i];
                Vector3 end = GetLandingPosition(move);
                Color color = move.IsHit ? Palette.HighlightDanger : Palette.HighlightValid;
                bool isLastLeg = i == route.Count - 1;

                _pathPreview.AddLeg(start, end, color, isLastLeg);
                if (!isLastLeg) _pathPreview.AddStop(end, color);
                start = end;
            }
        }

        private void HidePathPreview()
        {
            _previewedDestination = null;
            _pathPreview.Clear();
        }

        // ------------------------------------------------------------------
        // Board Construction (2D Sprites + Colliders)
        // ------------------------------------------------------------------

        private void BuildTabletopAndFrame()
        {
            Sprite roundedRect = SpriteFactory2D.GetRoundedRectSprite(128, 24);
            Sprite roundedOutline = SpriteFactory2D.GetRoundedOutlineSprite(128, 24, 5);
            Sprite walnut = SpriteFactory2D.GetWalnutSprite();
            Sprite felt = SpriteFactory2D.GetFeltSprite();

            // 1. Parlor tabletop backdrop
            CreateSpriteStretched("TabletopBackdrop", roundedRect, new Vector3(0f, 0f, 0f),
                new Vector2(60f, 60f), Palette.GroundWarm, SortTabletop);

            // 2. Soft drop shadow beneath the walnut case
            CreateSlicedSprite("BoardCaseShadow", roundedRect, new Vector3(0.10f, BoardCenterY - 0.14f, 0f),
                new Vector2(FrameWidth + 0.36f, FrameHeight + 0.36f), Palette.ShadowSoft, SortFrameShadow);

            // 3. Warm walnut outer frame (bright warm tint so walnut_wood_tile grain shines!)
            Color walnutWarmTint = Color.Lerp(Palette.WalnutLight, Palette.KeyLightWarm, 0.32f);
            CreateSpriteStretched("WalnutOuterFrame", walnut, new Vector3(0f, BoardCenterY, 0f),
                new Vector2(FrameWidth, FrameHeight), walnutWarmTint, SortBoardFrame);

            // Subtle dark outer frame bevel outline
            CreateSlicedSprite("WalnutOuterRim", roundedOutline, new Vector3(0f, BoardCenterY, 0f),
                new Vector2(FrameWidth, FrameHeight), WithAlpha(Palette.WalnutDark, 0.85f), SortBoardFrame + 1);

            // 4. Inner brushed-brass pinstripe trim surrounding playing bed + tray
            float innerTotalW = FrameWidth - 2f * RailX + 0.14f;
            float innerTotalH = InnerHeight + 0.14f;
            CreateSlicedSprite("BrassInnerPinstripe", roundedOutline, new Vector3(0f, BoardCenterY, 0f),
                new Vector2(innerTotalW, innerTotalH), Palette.BrassAccent, SortBrassTrim);

            // Subtle brass outer corner accents
            float cornerX = FrameWidth * 0.5f - 0.23f;
            float cornerY = FrameHeight * 0.5f - 0.24f;
            CreateSlicedSprite("BrassCornerTL", roundedRect, new Vector3(-cornerX, BoardCenterY + cornerY, 0f), new Vector2(0.24f, 0.24f), Palette.BrassAccent, SortBrassTrim);
            CreateSlicedSprite("BrassCornerTR", roundedRect, new Vector3(cornerX, BoardCenterY + cornerY, 0f), new Vector2(0.24f, 0.24f), Palette.BrassAccent, SortBrassTrim);
            CreateSlicedSprite("BrassCornerBL", roundedRect, new Vector3(-cornerX, BoardCenterY - cornerY, 0f), new Vector2(0.24f, 0.24f), Palette.BrassAccent, SortBrassTrim);
            CreateSlicedSprite("BrassCornerBR", roundedRect, new Vector3(cornerX, BoardCenterY - cornerY, 0f), new Vector2(0.24f, 0.24f), Palette.BrassAccent, SortBrassTrim);

            // 5. Lush emerald baize playing beds (left half, right half, and bear-off tray)
            float leftBedCenterX = LeftHalfMinX + HalfBoardWidth * 0.5f;
            float rightBedCenterX = RightHalfMinX + HalfBoardWidth * 0.5f;

            CreateSpriteStretched("FeltLeftBed", felt, new Vector3(leftBedCenterX, BoardCenterY, 0f),
                new Vector2(HalfBoardWidth + 0.04f, InnerHeight), Palette.WhiteTint, SortFelt);
            CreateSpriteStretched("FeltRightBed", felt, new Vector3(rightBedCenterX, BoardCenterY, 0f),
                new Vector2(HalfBoardWidth + 0.04f, InnerHeight), Palette.WhiteTint, SortFelt);
            CreateSpriteStretched("FeltTrayBed", felt, new Vector3(TrayCenterX, BoardCenterY, 0f),
                new Vector2(TrayWidth + 0.02f, InnerHeight), Color.Lerp(Palette.WhiteTint, Palette.FeltDark, 0.35f), SortFelt);

            // 6. Central walnut divider bar + 2 brushed-brass hinges
            Color barWalnutTint = Color.Lerp(Palette.WalnutMid, Palette.WalnutLight, 0.45f);
            CreateSpriteStretched("CenterBar", walnut, new Vector3(BarCenterX, BoardCenterY, 0f),
                new Vector2(BarWidth, InnerHeight + 0.06f), barWalnutTint, SortBarAndDivider);

            // Brass pinstripe along center bar edges
            CreateSlicedSprite("CenterBarBrassTrim", roundedOutline, new Vector3(BarCenterX, BoardCenterY, 0f),
                new Vector2(BarWidth, InnerHeight + 0.04f), WithAlpha(Palette.BrassAccent, 0.72f), SortPoints);

            // 2 Brushed-brass hinges on the central bar
            CreateSlicedSprite("BrassHingeTop", roundedRect, new Vector3(BarCenterX, BoardCenterY + 2.15f, 0f),
                new Vector2(0.42f, 0.48f), Palette.BrassAccent, SortPoints);
            CreateSlicedSprite("BrassHingeTopPin", roundedRect, new Vector3(BarCenterX, BoardCenterY + 2.15f, 0f),
                new Vector2(0.10f, 0.42f), Palette.BrassBright, SortPointNumbers);

            CreateSlicedSprite("BrassHingeBottom", roundedRect, new Vector3(BarCenterX, BoardCenterY - 2.15f, 0f),
                new Vector2(0.42f, 0.48f), Palette.BrassAccent, SortPoints);
            CreateSlicedSprite("BrassHingeBottomPin", roundedRect, new Vector3(BarCenterX, BoardCenterY - 2.15f, 0f),
                new Vector2(0.10f, 0.42f), Palette.BrassBright, SortPointNumbers);

            // 7. Bear-off tray vertical walnut divider & horizontal mid brass divider
            CreateSpriteStretched("TrayVerticalDivider", walnut, new Vector3(TrayDividerCenterX, BoardCenterY, 0f),
                new Vector2(TrayDividerWidth, InnerHeight + 0.06f), barWalnutTint, SortBarAndDivider);

            CreateSpriteStretched("TrayMidDivider", walnut, new Vector3(TrayCenterX, BoardCenterY, 0f),
                new Vector2(TrayWidth + 0.04f, 0.24f), Palette.WalnutDark, SortBarAndDivider);

            CreateSlicedSprite("TrayMidBrassStrip", roundedRect, new Vector3(TrayCenterX, BoardCenterY, 0f),
                new Vector2(TrayWidth * 0.84f, 0.08f), Palette.BrassAccent, SortPoints);
        }

        private void BuildPointsNumbersAndColliders()
        {
            Sprite triUp = SpriteFactory2D.GetTrianglePointSprite(128, 512, pointUp: true);
            Sprite triDown = SpriteFactory2D.GetTrianglePointSprite(128, 512, pointUp: false);

            for (int p = 0; p < 24; p++)
            {
                bool isTop = p < 12;
                float x = GetPointX(p);
                float baseY = isTop ? (BoardCenterY + HalfInnerH) : (BoardCenterY - HalfInnerH);
                float centerY = isTop ? (baseY - PointLength * 0.5f) : (baseY + PointLength * 0.5f);

                // Inlaid triangle sprite
                Color pointCol = (p % 2 == 0) ? Palette.PointDark : Palette.PointLight;
                CreateSpriteStretched($"Point_{p:00}", isTop ? triDown : triUp,
                    new Vector3(x, centerY, 0f),
                    new Vector2(PointWidth * 0.94f, PointLength),
                    pointCol, SortPoints);

                // Subtle brass point number (1..24 from the bottom player's perspective, so it holds when flipped) along top/bottom rail
                int displayNum = 24 - p;
                float railNumY = isTop
                    ? (BoardCenterY + HalfInnerH + RailY * 0.52f)
                    : (BoardCenterY - HalfInnerH - RailY * 0.52f);
                CreateWorldText($"PointNum_{p:00}", displayNum.ToString(),
                    new Vector3(x, railNumY, 0f), 0.08f, 36, Palette.TextMuted, SortPointNumbers);

                // Clickable 2D collider covering full point lane
                float colCenterY = isTop ? (BoardCenterY + HalfInnerH * 0.5f) : (BoardCenterY - HalfInnerH * 0.5f);
                CreateLocationCollider2D($"PointCollider_{p:00}",
                    new Vector3(x, colCenterY, 0f),
                    new Vector2(PointWidth * 0.96f, HalfInnerH * 0.96f),
                    LocationKind.Point, p);
            }

            // Bottom player's bar (White unless flipped)
            CreateLocationCollider2D("BottomBarCollider",
                new Vector3(BarCenterX, BoardCenterY - 1.45f, 0f),
                new Vector2(BarWidth * 1.15f, 2.75f),
                LocationKind.BottomBar, -1);

            // Top player's bar
            CreateLocationCollider2D("TopBarCollider",
                new Vector3(BarCenterX, BoardCenterY + 1.45f, 0f),
                new Vector2(BarWidth * 1.15f, 2.75f),
                LocationKind.TopBar, -1);

            // Bottom player's bear-off tray
            CreateLocationCollider2D("BottomOffCollider",
                new Vector3(TrayCenterX, BoardCenterY - HalfInnerH * 0.5f, 0f),
                new Vector2(TrayWidth * 1.05f, HalfInnerH * 0.94f),
                LocationKind.BottomOff, -1);

            // Top player's bear-off tray
            CreateLocationCollider2D("TopOffCollider",
                new Vector3(TrayCenterX, BoardCenterY + HalfInnerH * 0.5f, 0f),
                new Vector2(TrayWidth * 1.05f, HalfInnerH * 0.94f),
                LocationKind.TopOff, -1);
        }

        private void BuildCheckers()
        {
            Sprite whiteSprite = SpriteFactory2D.GetCheckerSprite(isWhite: true, 256);
            Sprite blackSprite = SpriteFactory2D.GetCheckerSprite(isWhite: false, 256);
            Sprite shadowSprite = SpriteFactory2D.GetSoftShadowSprite(128);

            for (int i = 0; i < 15; i++)
            {
                _whiteCheckers.Add(CreateCheckerVisual($"WhiteChecker_{i:00}", whiteSprite, shadowSprite));
                _blackCheckers.Add(CreateCheckerVisual($"BlackChecker_{i:00}", blackSprite, shadowSprite));
            }
        }

        private CheckerVisual CreateCheckerVisual(string name, Sprite bodySprite, Sprite shadowSprite)
        {
            var root = new GameObject(name).transform;
            root.SetParent(_boardRoot, false);
            root.localScale = new Vector3(CheckerDiameter, CheckerDiameter, 1f);

            var bodySr = root.gameObject.AddComponent<SpriteRenderer>();
            bodySr.sprite = bodySprite;
            bodySr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            bodySr.color = Palette.WhiteTint;
            bodySr.sortingOrder = SortCheckerBase;

            var shadowGo = new GameObject("Shadow");
            shadowGo.transform.SetParent(root, false);
            shadowGo.transform.localPosition = new Vector3(0.04f, -0.05f, 0f);
            shadowGo.transform.localScale = new Vector3(1.14f, 1.14f, 1f);

            var shadowSr = shadowGo.AddComponent<SpriteRenderer>();
            shadowSr.sprite = shadowSprite;
            shadowSr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            shadowSr.color = Palette.WhiteTint;
            shadowSr.sortingOrder = SortCheckerShadowBase;

            return new CheckerVisual
            {
                Root = root,
                Body = bodySr,
                Shadow = shadowSr,
                TargetPos = Vector3.zero,
                StartPos = Vector3.zero,
                TargetScale = new Vector3(CheckerDiameter, CheckerDiameter, 1f),
                LogicalLocation = -999,
                BaseSortOrder = SortCheckerBase
            };
        }

        private void BuildStackBadges()
        {
            for (int p = 0; p < 24; p++)
            {
                _pointBadges[p] = CreateStackBadge($"PointBadge_{p:00}");
            }
            _whiteBarBadge = CreateStackBadge("WhiteBarBadge");
            _blackBarBadge = CreateStackBadge("BlackBarBadge");
        }

        private StackBadge CreateStackBadge(string name)
        {
            var root = new GameObject(name);
            root.transform.SetParent(_boardRoot, false);
            root.SetActive(false);

            var bgGo = new GameObject("Bg");
            bgGo.transform.SetParent(root.transform, false);
            bgGo.transform.localScale = new Vector3(0.40f, 0.40f, 1f);

            var bgSr = bgGo.AddComponent<SpriteRenderer>();
            bgSr.sprite = SpriteFactory2D.GetCircleSprite(128);
            bgSr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            bgSr.color = Palette.PanelCard;
            bgSr.sortingOrder = SortBadgeBg;

            TextMesh label = CreateWorldText("Count", "6", Vector3.zero, 0.068f, 40, Palette.BrassBright, SortBadgeText, root.transform);
            label.fontStyle = FontStyle.Bold;

            return new StackBadge
            {
                Root = root,
                Bg = bgSr,
                Label = label
            };
        }

        private void BuildDice()
        {
            _die1 = CreateDieVisual("Die_1");
            _die2 = CreateDieVisual("Die_2");
        }

        private DieVisual CreateDieVisual(string name)
        {
            var root = new GameObject(name).transform;
            root.SetParent(_boardRoot, false);
            root.localScale = new Vector3(0.76f, 0.76f, 1f);

            var bodySr = root.gameObject.AddComponent<SpriteRenderer>();
            bodySr.sprite = SpriteFactory2D.GetDieFaceSprite(1);
            bodySr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            bodySr.color = Palette.WhiteTint;
            bodySr.sortingOrder = SortDice;

            var shadowGo = new GameObject("Shadow");
            shadowGo.transform.SetParent(root, false);
            shadowGo.transform.localPosition = new Vector3(0.05f, -0.06f, 0f);
            shadowGo.transform.localScale = new Vector3(1.18f, 1.18f, 1f);

            var shadowSr = shadowGo.AddComponent<SpriteRenderer>();
            shadowSr.sprite = SpriteFactory2D.GetSoftShadowSprite(128);
            shadowSr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            shadowSr.color = Palette.WhiteTint;
            shadowSr.sortingOrder = SortDiceShadow;

            // Clickable collider so player can click the 2D dice on the board to roll
            var col = root.gameObject.AddComponent<BoxCollider2D>();
            col.size = new Vector2(1.25f, 1.25f);
            var loc = root.gameObject.AddComponent<BoardLocationCollider2D>();
            loc.Kind = LocationKind.Dice;
            loc.Index = -1;

            return new DieVisual
            {
                Root = root,
                Body = bodySr,
                Shadow = shadowSr,
                CurrentValue = 1
            };
        }

        private void BuildDoublingCube()
        {
            var root = new GameObject("DoublingCube").transform;
            root.SetParent(_boardRoot, false);
            _cubeTargetPos = new Vector3(DoublingCubeX, BoardCenterY, 0f);
            root.localPosition = _cubeTargetPos;
            root.localScale = new Vector3(CubeScale, CubeScale, 1f);

            var bodySr = root.gameObject.AddComponent<SpriteRenderer>();
            bodySr.sprite = SpriteFactory2D.GetDoublingCubeSprite(64);
            bodySr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            bodySr.color = Palette.WhiteTint;
            bodySr.sortingOrder = SortCube;

            var shadowGo = new GameObject("Shadow");
            shadowGo.transform.SetParent(root, false);
            shadowGo.transform.localPosition = new Vector3(0.05f, -0.06f, 0f);
            shadowGo.transform.localScale = new Vector3(1.18f, 1.18f, 1f);

            var shadowSr = shadowGo.AddComponent<SpriteRenderer>();
            shadowSr.sprite = SpriteFactory2D.GetSoftShadowSprite(128);
            shadowSr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            shadowSr.color = Palette.WhiteTint;
            shadowSr.sortingOrder = SortCubeShadow;

            TextMesh label = CreateWorldText("CubeValue", "64", Vector3.zero, 0.095f, 44, Palette.WalnutDark, SortCubeText, root);
            label.fontStyle = FontStyle.Bold;

            var col = root.gameObject.AddComponent<BoxCollider2D>();
            col.size = new Vector2(1.15f, 1.15f);
            root.gameObject.AddComponent<BoardLocationCollider2D>().Kind = LocationKind.Cube;

            _cubeRoot = root;
            _cubeRenderer = bodySr;
            _cubeText = label;
        }

        private void BuildHighlights()
        {
            for (int p = 0; p < 24; p++)
            {
                _pointHighlights[p] = CreateHighlightRing($"HighlightPoint_{p:00}", GetPointHighlightPosition(p), 0.90f, SortHighlights);
            }

            _whiteBarHighlight = CreateHighlightRing("HighlightWhiteBar", GetBarCheckerPosition(PlayerColor.White, 0), 0.86f, SortHighlights);
            _blackBarHighlight = CreateHighlightRing("HighlightBlackBar", GetBarCheckerPosition(PlayerColor.Black, 0), 0.86f, SortHighlights);
            _whiteOffHighlight = CreateHighlightRing("HighlightWhiteOff", GetTrayCenter(PlayerColor.White), 0.96f, SortHighlights);
            _blackOffHighlight = CreateHighlightRing("HighlightBlackOff", GetTrayCenter(PlayerColor.Black), 0.96f, SortHighlights);
            _hoverHighlight = CreateHighlightRing("HoverHighlight", Vector3.zero, 0.94f, SortHoverHighlight);

            HideAllHighlights();
            HideHoverHighlight();
        }

        private HighlightRing CreateHighlightRing(string name, Vector3 pos, float baseScale, int sortOrder)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_boardRoot, false);
            go.transform.localPosition = pos;
            go.transform.localScale = new Vector3(baseScale, baseScale, 1f);

            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = SpriteFactory2D.GetRingSprite(128, 0.72f);
            sr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            sr.color = Palette.HighlightValid;
            sr.sortingOrder = sortOrder;

            return new HighlightRing
            {
                Root = go,
                Renderer = sr,
                BaseScale = baseScale
            };
        }

        // ------------------------------------------------------------------
        // State Sync Helpers
        // ------------------------------------------------------------------

        private void UpdateStackBadges(BoardState state)
        {
            for (int p = 0; p < 24; p++)
            {
                int count = Mathf.Abs(state.Points[p]);
                if (_dragChecker != null && _dragChecker.LogicalLocation == p) count--;
                StackBadge badge = _pointBadges[p];
                if (count > MaxVisiblePointStack)
                {
                    badge.Root.SetActive(true);
                    badge.Root.transform.localPosition = GetPointCheckerPosition(p, MaxVisiblePointStack - 1);
                    badge.Label.text = count.ToString();
                    bool isWhiteStack = state.Points[p] > 0;
                    badge.Bg.color = isWhiteStack ? Palette.WalnutDark : Palette.BrassAccent;
                    badge.Label.color = isWhiteStack ? Palette.TextCream : Palette.WalnutDark;
                }
                else
                {
                    badge.Root.SetActive(false);
                }
            }

            if (state.WhiteBar > MaxVisibleBarStack)
            {
                _whiteBarBadge.Root.SetActive(true);
                _whiteBarBadge.Root.transform.localPosition = GetBarCheckerPosition(PlayerColor.White, MaxVisibleBarStack - 1);
                _whiteBarBadge.Label.text = state.WhiteBar.ToString();
                _whiteBarBadge.Bg.color = Palette.WalnutDark;
                _whiteBarBadge.Label.color = Palette.TextCream;
            }
            else
            {
                _whiteBarBadge.Root.SetActive(false);
            }

            if (state.BlackBar > MaxVisibleBarStack)
            {
                _blackBarBadge.Root.SetActive(true);
                _blackBarBadge.Root.transform.localPosition = GetBarCheckerPosition(PlayerColor.Black, MaxVisibleBarStack - 1);
                _blackBarBadge.Label.text = state.BlackBar.ToString();
                _blackBarBadge.Bg.color = Palette.BrassAccent;
                _blackBarBadge.Label.color = Palette.WalnutDark;
            }
            else
            {
                _blackBarBadge.Root.SetActive(false);
            }
        }

        private void UpdateDoublingCubeState(BoardState state, bool animate)
        {
            if (_cubeRoot == null) return;

            _cubeRoot.gameObject.SetActive(state.CubeEnabled);
            int displayVal = state.DoublingCube <= 1 ? 64 : state.DoublingCube;
            _cubeRenderer.sprite = SpriteFactory2D.GetDoublingCubeSprite(displayVal);
            _cubeText.text = displayVal.ToString();

            float ownedOffset = _cubeOnBar ? 3.10f : 2.35f;
            float targetY = BoardCenterY;
            if (state.CubeOwner.HasValue)
                targetY += IsAtBottom(state.CubeOwner.Value) ? -ownedOffset : ownedOffset;

            float scale = _cubeOnBar ? CubeOnBarScale : CubeScale;
            _cubeRoot.localScale = new Vector3(scale, scale, 1f);
            _cubeTargetPos = new Vector3(_cubeOnBar ? BarCenterX : DoublingCubeX, targetY, 0f);
            if (!animate)
            {
                _cubeRoot.localPosition = _cubeTargetPos;
            }
        }

        private void UpdateDiceState(BoardState state)
        {
            if (_die1 == null || _die2 == null) return;

            bool hasDice = state.Dice[0] >= 1 && state.Dice[0] <= 6
                        && state.Dice[1] >= 1 && state.Dice[1] <= 6;

            if (hasDice)
            {
                _die1.Root.gameObject.SetActive(true);
                _die2.Root.gameObject.SetActive(true);

                if (!_diceAnimating)
                {
                    _die1.CurrentValue = state.Dice[0];
                    _die2.CurrentValue = state.Dice[1];
                    _die1.Body.sprite = SpriteFactory2D.GetDieFaceSprite(state.Dice[0]);
                    _die2.Body.sprite = SpriteFactory2D.GetDieFaceSprite(state.Dice[1]);

                    GetDiceRestPositions(state.CurrentTurn, out Vector3 p1, out Vector3 p2);
                    _die1.Root.localPosition = p1;
                    _die2.Root.localPosition = p2;
                    _die1.Root.localScale = new Vector3(0.76f, 0.76f, 1f);
                    _die2.Root.localScale = new Vector3(0.76f, 0.76f, 1f);
                    ApplyDiceSpentAlpha(state);
                }
            }
            else if (state.Phase == TurnPhase.WaitingForRoll)
            {
                // Keep dice softly visible & clickable on the active player's half to invite roll click
                _die1.Root.gameObject.SetActive(true);
                _die2.Root.gameObject.SetActive(true);

                if (!_diceAnimating)
                {
                    GetDiceRestPositions(state.CurrentTurn, out Vector3 p1, out Vector3 p2);
                    _die1.Root.localPosition = p1;
                    _die2.Root.localPosition = p2;
                    _die1.Body.sprite = SpriteFactory2D.GetDieFaceSprite(5);
                    _die2.Body.sprite = SpriteFactory2D.GetDieFaceSprite(6);
                    _die1.Body.color = WithAlpha(Palette.WhiteTint, 0.72f);
                    _die2.Body.color = WithAlpha(Palette.WhiteTint, 0.72f);
                }
            }
            else
            {
                _die1.Root.gameObject.SetActive(false);
                _die2.Root.gameObject.SetActive(false);
            }
        }

        private void ApplyDiceSpentAlpha(BoardState state)
        {
            int d1 = state.Dice[0];
            int d2 = state.Dice[1];
            bool die1Spent;
            bool die2Spent;

            if (d1 == d2)
            {
                int rem = state.RemainingDice.Count;
                die1Spent = rem == 0;
                die2Spent = rem <= 2;
            }
            else
            {
                die1Spent = !state.RemainingDice.Contains(d1);
                die2Spent = !state.RemainingDice.Contains(d2);
            }

            _die1.Body.color = WithAlpha(Palette.WhiteTint, die1Spent ? 0.36f : 1f);
            _die2.Body.color = WithAlpha(Palette.WhiteTint, die2Spent ? 0.36f : 1f);
        }

        private void HideAllHighlights()
        {
            for (int i = 0; i < 24; i++)
            {
                if (_pointHighlights[i] != null) _pointHighlights[i].Root.SetActive(false);
            }
            if (_whiteBarHighlight != null) _whiteBarHighlight.Root.SetActive(false);
            if (_blackBarHighlight != null) _blackBarHighlight.Root.SetActive(false);
            if (_whiteOffHighlight != null) _whiteOffHighlight.Root.SetActive(false);
            if (_blackOffHighlight != null) _blackOffHighlight.Root.SetActive(false);
        }

        private void ShowHighlight(int location, Color color)
        {
            HighlightRing ring = GetHighlightRing(location);
            ring.Root.transform.localPosition = GetHighlightPosition(location);
            ring.Renderer.color = color;
            ring.Root.SetActive(true);
        }

        /// <summary>Bar and tray share indices between colors, so off-board locations are read as the active player's.</summary>
        private HighlightRing GetHighlightRing(int location)
        {
            if (location >= 0 && location < 24) return _pointHighlights[location];
            if (_activePlayer == PlayerColor.White)
                return location == Move.WhiteBar ? _whiteBarHighlight : _whiteOffHighlight;
            return location == Move.BlackBar ? _blackBarHighlight : _blackOffHighlight;
        }

        // ------------------------------------------------------------------
        // Coordinate & Slot Math (Classic Counter-Clockwise White 0 -> 23)
        // ------------------------------------------------------------------

        /// <summary>Converts between a point and its slot in the unflipped layout (its own inverse).</summary>
        private int FlipPoint(int point)
        {
            return _flipped ? 23 - point : point;
        }

        private bool IsAtBottom(PlayerColor color)
        {
            return (color == PlayerColor.White) != _flipped;
        }

        private static float GetPointX(int point)
        {
            // 0..5: top-right, right-to-left (0 is far right, 5 is next to bar)
            if (point < 6)
            {
                int col = 5 - point;
                return RightHalfMinX + (col + 0.5f) * PointWidth;
            }
            // 6..11: top-left, right-to-left (6 is next to bar, 11 is far left)
            if (point < 12)
            {
                int col = 11 - point;
                return LeftHalfMinX + (col + 0.5f) * PointWidth;
            }
            // 12..17: bottom-left, left-to-right (12 is far left, 17 is next to bar)
            if (point < 18)
            {
                int col = point - 12;
                return LeftHalfMinX + (col + 0.5f) * PointWidth;
            }
            // 18..23: bottom-right, left-to-right (18 is next to bar, 23 is far right = White home)
            {
                int col = point - 18;
                return RightHalfMinX + (col + 0.5f) * PointWidth;
            }
        }

        private Vector3 GetPointCheckerPosition(int point, int visualSlot)
        {
            point = FlipPoint(point);
            bool isTop = point < 12;
            float x = GetPointX(point);
            float y = isTop
                ? (BoardCenterY + HalfInnerH - CheckerRadius - 0.06f) - visualSlot * CheckerSpacingY
                : (BoardCenterY - HalfInnerH + CheckerRadius + 0.06f) + visualSlot * CheckerSpacingY;
            return new Vector3(x, y, 0f);
        }

        private Vector3 GetHighlightPosition(int location)
        {
            return GetRestingPosition(location, _activePlayer);
        }

        /// <summary>The top checker's position at a location, reading bar and tray as belonging to the given color.</summary>
        private Vector3 GetRestingPosition(int location, PlayerColor color)
        {
            if (location >= 0 && location < 24) return GetPointHighlightPosition(location);
            bool isBar = location == (color == PlayerColor.White ? Move.WhiteBar : Move.BlackBar);
            return isBar ? GetBarCheckerPosition(color, 0) : GetTrayCenter(color);
        }

        /// <summary>Where the active player's checker comes to rest after this move.</summary>
        private Vector3 GetLandingPosition(Move move)
        {
            if (move.IsBearOff) return GetTrayCenter(_activePlayer);
            int ownCount = _lastState != null ? _lastState.CountAt(move.To, _activePlayer) : 0;
            return GetPointCheckerPosition(move.To, Mathf.Min(ownCount, MaxVisiblePointStack - 1));
        }

        private Vector3 GetTrayCenter(PlayerColor color)
        {
            float ySign = IsAtBottom(color) ? -1f : 1f;
            return new Vector3(TrayCenterX, BoardCenterY + ySign * HalfInnerH * 0.5f, 0f);
        }

        private Vector3 GetPointHighlightPosition(int point)
        {
            int count = _lastState != null ? Mathf.Abs(_lastState.Points[point]) : 0;
            int slot = count > 0 ? Mathf.Min(count - 1, MaxVisiblePointStack - 1) : 0;
            return GetPointCheckerPosition(point, slot);
        }

        private Vector3 GetBarCheckerPosition(PlayerColor color, int visualSlot)
        {
            float ySign = IsAtBottom(color) ? -1f : 1f;
            float y = BoardCenterY + ySign * (0.68f + visualSlot * 0.62f);
            return new Vector3(BarCenterX, y, 0f);
        }

        private Vector3 GetOffCheckerPosition(PlayerColor color, int index)
        {
            bool atBottom = IsAtBottom(color);
            float yStart = atBottom
                ? (BoardCenterY - HalfInnerH + 0.22f)
                : (BoardCenterY + HalfInnerH - 0.22f);
            float yDir = atBottom ? 1f : -1f;
            float y = yStart + yDir * (index * 0.205f);
            return new Vector3(TrayCenterX, y, 0f);
        }

        private static void GetDiceRestPositions(PlayerColor turn, out Vector3 p1, out Vector3 p2)
        {
            // Resting cleanly on the active player's right half of the board
            float centerX = turn == PlayerColor.White
                ? (RightHalfMinX + HalfBoardWidth * 0.5f)
                : (LeftHalfMinX + HalfBoardWidth * 0.5f);
            p1 = new Vector3(centerX - 0.52f, BoardCenterY - 0.04f, 0f);
            p2 = new Vector3(centerX + 0.52f, BoardCenterY + 0.04f, 0f);
        }

        private struct CheckerTarget
        {
            public Vector3 Pos;
            public Vector3 Scale;
            public int Location;
            public int SortOrder;
            public bool IsTop;
            public bool IsOff;
        }

        private static void AssignCheckerTargets(
            List<CheckerVisual> visuals,
            List<CheckerTarget> targets,
            bool animate,
            CheckerVisual dropped)
        {
            int n = Mathf.Min(visuals.Count, targets.Count);
            bool[] usedTarget = new bool[targets.Count];
            int[] assigned = new int[visuals.Count];
            for (int i = 0; i < assigned.Length; i++) assigned[i] = -1;

            // Pass 1: exact or near-exact match so stationary checkers stay put
            // (a checker the player just dropped is the one that moved, even if an identical one shared its spot)
            for (int i = 0; i < n; i++)
            {
                if (visuals[i] == dropped) continue;
                Vector3 cur = visuals[i].TargetPos;
                for (int j = 0; j < n; j++)
                {
                    if (usedTarget[j]) continue;
                    if ((cur - targets[j].Pos).sqrMagnitude < 0.002f)
                    {
                        assigned[i] = j;
                        usedTarget[j] = true;
                        break;
                    }
                }
            }

            // Pass 2: assign remaining visuals to closest unused target
            for (int i = 0; i < n; i++)
            {
                if (assigned[i] != -1) continue;
                int bestJ = -1;
                float bestDist = float.MaxValue;
                Vector3 cur = visuals[i].Root.localPosition;
                for (int j = 0; j < n; j++)
                {
                    if (usedTarget[j]) continue;
                    float d = (cur - targets[j].Pos).sqrMagnitude;
                    if (d < bestDist)
                    {
                        bestDist = d;
                        bestJ = j;
                    }
                }
                if (bestJ != -1)
                {
                    assigned[i] = bestJ;
                    usedTarget[bestJ] = true;
                }
            }

            for (int i = 0; i < n; i++)
            {
                int j = assigned[i];
                if (j < 0) continue;

                CheckerVisual cv = visuals[i];
                CheckerTarget target = targets[j];
                bool moved = (cv.TargetPos - target.Pos).sqrMagnitude > 0.01f;

                cv.LogicalLocation = target.Location;
                cv.IsTopOfStack = target.IsTop;
                cv.IsBorneOff = target.IsOff;
                cv.BaseSortOrder = target.SortOrder;
                cv.TargetScale = target.Scale;

                if (!animate || !moved)
                {
                    cv.TargetPos = target.Pos;
                    cv.StartPos = target.Pos;
                    cv.IsAnimating = false;
                    cv.Root.localPosition = target.Pos;
                    cv.Root.localScale = target.Scale;
                    cv.Body.sortingOrder = target.SortOrder;
                    if (cv.Shadow != null)
                    {
                        cv.Shadow.sortingOrder = SortCheckerShadowBase;
                    }
                }
                else
                {
                    cv.StartPos = cv.Root.localPosition;
                    cv.TargetPos = target.Pos;
                    // A hit checker waits for the one that hit it to land.
                    bool sentToBar = target.Location == Move.WhiteBar || target.Location == Move.BlackBar;
                    cv.AnimTime = sentToBar && !target.IsOff ? -HitDelay : 0f;
                    cv.AnimDuration = cv == dropped ? 0.12f : 0.28f;
                    cv.ArcHeight = cv == dropped ? DropArcHeight : MoveArcHeight;
                    cv.IsAnimating = true;
                }
            }
        }

        // ------------------------------------------------------------------
        // Sprite & World Text Builders
        // ------------------------------------------------------------------

        private SpriteRenderer CreateSpriteStretched(
            string name,
            Sprite sprite,
            Vector3 localPos,
            Vector2 worldSize,
            Color tint,
            int sortingOrder,
            Transform parent = null)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent != null ? parent : _boardRoot, false);
            go.transform.localPosition = localPos;

            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            sr.color = tint;
            sr.sortingOrder = sortingOrder;

            if (sprite != null && sprite.bounds.size.x > 0.0001f && sprite.bounds.size.y > 0.0001f)
            {
                go.transform.localScale = new Vector3(
                    worldSize.x / sprite.bounds.size.x,
                    worldSize.y / sprite.bounds.size.y,
                    1f);
            }
            else
            {
                go.transform.localScale = new Vector3(worldSize.x, worldSize.y, 1f);
            }

            return sr;
        }

        private SpriteRenderer CreateSlicedSprite(
            string name,
            Sprite sprite,
            Vector3 localPos,
            Vector2 worldSize,
            Color tint,
            int sortingOrder,
            Transform parent = null)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent != null ? parent : _boardRoot, false);
            go.transform.localPosition = localPos;

            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.sharedMaterial = SpriteFactory2D.GetDefaultSpriteMaterial();
            sr.drawMode = SpriteDrawMode.Sliced;
            sr.size = worldSize;
            sr.color = tint;
            sr.sortingOrder = sortingOrder;
            return sr;
        }

        private TextMesh CreateWorldText(
            string name,
            string text,
            Vector3 localPos,
            float characterSize,
            int fontSize,
            Color color,
            int sortingOrder,
            Transform parent = null)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent != null ? parent : _boardRoot, false);
            go.transform.localPosition = localPos;

            var tm = go.AddComponent<TextMesh>();
            tm.text = text;
            tm.characterSize = characterSize;
            tm.fontSize = fontSize;
            tm.anchor = TextAnchor.MiddleCenter;
            tm.alignment = TextAlignment.Center;
            tm.color = color;

            if (tm.font == null)
            {
                Font fallback = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
                if (fallback != null)
                {
                    tm.font = fallback;
                    var fontMr = go.GetComponent<MeshRenderer>();
                    if (fontMr != null && fallback.material != null)
                        fontMr.sharedMaterial = fallback.material;
                }
            }

            var mr = go.GetComponent<MeshRenderer>();
            if (mr != null)
            {
                mr.sortingOrder = sortingOrder;
            }
            return tm;
        }

        private void CreateLocationCollider2D(string name, Vector3 pos, Vector2 size, LocationKind kind, int index)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_boardRoot, false);
            go.transform.localPosition = pos;
            var bc = go.AddComponent<BoxCollider2D>();
            bc.size = size;
            var loc = go.AddComponent<BoardLocationCollider2D>();
            loc.Kind = kind;
            loc.Index = index;
        }

        private static Color WithAlpha(Color c, float a)
        {
            return new Color(c.r, c.g, c.b, a);
        }
    }
}
