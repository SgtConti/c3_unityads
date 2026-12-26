package com.sgtconti.unityads;

import android.app.Activity;
import android.content.res.Configuration;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.unity3d.ads.BannerAd;
import com.unity3d.ads.BannerConfiguration;
import com.unity3d.ads.BannerShowListener;
import com.unity3d.ads.BannerSize;
import com.unity3d.ads.InitializationConfiguration;
import com.unity3d.ads.InterstitialAd;
import com.unity3d.ads.InterstitialShowListener;
import com.unity3d.ads.LoadConfiguration;
import com.unity3d.ads.LogLevel;
import com.unity3d.ads.RewardedAd;
import com.unity3d.ads.RewardedShowListener;
import com.unity3d.ads.ShowConfiguration;
import com.unity3d.ads.ShowFinishState;
import com.unity3d.ads.ShowListener;
import com.unity3d.ads.UnityAds;
import com.unity3d.ads.UnityAdsError;

import org.apache.cordova.CallbackContext;
import org.apache.cordova.CordovaPlugin;
import org.apache.cordova.PluginResult;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/** All ad state is only touched on the UI thread. */
public class C3UnityAds extends CordovaPlugin {
    private static final String INTERSTITIAL = "interstitial";
    private static final String REWARDED = "rewarded";

    /** Our own code, negative so it cannot clash with Unity's error codes. */
    private static final int ERROR_NOT_LOADED = -2;

    private final Map<String, InterstitialAd> interstitials = new HashMap<>();
    private final Map<String, RewardedAd> rewardeds = new HashMap<>();
    private final Map<String, BannerAd> banners = new HashMap<>();
    private FrameLayout bannerLayer;
    private CallbackContext eventCallback;

    @Override
    public boolean execute(String action, JSONArray args, CallbackContext callback) throws JSONException {
        if (action.equals("setEventListener")) {
            eventCallback = callback;
            return true;
        }

        final JSONObject options = args.getJSONObject(0);
        final String placementId = options.optString("placementId");
        final Runnable command;

        switch (action) {
            case "initialize":
                command = () -> initialize(options, callback);
                break;
            case "setPrivacy":
                command = () -> setPrivacy(options, callback);
                break;
            case "requestTracking":
                // App Tracking Transparency only exists on iOS.
                command = () -> {
                    emit("tracking-status", "", "status", "not-applicable");
                    callback.success();
                };
                break;
            case "loadInterstitial":
                command = () -> InterstitialAd.load(loadConfig(placementId), (ad, error) -> ui(() -> {
                    if (onLoaded(INTERSTITIAL, interstitials, placementId, ad, error, callback)) {
                        ad.setOnAdExpired(expired -> onExpired(INTERSTITIAL, interstitials, placementId, expired));
                    }
                }));
                break;
            case "loadRewarded":
                command = () -> RewardedAd.load(loadConfig(placementId), (ad, error) -> ui(() -> {
                    if (onLoaded(REWARDED, rewardeds, placementId, ad, error, callback)) {
                        ad.setOnAdExpired(expired -> onExpired(REWARDED, rewardeds, placementId, expired));
                    }
                }));
                break;
            case "showInterstitial":
                command = () -> {
                    InterstitialAd ad = takeLoaded(INTERSTITIAL, interstitials, placementId, callback);
                    if (ad != null) {
                        ad.show(cordova.getActivity(), showConfig(options), new InterstitialEvents(placementId, callback));
                    }
                };
                break;
            case "showRewarded":
                command = () -> {
                    RewardedAd ad = takeLoaded(REWARDED, rewardeds, placementId, callback);
                    if (ad != null) {
                        ad.show(cordova.getActivity(), showConfig(options), new RewardedEvents(placementId, callback));
                    }
                };
                break;
            case "loadBanner":
                command = () -> loadBanner(options, placementId, callback);
                break;
            case "setBannerVisible":
                command = () -> {
                    BannerAd ad = banners.get(placementId);
                    if (ad != null) {
                        ad.getView().setVisibility(options.optBoolean("visible") ? View.VISIBLE : View.GONE);
                    }
                    callback.success();
                };
                break;
            case "removeBanner":
                command = () -> {
                    removeBanner(placementId);
                    callback.success();
                };
                break;
            default:
                return false;
        }

        ui(() -> {
            try {
                command.run();
            } catch (RuntimeException e) {
                callback.error(String.valueOf(e.getMessage()));
            }
        });
        return true;
    }

    /** The page is reloading, so nothing on the JavaScript side remembers these ads any more. */
    @Override
    public void onReset() {
        eventCallback = null;
        ui(this::clear);
    }

    @Override
    public void onDestroy() {
        eventCallback = null;
        clear();
        super.onDestroy();
    }

    private void clear() {
        interstitials.clear();
        rewardeds.clear();
        banners.clear();
        if (bannerLayer != null) {
            ((ViewGroup) bannerLayer.getParent()).removeView(bannerLayer);
            bannerLayer = null;
        }
    }

    // ---- SDK setup ----

    private void initialize(JSONObject options, CallbackContext callback) {
        if (UnityAds.isInitialized()) {
            onInitialized(null, callback);
            return;
        }
        InitializationConfiguration config =
            new InitializationConfiguration.Builder(options.optString("gameId"))
                .withContext(cordova.getActivity().getApplicationContext())
                .withTestMode(options.optBoolean("testMode"))
                .withLogLevel(options.optBoolean("debugLogging") ? LogLevel.DEBUG : LogLevel.INFO)
                .build();
        UnityAds.initialize(config, error -> ui(() -> onInitialized(error, callback)));
    }

    private void onInitialized(UnityAdsError error, CallbackContext callback) {
        if (error == null) {
            emit("initialized", "", "version", UnityAds.getVersion());
        } else {
            emitError("initialization-failed", "", error.getCode(), error.getMessage());
        }
        callback.success();
    }

    /** Only the signals that are present are sent, because an unset one is meaningful to Unity. */
    private void setPrivacy(JSONObject options, CallbackContext callback) {
        if (options.has("userConsent")) UnityAds.setUserConsent(options.optBoolean("userConsent"));
        if (options.has("userOptOut")) UnityAds.setUserOptOut(options.optBoolean("userOptOut"));
        if (options.has("nonBehavioral")) UnityAds.setNonBehavioral(options.optBoolean("nonBehavioral"));
        callback.success();
    }

    // ---- Interstitial and rewarded ----

    private static LoadConfiguration loadConfig(String placementId) {
        return new LoadConfiguration.Builder(placementId).build();
    }

    private static ShowConfiguration showConfig(JSONObject options) {
        ShowConfiguration.Builder builder = new ShowConfiguration.Builder();
        String rewardString = options.optString("rewardString");
        if (!rewardString.isEmpty()) builder.withCustomRewardString(rewardString);
        return builder.build();
    }

    private <T> boolean onLoaded(String format, Map<String, T> store, String placementId,
                                 T ad, UnityAdsError error, CallbackContext callback) {
        if (ad != null) {
            store.put(placementId, ad);
            emit(format + "-loaded", placementId);
        } else {
            emitError(format + "-load-failed", placementId, error);
        }
        callback.success();
        return ad != null;
    }

    private <T> void onExpired(String format, Map<String, T> store, String placementId, T ad) {
        ui(() -> {
            // Ignore an old ad that has already been shown or replaced.
            if (store.get(placementId) == ad) {
                store.remove(placementId);
                emit(format + "-expired", placementId);
            }
        });
    }

    private <T> T takeLoaded(String format, Map<String, T> store, String placementId, CallbackContext callback) {
        T ad = store.remove(placementId);
        if (ad == null) {
            emitError(format + "-show-failed", placementId, ERROR_NOT_LOADED, "No ad is loaded for this placement");
            callback.success();
        }
        return ad;
    }

    private class FullscreenEvents<T> implements ShowListener<T> {
        final String format;
        final String placementId;
        final CallbackContext callback;

        FullscreenEvents(String format, String placementId, CallbackContext callback) {
            this.format = format;
            this.placementId = placementId;
            this.callback = callback;
        }

        @Override
        public void onStarted(T ad) {
            emit(format + "-shown", placementId);
        }

        @Override
        public void onClicked(T ad) {
            emit(format + "-clicked", placementId);
        }

        @Override
        public void onCompleted(T ad, ShowFinishState state) {
            emit(format + "-closed", placementId, "result",
                state == ShowFinishState.COMPLETED ? "completed" : "skipped");
            callback.success();
        }

        @Override
        public void onFailed(T ad, UnityAdsError error) {
            emitError(format + "-show-failed", placementId, error);
            callback.success();
        }
    }

    private class InterstitialEvents extends FullscreenEvents<InterstitialAd> implements InterstitialShowListener {
        InterstitialEvents(String placementId, CallbackContext callback) {
            super(INTERSTITIAL, placementId, callback);
        }
    }

    private class RewardedEvents extends FullscreenEvents<RewardedAd> implements RewardedShowListener {
        RewardedEvents(String placementId, CallbackContext callback) {
            super(REWARDED, placementId, callback);
        }

        @Override
        public void onRewarded(RewardedAd ad) {
            emit("rewarded-earned", placementId);
        }
    }

    // ---- Banners ----

    private void loadBanner(JSONObject options, String placementId, CallbackContext callback) {
        BannerSize size = bannerSize(options.optString("size"));
        int gravity = bannerGravity(options.optString("position"));

        BannerShowListener listener = new BannerShowListener() {
            @Override
            public void onImpression(BannerAd ad) {
                emit("banner-impression", placementId);
            }

            @Override
            public void onClicked(BannerAd ad) {
                emit("banner-clicked", placementId);
            }

            @Override
            public void onFailedToShow(BannerAd ad, UnityAdsError error) {
                ui(() -> {
                    if (banners.get(placementId) == ad) removeBanner(placementId);
                    emitError("banner-show-failed", placementId, error);
                });
            }
        };

        BannerConfiguration config = new BannerConfiguration.Builder(placementId, size, listener).build();
        BannerAd.load(config, (ad, error) -> ui(() -> {
            if (ad == null) {
                emitError("banner-load-failed", placementId, error);
                callback.success();
                return;
            }

            removeBanner(placementId);
            banners.put(placementId, ad);
            ad.setOnAdExpired(expired -> ui(() -> {
                if (banners.get(placementId) == expired) {
                    removeBanner(placementId);
                    emit("banner-expired", placementId);
                }
            }));
            // Loads hidden. The runtime shows it, unless the game has changed its mind meanwhile.
            ad.getView().setVisibility(View.GONE);
            bannerLayer().addView(ad.getView(),
                new FrameLayout.LayoutParams(dp(size.getWidth()), dp(size.getHeight()), gravity));

            emit("banner-loaded", placementId,
                "width", size.getWidth(), "height", size.getHeight());
            callback.success();
        }));
    }

    private void removeBanner(String placementId) {
        BannerAd ad = banners.remove(placementId);
        if (ad != null && bannerLayer != null) bannerLayer.removeView(ad.getView());
    }

    /** A see-through layer over the game, padded so banners stay clear of system bars and cutouts. */
    private FrameLayout bannerLayer() {
        if (bannerLayer == null) {
            Activity activity = cordova.getActivity();
            bannerLayer = new FrameLayout(activity);
            ViewCompat.setOnApplyWindowInsetsListener(bannerLayer, (view, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
            activity.addContentView(bannerLayer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            ViewCompat.requestApplyInsets(bannerLayer);
        }
        return bannerLayer;
    }

    private BannerSize bannerSize(String size) {
        switch (size) {
            case "banner": return new BannerSize(320, 50);
            case "full-banner": return new BannerSize(468, 60);
            case "leaderboard": return new BannerSize(728, 90);
            case "medium-rectangle": return new BannerSize(300, 250);
            default: // "auto"
                Configuration screen = cordova.getActivity().getResources().getConfiguration();
                boolean isTablet = screen.smallestScreenWidthDp >= 600;
                if (isTablet && screen.screenWidthDp >= 728) return new BannerSize(728, 90);
                if (screen.screenWidthDp >= 468) return new BannerSize(468, 60);
                return new BannerSize(320, 50);
        }
    }

    private static int bannerGravity(String position) {
        int vertical = position.startsWith("top") ? Gravity.TOP
            : position.startsWith("bottom") ? Gravity.BOTTOM : Gravity.CENTER_VERTICAL;
        int horizontal = position.endsWith("left") ? Gravity.LEFT
            : position.endsWith("right") ? Gravity.RIGHT : Gravity.CENTER_HORIZONTAL;
        return vertical | horizontal;
    }

    private int dp(int value) {
        DisplayMetrics metrics = cordova.getActivity().getResources().getDisplayMetrics();
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, metrics));
    }

    // ---- Messaging ----

    private void ui(Runnable task) {
        cordova.getActivity().runOnUiThread(task);
    }

    private void emitError(String event, String placementId, UnityAdsError error) {
        emitError(event, placementId, error == null ? 0 : error.getCode(),
            error == null ? "Unknown error" : error.getMessage());
    }

    private void emitError(String event, String placementId, int code, String message) {
        emit(event, placementId, "code", code, "message", message);
    }

    /** @param extra alternating keys and values */
    private void emit(String event, String placementId, Object... extra) {
        CallbackContext target = eventCallback;
        if (target == null) return;
        try {
            JSONObject data = new JSONObject().put("event", event).put("placementId", placementId);
            for (int i = 0; i < extra.length; i += 2) data.put((String) extra[i], extra[i + 1]);
            PluginResult result = new PluginResult(PluginResult.Status.OK, data);
            result.setKeepCallback(true);
            target.sendPluginResult(result);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
