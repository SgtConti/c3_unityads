const C3 = globalThis.C3;

// Each trigger needs its own function, because Construct identifies triggers by function.
C3.Plugins.sgtconti_unity_ads.Cnds =
{
	IsAvailable()							{ return this._platform !== ""; },
	IsInitialized()							{ return this._isInitialized; },
	IsAdOpen()								{ return this._isAdOpen; },
	OnInitialized()							{ return true; },
	OnInitializationFailed()				{ return true; },

	OnTrackingAnswered()					{ return true; },

	IsInterstitialReady(placementId)		{ return this._isAdReady("interstitial", placementId); },
	OnInterstitialLoaded(placementId)		{ return this._isEventFor(placementId); },
	OnInterstitialLoadFailed(placementId)	{ return this._isEventFor(placementId); },
	OnInterstitialShown(placementId)		{ return this._isEventFor(placementId); },
	OnInterstitialClicked(placementId)		{ return this._isEventFor(placementId); },
	OnInterstitialClosed(placementId)		{ return this._isEventFor(placementId); },
	OnInterstitialShowFailed(placementId)	{ return this._isEventFor(placementId); },
	OnInterstitialExpired(placementId)		{ return this._isEventFor(placementId); },

	IsRewardedReady(placementId)			{ return this._isAdReady("rewarded", placementId); },
	OnRewardedLoaded(placementId)			{ return this._isEventFor(placementId); },
	OnRewardedLoadFailed(placementId)		{ return this._isEventFor(placementId); },
	OnRewardedShown(placementId)			{ return this._isEventFor(placementId); },
	OnRewardedClicked(placementId)			{ return this._isEventFor(placementId); },
	OnRewardEarned(placementId)				{ return this._isEventFor(placementId); },
	OnRewardedClosed(placementId)			{ return this._isEventFor(placementId); },
	OnRewardedShowFailed(placementId)		{ return this._isEventFor(placementId); },
	OnRewardedExpired(placementId)			{ return this._isEventFor(placementId); },

	IsBannerVisible(placementId)			{ return this._getVisibleBanner(placementId) !== null; },
	OnBannerLoaded(placementId)				{ return this._isEventFor(placementId); },
	OnBannerLoadFailed(placementId)			{ return this._isEventFor(placementId); },
	OnBannerImpression(placementId)			{ return this._isEventFor(placementId); },
	OnBannerClicked(placementId)			{ return this._isEventFor(placementId); },
	OnBannerShowFailed(placementId)			{ return this._isEventFor(placementId); },
	OnBannerExpired(placementId)			{ return this._isEventFor(placementId); }
};
