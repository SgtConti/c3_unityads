"use strict";

{
	const DOM_COMPONENT_ID = "sgtconti_unity_ads";		// must match instance.js

	// Passes calls between the runtime, which may be in a Web Worker, and the Cordova plugin,
	// which only exists in the DOM. Names shared with Cordova are quoted to survive minification.
	const HANDLER_CLASS = class UnityAdsDOMHandler extends globalThis.DOMHandler
	{
		constructor(iRuntime)
		{
			super(iRuntime, DOM_COMPONENT_ID);

			this._native = null;

			this.AddRuntimeMessageHandlers([
				["connect",		() => this._OnConnect()],
				["call",		e => this._OnCall(e)]
			]);
		}

		// Returns "android" or "ios", or an empty string where there is no native plugin.
		async _OnConnect()
		{
			const cordova = globalThis["cordova"];
			if (!cordova)
				return "";

			// Cordova also calls listeners that are added after the event has fired.
			await new Promise(resolve => document.addEventListener("deviceready", resolve, false));

			const native = cordova["plugins"] && cordova["plugins"]["C3UnityAds"];
			if (!native)
				return "";

			native["setEventListener"](e => this.PostToRuntime("ad-event", e));
			this._native = native;
			return cordova["platformId"];
		}

		// Returns null once the native call has finished, or the error if it could not run.
		async _OnCall(e)
		{
			if (!this._native)
				return { "code": -1, "message": "Unity Ads only works in Android and iOS exports" };

			try
			{
				await this._native["call"](e["action"], e["options"]);
				return null;
			}
			catch (err)
			{
				return { "code": 0, "message": String(err) };
			}
		}
	};

	globalThis.RuntimeInterface.AddDOMHandlerClass(HANDLER_CLASS);
}
