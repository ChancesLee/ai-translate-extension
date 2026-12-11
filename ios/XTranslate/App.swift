import SwiftUI
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

@MainActor
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var browser: Browser?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let browser = Browser()
        let controller = StatusHostingController(browser: browser)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = controller
        self.browser = browser
        self.window = window
        window.makeKeyAndVisible()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        guard let cache = browser?.translator.cache else { return }
        Task { await cache.flush() }
    }
}

@MainActor
private final class StatusHostingController: UIHostingController<BrowserScreen>, UIGestureRecognizerDelegate {
    private let browser: Browser

    init(browser: Browser) {
        self.browser = browser
        super.init(rootView: BrowserScreen(browser: browser))
        browser.statusChanged = { [weak self] in self?.setNeedsStatusBarAppearanceUpdate() }
    }

    required dynamic init?(coder: NSCoder) { fatalError("Use init(browser:)") }

    override var preferredStatusBarStyle: UIStatusBarStyle { browser.statusBarStyle }

    override func viewDidLoad() {
        super.viewDidLoad()
        let tap = UITapGestureRecognizer(target: self, action: #selector(openControls))
        tap.numberOfTouchesRequired = 2
        tap.cancelsTouchesInView = false
        tap.delaysTouchesBegan = false
        tap.delaysTouchesEnded = false
        tap.delegate = self
        view.addGestureRecognizer(tap)
    }

    @objc private func openControls() {
        if browser.sheet == nil { browser.sheet = .controls }
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        true
    }
}
