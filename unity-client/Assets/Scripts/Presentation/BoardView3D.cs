using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.InputSystem;
using OpenBackgammon.Core;

namespace OpenBackgammon.Presentation
{
    /// <summary>
    /// Procedural 3D walnut-and-emerald-baize Backgammon board, beveled checkers,
    /// animated tumbling dice, brass doubling cube, glowing legal-move highlights,
    /// and New Input System raycast picking.
    /// </summary>
    public class BoardView3D : MonoBehaviour
    {
        // Board layout constants (centered at origin)
        private const float PointWidth = 0.86f;
        private const float PointLength = 3.55f;
        private const float BarWidth = 0.72f;
        private const float HalfBoardWidth = 6f * PointWidth; // 5.16
        private const float InnerDepth = 8.40f;               // Z: -4.20 .. +4.20
        private const float HalfDepth = InnerDepth * 0.5f;    // 4.20
        private const float RailThickness = 0.42f;
        private const float RailHeight = 0.48f;
        private const float TrayWidth = 1.00f;
        private const float CheckerRadius = 0.365f;
        private const float CheckerHeight = 0.145f;
        private const float CheckerSpacingZ = 0.71f;

        private static float LeftHalfMinX => -(BarWidth * 0.5f) - HalfBoardWidth;  // -5.52
        private static float RightHalfMinX => (BarWidth * 0.5f);                   // +0.36
        private static float RightHalfMaxX => (BarWidth * 0.5f) + HalfBoardWidth;  // +5.52
        private static float TrayCenterX => RightHalfMaxX + RailThickness * 0.75f + TrayWidth * 0.5f; // ~6.335

        public event Action<int> OnLocationClicked;

        private BoardThemeMaterials _mats;
        private Transform _boardRoot;
        private bool _built;

        private readonly List<CheckerVisual> _whiteCheckers = new List<CheckerVisual>(15);
        private readonly List<CheckerVisual> _blackCheckers = new List<CheckerVisual>(15);

        private readonly HighlightMarker[] _pointHighlights = new HighlightMarker[24];
        private HighlightMarker _whiteBarHighlight;
        private HighlightMarker _blackBarHighlight;
        private HighlightMarker _whiteOffHighlight;
        private HighlightMarker _blackOffHighlight;

        private Transform _die1Root;
        private Transform _die2Root;
        private bool _diceAnimating;
        private float _diceAnimTimer;
        private const float DiceAnimDuration = 0.52f;
        private Vector3 _die1StartPos, _die1EndPos;
        private Vector3 _die2StartPos, _die2EndPos;
        private Quaternion _die1TargetRot, _die2TargetRot;
        private Vector3 _die1SpinAxis, _die2SpinAxis;

        private Transform _doublingCube;
        private Vector3 _cubeTargetPos;

        private Mesh _pointPrismMesh;
        private Mesh _checkerMesh;
        private Mesh _ringMesh;

        private PlayerColor _activePlayer = PlayerColor.White;
        private int? _selectedFrom;
        private BoardState _lastState;

        private class CheckerVisual
        {
            public Transform Transform;
            public Vector3 StartPos;
            public Vector3 TargetPos;
            public float AnimTime;
            public float AnimDuration;
            public bool IsAnimating;
            public int LogicalLocation; // 0..23, -100 bar, +100 off
            public bool IsTopOfStack;
        }

        private class HighlightMarker
        {
            public GameObject Root;
            public MeshRenderer Renderer;
            public float BaseY;
        }

        private enum LocationKind
        {
            Point,
            WhiteBar,
            BlackBar,
            WhiteOff,
            BlackOff
        }

        private class BoardLocationCollider : MonoBehaviour
        {
            public LocationKind Kind;
            public int Index;
        }

        private void Awake()
        {
            BuildBoardIfNeeded();
        }

        private void OnDestroy()
        {
            _mats?.Dispose();
            DestroyRuntimeObj(_pointPrismMesh);
            DestroyRuntimeObj(_checkerMesh);
            DestroyRuntimeObj(_ringMesh);
        }

        public void BuildBoardIfNeeded()
        {
            if (_built) return;
            _built = true;

            _mats = new BoardThemeMaterials();
            BoardThemeMaterials.ApplyEnvironmentAndBackdrop(Camera.main);

            _pointPrismMesh = CreatePointPrismMesh(PointWidth * 0.94f, PointLength, 0.028f);
            _checkerMesh = CreateBeveledCheckerMesh(CheckerRadius, CheckerHeight, 32);
            _ringMesh = CreateHighlightRingMesh(0.28f, 0.38f, 0.025f, 28);

            var rootGo = new GameObject("BackgammonBoard3D");
            rootGo.transform.SetParent(transform, false);
            _boardRoot = rootGo.transform;

            BuildTabletopAndFrame();
            BuildPointsAndColliders();
            BuildCheckers();
            BuildDice();
            BuildDoublingCube();
            BuildHighlights();

            var defaultState = new BoardState();
            defaultState.ResetStandard();
            SyncBoard(defaultState, animate: false);
        }

        public void SyncBoard(BoardState state, bool animate = true)
        {
            BuildBoardIfNeeded();
            if (state == null) return;

            _lastState = state.Clone();
            _activePlayer = state.CurrentTurn;

            // Compute target slots for all 15 White checkers
            var whiteTargets = new List<(Vector3 pos, int loc, bool isTop)>(15);
            for (int p = 0; p < 24; p++)
            {
                int count = state.CountAt(p, PlayerColor.White);
                for (int i = 0; i < count; i++)
                {
                    whiteTargets.Add((GetPointCheckerPosition(p, i), p, i == count - 1));
                }
            }
            for (int i = 0; i < state.WhiteBar; i++)
            {
                whiteTargets.Add((GetBarCheckerPosition(PlayerColor.White, i), Move.WhiteBar, i == state.WhiteBar - 1));
            }
            for (int i = 0; i < state.WhiteOff; i++)
            {
                whiteTargets.Add((GetOffCheckerPosition(PlayerColor.White, i), Move.WhiteOff, false));
            }

            // Compute target slots for all 15 Black checkers
            var blackTargets = new List<(Vector3 pos, int loc, bool isTop)>(15);
            for (int p = 0; p < 24; p++)
            {
                int count = state.CountAt(p, PlayerColor.Black);
                for (int i = 0; i < count; i++)
                {
                    blackTargets.Add((GetPointCheckerPosition(p, i), p, i == count - 1));
                }
            }
            for (int i = 0; i < state.BlackBar; i++)
            {
                blackTargets.Add((GetBarCheckerPosition(PlayerColor.Black, i), Move.BlackBar, i == state.BlackBar - 1));
            }
            for (int i = 0; i < state.BlackOff; i++)
            {
                blackTargets.Add((GetOffCheckerPosition(PlayerColor.Black, i), Move.BlackOff, false));
            }

            AssignCheckerTargets(_whiteCheckers, whiteTargets, animate);
            AssignCheckerTargets(_blackCheckers, blackTargets, animate);

            // Position doubling cube on left rail based on owner
            float cubeZ = 0f;
            if (state.CubeOwner.HasValue)
            {
                cubeZ = state.CubeOwner.Value == PlayerColor.White ? -2.35f : 2.35f;
            }
            _cubeTargetPos = new Vector3(LeftHalfMinX - RailThickness - 0.58f, 0.28f, cubeZ);
            if (!animate && _doublingCube != null)
            {
                _doublingCube.localPosition = _cubeTargetPos;
            }

            // Show dice if rolled
            bool hasDice = state.Dice[0] >= 1 && state.Dice[0] <= 6 && state.Dice[1] >= 1 && state.Dice[1] <= 6;
            if (_die1Root != null) _die1Root.gameObject.SetActive(hasDice);
            if (_die2Root != null) _die2Root.gameObject.SetActive(hasDice);
            if (hasDice && !_diceAnimating)
            {
                _die1Root.localRotation = GetRotationForDieFace(state.Dice[0]);
                _die2Root.localRotation = GetRotationForDieFace(state.Dice[1]);
                PositionDiceForTurn(state.CurrentTurn);
            }
        }

        public void SetHighlights(int? selectedFrom, List<Move> legalMoves, PlayerColor activePlayer)
        {
            BuildBoardIfNeeded();
            _selectedFrom = selectedFrom;
            _activePlayer = activePlayer;

            HideAllHighlights();
            if (legalMoves == null || legalMoves.Count == 0) return;

            if (!selectedFrom.HasValue)
            {
                // Highlight all selectable source locations
                var sources = new HashSet<int>();
                for (int i = 0; i < legalMoves.Count; i++)
                {
                    sources.Add(legalMoves[i].From);
                }

                foreach (int src in sources)
                {
                    if (src >= 0 && src < 24)
                    {
                        ShowHighlight(_pointHighlights[src], _mats.HighlightSelect);
                    }
                    else if (src == Move.WhiteBar && activePlayer == PlayerColor.White)
                    {
                        ShowHighlight(_whiteBarHighlight, _mats.HighlightSelect);
                    }
                    else if (src == Move.BlackBar && activePlayer == PlayerColor.Black)
                    {
                        ShowHighlight(_blackBarHighlight, _mats.HighlightSelect);
                    }
                }
            }
            else
            {
                // Highlight selected source
                int from = selectedFrom.Value;
                if (from >= 0 && from < 24)
                    ShowHighlight(_pointHighlights[from], _mats.HighlightSelect);
                else if (from == Move.WhiteBar && activePlayer == PlayerColor.White)
                    ShowHighlight(_whiteBarHighlight, _mats.HighlightSelect);
                else if (from == Move.BlackBar && activePlayer == PlayerColor.Black)
                    ShowHighlight(_blackBarHighlight, _mats.HighlightSelect);

                // Highlight valid destinations from selectedFrom
                for (int i = 0; i < legalMoves.Count; i++)
                {
                    Move m = legalMoves[i];
                    if (m.From != from) continue;

                    if (m.IsBearOff)
                    {
                        if (activePlayer == PlayerColor.White)
                            ShowHighlight(_whiteOffHighlight, _mats.HighlightValid);
                        else
                            ShowHighlight(_blackOffHighlight, _mats.HighlightValid);
                    }
                    else if (m.To >= 0 && m.To < 24)
                    {
                        Material mat = m.IsHit ? _mats.HighlightDanger : _mats.HighlightValid;
                        ShowHighlight(_pointHighlights[m.To], mat);
                    }
                }
            }
        }

        public void PlayDiceRollAnimation(int d1, int d2)
        {
            BuildBoardIfNeeded();
            d1 = Mathf.Clamp(d1, 1, 6);
            d2 = Mathf.Clamp(d2, 1, 6);

            if (_die1Root != null) _die1Root.gameObject.SetActive(true);
            if (_die2Root != null) _die2Root.gameObject.SetActive(true);

            float sideX = _activePlayer == PlayerColor.White ? 2.4f : -2.4f;
            _die1EndPos = new Vector3(sideX - 0.42f, 0.23f, -0.18f);
            _die2EndPos = new Vector3(sideX + 0.42f, 0.23f, 0.22f);

            _die1StartPos = _die1EndPos + new Vector3(-1.4f, 1.8f, -0.6f);
            _die2StartPos = _die2EndPos + new Vector3(-1.1f, 2.1f, 0.7f);

            _die1TargetRot = Quaternion.Euler(0f, UnityEngine.Random.Range(-18f, 18f), 0f) * GetRotationForDieFace(d1);
            _die2TargetRot = Quaternion.Euler(0f, UnityEngine.Random.Range(-18f, 18f), 0f) * GetRotationForDieFace(d2);

            _die1SpinAxis = new Vector3(1.2f, 0.8f, 0.9f).normalized;
            _die2SpinAxis = new Vector3(-0.9f, 1.1f, 0.7f).normalized;

            _diceAnimTimer = 0f;
            _diceAnimating = true;
        }

        private void Update()
        {
            UpdateCheckerAnimations();
            UpdateDiceAnimation();
            UpdateDoublingCube();
            UpdateHighlightPulse();
            HandlePointerInput();
        }

        private void UpdateCheckerAnimations()
        {
            float dt = Time.deltaTime;
            float hoverWave = Mathf.Sin(Time.time * 5.2f) * 0.045f + 0.14f;

            UpdateCheckerList(_whiteCheckers, PlayerColor.White, dt, hoverWave);
            UpdateCheckerList(_blackCheckers, PlayerColor.Black, dt, hoverWave);
        }

        private void UpdateCheckerList(List<CheckerVisual> list, PlayerColor color, float dt, float hoverWave)
        {
            bool isColorActive = color == _activePlayer;

            for (int i = 0; i < list.Count; i++)
            {
                CheckerVisual cv = list[i];
                if (cv.Transform == null) continue;

                if (cv.IsAnimating)
                {
                    cv.AnimTime += dt;
                    float u = Mathf.Clamp01(cv.AnimTime / cv.AnimDuration);
                    float smooth = u * u * (3f - 2f * u);
                    Vector3 pos = Vector3.Lerp(cv.StartPos, cv.TargetPos, smooth);
                    pos.y += Mathf.Sin(u * Mathf.PI) * 0.85f;
                    cv.Transform.localPosition = pos;

                    if (u >= 1f)
                    {
                        cv.IsAnimating = false;
                        cv.Transform.localPosition = cv.TargetPos;
                    }
                }
                else
                {
                    bool selectedHover = isColorActive && _selectedFrom.HasValue && cv.IsTopOfStack && cv.LogicalLocation == _selectedFrom.Value;
                    Vector3 desired = cv.TargetPos;
                    if (selectedHover)
                    {
                        desired.y += hoverWave;
                    }
                    cv.Transform.localPosition = Vector3.Lerp(cv.Transform.localPosition, desired, Mathf.Clamp01(dt * 16f));
                }
            }
        }

        private void UpdateDiceAnimation()
        {
            if (!_diceAnimating || _die1Root == null || _die2Root == null) return;

            _diceAnimTimer += Time.deltaTime;
            float u = Mathf.Clamp01(_diceAnimTimer / DiceAnimDuration);
            float easeOut = 1f - Mathf.Pow(1f - u, 3f);

            // Bouncing arc
            float bounce = Mathf.Abs(Mathf.Sin(u * Mathf.PI * 2.5f)) * (1f - u) * 0.65f;

            Vector3 p1 = Vector3.Lerp(_die1StartPos, _die1EndPos, easeOut);
            p1.y = Mathf.Lerp(_die1StartPos.y, _die1EndPos.y, easeOut) + bounce;
            _die1Root.localPosition = p1;

            Vector3 p2 = Vector3.Lerp(_die2StartPos, _die2EndPos, easeOut);
            p2.y = Mathf.Lerp(_die2StartPos.y, _die2EndPos.y, easeOut) + bounce * 0.85f;
            _die2Root.localPosition = p2;

            float spinRemaining = (1f - easeOut) * 540f;
            _die1Root.localRotation = _die1TargetRot * Quaternion.AngleAxis(spinRemaining, _die1SpinAxis);
            _die2Root.localRotation = _die2TargetRot * Quaternion.AngleAxis(spinRemaining * 1.15f, _die2SpinAxis);

            if (u >= 1f)
            {
                _diceAnimating = false;
                _die1Root.localPosition = _die1EndPos;
                _die2Root.localPosition = _die2EndPos;
                _die1Root.localRotation = _die1TargetRot;
                _die2Root.localRotation = _die2TargetRot;
            }
        }

        private void UpdateDoublingCube()
        {
            if (_doublingCube == null) return;
            _doublingCube.localPosition = Vector3.Lerp(_doublingCube.localPosition, _cubeTargetPos, Mathf.Clamp01(Time.deltaTime * 8f));
        }

        private void UpdateHighlightPulse()
        {
            float pulse = 1f + Mathf.Sin(Time.time * 4.5f) * 0.06f;
            for (int i = 0; i < 24; i++)
            {
                if (_pointHighlights[i] != null && _pointHighlights[i].Root.activeSelf)
                {
                    _pointHighlights[i].Root.transform.localScale = new Vector3(pulse, 1f, pulse);
                }
            }
        }

        private void HandlePointerInput()
        {
            Vector2 screenPos = Vector2.zero;
            bool clicked = false;
            int pointerId = -1;

            if (Mouse.current != null && Mouse.current.leftButton.wasPressedThisFrame)
            {
                screenPos = Mouse.current.position.ReadValue();
                clicked = true;
            }
            else if (Touchscreen.current != null && Touchscreen.current.primaryTouch.press.wasPressedThisFrame)
            {
                screenPos = Touchscreen.current.primaryTouch.position.ReadValue();
                pointerId = Touchscreen.current.primaryTouch.touchId.ReadValue();
                clicked = true;
            }

            if (!clicked) return;

            if (EventSystem.current != null)
            {
                if (pointerId >= 0)
                {
                    if (EventSystem.current.IsPointerOverGameObject(pointerId)) return;
                }
                else
                {
                    if (EventSystem.current.IsPointerOverGameObject()) return;
                }
            }

            Camera cam = Camera.main;
            if (cam == null) return;

            Ray ray = cam.ScreenPointToRay(screenPos);
            if (Physics.Raycast(ray, out RaycastHit hit, 60f))
            {
                var loc = hit.collider.GetComponent<BoardLocationCollider>();
                if (loc != null)
                {
                    DispatchLocationClick(loc);
                }
            }
        }

        private void DispatchLocationClick(BoardLocationCollider loc)
        {
            switch (loc.Kind)
            {
                case LocationKind.Point:
                    OnLocationClicked?.Invoke(loc.Index);
                    break;
                case LocationKind.WhiteBar:
                    if (_activePlayer == PlayerColor.White)
                        OnLocationClicked?.Invoke(Move.WhiteBar);
                    break;
                case LocationKind.BlackBar:
                    if (_activePlayer == PlayerColor.Black)
                        OnLocationClicked?.Invoke(Move.BlackBar);
                    break;
                case LocationKind.WhiteOff:
                    if (_activePlayer == PlayerColor.White)
                        OnLocationClicked?.Invoke(Move.WhiteOff);
                    break;
                case LocationKind.BlackOff:
                    if (_activePlayer == PlayerColor.Black)
                        OnLocationClicked?.Invoke(Move.BlackOff);
                    break;
            }
        }

        // ------------------------------------------------------------------
        // Board Construction
        // ------------------------------------------------------------------

        private void BuildTabletopAndFrame()
        {
            // Wide parlor tabletop beneath the board (no floating void)
            CreateBox("Tabletop", new Vector3(0f, -0.38f, 0f), new Vector3(36f, 0.42f, 26f), _mats.TableBackdrop);

            // Recessed emerald baize playing surface
            float feltWidth = HalfBoardWidth * 2f + BarWidth + 0.1f;
            CreateBox("FeltFloor", new Vector3(0f, -0.05f, 0f), new Vector3(feltWidth, 0.10f, InnerDepth + 0.1f), _mats.FeltSurface);

            // Bear-off tray floor (dark felt)
            CreateBox("TrayFloor", new Vector3(TrayCenterX, -0.05f, 0f), new Vector3(TrayWidth + 0.1f, 0.10f, InnerDepth + 0.1f), _mats.FeltSurface);

            // Outer walnut rails
            float leftEdgeX = LeftHalfMinX - RailThickness * 0.5f;
            float rightInnerWallX = RightHalfMaxX + RailThickness * 0.375f;
            float rightOuterWallX = TrayCenterX + TrayWidth * 0.5f + RailThickness * 0.5f;
            float totalFrameWidth = rightOuterWallX - leftEdgeX + RailThickness;
            float frameCenterX = (leftEdgeX + rightOuterWallX) * 0.5f;
            float railY = 0.08f;

            // Top & Bottom rails
            CreateBox("RailTop", new Vector3(frameCenterX, railY, HalfDepth + RailThickness * 0.5f),
                new Vector3(totalFrameWidth, RailHeight, RailThickness), _mats.WalnutFrame);
            CreateBox("RailBottom", new Vector3(frameCenterX, railY, -(HalfDepth + RailThickness * 0.5f)),
                new Vector3(totalFrameWidth, RailHeight, RailThickness), _mats.WalnutFrame);

            // Left rail
            CreateBox("RailLeft", new Vector3(leftEdgeX, railY, 0f),
                new Vector3(RailThickness, RailHeight, InnerDepth), _mats.WalnutFrame);

            // Divider between main board and right bear-off tray
            CreateBox("RailTrayDivider", new Vector3(rightInnerWallX, railY, 0f),
                new Vector3(RailThickness * 0.75f, RailHeight, InnerDepth), _mats.WalnutFrame);

            // Right outer rail
            CreateBox("RailRight", new Vector3(rightOuterWallX, railY, 0f),
                new Vector3(RailThickness, RailHeight, InnerDepth), _mats.WalnutFrame);

            // Tray center horizontal divider (separates Black top tray & White bottom tray)
            CreateBox("TrayMidDivider", new Vector3(TrayCenterX, railY * 0.7f, 0f),
                new Vector3(TrayWidth, RailHeight * 0.7f, 0.24f), _mats.WalnutDarkTrim);

            // Brass trim strip on tray divider
            CreateBox("TrayMidBrass", new Vector3(TrayCenterX, railY * 0.7f + RailHeight * 0.36f, 0f),
                new Vector3(TrayWidth * 0.85f, 0.03f, 0.12f), _mats.BrassMetal);

            // Central walnut bar
            CreateBox("CenterBar", new Vector3(0f, 0.06f, 0f),
                new Vector3(BarWidth, 0.34f, InnerDepth), _mats.WalnutDarkTrim);

            // Two brushed-brass hinges on the central bar
            CreateBox("BrassHingeTop", new Vector3(0f, 0.24f, 2.35f), new Vector3(0.46f, 0.04f, 0.52f), _mats.BrassMetal);
            CreateBox("BrassHingeBottom", new Vector3(0f, 0.24f, -2.35f), new Vector3(0.46f, 0.04f, 0.52f), _mats.BrassMetal);

            // Subtle brass corner accents on outer frame
            float cornerZ = HalfDepth + RailThickness * 0.5f;
            CreateBox("BrassCornerTL", new Vector3(leftEdgeX, railY + RailHeight * 0.51f, cornerZ), new Vector3(0.32f, 0.02f, 0.32f), _mats.BrassMetal);
            CreateBox("BrassCornerBL", new Vector3(leftEdgeX, railY + RailHeight * 0.51f, -cornerZ), new Vector3(0.32f, 0.02f, 0.32f), _mats.BrassMetal);
            CreateBox("BrassCornerTR", new Vector3(rightOuterWallX, railY + RailHeight * 0.51f, cornerZ), new Vector3(0.32f, 0.02f, 0.32f), _mats.BrassMetal);
            CreateBox("BrassCornerBR", new Vector3(rightOuterWallX, railY + RailHeight * 0.51f, -cornerZ), new Vector3(0.32f, 0.02f, 0.32f), _mats.BrassMetal);
        }

        private void BuildPointsAndColliders()
        {
            for (int p = 0; p < 24; p++)
            {
                bool isTop = p < 12;
                float x = GetPointX(p);
                float baseZ = isTop ? HalfDepth : -HalfDepth;

                var pointGo = new GameObject($"Point_{p:00}");
                pointGo.transform.SetParent(_boardRoot, false);
                pointGo.transform.localPosition = new Vector3(x, 0.006f, baseZ);
                pointGo.transform.localRotation = isTop ? Quaternion.Euler(0f, 180f, 0f) : Quaternion.identity;

                var mf = pointGo.AddComponent<MeshFilter>();
                mf.sharedMesh = _pointPrismMesh;

                var mr = pointGo.AddComponent<MeshRenderer>();
                mr.sharedMaterial = (p % 2 == 0) ? _mats.PointDark : _mats.PointLight;
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

                // Invisible clickable collider covering the full point lane
                var colGo = new GameObject($"PointCollider_{p:00}");
                colGo.transform.SetParent(_boardRoot, false);
                colGo.transform.localPosition = new Vector3(x, 0.16f, isTop ? HalfDepth * 0.5f : -HalfDepth * 0.5f);
                var bc = colGo.AddComponent<BoxCollider>();
                bc.size = new Vector3(PointWidth * 0.96f, 0.36f, HalfDepth * 0.96f);
                var loc = colGo.AddComponent<BoardLocationCollider>();
                loc.Kind = LocationKind.Point;
                loc.Index = p;
            }

            // White Bar collider (bottom half of center bar)
            CreateLocationCollider("WhiteBarCollider", new Vector3(0f, 0.25f, -1.6f), new Vector3(BarWidth * 1.1f, 0.5f, 3.0f), LocationKind.WhiteBar, Move.WhiteBar);
            // Black Bar collider (top half of center bar)
            CreateLocationCollider("BlackBarCollider", new Vector3(0f, 0.25f, 1.6f), new Vector3(BarWidth * 1.1f, 0.5f, 3.0f), LocationKind.BlackBar, Move.BlackBar);
            // White Bear-Off Tray collider (bottom-right tray)
            CreateLocationCollider("WhiteOffCollider", new Vector3(TrayCenterX, 0.2f, -HalfDepth * 0.5f), new Vector3(TrayWidth, 0.5f, HalfDepth * 0.92f), LocationKind.WhiteOff, Move.WhiteOff);
            // Black Bear-Off Tray collider (top-right tray)
            CreateLocationCollider("BlackOffCollider", new Vector3(TrayCenterX, 0.2f, HalfDepth * 0.5f), new Vector3(TrayWidth, 0.5f, HalfDepth * 0.92f), LocationKind.BlackOff, Move.BlackOff);
        }

        private void BuildCheckers()
        {
            for (int i = 0; i < 15; i++)
            {
                _whiteCheckers.Add(CreateCheckerVisual($"WhiteChecker_{i:00}", _mats.CheckerIvory));
                _blackCheckers.Add(CreateCheckerVisual($"BlackChecker_{i:00}", _mats.CheckerEbony));
            }
        }

        private CheckerVisual CreateCheckerVisual(string name, Material mat)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_boardRoot, false);

            var mf = go.AddComponent<MeshFilter>();
            mf.sharedMesh = _checkerMesh;

            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;

            return new CheckerVisual
            {
                Transform = go.transform,
                TargetPos = Vector3.zero,
                StartPos = Vector3.zero,
                LogicalLocation = -999
            };
        }

        private void BuildDice()
        {
            _die1Root = CreateDieVisual("Die_1");
            _die2Root = CreateDieVisual("Die_2");
            _die1Root.gameObject.SetActive(false);
            _die2Root.gameObject.SetActive(false);
        }

        private Transform CreateDieVisual(string name)
        {
            var root = new GameObject(name).transform;
            root.SetParent(_boardRoot, false);

            const float size = 0.42f;
            const float half = size * 0.5f;
            const float pipOffset = size * 0.27f;

            var cube = GameObject.CreatePrimitive(PrimitiveType.Cube);
            cube.name = "Body";
            cube.transform.SetParent(root, false);
            cube.transform.localScale = new Vector3(size, size, size);
            DestroyImmediateOrRuntime(cube.GetComponent<Collider>());
            cube.GetComponent<MeshRenderer>().sharedMaterial = _mats.DiceIvory;

            // +Y = 1
            AddPipsToFace(root, Vector3.up * (half + 0.004f), Vector3.right, Vector3.forward, pipOffset, new[] { Vector2.zero });
            // -Y = 6
            AddPipsToFace(root, Vector3.down * (half + 0.004f), Vector3.right, Vector3.back, pipOffset, new[]
            {
                new Vector2(-1, -1), new Vector2(-1, 0), new Vector2(-1, 1),
                new Vector2(1, -1),  new Vector2(1, 0),  new Vector2(1, 1)
            });
            // +Z = 2
            AddPipsToFace(root, Vector3.forward * (half + 0.004f), Vector3.right, Vector3.up, pipOffset, new[]
            {
                new Vector2(-1, -1), new Vector2(1, 1)
            });
            // -Z = 5
            AddPipsToFace(root, Vector3.back * (half + 0.004f), Vector3.left, Vector3.up, pipOffset, new[]
            {
                new Vector2(-1, -1), new Vector2(-1, 1), Vector2.zero, new Vector2(1, -1), new Vector2(1, 1)
            });
            // +X = 3
            AddPipsToFace(root, Vector3.right * (half + 0.004f), Vector3.back, Vector3.up, pipOffset, new[]
            {
                new Vector2(-1, -1), Vector2.zero, new Vector2(1, 1)
            });
            // -X = 4
            AddPipsToFace(root, Vector3.left * (half + 0.004f), Vector3.forward, Vector3.up, pipOffset, new[]
            {
                new Vector2(-1, -1), new Vector2(-1, 1), new Vector2(1, -1), new Vector2(1, 1)
            });

            return root;
        }

        private void AddPipsToFace(Transform parent, Vector3 faceCenter, Vector3 axisU, Vector3 axisV, float spread, Vector2[] coords)
        {
            Vector3 normal = faceCenter.normalized;
            Quaternion rot = Quaternion.FromToRotation(Vector3.up, normal);

            for (int i = 0; i < coords.Length; i++)
            {
                var pip = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
                pip.name = "Pip";
                pip.transform.SetParent(parent, false);
                pip.transform.localPosition = faceCenter + axisU * (coords[i].x * spread) + axisV * (coords[i].y * spread);
                pip.transform.localRotation = rot;
                pip.transform.localScale = new Vector3(0.078f, 0.008f, 0.078f);
                DestroyImmediateOrRuntime(pip.GetComponent<Collider>());
                var mr = pip.GetComponent<MeshRenderer>();
                mr.sharedMaterial = _mats.DicePipDark;
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            }
        }

        private void BuildDoublingCube()
        {
            var cube = GameObject.CreatePrimitive(PrimitiveType.Cube);
            cube.name = "DoublingCube";
            cube.transform.SetParent(_boardRoot, false);
            cube.transform.localScale = new Vector3(0.54f, 0.54f, 0.54f);
            DestroyImmediateOrRuntime(cube.GetComponent<Collider>());
            cube.GetComponent<MeshRenderer>().sharedMaterial = _mats.BrassMetal;
            _doublingCube = cube.transform;
            _cubeTargetPos = new Vector3(LeftHalfMinX - RailThickness - 0.58f, 0.28f, 0f);
            _doublingCube.localPosition = _cubeTargetPos;
        }

        private void BuildHighlights()
        {
            for (int p = 0; p < 24; p++)
            {
                bool isTop = p < 12;
                float x = GetPointX(p);
                float z = isTop ? HalfDepth - 0.55f : -HalfDepth + 0.55f;
                _pointHighlights[p] = CreateHighlightMarker($"HighlightPoint_{p:00}", new Vector3(x, 0.03f, z), 1f);
            }

            _whiteBarHighlight = CreateHighlightMarker("HighlightWhiteBar", new Vector3(0f, 0.25f, -1.2f), 0.9f);
            _blackBarHighlight = CreateHighlightMarker("HighlightBlackBar", new Vector3(0f, 0.25f, 1.2f), 0.9f);
            _whiteOffHighlight = CreateHighlightMarker("HighlightWhiteOff", new Vector3(TrayCenterX, 0.04f, -2.0f), 1.15f);
            _blackOffHighlight = CreateHighlightMarker("HighlightBlackOff", new Vector3(TrayCenterX, 0.04f, 2.0f), 1.15f);

            HideAllHighlights();
        }

        private HighlightMarker CreateHighlightMarker(string name, Vector3 pos, float scale)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_boardRoot, false);
            go.transform.localPosition = pos;
            go.transform.localScale = new Vector3(scale, 1f, scale);

            var mf = go.AddComponent<MeshFilter>();
            mf.sharedMesh = _ringMesh;

            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = _mats.HighlightValid;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            return new HighlightMarker
            {
                Root = go,
                Renderer = mr,
                BaseY = pos.y
            };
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

        private static void ShowHighlight(HighlightMarker marker, Material mat)
        {
            if (marker == null) return;
            marker.Renderer.sharedMaterial = mat;
            marker.Root.SetActive(true);
        }

        // ------------------------------------------------------------------
        // Coordinate & Slot Math
        // ------------------------------------------------------------------

        private static float GetPointX(int point)
        {
            // 0..5: top-right, right-to-left (0 is rightmost)
            if (point < 6)
            {
                int col = 5 - point; // 0..5
                return RightHalfMinX + (col + 0.5f) * PointWidth;
            }
            // 6..11: top-left, right-to-left (6 is nearest bar, 11 is leftmost)
            if (point < 12)
            {
                int col = 11 - point; // 0..5
                return LeftHalfMinX + (col + 0.5f) * PointWidth;
            }
            // 12..17: bottom-left, left-to-right (12 is leftmost, 17 is nearest bar)
            if (point < 18)
            {
                int col = point - 12; // 0..5
                return LeftHalfMinX + (col + 0.5f) * PointWidth;
            }
            // 18..23: bottom-right, left-to-right (18 is nearest bar, 23 is rightmost)
            {
                int col = point - 18; // 0..5
                return RightHalfMinX + (col + 0.5f) * PointWidth;
            }
        }

        private static Vector3 GetPointCheckerPosition(int point, int stackIndex)
        {
            bool isTop = point < 12;
            float x = GetPointX(point);
            int layer = stackIndex / 5;
            int slotInLayer = stackIndex % 5;

            float baseZ = isTop
                ? (HalfDepth - CheckerRadius - 0.08f) - slotInLayer * CheckerSpacingZ
                : (-HalfDepth + CheckerRadius + 0.08f) + slotInLayer * CheckerSpacingZ;

            float y = 0.032f + layer * (CheckerHeight + 0.015f);
            return new Vector3(x, y, baseZ);
        }

        private static Vector3 GetBarCheckerPosition(PlayerColor color, int stackIndex)
        {
            float zSign = color == PlayerColor.White ? -1f : 1f;
            int slot = stackIndex % 3;
            int layer = stackIndex / 3;
            float z = zSign * (0.75f + slot * 0.72f);
            float y = 0.24f + layer * (CheckerHeight + 0.015f);
            return new Vector3(0f, y, z);
        }

        private static Vector3 GetOffCheckerPosition(PlayerColor color, int index)
        {
            float zStart = color == PlayerColor.White ? -0.55f : 0.55f;
            float zDir = color == PlayerColor.White ? -1f : 1f;
            int row = index % 8;
            int layer = index / 8;
            float z = zStart + zDir * (row * 0.42f);
            float y = 0.04f + layer * (CheckerHeight + 0.015f);
            return new Vector3(TrayCenterX, y, z);
        }

        private void PositionDiceForTurn(PlayerColor turn)
        {
            if (_die1Root == null || _die2Root == null) return;
            float sideX = turn == PlayerColor.White ? 2.4f : -2.4f;
            _die1Root.localPosition = new Vector3(sideX - 0.42f, 0.23f, -0.18f);
            _die2Root.localPosition = new Vector3(sideX + 0.42f, 0.23f, 0.22f);
        }

        private static Quaternion GetRotationForDieFace(int face)
        {
            // Face mapping on die cube: +Y=1, -Y=6, +Z=2, -Z=5, +X=3, -X=4
            switch (face)
            {
                case 1: return Quaternion.identity;
                case 6: return Quaternion.Euler(180f, 0f, 0f);
                case 2: return Quaternion.Euler(-90f, 0f, 0f);
                case 5: return Quaternion.Euler(90f, 0f, 0f);
                case 3: return Quaternion.Euler(0f, 0f, 90f);
                case 4: return Quaternion.Euler(0f, 0f, -90f);
                default: return Quaternion.identity;
            }
        }

        private static void AssignCheckerTargets(
            List<CheckerVisual> visuals,
            List<(Vector3 pos, int loc, bool isTop)> targets,
            bool animate)
        {
            // Greedy nearest-match so stationary checkers don't swap places and only moved checkers arc
            int n = Mathf.Min(visuals.Count, targets.Count);
            bool[] usedTarget = new bool[targets.Count];
            int[] assigned = new int[visuals.Count];
            for (int i = 0; i < assigned.Length; i++) assigned[i] = -1;

            // Pass 1: exact or near-exact match
            for (int i = 0; i < n; i++)
            {
                Vector3 cur = visuals[i].TargetPos;
                for (int j = 0; j < n; j++)
                {
                    if (usedTarget[j]) continue;
                    if ((cur - targets[j].pos).sqrMagnitude < 0.002f)
                    {
                        assigned[i] = j;
                        usedTarget[j] = true;
                        break;
                    }
                }
            }

            // Pass 2: assign remaining visuals to closest unused targets
            for (int i = 0; i < n; i++)
            {
                if (assigned[i] != -1) continue;
                int bestJ = -1;
                float bestDist = float.MaxValue;
                Vector3 cur = visuals[i].Transform.localPosition;
                for (int j = 0; j < n; j++)
                {
                    if (usedTarget[j]) continue;
                    float d = (cur - targets[j].pos).sqrMagnitude;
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
                var target = targets[j];
                bool moved = (cv.TargetPos - target.pos).sqrMagnitude > 0.01f;

                cv.LogicalLocation = target.loc;
                cv.IsTopOfStack = target.isTop;

                if (!animate || !moved)
                {
                    cv.TargetPos = target.pos;
                    cv.StartPos = target.pos;
                    cv.IsAnimating = false;
                    cv.Transform.localPosition = target.pos;
                }
                else
                {
                    cv.StartPos = cv.Transform.localPosition;
                    cv.TargetPos = target.pos;
                    cv.AnimTime = 0f;
                    cv.AnimDuration = 0.28f;
                    cv.IsAnimating = true;
                }
            }
        }

        // ------------------------------------------------------------------
        // Primitive & Procedural Mesh Builders
        // ------------------------------------------------------------------

        private GameObject CreateBox(string name, Vector3 pos, Vector3 scale, Material mat)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
            go.name = name;
            go.transform.SetParent(_boardRoot, false);
            go.transform.localPosition = pos;
            go.transform.localScale = scale;
            DestroyImmediateOrRuntime(go.GetComponent<Collider>());
            go.GetComponent<MeshRenderer>().sharedMaterial = mat;
            return go;
        }

        private void CreateLocationCollider(string name, Vector3 pos, Vector3 size, LocationKind kind, int index)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_boardRoot, false);
            go.transform.localPosition = pos;
            var bc = go.AddComponent<BoxCollider>();
            bc.size = size;
            var loc = go.AddComponent<BoardLocationCollider>();
            loc.Kind = kind;
            loc.Index = index;
        }

        private static Mesh CreatePointPrismMesh(float baseWidth, float length, float height)
        {
            float hw = baseWidth * 0.5f;
            var mesh = new Mesh { name = "OBG_PointPrism" };

            Vector3 b0 = new Vector3(-hw, 0f, 0f);
            Vector3 b1 = new Vector3(hw, 0f, 0f);
            Vector3 b2 = new Vector3(0f, 0f, length);
            Vector3 t0 = new Vector3(-hw, height, 0f);
            Vector3 t1 = new Vector3(hw, height, 0f);
            Vector3 t2 = new Vector3(0f, height, length);

            Vector3[] verts =
            {
                // Top face (flat-shaded)
                t0, t2, t1,
                // Left side
                b0, t0, t2, b2,
                // Right side
                b1, b2, t2, t1,
                // Base side
                b0, b1, t1, t0
            };

            int[] tris =
            {
                0, 1, 2,
                3, 4, 5, 3, 5, 6,
                7, 8, 9, 7, 9, 10,
                11, 12, 13, 11, 13, 14
            };

            mesh.vertices = verts;
            mesh.triangles = tris;
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        private static Mesh CreateBeveledCheckerMesh(float radius, float height, int segments)
        {
            // Lathe profile for a realistic chamfered & slightly dished parlor checker
            float bevel = 0.032f;
            float dishDepth = 0.014f;
            Vector2[] profile =
            {
                new Vector2(0f, 0f),
                new Vector2(radius - bevel, 0f),
                new Vector2(radius, bevel),
                new Vector2(radius, height - bevel),
                new Vector2(radius - bevel, height),
                new Vector2(radius * 0.68f, height),
                new Vector2(radius * 0.56f, height - dishDepth),
                new Vector2(0f, height - dishDepth)
            };

            int rings = profile.Length;
            int vertCount = rings * (segments + 1);
            Vector3[] verts = new Vector3[vertCount];
            var tris = new List<int>(segments * (rings - 1) * 6);

            for (int r = 0; r < rings; r++)
            {
                float rad = profile[r].x;
                float y = profile[r].y;
                for (int s = 0; s <= segments; s++)
                {
                    float a = (float)s / segments * Mathf.PI * 2f;
                    verts[r * (segments + 1) + s] = new Vector3(Mathf.Cos(a) * rad, y, Mathf.Sin(a) * rad);
                }
            }

            for (int r = 0; r < rings - 1; r++)
            {
                for (int s = 0; s < segments; s++)
                {
                    int a = r * (segments + 1) + s;
                    int b = a + 1;
                    int c = (r + 1) * (segments + 1) + s;
                    int d = c + 1;

                    tris.Add(a);
                    tris.Add(c);
                    tris.Add(b);

                    tris.Add(b);
                    tris.Add(c);
                    tris.Add(d);
                }
            }

            var mesh = new Mesh { name = "OBG_BeveledChecker" };
            mesh.vertices = verts;
            mesh.triangles = tris.ToArray();
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        private static Mesh CreateHighlightRingMesh(float innerR, float outerR, float height, int segments)
        {
            var verts = new List<Vector3>((segments + 1) * 2);
            var tris = new List<int>(segments * 6);

            for (int s = 0; s <= segments; s++)
            {
                float a = (float)s / segments * Mathf.PI * 2f;
                float c = Mathf.Cos(a);
                float sn = Mathf.Sin(a);
                verts.Add(new Vector3(c * innerR, height, sn * innerR));
                verts.Add(new Vector3(c * outerR, height, sn * outerR));
            }

            for (int s = 0; s < segments; s++)
            {
                int i0 = s * 2;
                int i1 = i0 + 1;
                int i2 = i0 + 2;
                int i3 = i0 + 3;

                tris.Add(i0);
                tris.Add(i2);
                tris.Add(i1);

                tris.Add(i1);
                tris.Add(i2);
                tris.Add(i3);
            }

            var mesh = new Mesh { name = "OBG_HighlightRing" };
            mesh.vertices = verts.ToArray();
            mesh.triangles = tris.ToArray();
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        private static void DestroyImmediateOrRuntime(UnityEngine.Object obj)
        {
            if (obj == null) return;
            if (Application.isPlaying)
                Destroy(obj);
            else
                DestroyImmediate(obj);
        }

        private static void DestroyRuntimeObj(UnityEngine.Object obj)
        {
            if (obj == null) return;
            if (Application.isPlaying)
                Destroy(obj);
            else
                DestroyImmediate(obj);
        }
    }
}
