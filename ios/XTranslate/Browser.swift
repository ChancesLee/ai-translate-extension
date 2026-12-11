import Combine
import UIKit
import WebKit

enum PageTheme: String {
    case light = "#FFFFFF"
    case dim = "#15202B"
    case dark = "#000000"

    var color: UIColor {
        switch self {
        case .light: .white
        case .dim: UIColor(red: 21.0 / 255, green: 32.0 / 255, blue: 43.0 / 255, alpha: 1)
        case .dark: .black
        }
    }

    var statusBarStyle: UIStatusBarStyle { self == .light ? .darkContent : .lightContent }
}

enum PendingMedia {
    case image(URL)
    case video(URL)

    var title: String {
        switch self {
        case .image: "图片操作"
        case .video: "视频 / GIF 操作"
        }
    }
}

enum BrowserSheet: Identifiable {
    case controls
    case external(URL)

    var id: String {
        switch self {
        case .controls: "controls"
        case .external(let url): url.absoluteString
        }
    }
}

@MainActor
final class Browser: NSObject, ObservableObject {
    private static let home = URL(string: "https://x.com")!
    private static let bridge = "xTranslateBridge"
    private static let preferenceKey = "XTranslate.preferences"
    private static let xHosts: Set<String> = ["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]

    @Published var preferences: Preferences {
        didSet {
            guard preferences != oldValue else { return }
            if let data = try? JSONEncoder().encode(preferences) {
                UserDefaults.standard.set(data, forKey: Self.preferenceKey)
            }
            let changedTranslation = preferences.options(for: preferences.provider)
                != oldValue.options(for: oldValue.provider)
            if changedTranslation { invalidateTranslations() }
            if oldValue.autoTranslate && !preferences.autoTranslate { cancelAutomaticTranslations() }
            sendConfiguration()
        }
    }
    @Published var sheet: BrowserSheet?
    @Published var pendingMedia: PendingMedia?
    @Published var shareItems: [Any]?
    @Published var toastMessage: String?
    @Published private(set) var theme: PageTheme?
    @Published private(set) var popup: WKWebView? {
        didSet { statusChanged?() }
    }
    @Published private(set) var canGoBack = false
    @Published private(set) var startupError: String?
    @Published private(set) var savedKeys: Set<Provider> = []

    var statusChanged: (() -> Void)?
    var statusBarStyle: UIStatusBarStyle { popup == nil ? theme?.statusBarStyle ?? .default : .default }

    let translator = TranslationService()
    private(set) var webView: WKWebView!
    private let world = WKContentWorld.world(name: "XTranslate")
    private var historyObservation: NSKeyValueObservation?
    private var document: String?
    private var revision = 0
    private let shortLinks = ShortLinkResolver()
    private var shortLinkTask: Task<Void, Never>?
    private let refreshControl = UIRefreshControl()
    private var refreshTimeoutTask: Task<Void, Never>?
    private var toastTask: Task<Void, Never>?
    private lazy var swipeBackGesture: UIPanGestureRecognizer = {
        let pan = UIPanGestureRecognizer(target: self, action: #selector(handleQuickSwipeBack(_:)))
        pan.delegate = self
        pan.cancelsTouchesInView = false
        return pan
    }()

    private struct Job {
        let document: String
        let id: String
        let text: String
        let automatic: Bool
    }

    private struct RunningJob {
        let job: Job
        let task: Task<Void, Never>
    }

    private var queued: [Job] = []
    private var running: [String: RunningJob] = [:]

    override init() {
        let data = UserDefaults.standard.data(forKey: Self.preferenceKey)
        preferences = data.flatMap { try? JSONDecoder().decode(Preferences.self, from: $0) } ?? Preferences()
        super.init()
        savedKeys = Set(Provider.allCases.filter { (try? Keychain.read($0)) != nil })
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.preferredContentMode = .mobile
        let content = config.userContentController
        content.add(WeakBridge(browser: self), contentWorld: world, name: Self.bridge)
        if let script = Self.injectionSource() {
            content.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: world))
        } else {
            startupError = "找不到 X 网页注入资源。"
        }
        webView = WKWebView(frame: .zero, configuration: config)
        configure(webView, isPrimary: true)
        historyObservation = webView.observe(\.canGoBack, options: [.new]) { [weak self] _, change in
            guard let value = change.newValue else { return }
            Task { @MainActor [weak self] in self?.canGoBack = value }
        }
        webView.load(URLRequest(url: Self.home))
    }

    func reload() {
        startupError = nil
        if webView.url == nil {
            webView.load(URLRequest(url: Self.home))
        } else {
            webView.reload()
        }
    }

    func goBack() {
        if webView.canGoBack { webView.goBack() }
    }

    func scrollToTop() {
        send("scrollToTop", ["document": document ?? ""])
        let scroll = webView.scrollView
        scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: -scroll.adjustedContentInset.top), animated: true)
    }

    func closePopup() {
        popup?.stopLoading()
        popup = nil
    }

    func saveKey(_ rawKey: String, for provider: Provider) throws {
        let key = rawKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty else { throw TranslationError.missingKey(provider) }
        try Keychain.save(key, for: provider)
        savedKeys.insert(provider)
        if preferences.provider == provider {
            invalidateTranslations()
            sendConfiguration()
        }
    }

    func removeKey(for provider: Provider) throws {
        try Keychain.remove(provider)
        savedKeys.remove(provider)
        if preferences.provider == provider {
            invalidateTranslations()
            sendConfiguration()
        }
    }

    func testConnection(for provider: Provider) async throws -> String {
        let key = try Keychain.read(provider) ?? ""
        return try await translator.translate(
            "Connection successful.", options: preferences.options(for: provider), apiKey: key, useCache: false
        )
    }

    private func configure(_ view: WKWebView, isPrimary: Bool = false) {
        view.navigationDelegate = self
        view.uiDelegate = self
        view.customUserAgent = Self.safariUserAgent
        view.allowsBackForwardNavigationGestures = true
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.decelerationRate = .normal
        view.scrollView.scrollsToTop = true
        view.scrollView.showsVerticalScrollIndicator = false
        view.scrollView.showsHorizontalScrollIndicator = false
        view.scrollView.pinchGestureRecognizer?.isEnabled = false
        view.isOpaque = false
        view.backgroundColor = .systemBackground
        view.underPageBackgroundColor = .systemBackground
        if isPrimary {
            refreshControl.addTarget(self, action: #selector(handlePullToRefresh), for: .valueChanged)
            view.scrollView.refreshControl = refreshControl
            view.addGestureRecognizer(swipeBackGesture)
        }
    }

    @objc private func handleQuickSwipeBack(_ gesture: UIPanGestureRecognizer) {
        guard gesture.state == .ended, webView.canGoBack else { return }
        let translation = gesture.translation(in: webView)
        let velocity = gesture.velocity(in: webView)
        let isFastRightSwipe = velocity.x > 550 && translation.x > 48 && abs(translation.x) > abs(translation.y) * 2.0
        let isLongRightSwipe = translation.x > 110 && velocity.x > 120 && abs(translation.x) > abs(translation.y) * 2.2
        if isFastRightSwipe || isLongRightSwipe {
            Haptics.light()
            webView.goBack()
        }
    }

    @objc private func handlePullToRefresh() {
        Haptics.light()
        reload()
        refreshTimeoutTask?.cancel()
        refreshTimeoutTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 6_000_000_000)
            self?.endRefreshing()
        }
    }

    private func endRefreshing() {
        refreshTimeoutTask?.cancel()
        refreshTimeoutTask = nil
        if refreshControl.isRefreshing {
            refreshControl.endRefreshing()
        }
    }

    func showToast(_ message: String) {
        toastTask?.cancel()
        toastMessage = message
        toastTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 2_200_000_000)
            if !Task.isCancelled {
                self?.toastMessage = nil
            }
        }
    }

    func savePendingMedia() {
        guard let media = pendingMedia else { return }
        pendingMedia = nil
        Task { @MainActor in
            do {
                switch media {
                case .image(let url):
                    showToast("正在保存图片…")
                    let image = try await ImageActionHelper.downloadImage(from: url)
                    try await ImageActionHelper.saveToPhotos(image)
                case .video(let url):
                    showToast("正在下载视频…")
                    let fileURL = try await ImageActionHelper.downloadVideoFile(from: url)
                    defer { try? FileManager.default.removeItem(at: fileURL) }
                    try await ImageActionHelper.saveVideoToPhotos(fileURL)
                }
                Haptics.success()
                showToast("已保存到相册")
            } catch {
                Haptics.error()
                showToast(error.localizedDescription)
            }
        }
    }

    func sharePendingMedia() {
        guard let media = pendingMedia else { return }
        pendingMedia = nil
        Task { @MainActor in
            do {
                switch media {
                case .image(let url):
                    let image = try await ImageActionHelper.downloadImage(from: url)
                    shareItems = [image]
                case .video(let url):
                    showToast("正在准备视频…")
                    let fileURL = try await ImageActionHelper.downloadVideoFile(from: url)
                    toastMessage = nil
                    shareItems = [fileURL]
                }
            } catch {
                Haptics.error()
                showToast(error.localizedDescription)
            }
        }
    }

    private func setTheme(_ newTheme: PageTheme?) {
        guard newTheme != theme else { return }
        theme = newTheme
        let color = newTheme?.color ?? .systemBackground
        webView.backgroundColor = color
        webView.underPageBackgroundColor = color
        webView.scrollView.backgroundColor = color
        statusChanged?()
    }

    private static var safariUserAgent: String {
        let os = ProcessInfo.processInfo.operatingSystemVersion
        let legacyOS = [os.majorVersion, os.minorVersion, os.patchVersion]
            .prefix(os.patchVersion == 0 ? 2 : 3).map(String.init).joined(separator: "_")
        let osToken = os.majorVersion >= 26 ? "18_7" : legacyOS
        return "Mozilla/5.0 (iPhone; CPU iPhone OS \(osToken) like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/\(os.majorVersion).\(os.minorVersion) Mobile/15E148 Safari/604.1"
    }

    private static func injectionSource() -> String? {
        guard let script = Bundle.main.url(forResource: "xtranslate", withExtension: "js"),
              let stylesheet = Bundle.main.url(forResource: "xtranslate", withExtension: "css"),
              let source = try? String(contentsOf: script, encoding: .utf8),
              let css = try? String(contentsOf: stylesheet, encoding: .utf8),
              let literal = json(css) else { return nil }
        return "globalThis.xTranslateCSS = \(literal);\n" + source
    }

    private static func json(_ value: Any) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]) else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    private func send(_ method: String, _ payload: [String: Any]) {
        guard let json = Self.json(payload) else { return }
        webView.evaluateJavaScript("globalThis.xTranslate?.\(method)(\(json))", in: nil, in: world, completionHandler: nil)
    }

    private func sendConfiguration() {
        guard let document else { return }
        let options = preferences.options(for: preferences.provider)
        send("configure", [
            "document": document,
            "revision": revision,
            "auto": preferences.autoTranslate,
            "configured": savedKeys.contains(preferences.provider) && !options.model.isEmpty && !options.endpoint.isEmpty,
            "display": preferences.displayMode.rawValue,
            "targetLanguage": preferences.targetLanguage,
            "hideAppPrompts": preferences.hideAppPrompts,
            "hidePromoted": preferences.hidePromoted,
            "hideForYou": preferences.hideForYou
        ])
    }

    fileprivate func receive(_ message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.webView === webView, message.frameInfo.isMainFrame, origin.protocol == "https",
              Self.xHosts.contains(origin.host.lowercased()), let payload = message.body as? [String: Any],
              let event = payload["type"] as? String, let token = payload["document"] as? String,
              UUID(uuidString: token) != nil else { return }

        if event == "ready" {
            if document != token {
                cancelAllTranslations()
                document = token
            }
            sendConfiguration()
            return
        }
        guard token == document else { return }
        switch event {
        case "theme":
            if let hex = payload["color"] as? String, let newTheme = PageTheme(rawValue: hex) { setTheme(newTheme) }
        case "translate":
            guard payload["revision"] as? Int == revision, let id = payload["id"] as? String,
                  id.hasPrefix(token + ":"), id.count < 64,
                  let text = payload["text"] as? String, !text.isEmpty, text.utf8.count <= 128_000 else { return }
            let automatic = payload["automatic"] as? Bool == true
            if automatic && !preferences.autoTranslate { return }
            enqueue(Job(document: token, id: id, text: text, automatic: automatic))
        case "cancel":
            if let id = payload["id"] as? String, id.hasPrefix(token + ":") {
                queued.removeAll { $0.id == id }
                running[id]?.task.cancel()
            }
        case "controls":
            Haptics.light()
            if sheet == nil { sheet = .controls }
        case "haptic":
            Haptics.light()
        case "imageMenu":
            if let raw = payload["url"] as? String, let url = URL(string: raw), Self.isWebURL(url) {
                Haptics.soft()
                pendingMedia = .image(url)
            }
        case "mediaMenu":
            if let kind = payload["kind"] as? String,
               let raw = payload["url"] as? String, let url = URL(string: raw), Self.isWebURL(url) {
                Haptics.soft()
                pendingMedia = kind == "video" ? .video(url) : .image(url)
            }
        case "toast":
            if let msg = payload["message"] as? String, !msg.isEmpty {
                showToast(msg)
            }
        case "link":
            if let raw = payload["url"] as? String, let url = URL(string: raw), Self.isWebURL(url) {
                if Self.isInternal(url) { webView.load(URLRequest(url: url)) }
                else { openLink(url, from: webView) }
            }
        default:
            break
        }
    }

    private func enqueue(_ job: Job) {
        guard running[job.id] == nil, !queued.contains(where: { $0.id == job.id }) else { return }
        guard queued.count < 48 else {
            reply(to: job, error: TranslationError.busy.localizedDescription)
            return
        }
        if job.automatic {
            queued.append(job)
        } else {
            let index = queued.firstIndex(where: \.automatic) ?? queued.endIndex
            queued.insert(job, at: index)
        }
        runNext()
    }

    private func runNext() {
        while running.count < 3, !queued.isEmpty {
            let job = queued.removeFirst()
            let options = preferences.options(for: preferences.provider)
            let task = Task { [weak self, translator] in
                defer {
                    self?.running.removeValue(forKey: job.id)
                    self?.runNext()
                }
                do {
                    try Task.checkCancellation()
                    let key = try Keychain.read(options.provider) ?? ""
                    let translation = try await translator.translate(
                        job.text,
                        options: options,
                        apiKey: key,
                        onPartial: { [weak self] partial in
                            Task { @MainActor [weak self] in
                                self?.replyProgress(to: job, text: partial)
                            }
                        }
                    )
                    try Task.checkCancellation()
                    self?.reply(to: job, text: translation)
                } catch {
                    if !Task.isCancelled { self?.reply(to: job, error: error.localizedDescription) }
                }
            }
            running[job.id] = RunningJob(job: job, task: task)
        }
    }

    private func replyProgress(to job: Job, text: String) {
        guard job.document == document, running[job.id] != nil else { return }
        send("progress", ["document": job.document, "id": job.id, "text": text])
    }

    private func reply(to job: Job, text: String? = nil, error: String? = nil) {
        guard job.document == document else { return }
        var payload: [String: Any] = ["document": job.document, "id": job.id]
        if let text { payload["text"] = text }
        if let error { payload["error"] = error }
        send("resolve", payload)
    }

    private func invalidateTranslations() {
        revision += 1
        cancelAllTranslations()
    }

    private func cancelAllTranslations() {
        queued.removeAll()
        running.values.forEach { $0.task.cancel() }
    }

    private func cancelAutomaticTranslations() {
        queued.removeAll(where: \.automatic)
        running.values.filter(\.job.automatic).forEach { $0.task.cancel() }
    }
}

extension Browser: UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard gestureRecognizer === swipeBackGesture,
              let pan = gestureRecognizer as? UIPanGestureRecognizer else { return true }
        guard webView.canGoBack else { return false }
        // 左边缘 28pt 以内留给系统自带的跟手边缘返回手势
        let startX = pan.location(in: webView).x
        guard startX > 28 else { return false }
        // 在首页根路径时不抢占左右切换 Tab 手势
        if let path = webView.url?.path, path == "/" || path == "/home" {
            return false
        }
        let velocity = pan.velocity(in: webView)
        return velocity.x > 220 && abs(velocity.x) > abs(velocity.y) * 1.8
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        gestureRecognizer === swipeBackGesture
    }
}

extension Browser: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == false || url.absoluteString == "about:blank" || Self.isInternal(url) {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if Self.isWebURL(url) {
            openLink(url, from: webView)
        } else if action.navigationType == .linkActivated, let scheme = url.scheme, ["tel", "mailto", "sms"].contains(scheme) {
            UIApplication.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let url = response.response.url, Self.isWebURL(url), !Self.isInternal(url) {
            decisionHandler(.cancel)
            openLink(url, from: webView)
        } else {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if action.navigationType == .linkActivated, Self.isXPage(url) {
            webView.load(action.request)
            return nil
        }
        guard url.absoluteString == "about:blank" || Self.isInternal(url) else {
            if Self.isWebURL(url) { openLink(url, from: webView) }
            return nil
        }
        guard popup == nil else {
            webView.load(action.request)
            return nil
        }
        let secondary = WKWebView(frame: .zero, configuration: configuration)
        configure(secondary)
        popup = secondary
        return secondary
    }

    func webViewDidClose(_ webView: WKWebView) {
        if webView === popup { closePopup() }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard webView === self.webView else { return }
        startupError = nil
        document = nil
        cancelAllTranslations()
        if webView.url.map(Self.isXPage) != true { setTheme(nil) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === self.webView {
            endRefreshing()
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        if webView === self.webView { endRefreshing() }
        report(error, on: webView)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        if webView === self.webView { endRefreshing() }
        report(error, on: webView)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === self.webView {
            document = nil
            cancelAllTranslations()
            startupError = "X 页面已停止响应。"
        } else if webView === popup {
            closePopup()
        }
    }

    private func report(_ error: any Error, on webView: WKWebView) {
        let error = error as NSError
        guard webView === self.webView,
              !(error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled),
              !(error.domain == "WebKitErrorDomain" && error.code == 102) else { return }
        if document == nil { startupError = error.localizedDescription }
    }

    private func openLink(_ url: URL, from webView: WKWebView) {
        shortLinkTask?.cancel()
        if url.host?.lowercased() == "t.co" {
            shortLinkTask = Task { [weak self, weak webView, shortLinks] in
                let target = await shortLinks.resolve(url)
                guard !Task.isCancelled, let self, let webView else { return }
                if Self.isInternal(target) {
                    webView.load(URLRequest(url: target))
                } else {
                    sheet = .external(target)
                }
            }
        } else {
            sheet = .external(url)
        }
    }

    private static func isXPage(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && xHosts.contains(url.host?.lowercased() ?? "")
    }

    private static func isWebURL(_ url: URL) -> Bool {
        ["https", "http"].contains(url.scheme?.lowercased() ?? "") && url.host != nil
    }

    private static func isInternal(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host?.lowercased() else { return false }
        let oauth: Set<String> = [
            "accounts.google.com", "appleid.apple.com", "account.apple.com", "idmsa.apple.com", "gsi.google.com"
        ]
        return host == "x.com" || host.hasSuffix(".x.com") || host == "twitter.com"
            || host.hasSuffix(".twitter.com") || oauth.contains(host)
    }
}

@MainActor
private final class WeakBridge: NSObject, WKScriptMessageHandler {
    weak var browser: Browser?

    init(browser: Browser) { self.browser = browser }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        browser?.receive(message)
    }
}

private final class ShortLinkResolver: NSObject, URLSessionTaskDelegate, Sendable {
    func resolve(_ url: URL) async -> URL {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 5
        config.timeoutIntervalForResource = 8
        let session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        var current = url
        for _ in 0..<4 {
            var request = URLRequest(url: current)
            request.httpMethod = "GET"
            guard let (_, answer) = try? await session.data(for: request),
                  let response = answer as? HTTPURLResponse, (300..<400).contains(response.statusCode),
                  let location = response.value(forHTTPHeaderField: "Location"),
                  let target = URL(string: location, relativeTo: current)?.absoluteURL,
                  let scheme = target.scheme?.lowercased(), ["https", "http"].contains(scheme), target.host != nil else { return url }
            if target.host?.lowercased() != "t.co" { return target }
            current = target
        }
        return url
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}
