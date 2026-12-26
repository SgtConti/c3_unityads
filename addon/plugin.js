const SDK = globalThis.SDK;

// Never change the ID after release: existing projects refer to the plugin by it.
const PLUGIN_ID = "sgtconti_unity_ads";

const PLUGIN_CLASS = SDK.Plugins.sgtconti_unity_ads = class UnityAdsPlugin extends SDK.IPluginBase
{
	constructor()
	{
		super(PLUGIN_ID);

		SDK.Lang.PushContext("plugins." + PLUGIN_ID.toLowerCase());

		this._info.SetName(globalThis.lang(".name"));
		this._info.SetDescription(globalThis.lang(".description"));
		this._info.SetCategory("monetisation");
		this._info.SetAuthor("SgtConti");
		this._info.SetHelpUrl(globalThis.lang(".help-url"));
		this._info.SetIsSingleGlobal(true);
		this._info.SetRuntimeModuleMainScript("c3runtime/main.js");
		this._info.SetDOMSideScripts(["c3runtime/domSide.js"]);

		SDK.Lang.PushContext(".properties");

		const trackingDescription = new SDK.PluginProperty("text", "tracking-description",
			"This identifier will be used to deliver personalized ads to you.");

		// The runtime reads these by index, so keep the order in step with c3runtime/instance.js.
		this._info.SetProperties([
			new SDK.PluginProperty("text", "android-game-id", ""),
			new SDK.PluginProperty("text", "ios-game-id", ""),
			new SDK.PluginProperty("check", "test-mode", true),
			new SDK.PluginProperty("check", "initialize-on-start", true),
			new SDK.PluginProperty("check", "child-directed", false),
			new SDK.PluginProperty("check", "debug-logging", false),
			trackingDescription
		]);

		SDK.Lang.PopContext();		// .properties

		SDK.Lang.PopContext();

		this._info.AddCordovaPluginReference({
			id: "cordova-plugin-c3-unityads",
			version: "1.0.0",
			plugin: this,
			variables: [
				["TRACKING_USAGE_DESCRIPTION", trackingDescription]
			]
		});
	}
};

PLUGIN_CLASS.Register(PLUGIN_ID, PLUGIN_CLASS);
