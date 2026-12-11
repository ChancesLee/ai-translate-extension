#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <objc/message.h>
#import <objc/runtime.h>
#import "XTranslateTweak-Swift.h"

static const void *kXTGestureAttachedKey = &kXTGestureAttachedKey;
static const void *kXTMediaPressKey = &kXTMediaPressKey;

static BOOL xt_callBool0(id target, const char *selName) {
    if (!target) return NO;
    SEL sel = sel_registerName(selName);
    if (![target respondsToSelector:sel]) return NO;
    return ((BOOL (*)(id, SEL))objc_msgSend)(target, sel);
}

// MARK: - Defensive Object Helpers

static id xt_callObject0(id target, const char *selName) {
    if (!target) return nil;
    SEL sel = sel_registerName(selName);
    if (![target respondsToSelector:sel]) return nil;
    return ((id (*)(id, SEL))objc_msgSend)(target, sel);
}

static int64_t xt_callInt64_0(id target, const char *selName) {
    if (!target) return 0;
    SEL sel = sel_registerName(selName);
    if (![target respondsToSelector:sel]) return 0;
    return ((int64_t (*)(id, SEL))objc_msgSend)(target, sel);
}

static NSString *xt_extractString(id obj, const char *const *selectors, size_t count) {
    for (size_t i = 0; i < count; i++) {
        id val = xt_callObject0(obj, selectors[i]);
        if ([val isKindOfClass:[NSString class]] && [(NSString *)val length] > 0) {
            return (NSString *)val;
        }
    }
    return nil;
}

static int64_t xt_extractStatusID(id viewModel) {
    if (!viewModel) return 0;
    int64_t sid = xt_callInt64_0(viewModel, "statusID");
    if (sid > 0) return sid;
    id num = xt_callObject0(viewModel, "statusIDNumber");
    if ([num respondsToSelector:@selector(longLongValue)]) {
        sid = [num longLongValue];
        if (sid > 0) return sid;
    }
    id underlying = xt_callObject0(viewModel, "underlyingStatus") ?: xt_callObject0(viewModel, "status");
    if (underlying && underlying != viewModel) {
        return xt_extractStatusID(underlying);
    }
    return 0;
}

static void xt_captureViewModel(id candidate) {
    if (!candidate) return;
    id vm = candidate;
    if (!xt_extractStatusID(vm)) {
        id nested = xt_callObject0(candidate, "viewModel")
                 ?: xt_callObject0(candidate, "statusViewModel")
                 ?: xt_callObject0(candidate, "object");
        if (nested) vm = nested;
    }
    int64_t statusID = xt_extractStatusID(vm);
    if (statusID <= 0) return;

    static const char *const textSels[] = {
        "originalText", "displayText", "text", "fullText", "accessibilityText"
    };
    static const char *const langSels[] = {
        "language", "languageCode", "sourceLanguage"
    };
    NSString *text = xt_extractString(vm, textSels, sizeof(textSels) / sizeof(textSels[0]));
    if (!text) {
        id status = xt_callObject0(vm, "status") ?: xt_callObject0(vm, "underlyingStatus");
        text = xt_extractString(status, textSels, sizeof(textSels) / sizeof(textSels[0]));
    }
    NSString *lang = xt_extractString(vm, langSels, sizeof(langSels) / sizeof(langSels[0]));
    if (text.length > 0) {
        [XTranslateBridge cacheStatusID:statusID text:text sourceLang:lang];
    }
}

// MARK: - Swizzle Helper

static BOOL xt_swizzleInstance(Class cls, SEL sel, IMP replacement, IMP *outOriginal) {
    if (!cls) return NO;
    Method m = class_getInstanceMethod(cls, sel);
    if (!m) return NO;
    IMP orig = method_getImplementation(m);
    if (outOriginal) *outOriginal = orig;
    method_setImplementation(m, replacement);
    return YES;
}

// MARK: - 1. T1TranslationToggleEventHandler Hooks

static void (*orig_fetchTranslations)(id, SEL, id, id, id) = NULL;
static void (*orig_fetchGrokTranslations)(id, SEL, id, id, id, id, id, id) = NULL;
static void (*orig_fetchGraphQL)(id, SEL, id, id, id, id) = NULL;
static void (*orig_grokHandleEvent)(id, SEL, id, id) = NULL;

static void xt_fetchTranslations(id self, SEL _cmd, id viewModel, id account, id controller) {
    xt_captureViewModel(viewModel);
    [XTranslateBridge recordLog:@"命中 _t1_fetchTranslations"];
    if (orig_fetchTranslations) {
        orig_fetchTranslations(self, _cmd, viewModel, account, controller);
    }
}

static void xt_fetchGrokTranslations(
    id self, SEL _cmd, id viewModel, id account, id controller,
    id translationSource, id sourceLang, id destLang
) {
    xt_captureViewModel(viewModel);
    if ([XTranslateBridge shouldIntercept] && orig_fetchGraphQL) {
        [XTranslateBridge recordLog:@"命中 Grok 翻译，重定向至 GraphQL 接管通道"];
        orig_fetchGraphQL(self, sel_registerName("_t1_fetchTranslatedStatusFromGraphQL:account:controller:translationSource:"),
                          viewModel, account, controller, translationSource);
        return;
    }
    if (orig_fetchGrokTranslations) {
        orig_fetchGrokTranslations(self, _cmd, viewModel, account, controller, translationSource, sourceLang, destLang);
    }
}

static void xt_fetchGraphQL(id self, SEL _cmd, id viewModel, id account, id controller, id translationSource) {
    xt_captureViewModel(viewModel);
    [XTranslateBridge recordLog:@"命中 _t1_fetchTranslatedStatusFromGraphQL"];
    if (orig_fetchGraphQL) {
        orig_fetchGraphQL(self, _cmd, viewModel, account, controller, translationSource);
    }
}

static void xt_grokHandleEvent(id self, SEL _cmd, id event, id controller) {
    xt_captureViewModel(event);
    [XTranslateBridge recordLog:@"命中 T1GrokTranslateEventHandler"];
    if (orig_grokHandleEvent) {
        orig_grokHandleEvent(self, _cmd, event, controller);
    }
}

// MARK: - 2. TranslateTweetAdapter Core Translation Intercept

typedef void (*TranslateAdapterIMP)(id, SEL, id, int64_t, id, id);
static TranslateAdapterIMP orig_translateTweet = NULL;

static void xt_translateTweet(id self, SEL _cmd, id actionService, int64_t statusID, id translationSource, void (^completion)(id, NSError *)) {
    NSString *sourceText = [XTranslateBridge cachedTextForStatusID:statusID];
    if (![XTranslateBridge shouldIntercept] || sourceText.length == 0 || !completion) {
        if (orig_translateTweet) {
            orig_translateTweet(self, _cmd, actionService, statusID, translationSource, completion);
        }
        return;
    }

    NSString *sourceLang = [XTranslateBridge cachedLangForStatusID:statusID] ?: @"auto";
    NSString *destLang = [XTranslateBridge targetLanguage];
    NSString *providerName = [XTranslateBridge providerLabel];
    [XTranslateBridge recordLog:[NSString stringWithFormat:@"拦截 TranslateTweetAdapter statusID=%lld", statusID]];

    [XTranslateBridge translateText:sourceText completion:^(NSString * _Nullable translated, NSError * _Nullable error) {
        [XTranslateBridge finishAutoTranslateSlot];
        if (error || translated.length == 0) {
            [XTranslateBridge recordLog:@"AI 翻译异常，回退官方翻译或返回错误"];
            completion(nil, error);
            return;
        }
        Class transCls = NSClassFromString(@"TFSTwitterTranslation");
        SEL initSel = sel_registerName("initWithTranslation:previewTranslation:entities:translationSource:localizedSourceLanguage:sourceLanguage:destinationLanguage:polls:translationState:");
        if (transCls && [transCls instancesRespondToSelector:initSel]) {
            id allocated = ((id (*)(Class, SEL))objc_msgSend)(transCls, @selector(alloc));
            id obj = ((id (*)(id, SEL, id, id, id, id, id, id, id, id, id))objc_msgSend)(
                allocated, initSel,
                translated,
                nil,
                nil,
                providerName,
                sourceLang,
                sourceLang,
                destLang,
                nil,
                nil
            );
            if (obj) {
                completion(obj, nil);
                return;
            }
        }
        [XTranslateBridge recordLog:@"构造 TFSTwitterTranslation 失败，回退官方"];
        if (orig_translateTweet) {
            orig_translateTweet(self, _cmd, actionService, statusID, translationSource, completion);
        } else {
            completion(nil, nil);
        }
    }];
}

// MARK: - 3. Profile Bio Translation Intercept

typedef void (*FetchBioIMP)(id, SEL, id, id, id);
static FetchBioIMP orig_fetchBio = NULL;

static void xt_fetchBio(id self, SEL _cmd, id destLang, id sourceLang, void (^callback)(id, NSError *)) {
    if (![XTranslateBridge shouldIntercept] || !callback) {
        if (orig_fetchBio) orig_fetchBio(self, _cmd, destLang, sourceLang, callback);
        return;
    }
    static const char *const bioSels[] = { "bio", "profileBio", "rawBio", "descriptionText" };
    NSString *bioText = xt_extractString(self, bioSels, sizeof(bioSels) / sizeof(bioSels[0]));
    if (!bioText) {
        id user = xt_callObject0(self, "user") ?: xt_callObject0(self, "userDataSource");
        bioText = xt_extractString(user, bioSels, sizeof(bioSels) / sizeof(bioSels[0]));
    }
    if (bioText.length == 0) {
        if (orig_fetchBio) orig_fetchBio(self, _cmd, destLang, sourceLang, callback);
        return;
    }

    [XTranslateBridge recordLog:@"拦截个人简介 Bio 翻译"];
    [XTranslateBridge translateText:bioText completion:^(NSString * _Nullable translated, NSError * _Nullable error) {
        if (error || translated.length == 0) {
            callback(nil, error);
            return;
        }
        Class bioCls = NSClassFromString(@"TFSTwitterTranslatedProfileBioModel");
        SEL initSel = sel_registerName("initWithBio:entitySet:sourceLanguage:translationSource:");
        if (bioCls && [bioCls instancesRespondToSelector:initSel]) {
            id allocated = ((id (*)(Class, SEL))objc_msgSend)(bioCls, @selector(alloc));
            id obj = ((id (*)(id, SEL, id, id, id, id))objc_msgSend)(
                allocated, initSel,
                translated,
                nil,
                sourceLang ?: @"auto",
                [XTranslateBridge providerLabel]
            );
            if (obj) {
                callback(obj, nil);
                return;
            }
        }
        if (orig_fetchBio) orig_fetchBio(self, _cmd, destLang, sourceLang, callback);
    }];
}

// MARK: - 4. Ad Blocker (TFNItemsDataViewController setSections:)

static BOOL xt_isPromotedItem(id item) {
    if (!item) return NO;
    NSString *clsName = NSStringFromClass([item class]);
    if ([clsName containsString:@"Promoted"] || [clsName containsString:@"DynamicVideoAd"] || [clsName containsString:@"AdViewModel"]) {
        return YES;
    }
    if (xt_callBool0(item, "isPromoted") || xt_callBool0(item, "isPromotedContent")) {
        return YES;
    }
    if (xt_callObject0(item, "promotedContent") != nil) {
        return YES;
    }
    id inner = xt_callObject0(item, "status") ?: xt_callObject0(item, "statusViewModel") ?: xt_callObject0(item, "underlyingStatus");
    if (inner && inner != item) {
        if (xt_callBool0(inner, "isPromoted") || xt_callObject0(inner, "promotedContent") != nil) {
            return YES;
        }
    }
    return NO;
}

typedef void (*SetSectionsIMP)(id, SEL, id);
static SetSectionsIMP orig_setSections = NULL;

static void xt_setSections(id self, SEL _cmd, NSArray *sections) {
    if (![XTranslateBridge shouldBlockAds] || ![sections isKindOfClass:[NSArray class]] || sections.count == 0) {
        if (orig_setSections) orig_setSections(self, _cmd, sections);
        return;
    }

    NSMutableArray *filteredSections = [NSMutableArray arrayWithCapacity:sections.count];
    NSUInteger removedCount = 0;

    for (id section in sections) {
        if ([section isKindOfClass:[NSArray class]]) {
            NSMutableArray *clean = [NSMutableArray arrayWithCapacity:[(NSArray *)section count]];
            for (id item in (NSArray *)section) {
                if (xt_isPromotedItem(item)) {
                    removedCount++;
                } else {
                    [clean addObject:item];
                }
            }
            if (clean.count > 0) {
                [filteredSections addObject:clean];
            }
        } else {
            [filteredSections addObject:section];
        }
    }

    if (removedCount > 0) {
        [XTranslateBridge recordLog:[NSString stringWithFormat:@"已过滤 %lu 条广告推广帖子", (unsigned long)removedCount]];
    }
    if (orig_setSections) {
        orig_setSections(self, _cmd, filteredSections);
    }
}

// MARK: - 5. Media Download (Long-Press on T1StandardStatusView)

static NSArray<XTMediaItem *> *xt_extractMediaItems(id viewModel) {
    if (!viewModel) return @[];
    id entities = xt_callObject0(viewModel, "entities")
               ?: xt_callObject0(xt_callObject0(viewModel, "status"), "entities")
               ?: xt_callObject0(xt_callObject0(viewModel, "underlyingStatus"), "entities");
    id mediaList = xt_callObject0(viewModel, "mediaEntities")
                ?: xt_callObject0(entities, "media")
                ?: xt_callObject0(viewModel, "media");
    if (![mediaList isKindOfClass:[NSArray class]] || [(NSArray *)mediaList count] == 0) {
        return @[];
    }

    NSMutableArray<XTMediaItem *> *results = [NSMutableArray array];
    for (id media in (NSArray *)mediaList) {
        id videoInfo = xt_callObject0(media, "videoInfo");
        BOOL isVideo = xt_callBool0(media, "isVideo") || (videoInfo != nil);
        if (isVideo && videoInfo) {
            id bestURL = xt_callObject0(videoInfo, "highestBitrateMP4VariantURL")
                      ?: xt_callObject0(videoInfo, "primaryUrl");
            NSString *urlStr = nil;
            if ([bestURL isKindOfClass:[NSURL class]]) urlStr = [(NSURL *)bestURL absoluteString];
            else if ([bestURL isKindOfClass:[NSString class]]) urlStr = (NSString *)bestURL;
            if (urlStr.length > 0) {
                [results addObject:[[XTMediaItem alloc] initWithUrlString:urlStr isVideo:YES]];
                continue;
            }
        }
        id imgURL = xt_callObject0(media, "mediaURL") ?: xt_callObject0(media, "imageURLString");
        NSString *imgStr = nil;
        if ([imgURL isKindOfClass:[NSURL class]]) imgStr = [(NSURL *)imgURL absoluteString];
        else if ([imgURL isKindOfClass:[NSString class]]) imgStr = (NSString *)imgURL;
        if (imgStr.length > 0) {
            [results addObject:[[XTMediaItem alloc] initWithUrlString:imgStr isVideo:NO]];
        }
    }
    return results;
}

@interface XTMediaPressTarget : NSObject <UIGestureRecognizerDelegate>
+ (instancetype)shared;
- (void)handleMediaLongPress:(UILongPressGestureRecognizer *)gesture;
@end

@implementation XTMediaPressTarget
+ (instancetype)shared {
    static XTMediaPressTarget *instance;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{ instance = [XTMediaPressTarget new]; });
    return instance;
}

- (void)handleMediaLongPress:(UILongPressGestureRecognizer *)gesture {
    if (gesture.state != UIGestureRecognizerStateBegan) return;
    if (![XTranslateBridge shouldEnableMediaDownload]) return;
    UIView *statusView = gesture.view;
    id viewModel = xt_callObject0(statusView, "viewModel");
    NSArray<XTMediaItem *> *items = xt_extractMediaItems(viewModel);
    if (items.count > 0) {
        [XTranslateBridge presentMediaMenu:items];
    }
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
    return YES;
}
@end

typedef void (*SetViewModelIMP)(id, SEL, id, NSUInteger, id);
static SetViewModelIMP orig_setViewModel = NULL;

static void xt_setViewModel(id self, SEL _cmd, id viewModel, NSUInteger options, id account) {
    if (orig_setViewModel) {
        orig_setViewModel(self, _cmd, viewModel, options, account);
    }
    if ([self isKindOfClass:[UIView class]] && !objc_getAssociatedObject(self, kXTMediaPressKey)) {
        UILongPressGestureRecognizer *press = [[UILongPressGestureRecognizer alloc] initWithTarget:[XTMediaPressTarget shared]
                                                                                            action:@selector(handleMediaLongPress:)];
        press.minimumPressDuration = 0.55;
        press.cancelsTouchesInView = NO;
        press.delegate = [XTMediaPressTarget shared];
        [(UIView *)self addGestureRecognizer:press];
        objc_setAssociatedObject(self, kXTMediaPressKey, press, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    }
}

// MARK: - 6. Auto-Translate Visible Posts (T1StatusTableRowAdapter willDisplayCell)

typedef void (*WillDisplayCellIMP)(id, SEL, id, id, id, id, id);
static WillDisplayCellIMP orig_willDisplayCell = NULL;

static void xt_willDisplayCell(id self, SEL _cmd, id dataViewController, id cell, id item, id options, id indexPath) {
    if (orig_willDisplayCell) {
        orig_willDisplayCell(self, _cmd, dataViewController, cell, item, options, indexPath);
    }
    if (!item || xt_isPromotedItem(item)) return;
    xt_captureViewModel(item);
    if (xt_callObject0(item, "translatedStatus") != nil) return;

    int64_t statusID = xt_extractStatusID(item);
    NSString *text = [XTranslateBridge cachedTextForStatusID:statusID];
    NSString *lang = [XTranslateBridge cachedLangForStatusID:statusID];
    if (text.length == 0) return;

    if (![XTranslateBridge shouldAutoTranslateStatusID:statusID text:text sourceLang:lang]) {
        return;
    }

    id account = xt_callObject0(self, "account");
    if (!account || !dataViewController) {
        [XTranslateBridge finishAutoTranslateSlot];
        return;
    }

    __weak id weakItem = item;
    __weak id weakAccount = account;
    __weak id weakController = dataViewController;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.12 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        id strongItem = weakItem;
        id strongAccount = weakAccount;
        id strongController = weakController;
        if (!strongItem || !strongAccount || !strongController) {
            [XTranslateBridge finishAutoTranslateSlot];
            return;
        }
        Class toggleCls = NSClassFromString(@"T1TranslationToggleEventHandler");
        SEL fetchSel = sel_registerName("_t1_fetchTranslatedStatusFromGraphQL:account:controller:translationSource:");
        if (toggleCls && [toggleCls instancesRespondToSelector:fetchSel]) {
            id handler = [[toggleCls alloc] init];
            ((void (*)(id, SEL, id, id, id, id))objc_msgSend)(handler, fetchSel, strongItem, strongAccount, strongController, @"Google");
        } else {
            [XTranslateBridge finishAutoTranslateSlot];
        }
    });
}

// MARK: - 7. Three-Finger Tap Gesture for Settings

@interface XTGestureTarget : NSObject <UIGestureRecognizerDelegate>
+ (instancetype)shared;
- (void)handleThreeFingerTap:(UITapGestureRecognizer *)gesture;
@end

@implementation XTGestureTarget
+ (instancetype)shared {
    static XTGestureTarget *instance;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{ instance = [XTGestureTarget new]; });
    return instance;
}

- (void)handleThreeFingerTap:(UITapGestureRecognizer *)gesture {
    if (gesture.state == UIGestureRecognizerStateEnded) {
        [XTranslateBridge presentSettings];
    }
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
    return YES;
}
@end

static void xt_attachGestureToWindow(UIWindow *window) {
    if (![window isKindOfClass:[UIWindow class]]) return;
    if (objc_getAssociatedObject(window, kXTGestureAttachedKey)) return;
    UITapGestureRecognizer *tap = [[UITapGestureRecognizer alloc] initWithTarget:[XTGestureTarget shared]
                                                                          action:@selector(handleThreeFingerTap:)];
    tap.numberOfTouchesRequired = 3;
    tap.numberOfTapsRequired = 1;
    tap.cancelsTouchesInView = NO;
    tap.delegate = [XTGestureTarget shared];
    [window addGestureRecognizer:tap];
    objc_setAssociatedObject(window, kXTGestureAttachedKey, tap, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
}

static void xt_installHooks(void) {
    int count = 0;

    Class toggleCls = NSClassFromString(@"T1TranslationToggleEventHandler");
    if (xt_swizzleInstance(toggleCls, sel_registerName("_t1_fetchTranslations:account:controller:"), (IMP)xt_fetchTranslations, (IMP *)&orig_fetchTranslations)) count++;
    if (xt_swizzleInstance(toggleCls, sel_registerName("_t1_fetchGrokTranslations:account:controller:translationSource:sourceLanguageCode:destinationLanguageCode:"), (IMP)xt_fetchGrokTranslations, (IMP *)&orig_fetchGrokTranslations)) count++;
    if (xt_swizzleInstance(toggleCls, sel_registerName("_t1_fetchTranslatedStatusFromGraphQL:account:controller:translationSource:"), (IMP)xt_fetchGraphQL, (IMP *)&orig_fetchGraphQL)) count++;

    Class grokCls = NSClassFromString(@"T1GrokTranslateEventHandler");
    if (xt_swizzleInstance(grokCls, sel_registerName("handleStatusViewEvent:controller:"), (IMP)xt_grokHandleEvent, (IMP *)&orig_grokHandleEvent)) count++;

    Class adapterCls = NSClassFromString(@"_TtC14TFSTwitterCore21TranslateTweetAdapter");
    if (xt_swizzleInstance(adapterCls, sel_registerName("translateWithActionService:statusID:translationSource:completion:"), (IMP)xt_translateTweet, (IMP *)&orig_translateTweet)) count++;

    Class profileCls = NSClassFromString(@"T1ProfileUserViewModel");
    if (xt_swizzleInstance(profileCls, sel_registerName("fetchTranslatedProfileBioIfNeeded:sourceLanguageCode:callback:"), (IMP)xt_fetchBio, (IMP *)&orig_fetchBio)) count++;

    Class itemsVCCls = NSClassFromString(@"TFNItemsDataViewController");
    if (xt_swizzleInstance(itemsVCCls, sel_registerName("setSections:"), (IMP)xt_setSections, (IMP *)&orig_setSections)) count++;

    Class statusViewCls = NSClassFromString(@"T1StandardStatusView");
    if (xt_swizzleInstance(statusViewCls, sel_registerName("setViewModel:options:account:"), (IMP)xt_setViewModel, (IMP *)&orig_setViewModel)) count++;

    Class rowAdapterCls = NSClassFromString(@"T1StatusTableRowAdapter");
    if (xt_swizzleInstance(rowAdapterCls, sel_registerName("dataViewController:willDisplayCell:forItem:withOptions:atIndexPath:"), (IMP)xt_willDisplayCell, (IMP *)&orig_willDisplayCell)) count++;

    [XTranslateBridge recordLog:[NSString stringWithFormat:@"XTranslateTweak 已加载，成功挂钩 %d 个入口", count]];
}

__attribute__((constructor))
static void xt_tweak_entry(void) {
    @autoreleasepool {
        [[NSNotificationCenter defaultCenter] addObserverForName:UIApplicationDidFinishLaunchingNotification
                                                          object:nil
                                                           queue:[NSOperationQueue mainQueue]
                                                      usingBlock:^(NSNotification * _Nonnull note) {
            xt_installHooks();
            for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
                if ([scene isKindOfClass:[UIWindowScene class]]) {
                    for (UIWindow *win in ((UIWindowScene *)scene).windows) {
                        xt_attachGestureToWindow(win);
                    }
                }
            }
        }];
        [[NSNotificationCenter defaultCenter] addObserverForName:UIWindowDidBecomeKeyNotification
                                                          object:nil
                                                           queue:[NSOperationQueue mainQueue]
                                                      usingBlock:^(NSNotification * _Nonnull note) {
            if ([note.object isKindOfClass:[UIWindow class]]) {
                xt_attachGestureToWindow((UIWindow *)note.object);
            }
        }];
    }
}
