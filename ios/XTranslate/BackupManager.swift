import AVFoundation
import Foundation
import Photos
import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WebKit

@MainActor
enum Haptics {
    private static let lightGenerator = UIImpactFeedbackGenerator(style: .light)
    private static let softGenerator = UIImpactFeedbackGenerator(style: .soft)
    private static let notifyGenerator = UINotificationFeedbackGenerator()

    static func light() {
        lightGenerator.impactOccurred()
    }

    static func soft() {
        softGenerator.impactOccurred()
    }

    static func success() {
        notifyGenerator.notificationOccurred(.success)
    }

    static func error() {
        notifyGenerator.notificationOccurred(.error)
    }
}

enum ImageSaveError: LocalizedError {
    case invalidImage
    case invalidVideo
    case permissionDenied
    case failed(String)

    var errorDescription: String? {
        switch self {
        case .invalidImage:
            return "无法下载或解析这张图片。"
        case .invalidVideo:
            return "无法下载或导出这个视频（可能是受保护流）。"
        case .permissionDenied:
            return "没有相册写入权限，请在系统设置中允许 XTranslate 添加照片。"
        case .failed(let message):
            return message
        }
    }
}

enum ImageActionHelper {
    static func downloadImage(from url: URL) async throws -> UIImage {
        var request = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 20)
        request.setValue("https://x.com/", forHTTPHeaderField: "Referer")
        let (data, _) = try await URLSession.shared.data(for: request)
        guard let image = UIImage(data: data) else { throw ImageSaveError.invalidImage }
        return image
    }

    static func downloadVideoFile(from url: URL) async throws -> URL {
        let lowerPath = url.path.lowercased()
        let tempURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("xtranslate-\(UUID().uuidString).mp4")

        if lowerPath.hasSuffix(".m3u8") || url.absoluteString.lowercased().contains(".m3u8") {
            let asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": ["Referer": "https://x.com/"]])
            guard let exporter = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetPassthrough)
                    ?? AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality) else {
                throw ImageSaveError.invalidVideo
            }
            exporter.outputURL = tempURL
            exporter.outputFileType = .mp4
            await exporter.export()
            guard exporter.status == .completed else {
                try? FileManager.default.removeItem(at: tempURL)
                throw ImageSaveError.invalidVideo
            }
            return tempURL
        }

        var request = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 45)
        request.setValue("https://x.com/", forHTTPHeaderField: "Referer")
        let (downloadedURL, response) = try await URLSession.shared.download(for: request)
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw ImageSaveError.invalidVideo
        }
        try? FileManager.default.removeItem(at: tempURL)
        try FileManager.default.moveItem(at: downloadedURL, to: tempURL)
        return tempURL
    }

    static func saveToPhotos(_ image: UIImage) async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else {
            throw ImageSaveError.permissionDenied
        }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAsset(from: image)
            }) { success, error in
                if let error {
                    continuation.resume(throwing: ImageSaveError.failed(error.localizedDescription))
                } else if success {
                    continuation.resume()
                } else {
                    continuation.resume(throwing: ImageSaveError.failed("保存图片失败。"))
                }
            }
        }
    }

    static func saveVideoToPhotos(_ fileURL: URL) async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else {
            throw ImageSaveError.permissionDenied
        }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: fileURL)
            }) { success, error in
                if let error {
                    continuation.resume(throwing: ImageSaveError.failed(error.localizedDescription))
                } else if success {
                    continuation.resume()
                } else {
                    continuation.resume(throwing: ImageSaveError.failed("保存视频失败。"))
                }
            }
        }
    }
}

struct BackupPayload: Codable {
    struct StoredCookie: Codable {
        let name: String
        let value: String
        let domain: String
        let path: String
        let expiresDate: Date?
        let isSecure: Bool
        let isHTTPOnly: Bool
        let version: Int

        init(cookie: HTTPCookie) {
            name = cookie.name
            value = cookie.value
            domain = cookie.domain
            path = cookie.path
            expiresDate = cookie.expiresDate
            isSecure = cookie.isSecure
            isHTTPOnly = cookie.isHTTPOnly
            version = cookie.version
        }

        func toHTTPCookie() -> HTTPCookie? {
            var properties: [HTTPCookiePropertyKey: Any] = [
                .name: name,
                .value: value,
                .domain: domain,
                .path: path,
                .version: version
            ]
            if let expiresDate {
                properties[.expires] = expiresDate
            }
            if isSecure {
                properties[.secure] = "TRUE"
            }
            if isHTTPOnly {
                properties[HTTPCookiePropertyKey("HttpOnly")] = "TRUE"
            }
            return HTTPCookie(properties: properties)
        }
    }

    let schemaVersion: Int
    let exportedAt: Date
    let preferences: Preferences
    let apiKeys: [String: String]
    let cookies: [StoredCookie]
}

struct BackupDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }

    var data: Data

    init(data: Data = Data()) {
        self.data = data
    }

    init(configuration: ReadConfiguration) throws {
        data = configuration.file.regularFileContents ?? Data()
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

enum BackupError: LocalizedError {
    case invalidFormat

    var errorDescription: String? {
        switch self {
        case .invalidFormat:
            return "备份文件格式无效或已损坏。"
        }
    }
}

@MainActor
enum BackupManager {
    private static let cookieDomains = ["x.com", "twitter.com"]

    static func exportData(from browser: Browser) async throws -> (data: Data, cookieCount: Int, keyCount: Int) {
        var apiKeys: [String: String] = [:]
        for provider in Provider.allCases {
            if let key = try Keychain.read(provider), !key.isEmpty {
                apiKeys[provider.rawValue] = key
            }
        }

        let store = browser.webView.configuration.websiteDataStore.httpCookieStore
        let allCookies = await store.allCookies()
        let xCookies = allCookies.filter { cookie in
            let domain = cookie.domain.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
            return cookieDomains.contains { domain == $0 || domain.hasSuffix("." + $0) }
        }

        let payload = BackupPayload(
            schemaVersion: 1,
            exportedAt: Date(),
            preferences: browser.preferences,
            apiKeys: apiKeys,
            cookies: xCookies.map(BackupPayload.StoredCookie.init)
        )

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        encoder.dateEncodingStrategy = .iso8601
        let data = try encoder.encode(payload)
        return (data, xCookies.count, apiKeys.count)
    }

    static func importData(_ data: Data, into browser: Browser) async throws -> (cookieCount: Int, keyCount: Int) {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let payload: BackupPayload
        do {
            payload = try decoder.decode(BackupPayload.self, from: data)
        } catch {
            throw BackupError.invalidFormat
        }

        browser.preferences = payload.preferences

        var importedKeys = 0
        for (rawProvider, key) in payload.apiKeys {
            guard let provider = Provider(rawValue: rawProvider), !key.isEmpty else { continue }
            try browser.saveKey(key, for: provider)
            importedKeys += 1
        }

        let store = browser.webView.configuration.websiteDataStore.httpCookieStore
        var importedCookies = 0
        for stored in payload.cookies {
            if let cookie = stored.toHTTPCookie() {
                await store.setCookie(cookie)
                importedCookies += 1
            }
        }

        browser.reload()
        return (importedCookies, importedKeys)
    }
}
