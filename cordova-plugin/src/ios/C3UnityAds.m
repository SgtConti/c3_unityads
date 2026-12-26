#import "C3UnityAds.h"
#import <AppTrackingTransparency/AppTrackingTransparency.h>
#import <UnityAds/UnityAds.h>
#import <UnityAds/UnityAds-Swift.h>

static NSString *const kInterstitial = @"interstitial";
static NSString *const kRewarded = @"rewarded";

// Our own code, negative so it cannot clash with Unity's error codes.
static const NSInteger kErrorNotLoaded = -2;

static void OnMain(dispatch_block_t block) {
    if (NSThread.isMainThread) {
        block();
    } else {
        dispatch_async(dispatch_get_main_queue(), block);
    }
}

// Receives the callbacks for one ad. Unity does not document that it retains delegates, so
// the plugin does.
@interface C3UnityAdsDelegate : NSObject <UADSInterstitialShowDelegate, UADSRewardedShowDelegate, UADSBannerAdDelegate>
@property (nonatomic, copy) NSString *format;
@property (nonatomic, copy) NSString *placementId;
@property (nonatomic, copy) void (^onEvent)(NSString *event, NSDictionary *extra);
@property (nonatomic, copy) void (^onFinished)(C3UnityAdsDelegate *delegate);
@end

@interface C3UnityAds ()
@property (nonatomic, copy) NSString *eventCallbackId;
@property (nonatomic, strong) NSMutableDictionary<NSString *, UnityAd *> *loadedAds;       // "format:placementId"
@property (nonatomic, strong) NSMutableDictionary<NSString *, UADSBannerAd *> *banners;    // placementId
@property (nonatomic, strong) NSMutableDictionary<NSString *, C3UnityAdsDelegate *> *bannerDelegates;
@property (nonatomic, strong) NSMutableSet<C3UnityAdsDelegate *> *showDelegates;
@end

@implementation C3UnityAds

- (void)pluginInitialize {
    [super pluginInitialize];
    self.loadedAds = [NSMutableDictionary dictionary];
    self.banners = [NSMutableDictionary dictionary];
    self.bannerDelegates = [NSMutableDictionary dictionary];
    self.showDelegates = [NSMutableSet set];
}

// The page is reloading, so nothing on the JavaScript side remembers these ads any more.
- (void)onReset {
    self.eventCallbackId = nil;
    [self.loadedAds removeAllObjects];
    for (NSString *placementId in self.banners.allKeys) {
        [self removeBannerWithId:placementId];
    }
}

#pragma mark - SDK setup

- (void)setEventListener:(CDVInvokedUrlCommand *)command {
    self.eventCallbackId = command.callbackId;
}

- (void)initialize:(CDVInvokedUrlCommand *)command {
    if ([UnityAds isInitialized]) {
        [self onInitialized:nil command:command];
        return;
    }
    NSDictionary *options = [self optionsFor:command];
    UADSInitializationConfigurationBuilder *builder =
        [[UADSInitializationConfigurationBuilder alloc] initWithGameId:[self string:@"gameId" in:options]];
    builder = [builder withTestMode:[options[@"testMode"] boolValue]];
    builder = [builder withLogLevel:[options[@"debugLogging"] boolValue] ? UADSLogLevelDebug : UADSLogLevelInfo];

    [UnityAds initialize:[builder build] completion:^(id<UnityAdsError> error) {
        OnMain(^{ [self onInitialized:error command:command]; });
    }];
}

- (void)onInitialized:(id<UnityAdsError>)error command:(CDVInvokedUrlCommand *)command {
    if (error) {
        [self emit:@"initialization-failed" placement:@"" extra:[self errorInfo:error]];
    } else {
        [self emit:@"initialized" placement:@"" extra:@{ @"version": [UnityAds getVersion] }];
    }
    [self finish:command];
}

// Only the signals that are present are sent, because an unset one is meaningful to Unity.
- (void)setPrivacy:(CDVInvokedUrlCommand *)command {
    NSDictionary *options = [self optionsFor:command];
    if (options[@"userConsent"]) [UnityAds setUserConsent:[options[@"userConsent"] boolValue]];
    if (options[@"userOptOut"]) [UnityAds setUserOptOut:[options[@"userOptOut"] boolValue]];
    if (options[@"nonBehavioral"]) [UnityAds setNonBehavioral:[options[@"nonBehavioral"] boolValue]];
    [self finish:command];
}

- (void)requestTracking:(CDVInvokedUrlCommand *)command {
    if (@available(iOS 14, *)) {
        [ATTrackingManager requestTrackingAuthorizationWithCompletionHandler:^(ATTrackingManagerAuthorizationStatus status) {
            NSString *name = @"not-determined";
            if (status == ATTrackingManagerAuthorizationStatusAuthorized) name = @"authorized";
            else if (status == ATTrackingManagerAuthorizationStatusDenied) name = @"denied";
            else if (status == ATTrackingManagerAuthorizationStatusRestricted) name = @"restricted";
            OnMain(^{
                [self emit:@"tracking-status" placement:@"" extra:@{ @"status": name }];
                [self finish:command];
            });
        }];
    } else {
        [self emit:@"tracking-status" placement:@"" extra:@{ @"status": @"not-applicable" }];
        [self finish:command];
    }
}

#pragma mark - Interstitial and rewarded

- (void)loadInterstitial:(CDVInvokedUrlCommand *)command {
    [UADSInterstitialAd load:[self loadConfigFor:command]
                  completion:^(UADSInterstitialAd *ad, id<UnityAdsError> error) {
        [self onLoaded:ad error:error format:kInterstitial command:command];
    }];
}

- (void)loadRewarded:(CDVInvokedUrlCommand *)command {
    [UADSRewardedAd load:[self loadConfigFor:command]
              completion:^(UADSRewardedAd *ad, id<UnityAdsError> error) {
        [self onLoaded:ad error:error format:kRewarded command:command];
    }];
}

- (UADSLoadConfiguration *)loadConfigFor:(CDVInvokedUrlCommand *)command {
    return [[[UADSLoadConfigurationBuilder alloc] initWithPlacementId:[self placementFor:command]] build];
}

- (void)onLoaded:(UnityAd *)ad error:(id<UnityAdsError>)error format:(NSString *)format command:(CDVInvokedUrlCommand *)command {
    OnMain(^{
        NSString *placementId = [self placementFor:command];
        if (ad) {
            NSString *key = [self keyFor:placementId format:format];
            self.loadedAds[key] = ad;
            __weak C3UnityAds *weakSelf = self;
            ad.onAdExpired = ^(UnityAd *expired) {
                OnMain(^{
                    // Ignore an old ad that has already been shown or replaced.
                    if (weakSelf.loadedAds[key] == expired) {
                        [weakSelf.loadedAds removeObjectForKey:key];
                        [weakSelf emit:[format stringByAppendingString:@"-expired"] placement:placementId extra:nil];
                    }
                });
            };
            [self emit:[format stringByAppendingString:@"-loaded"] placement:placementId extra:nil];
        } else {
            [self emit:[format stringByAppendingString:@"-load-failed"] placement:placementId extra:[self errorInfo:error]];
        }
        [self finish:command];
    });
}

- (void)showInterstitial:(CDVInvokedUrlCommand *)command {
    UADSInterstitialAd *ad = (UADSInterstitialAd *)[self takeLoaded:kInterstitial command:command];
    if (!ad) return;
    [ad show:[self showConfigFor:command] delegate:[self showDelegateFor:kInterstitial command:command]];
}

- (void)showRewarded:(CDVInvokedUrlCommand *)command {
    UADSRewardedAd *ad = (UADSRewardedAd *)[self takeLoaded:kRewarded command:command];
    if (!ad) return;
    [ad show:[self showConfigFor:command] delegate:[self showDelegateFor:kRewarded command:command]];
}

- (UADSShowConfiguration *)showConfigFor:(CDVInvokedUrlCommand *)command {
    UADSShowConfigurationBuilder *builder = [[UADSShowConfigurationBuilder alloc] init];
    builder = [builder withViewController:self.viewController];
    NSString *rewardString = [self string:@"rewardString" in:[self optionsFor:command]];
    if (rewardString.length > 0) builder = [builder withCustomRewardString:rewardString];
    return [builder build];
}

- (UnityAd *)takeLoaded:(NSString *)format command:(CDVInvokedUrlCommand *)command {
    NSString *placementId = [self placementFor:command];
    NSString *key = [self keyFor:placementId format:format];
    UnityAd *ad = self.loadedAds[key];
    if (ad) {
        [self.loadedAds removeObjectForKey:key];
    } else {
        [self emit:[format stringByAppendingString:@"-show-failed"] placement:placementId extra:@{
            @"code": @(kErrorNotLoaded), @"message": @"No ad is loaded for this placement"
        }];
        [self finish:command];
    }
    return ad;
}

- (C3UnityAdsDelegate *)showDelegateFor:(NSString *)format command:(CDVInvokedUrlCommand *)command {
    C3UnityAdsDelegate *delegate = [self delegateFor:format placement:[self placementFor:command]];
    [self.showDelegates addObject:delegate];
    delegate.onFinished = ^(C3UnityAdsDelegate *finished) {
        [self.showDelegates removeObject:finished];
        [self finish:command];
    };
    return delegate;
}

- (C3UnityAdsDelegate *)delegateFor:(NSString *)format placement:(NSString *)placementId {
    C3UnityAdsDelegate *delegate = [[C3UnityAdsDelegate alloc] init];
    delegate.format = format;
    delegate.placementId = placementId;
    __weak C3UnityAds *weakSelf = self;
    delegate.onEvent = ^(NSString *event, NSDictionary *extra) {
        [weakSelf emit:event placement:placementId extra:extra];
    };
    return delegate;
}

#pragma mark - Banners

- (void)loadBanner:(CDVInvokedUrlCommand *)command {
    NSDictionary *options = [self optionsFor:command];
    NSString *placementId = [self placementFor:command];
    CGSize size = [self bannerSize:[self string:@"size" in:options]];
    NSString *position = [self string:@"position" in:options];

    C3UnityAdsDelegate *delegate = [self delegateFor:@"banner" placement:placementId];
    __weak C3UnityAds *weakSelf = self;
    delegate.onFinished = ^(C3UnityAdsDelegate *finished) {
        if (weakSelf.bannerDelegates[placementId] == finished) [weakSelf removeBannerWithId:placementId];
    };

    UADSBannerLoadConfiguration *config =
        [[[UADSBannerLoadConfigurationBuilder alloc] initWithPlacementId:placementId
                                                              bannerSize:size
                                                                delegate:delegate] build];
    // The completion block keeps the delegate alive until the banner has loaded.
    [UADSBannerAd load:config completion:^(UADSBannerAd *ad, id<UnityAdsError> error) {
        OnMain(^{
            if (!ad) {
                [self emit:@"banner-load-failed" placement:placementId extra:[self errorInfo:error]];
                [self finish:command];
                return;
            }

            [self removeBannerWithId:placementId];
            self.banners[placementId] = ad;
            self.bannerDelegates[placementId] = delegate;
            ad.onAdExpired = ^(UADSBannerAd *expired) {
                OnMain(^{
                    if (weakSelf.banners[placementId] == expired) {
                        [weakSelf removeBannerWithId:placementId];
                        [weakSelf emit:@"banner-expired" placement:placementId extra:nil];
                    }
                });
            };
            // Loads hidden. The runtime shows it, unless the game has changed its mind meanwhile.
            ad.view.hidden = YES;
            [self placeBanner:ad.view size:size position:position];

            [self emit:@"banner-loaded" placement:placementId extra:@{
                @"width": @(size.width), @"height": @(size.height)
            }];
            [self finish:command];
        });
    }];
}

- (void)setBannerVisible:(CDVInvokedUrlCommand *)command {
    self.banners[[self placementFor:command]].view.hidden = ![[self optionsFor:command][@"visible"] boolValue];
    [self finish:command];
}

- (void)removeBanner:(CDVInvokedUrlCommand *)command {
    [self removeBannerWithId:[self placementFor:command]];
    [self finish:command];
}

- (void)removeBannerWithId:(NSString *)placementId {
    [self.banners[placementId].view removeFromSuperview];
    [self.banners removeObjectForKey:placementId];
    [self.bannerDelegates removeObjectForKey:placementId];
}

- (CGSize)bannerSize:(NSString *)size {
    if ([size isEqualToString:@"banner"]) return CGSizeMake(320, 50);
    if ([size isEqualToString:@"full-banner"]) return CGSizeMake(468, 60);
    if ([size isEqualToString:@"leaderboard"]) return CGSizeMake(728, 90);
    if ([size isEqualToString:@"medium-rectangle"]) return CGSizeMake(300, 250);

    // "auto"
    CGSize screen = self.viewController.view.bounds.size;
    BOOL isTablet = MIN(screen.width, screen.height) >= 600;
    if (isTablet && screen.width >= 728) return CGSizeMake(728, 90);
    if (screen.width >= 468) return CGSizeMake(468, 60);
    return CGSizeMake(320, 50);
}

- (void)placeBanner:(UIView *)banner size:(CGSize)size position:(NSString *)position {
    UIView *parent = self.viewController.view;
    UILayoutGuide *safe = parent.safeAreaLayoutGuide;
    banner.translatesAutoresizingMaskIntoConstraints = NO;
    [parent addSubview:banner];

    NSLayoutConstraint *vertical;
    if ([position hasPrefix:@"top"]) vertical = [banner.topAnchor constraintEqualToAnchor:safe.topAnchor];
    else if ([position hasPrefix:@"bottom"]) vertical = [banner.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor];
    else vertical = [banner.centerYAnchor constraintEqualToAnchor:safe.centerYAnchor];

    NSLayoutConstraint *horizontal;
    if ([position hasSuffix:@"left"]) horizontal = [banner.leftAnchor constraintEqualToAnchor:safe.leftAnchor];
    else if ([position hasSuffix:@"right"]) horizontal = [banner.rightAnchor constraintEqualToAnchor:safe.rightAnchor];
    else horizontal = [banner.centerXAnchor constraintEqualToAnchor:safe.centerXAnchor];

    [NSLayoutConstraint activateConstraints:@[
        [banner.widthAnchor constraintEqualToConstant:size.width],
        [banner.heightAnchor constraintEqualToConstant:size.height],
        vertical,
        horizontal
    ]];
}

#pragma mark - Messaging

- (NSDictionary *)optionsFor:(CDVInvokedUrlCommand *)command {
    id options = command.arguments.firstObject;
    return [options isKindOfClass:[NSDictionary class]] ? options : @{};
}

- (NSString *)string:(NSString *)key in:(NSDictionary *)options {
    id value = options[key];
    return [value isKindOfClass:[NSString class]] ? value : @"";
}

- (NSString *)placementFor:(CDVInvokedUrlCommand *)command {
    return [self string:@"placementId" in:[self optionsFor:command]];
}

- (NSString *)keyFor:(NSString *)placementId format:(NSString *)format {
    return [NSString stringWithFormat:@"%@:%@", format, placementId];
}

- (NSDictionary *)errorInfo:(id<UnityAdsError>)error {
    return @{ @"code": @(error.code), @"message": error.message ?: @"Unknown error" };
}

- (void)emit:(NSString *)event placement:(NSString *)placementId extra:(NSDictionary *)extra {
    OnMain(^{
        if (!self.eventCallbackId) return;
        NSMutableDictionary *data = [NSMutableDictionary dictionaryWithDictionary:extra ?: @{}];
        data[@"event"] = event;
        data[@"placementId"] = placementId;
        CDVPluginResult *result = [CDVPluginResult resultWithStatus:CDVCommandStatus_OK messageAsDictionary:data];
        [result setKeepCallbackAsBool:YES];
        [self.commandDelegate sendPluginResult:result callbackId:self.eventCallbackId];
    });
}

- (void)finish:(CDVInvokedUrlCommand *)command {
    [self.commandDelegate sendPluginResult:[CDVPluginResult resultWithStatus:CDVCommandStatus_OK] callbackId:command.callbackId];
}

@end

@implementation C3UnityAdsDelegate

- (void)emit:(NSString *)name error:(id<UnityAdsError>)error {
    self.onEvent([NSString stringWithFormat:@"%@-%@", self.format, name],
                 error ? @{ @"code": @(error.code), @"message": error.message } : nil);
}

- (void)finish {
    OnMain(^{
        if (self.onFinished) self.onFinished(self);
    });
}

#pragma mark Interstitial and rewarded

- (void)showDidStart:(UnityAd *)ad {
    [self emit:@"shown" error:nil];
}

- (void)showDidClick:(UnityAd *)ad {
    [self emit:@"clicked" error:nil];
}

- (void)showDidReceiveReward:(UADSRewardedAd *)ad {
    [self emit:@"earned" error:nil];
}

- (void)showDidComplete:(UnityAd *)ad with:(UADSShowFinishState)state {
    self.onEvent([self.format stringByAppendingString:@"-closed"],
                 @{ @"result": state == UADSShowFinishStateCompleted ? @"completed" : @"skipped" });
    [self finish];
}

- (void)showDidFail:(UnityAd *)ad error:(id<UnityAdsError>)error {
    [self emit:@"show-failed" error:error];
    [self finish];
}

#pragma mark Banner

- (void)bannerImpression:(UADSBannerAd *)banner {
    [self emit:@"impression" error:nil];
}

- (void)bannerDidClick:(UADSBannerAd *)banner {
    [self emit:@"clicked" error:nil];
}

- (void)bannerDidFailShow:(UADSBannerAd *)banner error:(id<UnityAdsError>)error {
    [self emit:@"show-failed" error:error];
    [self finish];
}

@end
