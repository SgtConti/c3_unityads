const C3 = globalThis.C3;

// Combo parameters arrive as an index, in the order used in aces.json
const YES = 0;
const VISIBLE = 0;
const BANNER_SIZES = ["auto", "banner", "full-banner", "leaderboard", "medium-rectangle"];
const BANNER_POSITIONS = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"];

C3.Plugins.sgtconti_unity_ads.Acts =
{
	Initialize()
	{
		return this._initialize();
	},

	SetUserConsent(state)
	{
		return this._setPrivacy("userConsent", state === YES);
	},

	SetUserOptOut(state)
	{
		return this._setPrivacy("userOptOut", state === YES);
	},

	SetNonBehavioral(state)
	{
		return this._setPrivacy("nonBehavioral", state === YES);
	},

	RequestTracking()
	{
		return this._call("requestTracking", {}, "tracking-status");
	},

	LoadInterstitial(placementId)
	{
		return this._loadFullscreen("interstitial", "loadInterstitial", placementId);
	},

	ShowInterstitial(placementId)
	{
		return this._showFullscreen("interstitial", "showInterstitial", placementId, "");
	},

	LoadRewarded(placementId)
	{
		return this._loadFullscreen("rewarded", "loadRewarded", placementId);
	},

	ShowRewarded(placementId, serverId)
	{
		return this._showFullscreen("rewarded", "showRewarded", placementId, serverId);
	},

	LoadBanner(placementId, size, position, visibility)
	{
		return this._loadBanner(placementId, BANNER_SIZES[size], BANNER_POSITIONS[position], visibility === VISIBLE);
	},

	ShowBanner(placementId)
	{
		this._setBannerVisible(placementId, true);
	},

	HideBanner(placementId)
	{
		this._setBannerVisible(placementId, false);
	},

	RemoveBanner(placementId)
	{
		this._removeBanner(placementId);
	}
};
