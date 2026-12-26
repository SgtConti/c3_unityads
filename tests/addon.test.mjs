// Runs the real runtime and DOM-side scripts against a fake Construct runtime and a fake
// Cordova plugin. Run with: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../addon/" + path, import.meta.url), "utf8");
const aces = Object.values(JSON.parse(read("aces.json")));
const DEFAULTS = ["ANDROID", "IOS", true, true, false, false, "message"];

let domHandlerClass = null;
globalThis.DOMHandler = class
{
	constructor(iRuntime) { this._runtime = iRuntime; }
	AddRuntimeMessageHandlers(list) { this._handlers = new Map(list); }
	PostToRuntime(name, data) { this._runtime.toRuntime(name, data); }
};
globalThis.RuntimeInterface = { AddDOMHandlerClass(c) { domHandlerClass = c; } };
// Like Cordova's sticky deviceready, but slow, to expose anything that does not wait for it
globalThis.document = { addEventListener: (name, fn) => setTimeout(fn, 5) };

let current = null;
globalThis.ISDKPluginBase = class {};
globalThis.ISDKObjectTypeBase = class {};
globalThis.ISDKInstanceBase = class
{
	constructor() { this._bridge = current; current.inst = this; }
	get runtime() { return this._bridge.runtime; }
	_getInitProperties() { return this._bridge.properties; }
	_addDOMMessageHandler(name, fn) { this._bridge.handlers.set(name, fn); }
	async _postToDOMAsync(name, data)
	{
		return structuredClone(await this._bridge.dom._handlers.get(name)(structuredClone(data)));
	}
	_trigger(fn)
	{
		assert.equal(typeof fn, "function");
		const { name } = fn;
		this._bridge.fired.push(name);
		this._bridge.onTrigger?.(name);
	}
	_release() {}
};
globalThis.C3 = { Plugins: {} };

await import("../addon/c3runtime/main.js");
(0, eval)(read("c3runtime/domSide.js"));
const Plugin = globalThis.C3.Plugins.sgtconti_unity_ads;

// Starts a project. Pass platform "" for a browser preview, where there is no Cordova.
async function start({ properties = DEFAULTS, platform = "android", onLayoutStart = () => {} } = {})
{
	const loadPromises = [], listeners = {}, calls = [];
	const game = { properties, handlers: new Map(), fired: [], calls, pending: [] };
	game.runtime = {
		sdk: { addLoadPromise: p => loadPromises.push(p) },
		addEventListener: (name, fn) => { listeners[name] = fn; }
	};
	game.toRuntime = (name, data) => game.handlers.get(name)(structuredClone(data));

	let listener = null;
	game.emit = (event, placementId = "", extra = {}) => listener({ event, placementId, ...extra });
	game.reply = {};		// action -> async function that plays the native side
	globalThis.cordova = platform ? {
		platformId: platform,
		plugins: { C3UnityAds: {
			setEventListener: fn => { listener = fn; },
			call: async (action, options) => { calls.push([action, options]); await game.reply[action]?.(options); }
		} }
	} : undefined;

	current = game;
	game.dom = new domHandlerClass(game);
	new Plugin.Instance();
	game.act = (name, ...args) => Plugin.Acts[name].apply(game.inst, args);
	game.cnd = (name, ...args) => Plugin.Cnds[name].apply(game.inst, args);
	game.exp = (name, ...args) => Plugin.Exps[name].apply(game.inst, args);
	game.reply.initialize = () => game.emit("initialized", "", { version: "4.22.0" });

	await Promise.all(loadPromises);
	onLayoutStart(game);
	listeners.afterprojectstart?.();
	game.settle = () => new Promise(resolve => setTimeout(resolve, 10));
	await game.settle();
	return game;
}
const names = game => game.calls.map(([action]) => action);

test("every ACE has a runtime function and every trigger can fire", async () =>
{
	const game = await start();
	const triggers = aces.flatMap(c => c.conditions).filter(c => c.isTrigger).map(c => c.scriptName);
	for (const category of aces)
	{
		for (const c of category.conditions) assert.equal(typeof Plugin.Cnds[c.scriptName], "function", c.scriptName);
		for (const a of category.actions) assert.equal(typeof Plugin.Acts[a.scriptName], "function", a.scriptName);
		for (const e of category.expressions) assert.equal(typeof Plugin.Exps[e.expressionName], "function", e.expressionName);
	}
	assert.deepEqual([...game.inst._triggers.values()].map(f => f.name).sort(), triggers.sort());
});

test("initializes on start with the Game ID of the platform", async () =>
{
	const android = await start();
	assert.deepEqual(android.calls, [["initialize", { gameId: "ANDROID", testMode: true, debugLogging: false }]]);
	assert.ok(android.cnd("IsInitialized"));
	assert.deepEqual(android.fired, ["OnInitialized"]);
	assert.equal(android.exp("SDKVersion"), "4.22.0");

	const ios = await start({ platform: "ios" });
	assert.equal(ios.calls[0][1].gameId, "IOS");
});

test("privacy settings reach Unity before initialization", async () =>
{
	const game = await start({
		properties: DEFAULTS.with(4, true),
		onLayoutStart: g => g.act("SetUserConsent", 0)
	});
	assert.deepEqual(game.calls.slice(0, 2), [["setPrivacy", { nonBehavioral: true }], ["setPrivacy", { userConsent: true }]]);
	assert.equal(names(game)[2], "initialize");
	await game.act("SetUserOptOut", 1);
	assert.deepEqual(game.calls.at(-1), ["setPrivacy", { userOptOut: false }]);
});

test("nothing initializes on its own when that is turned off", async () =>
{
	const game = await start({ properties: DEFAULTS.with(3, false) });
	assert.deepEqual(game.calls, []);
	await game.act("Initialize");
	assert.ok(game.cnd("IsInitialized"));
});

test("an ad requested on start of layout waits for initialization", async () =>
{
	const game = await start({ onLayoutStart: g => { g.act("LoadInterstitial", "I"); g.act("LoadInterstitial", "I"); } });
	assert.deepEqual(names(game), ["initialize", "loadInterstitial"], "and is only requested once");
});

test("rewarded ad: load, show, earn, close", async () =>
{
	const game = await start();
	game.reply.loadRewarded = o => game.emit("rewarded-loaded", o.placementId);
	await game.act("LoadRewarded", "R");
	assert.ok(game.cnd("IsRewardedReady", "R"));
	assert.ok(!game.cnd("IsInterstitialReady", "R"));

	game.fired.length = 0;
	const openDuring = [];
	game.onTrigger = () => openDuring.push(game.cnd("IsAdOpen"));
	game.reply.showRewarded = o =>
	{
		game.emit("rewarded-shown", o.placementId);
		game.emit("rewarded-earned", o.placementId);
		game.emit("rewarded-closed", o.placementId, { result: "completed" });
	};
	await game.act("ShowRewarded", "R", "player-7");
	assert.deepEqual(game.calls.at(-1), ["showRewarded", { placementId: "R", rewardString: "player-7" }]);
	assert.deepEqual(game.fired, ["OnRewardedShown", "OnRewardEarned", "OnRewardedClosed"]);
	assert.deepEqual(openDuring, [true, true, false]);
	assert.equal(game.exp("AdResult"), "completed");
	assert.ok(!game.cnd("IsRewardedReady", "R"), "an ad can only be shown once");
});

test("errors and expiry", async () =>
{
	const game = await start();
	game.reply.loadInterstitial = o => game.emit("interstitial-load-failed", o.placementId, { code: 52100, message: "No fill" });
	await game.act("LoadInterstitial", "I");
	assert.equal(game.exp("ErrorCode"), 52100);
	assert.equal(game.exp("ErrorMessage"), "No fill");
	assert.ok(!game.cnd("IsInterstitialReady", "I"));

	game.reply.loadInterstitial = o => game.emit("interstitial-loaded", o.placementId);
	await game.act("LoadInterstitial", "I");
	game.emit("interstitial-expired", "I");
	assert.ok(!game.cnd("IsInterstitialReady", "I"));

	game.reply.showInterstitial = () => { throw "native crash"; };
	await game.act("ShowInterstitial", "I");
	assert.equal(game.fired.at(-1), "OnInterstitialShowFailed");
	assert.equal(game.exp("ErrorMessage"), "native crash");
});

test("triggers filter by placement", async () =>
{
	const game = await start();
	game.emit("rewarded-earned", "R");
	assert.equal(game.exp("PlacementID"), "R");
	assert.ok(game.cnd("OnRewardEarned", ""));
	assert.ok(game.cnd("OnRewardEarned", "R"));
	assert.ok(!game.cnd("OnRewardEarned", "other"));
});

test("combo parameters match the order in aces.json", async () =>
{
	const game = await start();
	const params = aces.flatMap(c => c.actions).find(a => a.id === "load-banner").params;
	const items = id => params.find(p => p.id === id).items;
	for (const [i, size] of items("size").entries())
	{
		for (const [j, position] of items("position").entries())
		{
			await game.act("LoadBanner", "B", i, j, 0);
			assert.deepEqual(game.calls.at(-1), ["loadBanner", { placementId: "B", size, position }]);
		}
	}
	assert.deepEqual(items("visibility"), ["visible", "hidden"]);
	for (const id of ["set-user-consent", "set-user-opt-out", "set-non-behavioral"])
		assert.deepEqual(aces.flatMap(c => c.actions).find(a => a.id === id).params[0].items, ["yes", "no"]);
});

test("banner: load, hide, show, remove", async () =>
{
	const game = await start();
	game.reply.loadBanner = o => game.emit("banner-loaded", o.placementId, { width: 320, height: 50 });
	await game.act("LoadBanner", "B", 0, 7, 0);
	await game.settle();
	assert.deepEqual(game.calls.at(-1), ["setBannerVisible", { placementId: "B", visible: true }]);
	assert.equal(game.exp("BannerHeight", "B"), 50);

	game.act("HideBanner", "B");
	assert.ok(!game.cnd("IsBannerVisible", "B"));
	assert.equal(game.exp("BannerHeight", "B"), 0);
	game.act("ShowBanner", "B");
	assert.ok(game.cnd("IsBannerVisible", "B"));
	game.act("RemoveBanner", "B");
	assert.ok(!game.cnd("IsBannerVisible", "B"));
	await game.settle();
	assert.equal(names(game).at(-1), "removeBanner");
});

test("a banner hidden or removed while loading never appears", async () =>
{
	const game = await start();
	let finish;
	game.reply.loadBanner = o => new Promise(resolve =>
	{
		finish = () => { game.emit("banner-loaded", o.placementId, { width: 320, height: 50 }); resolve(); };
	});

	const hidden = game.act("LoadBanner", "B", 0, 7, 0);
	await game.settle();
	game.act("HideBanner", "B");
	finish();
	await hidden;
	assert.ok(!names(game).includes("setBannerVisible"));
	game.act("ShowBanner", "B");
	assert.ok(game.cnd("IsBannerVisible", "B"));

	game.fired.length = 0;
	const removed = game.act("LoadBanner", "C", 0, 7, 0);
	await game.settle();
	game.act("RemoveBanner", "C");
	finish();
	await removed;
	await game.settle();
	assert.equal(names(game).at(-1), "removeBanner");
	assert.deepEqual(game.fired, []);
});

test("in a browser preview everything fails cleanly", async () =>
{
	const game = await start({ platform: "" });
	assert.ok(!game.cnd("IsAvailable"));
	assert.deepEqual(game.fired, ["OnInitializationFailed"]);
	await game.act("LoadRewarded", "R");
	await game.act("ShowRewarded", "R", "");
	await game.act("LoadBanner", "B", 0, 7, 0);
	assert.deepEqual(game.fired.slice(1), ["OnRewardedLoadFailed", "OnRewardedShowFailed", "OnBannerLoadFailed"]);
	assert.equal(game.exp("ErrorCode"), -1);
	await game.act("RequestTracking");
	assert.equal(game.fired.at(-1), "OnTrackingAnswered", "so that a consent flow can be tested in preview");
	assert.equal(game.exp("TrackingStatus"), "not-applicable");
});
