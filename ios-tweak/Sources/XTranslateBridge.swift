import Foundation
import SwiftUI
import UIKit

@MainActor
final class TweakStore: ObservableObject {
    static let shared = TweakStore()

    private static let preferenceKey = "XTranslateTweak.preferences"

    @Published var preferences: Preferences {
        didSet {
            guard preferences != oldValue else { return }
            if let data = try? JSONEncoder().encode(preferences) {
                UserDefaults.standard.set(data, forKey: Self.preferenceKey)
            }
        }
    }
    @Published private(set) var savedKeys: Set<Provider> = []
    @Published private(set) var logs: [String] = []

    let translator = TranslationService()

    private init() {
        let data = UserDefaults.standard.data(forKey: Self.preferenceKey)
        preferences = data.flatMap { try? JSONDecoder().decode(Preferences.self, from: $0) } ?? Preferences()
        savedKeys = Set(Provider.allCases.filter { (try? Keychain.read($0)) != nil })
    }

    var isReadyToIntercept: Bool {
        guard preferences.enabled else { return false }
        let options = preferences.options(for: preferences.provider)
        return savedKeys.contains(preferences.provider)
            && !options.model.isEmpty
            && !options.endpoint.isEmpty
    }

    func saveKey(_ rawKey: String, for provider: Provider) throws {
        let key = rawKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty else { throw TranslationError.missingKey(provider) }
        try Keychain.save(key, for: provider)
        savedKeys.insert(provider)
    }

    func removeKey(for provider: Provider) throws {
        try Keychain.remove(provider)
        savedKeys.remove(provider)
    }

    func testConnection(for provider: Provider) async throws -> String {
        let key = try Keychain.read(provider) ?? ""
        return try await translator.translate(
            "Connection successful.",
            options: preferences.options(for: provider),
            apiKey: key,
            useCache: false
        )
    }

    func log(_ message: String) {
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm:ss"
        let line = "[\(formatter.string(from: Date()))] \(message)"
        logs.insert(line, at: 0)
        if logs.count > 40 { logs.removeLast(logs.count - 40) }
    }
}

@objc(XTranslateBridge)
public final class XTranslateBridge: NSObject {
    private static let lock = NSLock()
    private static var statusTexts: [Int64: (text: String, lang: String)] = [:]
    private static var statusOrder: [Int64] = []
    private static var autoTranslatedIDs: Set<Int64> = []
    private static var activeAutoCount = 0
    private static weak var presentedSettings: UIViewController?

    @objc public static func recordLog(_ message: String) {
        Task { @MainActor in
            TweakStore.shared.log(message)
        }
    }

    @objc public static func cacheStatusID(_ statusID: Int64, text: String, sourceLang: String?) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard statusID > 0, !trimmed.isEmpty else { return }
        lock.lock()
        statusTexts[statusID] = (trimmed, sourceLang ?? "")
        if let idx = statusOrder.firstIndex(of: statusID) {
            statusOrder.remove(at: idx)
        }
        statusOrder.append(statusID)
        if statusOrder.count > 200 {
            let oldest = statusOrder.removeFirst()
            statusTexts.removeValue(forKey: oldest)
        }
        lock.unlock()
    }

    @objc public static func cachedTextForStatusID(_ statusID: Int64) -> String? {
        lock.lock()
        defer { lock.unlock() }
        return statusTexts[statusID]?.text
    }

    @objc public static func cachedLangForStatusID(_ statusID: Int64) -> String? {
        lock.lock()
        defer { lock.unlock() }
        return statusTexts[statusID]?.lang
    }

    @objc public static func shouldIntercept() -> Bool {
        if Thread.isMainThread {
            return MainActor.assumeIsolated { TweakStore.shared.isReadyToIntercept }
        }
        var result = false
        let sema = DispatchSemaphore(value: 0)
        DispatchQueue.main.async {
            result = TweakStore.shared.isReadyToIntercept
            sema.signal()
        }
        sema.wait()
        return result
    }

    @objc public static func shouldBlockAds() -> Bool {
        if Thread.isMainThread {
            return MainActor.assumeIsolated { TweakStore.shared.preferences.blockAds }
        }
        return true
    }

    @objc public static func shouldEnableMediaDownload() -> Bool {
        if Thread.isMainThread {
            return MainActor.assumeIsolated { TweakStore.shared.preferences.enableMediaDownload }
        }
        return true
    }

    @objc public static func shouldAutoTranslateStatusID(_ statusID: Int64, text: String, sourceLang: String?) -> Bool {
        guard statusID > 0 else { return false }
        let enabled: Bool
        let target: String
        if Thread.isMainThread {
            (enabled, target) = MainActor.assumeIsolated {
                (TweakStore.shared.isReadyToIntercept && TweakStore.shared.preferences.autoTranslate,
                 TweakStore.shared.preferences.targetLanguage)
            }
        } else {
            return false
        }
        guard enabled else { return false }
        guard !isNoiseOrTargetLanguage(text: text, sourceLang: sourceLang, targetLanguage: target) else { return false }

        lock.lock()
        defer { lock.unlock() }
        if autoTranslatedIDs.contains(statusID) || activeAutoCount >= 3 {
            return false
        }
        autoTranslatedIDs.insert(statusID)
        if autoTranslatedIDs.count > 400 {
            autoTranslatedIDs.removeFirst()
        }
        activeAutoCount += 1
        return true
    }

    @objc public static func finishAutoTranslateSlot() {
        lock.lock()
        if activeAutoCount > 0 { activeAutoCount -= 1 }
        lock.unlock()
    }

    private static func isNoiseOrTargetLanguage(text: String, sourceLang: String?, targetLanguage: String) -> Bool {
        let stripped = text
            .replacingOccurrences(of: #"https?://\S+"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"(?:^|\s)[@#$][\p{L}\p{N}_.-]+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let lettersAndHan = stripped.unicodeScalars.filter { CharacterSet.letters.contains($0) }
        if lettersAndHan.count < 2 { return true }

        let targetPrimary = targetLanguage.lowercased().split(separator: "-").first.map(String.init) ?? "zh"
        let src = (sourceLang ?? "").lowercased()
        let srcPrimary = src.split(separator: "-").first.map(String.init) ?? ""
        if !srcPrimary.isEmpty {
            if targetPrimary == "zh" && srcPrimary == "zh" { return true }
            if targetPrimary != "zh" && srcPrimary == targetPrimary { return true }
        }

        if targetPrimary == "zh" {
            var hanCount = 0
            var latinCount = 0
            for scalar in stripped.unicodeScalars {
                let v = scalar.value
                // 日文假名或韩文谚文直接判定为非中文
                if (0x3040...0x30FF).contains(v) || (0xAC00...0xD7AF).contains(v) { return false }
                if (0x4E00...0x9FFF).contains(v) { hanCount += 1 }
                else if (0x41...0x5A).contains(v) || (0x61...0x7A).contains(v) { latinCount += 1 }
            }
            if hanCount >= 4 && hanCount >= latinCount { return true }
            if hanCount > 0 && latinCount == 0 { return true }
        }
        return false
    }

    @objc public static func presentMediaMenu(_ items: [XTMediaItem]) {
        guard !items.isEmpty else { return }
        Task { @MainActor in
            guard let top = topViewController() else { return }
            UIImpactFeedbackGenerator(style: .soft).impactOccurred()

            let hasVideo = items.contains(where: \.isVideo)
            let title = hasVideo ? "保存视频 / GIF" : (items.count > 1 ? "保存图片（共 \(items.count) 张）" : "保存高清原图")
            let alert = UIAlertController(title: title, message: nil, preferredStyle: .actionSheet)

            if items.count > 1 && !hasVideo {
                alert.addAction(UIAlertAction(title: "保存全部 \(items.count) 张原图到相册", style: .default) { _ in
                    saveItems(items)
                })
                for (index, item) in items.enumerated() {
                    alert.addAction(UIAlertAction(title: "仅保存第 \(index + 1) 张原图", style: .default) { _ in
                        saveItems([item])
                    })
                }
            } else if let first = items.first {
                alert.addAction(UIAlertAction(title: first.isVideo ? "保存到相册（高清 MP4）" : "保存高清原图到相册", style: .default) { _ in
                    saveItems([first])
                })
                alert.addAction(UIAlertAction(title: "分享", style: .default) { _ in
                    shareItem(first)
                })
            }

            alert.addAction(UIAlertAction(title: "取消", style: .cancel))
            if let popover = alert.popoverPresentationController {
                popover.sourceView = top.view
                popover.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
                popover.permittedArrowDirections = []
            }
            top.present(alert, animated: true)
        }
    }

    @MainActor
    private static func saveItems(_ items: [XTMediaItem]) {
        TweakToast.show(items.count > 1 ? "正在保存 \(items.count) 项媒体…" : "正在下载保存…")
        Task {
            do {
                for item in items {
                    if item.isVideo {
                        let fileURL = try await TweakMediaSaver.downloadVideoFile(from: item.urlString)
                        defer { try? FileManager.default.removeItem(at: fileURL) }
                        try await TweakMediaSaver.saveVideo(fileURL)
                    } else {
                        let image = try await TweakMediaSaver.downloadImage(from: item.urlString)
                        try await TweakMediaSaver.saveImage(image)
                    }
                }
                await MainActor.run {
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    TweakToast.show(items.count > 1 ? "已保存 \(items.count) 张原图到相册" : "已保存到相册")
                }
            } catch {
                await MainActor.run {
                    UINotificationFeedbackGenerator().notificationOccurred(.error)
                    TweakToast.show(error.localizedDescription)
                }
            }
        }
    }

    @MainActor
    private static func shareItem(_ item: XTMediaItem) {
        TweakToast.show("正在准备分享…")
        Task {
            do {
                let shareObj: Any
                if item.isVideo {
                    shareObj = try await TweakMediaSaver.downloadVideoFile(from: item.urlString)
                } else {
                    shareObj = try await TweakMediaSaver.downloadImage(from: item.urlString)
                }
                await MainActor.run {
                    guard let top = topViewController() else { return }
                    let vc = UIActivityViewController(activityItems: [shareObj], applicationActivities: nil)
                    if let popover = vc.popoverPresentationController {
                        popover.sourceView = top.view
                        popover.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
                        popover.permittedArrowDirections = []
                    }
                    top.present(vc, animated: true)
                }
            } catch {
                await MainActor.run {
                    UINotificationFeedbackGenerator().notificationOccurred(.error)
                    TweakToast.show(error.localizedDescription)
                }
            }
        }
    }

    @objc public static func targetLanguage() -> String {
        if Thread.isMainThread {
            return MainActor.assumeIsolated { TweakStore.shared.preferences.targetLanguage }
        }
        var result = "zh-CN"
        let sema = DispatchSemaphore(value: 0)
        DispatchQueue.main.async {
            result = TweakStore.shared.preferences.targetLanguage
            sema.signal()
        }
        sema.wait()
        return result
    }

    @objc public static func providerLabel() -> String {
        if Thread.isMainThread {
            return MainActor.assumeIsolated { "XTranslate · \(TweakStore.shared.preferences.provider.name)" }
        }
        return "XTranslate"
    }

    @objc public static func translateText(
        _ text: String,
        completion: @escaping (String?, NSError?) -> Void
    ) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            DispatchQueue.main.async {
                completion(nil, NSError(domain: "XTranslate", code: -1, userInfo: [NSLocalizedDescriptionKey: "没有可翻译的正文"]))
            }
            return
        }

        Task { @MainActor in
            let store = TweakStore.shared
            let options = store.preferences.options(for: store.preferences.provider)
            do {
                let key = try Keychain.read(options.provider) ?? ""
                store.log("翻译请求 (\(options.provider.name)/\(options.model), \(trimmed.count)字)")
                let result = try await store.translator.translate(trimmed, options: options, apiKey: key)
                store.log("翻译成功 (\(result.count)字)")
                completion(result, nil)
            } catch {
                store.log("翻译失败: \(error.localizedDescription)")
                completion(nil, error as NSError)
            }
        }
    }

    @objc public static func presentSettings() {
        Task { @MainActor in
            if presentedSettings?.presentingViewController != nil { return }
            guard let top = topViewController() else { return }
            let feedback = UIImpactFeedbackGenerator(style: .light)
            feedback.impactOccurred()

            let hosting = UIHostingController(rootView: TweakSettingsView(store: TweakStore.shared))
            hosting.modalPresentationStyle = .pageSheet
            if let sheet = hosting.sheetPresentationController {
                sheet.detents = [.medium(), .large()]
                sheet.prefersGrabberVisible = true
            }
            presentedSettings = hosting
            top.present(hosting, animated: true)
        }
    }

    @MainActor
    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let keyWindow = scenes
            .flatMap(\.windows)
            .first(where: \.isKeyWindow) ?? scenes.flatMap(\.windows).first
        var current = keyWindow?.rootViewController
        while let next = current?.presentedViewController {
            current = next
        }
        return current
    }
}
