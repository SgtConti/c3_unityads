#import <Cordova/CDVPlugin.h>

@interface C3UnityAds : CDVPlugin

- (void)setEventListener:(CDVInvokedUrlCommand *)command;
- (void)initialize:(CDVInvokedUrlCommand *)command;
- (void)setPrivacy:(CDVInvokedUrlCommand *)command;
- (void)requestTracking:(CDVInvokedUrlCommand *)command;
- (void)loadInterstitial:(CDVInvokedUrlCommand *)command;
- (void)showInterstitial:(CDVInvokedUrlCommand *)command;
- (void)loadRewarded:(CDVInvokedUrlCommand *)command;
- (void)showRewarded:(CDVInvokedUrlCommand *)command;
- (void)loadBanner:(CDVInvokedUrlCommand *)command;
- (void)setBannerVisible:(CDVInvokedUrlCommand *)command;
- (void)removeBanner:(CDVInvokedUrlCommand *)command;

@end
