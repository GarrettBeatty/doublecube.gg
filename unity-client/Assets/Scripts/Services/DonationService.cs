using System;
using System.Collections.Generic;
using UnityEngine;

namespace DoubleCube.Services
{
    public readonly struct DonationOption
    {
        public readonly string Id;
        public readonly string Label;
        public readonly string Subtitle;
        public readonly string Url;

        public DonationOption(string id, string label, string subtitle, string url)
        {
            Id = id;
            Label = label;
            Subtitle = subtitle;
            Url = url;
        }
    }

    /// <summary>
    /// Optional interface for native store tip-jar IAP integration (e.g., Unity IAP on iOS/Android).
    /// </summary>
    public interface ITipJarIAPProvider
    {
        bool IsAvailable { get; }
        void Initialize();
        void PurchaseTip(string productId, Action<bool, string> onComplete);
        void RestorePurchases(Action<bool> onComplete);
    }

    /// <summary>
    /// Manages voluntary open-source support links, optional tip-jar IAP hooks,
    /// and the honor-system Supporter status that disables optional ads.
    /// </summary>
    public sealed class DonationService
    {
        private const string SupporterPrefKey = "DoubleCube.IsSupporter";

        // Edit these URLs in one place when deploying your own fork/release.
        public const string WebsiteUrl = "https://doublecube.beatty.codes";

        private static readonly DonationOption[] DefaultOptions =
        {
            new DonationOption(
                "website_donate",
                "DoubleCube Website",
                "Visit doublecube.beatty.codes to support & learn more",
                "https://doublecube.beatty.codes"
            ),
            new DonationOption(
                "github_sponsors",
                "GitHub Sponsors",
                "Monthly or one-time open-source sponsorship",
                "https://github.com/sponsors/doublecube"
            ),
            new DonationOption(
                "kofi",
                "Ko-fi",
                "Drop a quick tip with zero platform fee",
                "https://ko-fi.com/doublecube"
            )
        };

        private static DonationService _instance;
        public static DonationService Instance => _instance ??= new DonationService();

        private readonly List<DonationOption> _options;
        private ITipJarIAPProvider _iapProvider;
        private bool _isSupporter;

        public event Action<bool> OnSupporterStatusChanged;

        private DonationService()
        {
            _options = new List<DonationOption>(DefaultOptions);
            _isSupporter = PlayerPrefs.GetInt(SupporterPrefKey, 0) == 1;
        }

        public IReadOnlyList<DonationOption> Options => _options;

        public bool HasIAPProvider => _iapProvider != null && _iapProvider.IsAvailable;

        public bool IsSupporter
        {
            get => _isSupporter;
            set
            {
                if (_isSupporter == value)
                {
                    return;
                }

                _isSupporter = value;
                PlayerPrefs.SetInt(SupporterPrefKey, _isSupporter ? 1 : 0);
                PlayerPrefs.Save();
                OnSupporterStatusChanged?.Invoke(_isSupporter);
            }
        }

        public void Initialize(ITipJarIAPProvider iapProvider = null, IEnumerable<DonationOption> customOptions = null)
        {
            if (customOptions != null)
            {
                _options.Clear();
                _options.AddRange(customOptions);
            }

            if (iapProvider != null)
            {
                _iapProvider = iapProvider;
                _iapProvider.Initialize();
            }
        }

        public bool OpenDonationLink(string optionId)
        {
            if (string.IsNullOrEmpty(optionId))
            {
                return false;
            }

            for (int i = 0; i < _options.Count; i++)
            {
                if (string.Equals(_options[i].Id, optionId, StringComparison.OrdinalIgnoreCase))
                {
                    AnalyticsService.Instance.TrackDonationClicked(_options[i].Id);
                    if (!string.IsNullOrEmpty(_options[i].Url))
                    {
                        Application.OpenURL(_options[i].Url);
                        return true;
                    }
                    return false;
                }
            }

            return false;
        }

        /// <summary>
        /// Honor-system toggle for users who supported via external links (GitHub Sponsors, Ko-fi, etc.).
        /// </summary>
        public void ToggleSupporterHonorSystem()
        {
            IsSupporter = !IsSupporter;
        }

        public void MarkAsSupporter()
        {
            IsSupporter = true;
        }

        public void PurchaseTip(string productId, Action<bool, string> onComplete = null)
        {
            if (!HasIAPProvider)
            {
                onComplete?.Invoke(false, "In-app tip jar is not configured on this platform.");
                return;
            }

            AnalyticsService.Instance.TrackDonationClicked($"iap_{productId}");
            _iapProvider.PurchaseTip(productId, (success, message) =>
            {
                if (success)
                {
                    IsSupporter = true;
                }
                onComplete?.Invoke(success, message);
            });
        }

        public void RestoreTipPurchases(Action<bool> onComplete = null)
        {
            if (!HasIAPProvider)
            {
                onComplete?.Invoke(false);
                return;
            }

            _iapProvider.RestorePurchases(restored =>
            {
                if (restored)
                {
                    IsSupporter = true;
                }
                onComplete?.Invoke(restored);
            });
        }
    }
}
