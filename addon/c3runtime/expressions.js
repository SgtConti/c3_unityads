const C3 = globalThis.C3;

C3.Plugins.sgtconti_unity_ads.Exps =
{
	PlacementID()		{ return this._placementId; },
	ErrorCode()			{ return this._errorCode; },
	ErrorMessage()		{ return this._errorMessage; },
	SDKVersion()		{ return this._sdkVersion; },
	TrackingStatus()	{ return this._trackingStatus; },
	AdResult()			{ return this._adResult; },

	BannerWidth(placementId)
	{
		const banner = this._getVisibleBanner(placementId);
		return banner ? banner.width : 0;
	},

	BannerHeight(placementId)
	{
		const banner = this._getVisibleBanner(placementId);
		return banner ? banner.height : 0;
	}
};
