using System;
using System.Collections.Generic;
using UnityEngine;

namespace DoubleCube.Services
{
    public interface IAnalyticsProvider
    {
        /// <summary>Whether events go anywhere, so that asking for permission makes sense.</summary>
        bool IsAvailable { get; }

        void Initialize();
        void LogEvent(string name, Dictionary<string, object> parameters = null);
        void SetEnabled(bool enabled);
    }

    public interface ICrashReporter
    {
        void Initialize();
        void RecordException(Exception ex);
        void LogBreadcrumb(string msg);
        void SetEnabled(bool enabled);
    }

    /// <summary>
    /// Default zero-dependency analytics provider for open-source builds.
    /// Emits no network traffic; optionally logs events in the Unity Editor or Development builds.
    /// </summary>
    public sealed class LocalAnalyticsProvider : IAnalyticsProvider
    {
        private bool _enabled = true;
        private readonly bool _verboseLogging;

        public bool IsAvailable => false;

        public LocalAnalyticsProvider(bool verboseLogging = false)
        {
            _verboseLogging = verboseLogging;
        }

        public void Initialize()
        {
            if (_verboseLogging)
            {
                Debug.Log("[DoubleCube][Analytics] LocalAnalyticsProvider initialized (no network telemetry).");
            }
        }

        public void LogEvent(string name, Dictionary<string, object> parameters = null)
        {
            if (!_enabled || !_verboseLogging || string.IsNullOrEmpty(name))
            {
                return;
            }

            if (parameters == null || parameters.Count == 0)
            {
                Debug.Log($"[DoubleCube][Analytics] Event: {name}");
                return;
            }

            var parts = new List<string>(parameters.Count);
            foreach (var kvp in parameters)
            {
                parts.Add($"{kvp.Key}={kvp.Value}");
            }
            Debug.Log($"[DoubleCube][Analytics] Event: {name} ({string.Join(", ", parts)})");
        }

        public void SetEnabled(bool enabled)
        {
            _enabled = enabled;
        }
    }

    /// <summary>
    /// Default zero-dependency crash reporter for open-source builds.
    /// </summary>
    public sealed class LocalCrashReporter : ICrashReporter
    {
        private bool _enabled = true;
        private readonly bool _verboseLogging;

        public LocalCrashReporter(bool verboseLogging = false)
        {
            _verboseLogging = verboseLogging;
        }

        public void Initialize()
        {
            if (_verboseLogging)
            {
                Debug.Log("[DoubleCube][CrashReporter] LocalCrashReporter initialized.");
            }
        }

        public void RecordException(Exception ex)
        {
            if (!_enabled || ex == null)
            {
                return;
            }

            if (_verboseLogging)
            {
                Debug.LogException(ex);
            }
        }

        public void LogBreadcrumb(string msg)
        {
            if (!_enabled || !_verboseLogging || string.IsNullOrEmpty(msg))
            {
                return;
            }

            Debug.Log($"[DoubleCube][Breadcrumb] {msg}");
        }

        public void SetEnabled(bool enabled)
        {
            _enabled = enabled;
        }
    }

#if FIREBASE_ANALYTICS
    /// <summary>
    /// Optional Google Analytics for Firebase adapter.
    /// Enabled by adding FIREBASE_ANALYTICS to Scripting Define Symbols after importing Firebase Analytics SDK.
    /// </summary>
    public sealed class FirebaseAnalyticsProvider : IAnalyticsProvider
    {
        private bool _enabled;

        public bool IsAvailable => true;

        public void Initialize()
        {
            Firebase.Analytics.FirebaseAnalytics.SetAnalyticsCollectionEnabled(_enabled);
        }

        public void LogEvent(string name, Dictionary<string, object> parameters = null)
        {
            if (!_enabled || string.IsNullOrEmpty(name))
            {
                return;
            }

            if (parameters == null || parameters.Count == 0)
            {
                Firebase.Analytics.FirebaseAnalytics.LogEvent(name);
                return;
            }

            var fbParams = new List<Firebase.Analytics.Parameter>(parameters.Count);
            foreach (var kvp in parameters)
            {
                if (string.IsNullOrEmpty(kvp.Key) || kvp.Value == null)
                {
                    continue;
                }

                switch (kvp.Value)
                {
                    case int i:
                        fbParams.Add(new Firebase.Analytics.Parameter(kvp.Key, (long)i));
                        break;
                    case long l:
                        fbParams.Add(new Firebase.Analytics.Parameter(kvp.Key, l));
                        break;
                    case float f:
                        fbParams.Add(new Firebase.Analytics.Parameter(kvp.Key, (double)f));
                        break;
                    case double d:
                        fbParams.Add(new Firebase.Analytics.Parameter(kvp.Key, d));
                        break;
                    case bool b:
                        fbParams.Add(new Firebase.Analytics.Parameter(kvp.Key, b ? 1L : 0L));
                        break;
                    default:
                        fbParams.Add(new Firebase.Analytics.Parameter(kvp.Key, kvp.Value.ToString()));
                        break;
                }
            }

            Firebase.Analytics.FirebaseAnalytics.LogEvent(name, fbParams.ToArray());
        }

        public void SetEnabled(bool enabled)
        {
            _enabled = enabled;
            Firebase.Analytics.FirebaseAnalytics.SetAnalyticsCollectionEnabled(enabled);
        }
    }
#endif

#if FIREBASE_CRASHLYTICS
    /// <summary>
    /// Optional Firebase Crashlytics adapter.
    /// Enabled by adding FIREBASE_CRASHLYTICS to Scripting Define Symbols after importing Firebase Crashlytics SDK.
    /// </summary>
    public sealed class FirebaseCrashlyticsReporter : ICrashReporter
    {
        private bool _enabled = true;

        public void Initialize()
        {
            Firebase.Crashlytics.Crashlytics.IsCrashlyticsCollectionEnabled = _enabled;
        }

        public void RecordException(Exception ex)
        {
            if (!_enabled || ex == null)
            {
                return;
            }

            Firebase.Crashlytics.Crashlytics.RecordException(ex);
        }

        public void LogBreadcrumb(string msg)
        {
            if (!_enabled || string.IsNullOrEmpty(msg))
            {
                return;
            }

            Firebase.Crashlytics.Crashlytics.Log(msg);
        }

        public void SetEnabled(bool enabled)
        {
            _enabled = enabled;
            Firebase.Crashlytics.Crashlytics.IsCrashlyticsCollectionEnabled = enabled;
        }
    }
#endif

    /// <summary>
    /// Privacy-respecting analytics and crash reporting facade.
    /// Everything is off until the player agrees. Their answer is kept in PlayerPrefs.
    /// </summary>
    public sealed class AnalyticsService
    {
        private const string ConsentPrefKey = "DoubleCube.AnalyticsConsent";

        private static AnalyticsService _instance;
        public static AnalyticsService Instance => _instance ??= new AnalyticsService();

        private IAnalyticsProvider _analyticsProvider;
        private ICrashReporter _crashReporter;
        private bool _initialized;
        private bool _consentEnabled;
        private bool _hasFinishedMatch;

        public event Action<bool> OnConsentChanged;

        private AnalyticsService()
        {
            _consentEnabled = PlayerPrefs.GetInt(ConsentPrefKey, 0) == 1;
        }

        public bool ConsentEnabled
        {
            get => _consentEnabled;
            set
            {
                // Saved even when nothing changes, because a "no" is an answer too.
                PlayerPrefs.SetInt(ConsentPrefKey, value ? 1 : 0);
                PlayerPrefs.Save();
                if (_consentEnabled == value)
                {
                    return;
                }

                _consentEnabled = value;

                _analyticsProvider?.SetEnabled(_consentEnabled);
                _crashReporter?.SetEnabled(_consentEnabled);
                OnConsentChanged?.Invoke(_consentEnabled);
            }
        }

        /// <summary>
        /// Whether to ask the player now: once ever, and only after a finished match, when they know what they'd be helping.
        /// </summary>
        public bool ShouldAskForConsent => _hasFinishedMatch && _analyticsProvider != null && _analyticsProvider.IsAvailable
                                           && !PlayerPrefs.HasKey(ConsentPrefKey);

        public void Initialize(IAnalyticsProvider analyticsProvider = null, ICrashReporter crashReporter = null)
        {
            if (_initialized && analyticsProvider == null && crashReporter == null)
            {
                return;
            }

            _analyticsProvider = analyticsProvider ?? CreateDefaultAnalyticsProvider();
            _crashReporter = crashReporter ?? CreateDefaultCrashReporter();

            _analyticsProvider.SetEnabled(_consentEnabled);
            _crashReporter.SetEnabled(_consentEnabled);

            _analyticsProvider.Initialize();
            _crashReporter.Initialize();

            _initialized = true;
        }

        public void LogEvent(string name, Dictionary<string, object> parameters = null)
        {
            EnsureInitialized();
            if (!_consentEnabled)
            {
                return;
            }

            _analyticsProvider.LogEvent(name, parameters);
        }

        public void TrackMatchStart(string mode, string difficulty)
        {
            LogEvent("match_start", new Dictionary<string, object>
            {
                { "mode", mode ?? "unknown" },
                { "difficulty", difficulty ?? "none" }
            });
            LogBreadcrumb($"Match started: mode={mode}, difficulty={difficulty}");
        }

        public void TrackMatchEnd(string mode, string winner, string winType, int moves)
        {
            _hasFinishedMatch = true;
            LogEvent("match_end", new Dictionary<string, object>
            {
                { "mode", mode ?? "unknown" },
                { "winner", winner ?? "none" },
                { "win_type", winType ?? "normal" },
                { "moves", moves }
            });
            LogBreadcrumb($"Match ended: mode={mode}, winner={winner}, winType={winType}, moves={moves}");
        }

        public void TrackDonationClicked(string optionId)
        {
            LogEvent("donation_clicked", new Dictionary<string, object>
            {
                { "option_id", optionId ?? "unknown" }
            });
        }

        public void RecordException(Exception ex)
        {
            EnsureInitialized();
            if (!_consentEnabled || ex == null)
            {
                return;
            }

            _crashReporter.RecordException(ex);
        }

        public void LogBreadcrumb(string msg)
        {
            EnsureInitialized();
            if (!_consentEnabled || string.IsNullOrEmpty(msg))
            {
                return;
            }

            _crashReporter.LogBreadcrumb(msg);
        }

        private void EnsureInitialized()
        {
            if (!_initialized)
            {
                Initialize();
            }
        }

        private static IAnalyticsProvider CreateDefaultAnalyticsProvider()
        {
#if FIREBASE_ANALYTICS
            return new FirebaseAnalyticsProvider();
#elif UNITY_WEBGL && !UNITY_EDITOR
            return new WebAnalyticsProvider();
#else
            return new LocalAnalyticsProvider(Debug.isDebugBuild);
#endif
        }

        private static ICrashReporter CreateDefaultCrashReporter()
        {
#if FIREBASE_CRASHLYTICS
            return new FirebaseCrashlyticsReporter();
#else
            return new LocalCrashReporter(Debug.isDebugBuild);
#endif
        }
    }
}
