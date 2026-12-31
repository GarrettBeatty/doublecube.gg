using System;
using UnityEngine;

namespace OpenBackgammon.Services
{
    public interface IAdsProvider
    {
        bool IsInterstitialReady { get; }
        void Initialize();
        void ShowBanner();
        void HideBanner();
        void ShowInterstitial();
        void ShowRewarded(Action<bool> onCompleted);
    }

    /// <summary>
    /// Default no-op ads provider used when ADMOB_ENABLED is not defined.
    /// Zero external dependencies and zero network traffic.
    /// </summary>
    public sealed class NoOpAdsProvider : IAdsProvider
    {
        private readonly bool _verboseLogging;

        public NoOpAdsProvider(bool verboseLogging = false)
        {
            _verboseLogging = verboseLogging;
        }

        public bool IsInterstitialReady => false;

        public void Initialize()
        {
            if (_verboseLogging)
            {
                Debug.Log("[OpenBackgammon][Ads] NoOpAdsProvider initialized (ads disabled in open-source build).");
            }
        }

        public void ShowBanner()
        {
            if (_verboseLogging)
            {
                Debug.Log("[OpenBackgammon][Ads] ShowBanner (no-op).");
            }
        }

        public void HideBanner()
        {
            if (_verboseLogging)
            {
                Debug.Log("[OpenBackgammon][Ads] HideBanner (no-op).");
            }
        }

        public void ShowInterstitial()
        {
            if (_verboseLogging)
            {
                Debug.Log("[OpenBackgammon][Ads] ShowInterstitial (no-op).");
            }
        }

        public void ShowRewarded(Action<bool> onCompleted)
        {
            if (_verboseLogging)
            {
                Debug.Log("[OpenBackgammon][Ads] ShowRewarded (no-op).");
            }
            onCompleted?.Invoke(false);
        }
    }

#if ADMOB_ENABLED
    /// <summary>
    /// Optional Google Mobile Ads (AdMob) adapter.
    /// Enabled by adding ADMOB_ENABLED to Scripting Define Symbols after importing Google Mobile Ads Unity Plugin.
    /// Defaults to official Google test ad unit IDs; replace with production IDs before release.
    /// </summary>
    public sealed class AdMobAdsProvider : IAdsProvider
    {
#if UNITY_ANDROID
        private const string BannerAdUnitId = "ca-app-pub-3940256099942544/6300978111";
        private const string InterstitialAdUnitId = "ca-app-pub-3940256099942544/1033173712";
        private const string RewardedAdUnitId = "ca-app-pub-3940256099942544/5224354917";
#elif UNITY_IOS
        private const string BannerAdUnitId = "ca-app-pub-3940256099942544/2934735716";
        private const string InterstitialAdUnitId = "ca-app-pub-3940256099942544/4411468910";
        private const string RewardedAdUnitId = "ca-app-pub-3940256099942544/1712485313";
#else
        private const string BannerAdUnitId = "unused";
        private const string InterstitialAdUnitId = "unused";
        private const string RewardedAdUnitId = "unused";
#endif

        private GoogleMobileAds.Api.BannerView _bannerView;
        private GoogleMobileAds.Api.InterstitialAd _interstitialAd;
        private GoogleMobileAds.Api.RewardedAd _rewardedAd;
        private bool _initialized;

        public bool IsInterstitialReady => _interstitialAd != null && _interstitialAd.CanShowAd();

        public void Initialize()
        {
            if (_initialized)
            {
                return;
            }

            GoogleMobileAds.Api.MobileAds.Initialize(_ =>
            {
                _initialized = true;
                LoadInterstitial();
                LoadRewarded();
            });
        }

        public void ShowBanner()
        {
            if (!_initialized || BannerAdUnitId == "unused")
            {
                return;
            }

            if (_bannerView == null)
            {
                _bannerView = new GoogleMobileAds.Api.BannerView(
                    BannerAdUnitId,
                    GoogleMobileAds.Api.AdSize.Banner,
                    GoogleMobileAds.Api.AdPosition.Bottom
                );
                _bannerView.LoadAd(new GoogleMobileAds.Api.AdRequest());
            }
            else
            {
                _bannerView.Show();
            }
        }

        public void HideBanner()
        {
            _bannerView?.Hide();
        }

        public void ShowInterstitial()
        {
            if (IsInterstitialReady)
            {
                _interstitialAd.Show();
            }
            else
            {
                LoadInterstitial();
            }
        }

        public void ShowRewarded(Action<bool> onCompleted)
        {
            if (_rewardedAd != null && _rewardedAd.CanShowAd())
            {
                bool rewarded = false;
                _rewardedAd.Show(_ => { rewarded = true; });
                onCompleted?.Invoke(rewarded);
                LoadRewarded();
            }
            else
            {
                LoadRewarded();
                onCompleted?.Invoke(false);
            }
        }

        private void LoadInterstitial()
        {
            if (InterstitialAdUnitId == "unused")
            {
                return;
            }

            _interstitialAd?.Destroy();
            _interstitialAd = null;

            GoogleMobileAds.Api.InterstitialAd.Load(
                InterstitialAdUnitId,
                new GoogleMobileAds.Api.AdRequest(),
                (ad, error) =>
                {
                    if (error != null || ad == null)
                    {
                        return;
                    }

                    _interstitialAd = ad;
                    _interstitialAd.OnAdFullScreenContentClosed += LoadInterstitial;
                }
            );
        }

        private void LoadRewarded()
        {
            if (RewardedAdUnitId == "unused")
            {
                return;
            }

            _rewardedAd?.Destroy();
            _rewardedAd = null;

            GoogleMobileAds.Api.RewardedAd.Load(
                RewardedAdUnitId,
                new GoogleMobileAds.Api.AdRequest(),
                (ad, error) =>
                {
                    if (error != null || ad == null)
                    {
                        return;
                    }

                    _rewardedAd = ad;
                }
            );
        }
    }
#endif

    /// <summary>
    /// Optional, non-intrusive ad manager. Automatically suppressed whenever
    /// DonationService.Instance.IsSupporter is true or AdsEnabled is false.
    /// </summary>
    public sealed class AdsService
    {
        private const string AdsEnabledPrefKey = "OpenBackgammon.AdsEnabled";

        private static AdsService _instance;
        public static AdsService Instance => _instance ??= new AdsService();

        private IAdsProvider _provider;
        private bool _initialized;
        private bool _adsEnabled;

        private AdsService()
        {
            _adsEnabled = PlayerPrefs.GetInt(AdsEnabledPrefKey, 1) == 1;
        }

        public bool AdsEnabled
        {
            get => _adsEnabled;
            set
            {
                if (_adsEnabled == value)
                {
                    return;
                }

                _adsEnabled = value;
                PlayerPrefs.SetInt(AdsEnabledPrefKey, _adsEnabled ? 1 : 0);
                PlayerPrefs.Save();

                if (!ShouldShowAds)
                {
                    HideBanner();
                }
            }
        }

        public bool ShouldShowAds => _adsEnabled && !DonationService.Instance.IsSupporter;

        public void Initialize(IAdsProvider provider = null)
        {
            if (_initialized && provider == null)
            {
                return;
            }

            _provider = provider ?? CreateDefaultProvider();
            _provider.Initialize();

            DonationService.Instance.OnSupporterStatusChanged -= HandleSupporterStatusChanged;
            DonationService.Instance.OnSupporterStatusChanged += HandleSupporterStatusChanged;

            _initialized = true;
        }

        public void ShowBanner()
        {
            EnsureInitialized();
            if (!ShouldShowAds)
            {
                _provider.HideBanner();
                return;
            }

            _provider.ShowBanner();
        }

        public void HideBanner()
        {
            EnsureInitialized();
            _provider.HideBanner();
        }

        public void ShowPostMatchInterstitialIfAllowed()
        {
            EnsureInitialized();
            if (!ShouldShowAds)
            {
                return;
            }

            _provider.ShowInterstitial();
        }

        public void ShowRewardedIfAllowed(Action<bool> onCompleted)
        {
            EnsureInitialized();
            if (!ShouldShowAds)
            {
                onCompleted?.Invoke(false);
                return;
            }

            _provider.ShowRewarded(onCompleted);
        }

        private void HandleSupporterStatusChanged(bool isSupporter)
        {
            if (isSupporter)
            {
                HideBanner();
            }
        }

        private void EnsureInitialized()
        {
            if (!_initialized)
            {
                Initialize();
            }
        }

        private static IAdsProvider CreateDefaultProvider()
        {
#if ADMOB_ENABLED
            return new AdMobAdsProvider();
#else
            return new NoOpAdsProvider(Debug.isDebugBuild);
#endif
        }
    }
}
