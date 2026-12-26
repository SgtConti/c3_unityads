const C3 = globalThis.C3;

const DOM_COMPONENT_ID = "sgtconti_unity_ads";		// must match domSide.js

C3.Plugins.sgtconti_unity_ads.Instance = class UnityAdsInstance extends globalThis.ISDKInstanceBase
{
	constructor()
	{
		super({ domComponentId: DOM_COMPONENT_ID });

		this._androidGameId = "";
		this._iosGameId = "";
		this._testMode = true;
		this._debugLogging = false;

		this._platform = "";				// "android", "ios" or "" if ads are not available
		this._isInitialized = false;
		this._initPromise = null;
		this._pendingLoads = new Map();		// "interstitial:placement" -> promise
		this._readyAds = new Set();			// "interstitial:placement"
		this._banners = new Map();			// placement -> { width, height, visible }, width is 0 until loaded
		this._isAdOpen = false;

		// Details of the latest event, for expressions
		this._placementId = "";
		this._errorCode = 0;
		this._errorMessage = "";
		this._adResult = "";
		this._trackingStatus = "";
		this._sdkVersion = "";

		const Cnds = C3.Plugins.sgtconti_unity_ads.Cnds;
		this._triggers = new Map([
			["initialized",					Cnds.OnInitialized],
			["initialization-failed",		Cnds.OnInitializationFailed],
			["tracking-status",				Cnds.OnTrackingAnswered],
			["interstitial-loaded",			Cnds.OnInterstitialLoaded],
			["interstitial-load-failed",	Cnds.OnInterstitialLoadFailed],
			["interstitial-shown",			Cnds.OnInterstitialShown],
			["interstitial-clicked",		Cnds.OnInterstitialClicked],
			["interstitial-closed",			Cnds.OnInterstitialClosed],
			["interstitial-show-failed",	Cnds.OnInterstitialShowFailed],
			["interstitial-expired",		Cnds.OnInterstitialExpired],
			["rewarded-loaded",				Cnds.OnRewardedLoaded],
			["rewarded-load-failed",		Cnds.OnRewardedLoadFailed],
			["rewarded-shown",				Cnds.OnRewardedShown],
			["rewarded-clicked",			Cnds.OnRewardedClicked],
			["rewarded-earned",				Cnds.OnRewardEarned],
			["rewarded-closed",				Cnds.OnRewardedClosed],
			["rewarded-show-failed",		Cnds.OnRewardedShowFailed],
			["rewarded-expired",			Cnds.OnRewardedExpired],
			["banner-loaded",				Cnds.OnBannerLoaded],
			["banner-load-failed",			Cnds.OnBannerLoadFailed],
			["banner-impression",			Cnds.OnBannerImpression],
			["banner-clicked",				Cnds.OnBannerClicked],
			["banner-show-failed",			Cnds.OnBannerShowFailed],
			["banner-expired",				Cnds.OnBannerExpired]
		]);

		this._addDOMMessageHandler("ad-event", e => this._onAdEvent(e));

		let isChildDirected = false;

		const properties = this._getInitProperties();
		if (properties)
		{
			this._androidGameId = properties[0].trim();
			this._iosGameId = properties[1].trim();
			this._testMode = properties[2];
			this._debugLogging = properties[5];

			isChildDirected = properties[4];

			if (properties[3])				// initialize-on-start
			{
				// This runs after 'On start of layout', so privacy actions used there are applied
				// first. Ads loaded there already wait for this promise.
				this._initPromise = new Promise(resolve =>
				{
					this.runtime.addEventListener("afterprojectstart", () => resolve(this._requestInitialize()));
				});
			}
		}

		// Native calls only work once connected, so make the project wait for it to load.
		this.runtime.sdk.addLoadPromise(this._connect(isChildDirected));
	}

	async _connect(isChildDirected)
	{
		this._platform = await this._postToDOMAsync("connect");

		if (isChildDirected)
			await this._setPrivacy("nonBehavioral", true);
	}

	_release()
	{
		super._release();
	}

	// Runs a native command and waits for it to finish. Its outcome arrives as ad events; only a
	// command that could not run at all is reported from here, as the given failure event.
	async _call(action, options, failureEvent)
	{
		const error = await this._postToDOMAsync("call", { "action": action, "options": options });

		if (error && failureEvent)
		{
			this._onAdEvent({
				"event": failureEvent,
				"placementId": options["placementId"],
				"code": error["code"],
				"message": error["message"]
			});
		}
	}

	_requestInitialize()
	{
		return this._call("initialize", {
			"gameId": this._platform === "ios" ? this._iosGameId : this._androidGameId,
			"testMode": this._testMode,
			"debugLogging": this._debugLogging
		}, "initialization-failed");
	}

	_initialize()
	{
		this._initPromise = this._requestInitialize();
		return this._initPromise;
	}

	_setPrivacy(signal, value)
	{
		return this._call("setPrivacy", { [signal]: value });
	}

	// Loading the same placement again while it is still loading joins the first request.
	_loadFullscreen(format, action, placementId)
	{
		const key = format + ":" + placementId;
		let promise = this._pendingLoads.get(key);

		if (!promise)
		{
			promise = this._loadOnceInitialized(action, { "placementId": placementId }, format + "-load-failed")
				.finally(() => this._pendingLoads.delete(key));
			this._pendingLoads.set(key, promise);
		}

		return promise;
	}

	async _loadOnceInitialized(action, options, failureEvent)
	{
		if (this._initPromise)
			await this._initPromise;

		await this._call(action, options, failureEvent);
	}

	_showFullscreen(format, action, placementId, rewardString)
	{
		// An ad can only be shown once
		this._readyAds.delete(format + ":" + placementId);

		return this._call(action, { "placementId": placementId, "rewardString": rewardString }, format + "-show-failed");
	}

	_isAdReady(format, placementId)
	{
		return this._readyAds.has(format + ":" + placementId);
	}

	_loadBanner(placementId, size, position, visible)
	{
		// Keep the size of a banner this one is about to replace
		const { width = 0, height = 0 } = this._banners.get(placementId) || {};
		this._banners.set(placementId, { width, height, visible });

		return this._loadOnceInitialized("loadBanner", {
			"placementId": placementId,
			"size": size,
			"position": position
		}, "banner-load-failed");
	}

	// While the banner is still loading this only records what to do once it has loaded.
	_setBannerVisible(placementId, visible)
	{
		const banner = this._banners.get(placementId);
		if (!banner)
			return;

		banner.visible = visible;
		if (banner.width > 0)
			this._call("setBannerVisible", { "placementId": placementId, "visible": visible });
	}

	_removeBanner(placementId)
	{
		this._banners.delete(placementId);
		this._call("removeBanner", { "placementId": placementId });
	}

	_getVisibleBanner(placementId)
	{
		const banner = this._banners.get(placementId);
		return banner && banner.visible && banner.width > 0 ? banner : null;
	}

	_onAdEvent(e)
	{
		const event = e["event"];
		const placementId = e["placementId"] || "";
		this._placementId = placementId;

		if ("code" in e)
		{
			this._errorCode = e["code"];
			this._errorMessage = e["message"];
		}

		switch (event)
		{
			case "initialized":
				this._isInitialized = true;
				this._sdkVersion = e["version"];
				break;
			case "tracking-status":
				this._trackingStatus = e["status"] || "not-applicable";
				break;
			case "interstitial-loaded":
				this._readyAds.add("interstitial:" + placementId);
				break;
			case "interstitial-expired":
				this._readyAds.delete("interstitial:" + placementId);
				break;
			case "rewarded-loaded":
				this._readyAds.add("rewarded:" + placementId);
				break;
			case "rewarded-expired":
				this._readyAds.delete("rewarded:" + placementId);
				break;
			case "interstitial-shown":
			case "rewarded-shown":
				this._isAdOpen = true;
				break;
			case "interstitial-closed":
			case "rewarded-closed":
				this._isAdOpen = false;
				this._adResult = e["result"];
				break;
			case "interstitial-show-failed":
			case "rewarded-show-failed":
				this._isAdOpen = false;
				break;
			case "banner-loaded":
				if (!this._onBannerLoaded(placementId, e["width"], e["height"]))
					return;
				break;
			case "banner-load-failed":
				// If this was replacing a loaded banner, that one is still there
				if (this._banners.has(placementId) && this._banners.get(placementId).width === 0)
					this._banners.delete(placementId);
				break;
			case "banner-show-failed":
			case "banner-expired":
				this._banners.delete(placementId);
				break;
		}

		this._trigger(this._triggers.get(event));
	}

	// Native banners load hidden. Returns false if the banner was removed while it was loading.
	_onBannerLoaded(placementId, width, height)
	{
		const banner = this._banners.get(placementId);
		if (!banner)
		{
			this._removeBanner(placementId);
			return false;
		}

		banner.width = width;
		banner.height = height;
		if (banner.visible)
			this._setBannerVisible(placementId, true);
		return true;
	}

	// Trigger conditions take a placement to listen for, where an empty string means any.
	_isEventFor(placementId)
	{
		return placementId === "" || placementId === this._placementId;
	}
};
