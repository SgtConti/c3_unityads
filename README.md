# Unity Ads for Construct 3

Interstitial, rewarded and banner ads from [Unity Ads](https://docs.unity.com/en-us/grow/ads) in
Construct 3 games exported to Android and iOS. Built for Addon SDK v2 and Unity Ads SDK 4.22.0.

It has two parts:

| Folder | What it is |
|---|---|
| `addon/` | The Construct addon (`sgtconti_unity_ads`): the object, its actions, conditions and expressions. |
| `cordova-plugin/` | The native Android and iOS code (`cordova-plugin-c3-unityads`), which the addon adds to mobile exports. |

This is a new addon with its own ID. Projects that use the old *Unity Ads Basic* addon do not
convert automatically, so replace its object and events.

## Install

1. In Construct, open *Menu → View → Addon manager → Install new addon* and pick
   `dist/sgtconti_unity_ads-1.0.0.0.c3addon`.
2. Add the **Unity Ads** object to the project and fill in the Game IDs from the
   [Unity Monetization dashboard](https://cloud.unity.com/monetization).

Mobile exports fetch the native plugin from npm
([`cordova-plugin-c3-unityads`](https://www.npmjs.com/package/cordova-plugin-c3-unityads)) by themselves.

### Building the app

Construct's own mobile build service only accepts Cordova plugins on its allowlist. Until
`cordova-plugin-c3-unityads` is on it (ask on the
[Construct issue tracker](https://github.com/Scirra/Construct-bugs/issues)), export as a **Cordova
project** and build that with the Cordova CLI, Android Studio or Xcode.

Needs cordova-android 12+ or cordova-ios 7+. On iOS:

- Unity Ads needs iOS 13. cordova-ios 7 defaults to 11, so add
  `<preference name="deployment-target" value="13.0" />` to `config.xml`.
- CocoaPods must be installed.

### Testing changes to the native plugin

To try changes before publishing them, export a Cordova project, then in its `config.xml` point the plugin at this folder:

```xml
<plugin name="cordova-plugin-c3-unityads" spec="file:/path/to/c3_unityads/cordova-plugin">
```

## Using it

Ads never appear in Construct's preview. There, every load and show triggers its *failed* condition
with `ErrorCode` -1, so you can still check that the game copes without ads.

**Rewarded ad**

```
On start of layout          → Unity Ads: Load rewarded ad "Rewarded_Android"

On button clicked
  Is rewarded ad ready "Rewarded_Android"
                            → Unity Ads: Show rewarded ad "Rewarded_Android"

On reward earned ("")       → Add 100 to Coins
On rewarded ad closed ("")  → Unity Ads: Load rewarded ad "Rewarded_Android"
```

**Interstitial between levels**

```
On level complete
  Is interstitial ready "Interstitial_Android"
                            → Unity Ads: Show interstitial "Interstitial_Android"
                            → System: Wait for previous actions to complete
                            → System: Go to next layout
  Else                      → System: Go to next layout
```

**Banner**

```
On start of layout          → Unity Ads: Load banner "Banner_Android" (Automatic, Bottom, visible)
On end of layout            → Unity Ads: Remove banner "Banner_Android"
```

Things to know:

- Each load can be shown once, and loaded ads expire. Load again after *closed* and *expired*.
- Give the reward in **On reward earned** only. *On rewarded ad closed* also triggers when the player skips.
- Triggers take a placement ID to listen for. Leave it empty (`""`) for any placement.
- Android and iOS have separate placement IDs (such as `Rewarded_Android` and `Rewarded_iOS`).
- On iOS the game keeps running behind a full-screen ad. Pause it and its audio in *On … shown*, and
  resume in *On … closed* and *On … failed to show*.
- Banners cover the game. `BannerHeight("Banner_Android")` gives the space to leave, in CSS pixels.

## Privacy

If you say nothing, Unity treats the player as not having consented and shows contextual ads.
You are responsible for asking, and for knowing which laws apply. Send the answer **every time the
game starts**, in *On start of layout* so that it is applied before Unity initializes.

| Action | Use for |
|---|---|
| Set user consent | Opt-in laws: GDPR (EEA, UK), Quebec Law 25, and the iOS tracking answer |
| Set user opt-out | Opt-out laws: CCPA and other US state laws |
| Set non-behavioral ads | A player who turns out to be a child, e.g. after an age gate |
| **Child-directed** property | Games aimed at children |

To ask before Unity initializes at all, turn off **Initialize on start**:

```
On start of layout          → Unity Ads: Request tracking permission
                            → System: Wait for previous actions to complete
  Unity Ads.TrackingStatus = "authorized"
                            → Unity Ads: Set user consent to granted
                            → Unity Ads: Initialize
  Else                      → Unity Ads: Set user consent to denied
                            → Unity Ads: Initialize
```

This example only covers the iOS prompt. On Android `TrackingStatus` is `"not-applicable"`, so use
your own consent dialog there.

## Before release

- Turn off **Test mode**. Test ads earn nothing.
- Register your own devices under *Settings → Test devices* in the Unity dashboard, so that your
  testing is not flagged as fraud.
- Set up [app-ads.txt](https://docs.unity.com/en-us/monetization/dashboard/app-ads-txt/set-up-app-ads-txt),
  or banner demand drops a lot.
- iOS: only Unity's own SKAdNetwork ID is included. Copy the others from the Unity dashboard
  (*Project settings → Missing SKAdNetwork IDs*) into `Info.plist`.
- Fill in the store privacy forms using Unity's
  [data disclosures](https://docs.unity.com/en-us/ads-android/4.22.0/privacy/developer-consent/disclosures).

## Reference

**Interstitial / Rewarded** (each format has its own set)

| | |
|---|---|
| Actions | Load, Show. Both are async: *Wait for previous actions* waits until loaded, or until closed. |
| Conditions | Is ready |
| Triggers | On loaded, failed to load, shown, clicked, closed, failed to show, expired. Rewarded also has **On reward earned**. |

*Show rewarded ad* has an optional **Server ID**, which Unity passes to your server as `sid` if you use
[server-to-server callbacks](https://docs.unity.com/en-us/ads-android/4.22.0/sdk-integration/s2s-redeem-callbacks).

**Banner**

| | |
|---|---|
| Actions | Load (size, one of 9 positions, visible or hidden), Show, Hide, Remove |
| Sizes | Automatic, 320x50, 468x60, 728x90, 300x250 |
| Conditions | Is visible |
| Triggers | On loaded, failed to load, impression, clicked, failed to show, expired |

**General**: *Is available*, *Is initialized*, *Is full-screen ad open*, *On initialized*,
*On initialization failed*, *On tracking permission answered*, *Initialize*.

**Expressions**: `PlacementID`, `ErrorCode`, `ErrorMessage`, `AdResult` (`"completed"` or `"skipped"`),
`TrackingStatus`, `SDKVersion`, `BannerWidth(placement)`, `BannerHeight(placement)`.

Common error codes: 52001 invalid Game ID, 52100 no fill, 52102 placement not found, 52104 wrong ad
format for the placement, 52200 ad expired. See
[Unity's full list](https://docs.unity.com/en-us/ads-android/4.22.0/sdk-integration/troubleshoot/errors-reference).
From this addon: -1 not available on this platform, -2 no ad loaded.

## Development

```
node --test tests/*.test.mjs   # runs the addon against a fake native plugin (Node 20.19+)
python3 tools/build.py         # checks IDs, strings and versions, then writes dist/
```

When the native plugin changes, raise its version in `package.json`, `plugin.xml` and `addon/plugin.js`,
run `npm publish` in `cordova-plugin/`, and release a new addon version. npm may take a few minutes to
make a new version available.

Unity's API reference page disagrees with the SDK it describes (for example `BannerLoadConfiguration`,
which is really `BannerConfiguration` on Android). The code follows the SDK.

**Updating Unity Ads on iOS:** 4.22.0 is the last version on CocoaPods. Later versions are only
available through Swift Package Manager, so the plugin will need a `Package.swift` to go beyond it.

## License

[MIT](LICENSE). The Unity Ads SDK is not included and has its own terms from Unity.
