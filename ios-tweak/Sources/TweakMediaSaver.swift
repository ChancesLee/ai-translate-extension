import AVFoundation
import Foundation
import Photos
import UIKit

@objc(XTMediaItem)
public final class XTMediaItem: NSObject {
    @objc public let urlString: String
    @objc public let isVideo: Bool

    @objc public init(urlString: String, isVideo: Bool) {
        self.urlString = urlString
        self.isVideo = isVideo
    }
}

enum TweakMediaError: LocalizedError {
    case invalidURL
    case invalidImage
    case downloadFailed
    case permissionDenied
    case saveFailed(String)

    var errorDescription: String? {
        switch self {
        case .invalidURL: "无效的媒体地址"
        case .invalidImage: "无法解析图片数据"
        case .downloadFailed: "下载媒体失败，请检查网络"
        case .permissionDenied: "缺少相册写入权限，请在系统设置中允许访问照片"
        case .saveFailed(let msg): msg
        }
    }
}

@MainActor
enum TweakToast {
    private static weak var currentBanner: UIView?
    private static var dismissWork: DispatchWorkItem?

    static func show(_ message: String) {
        guard let window = keyWindow() else { return }
        dismissWork?.cancel()
        currentBanner?.removeFromSuperview()

        let blur = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
        blur.layer.cornerRadius = 18
        blur.clipsToBounds = true
        blur.translatesAutoresizingMaskIntoConstraints = false
        blur.isUserInteractionEnabled = false

        let label = UILabel()
        label.text = message
        label.font = .systemFont(ofSize: 14, weight: .medium)
        label.textColor = .label
        label.textAlignment = .center
        label.numberOfLines = 2
        label.translatesAutoresizingMaskIntoConstraints = false
        blur.contentView.addSubview(label)

        NSLayoutConstraint.activate([
            label.topAnchor.constraint(equalTo: blur.contentView.topAnchor, constant: 9),
            label.bottomAnchor.constraint(equalTo: blur.contentView.bottomAnchor, constant: -9),
            label.leadingAnchor.constraint(equalTo: blur.contentView.leadingAnchor, constant: 16),
            label.trailingAnchor.constraint(equalTo: blur.contentView.trailingAnchor, constant: -16)
        ])

        window.addSubview(blur)
        NSLayoutConstraint.activate([
            blur.centerXAnchor.constraint(equalTo: window.centerXAnchor),
            blur.topAnchor.constraint(equalTo: window.safeAreaLayoutGuide.topAnchor, constant: 10),
            blur.widthAnchor.constraint(lessThanOrEqualTo: window.widthAnchor, constant: -48)
        ])

        blur.alpha = 0
        blur.transform = CGAffineTransform(translationX: 0, y: -12)
        UIView.animate(withDuration: 0.2) {
            blur.alpha = 1
            blur.transform = .identity
        }
        currentBanner = blur

        let work = DispatchWorkItem { [weak blur] in
            guard let blur else { return }
            UIView.animate(withDuration: 0.22, animations: {
                blur.alpha = 0
                blur.transform = CGAffineTransform(translationX: 0, y: -10)
            }) { _ in
                blur.removeFromSuperview()
            }
        }
        dismissWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.2, execute: work)
    }

    static func keyWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.flatMap(\.windows).first
    }
}

enum TweakMediaSaver {
    static func highResImageURL(from raw: String) -> URL? {
        guard var comps = URLComponents(string: raw) else { return URL(string: raw) }
        if comps.host?.contains("pbs.twimg.com") == true, comps.path.contains("/media/") {
            var items = (comps.queryItems ?? []).filter { $0.name != "name" }
            items.append(URLQueryItem(name: "name", value: "orig"))
            comps.queryItems = items
        }
        return comps.url ?? URL(string: raw)
    }

    static func downloadImage(from raw: String) async throws -> UIImage {
        guard let url = highResImageURL(from: raw) else { throw TweakMediaError.invalidURL }
        var request = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 25)
        request.setValue("https://x.com/", forHTTPHeaderField: "Referer")
        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw TweakMediaError.downloadFailed
        }
        guard let image = UIImage(data: data) else { throw TweakMediaError.invalidImage }
        return image
    }

    static func downloadVideoFile(from raw: String) async throws -> URL {
        guard let url = URL(string: raw) else { throw TweakMediaError.invalidURL }
        let tempURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("xtranslate-\(UUID().uuidString).mp4")

        if raw.lowercased().contains(".m3u8") {
            let asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": ["Referer": "https://x.com/"]])
            guard let exporter = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetPassthrough)
                    ?? AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality) else {
                throw TweakMediaError.downloadFailed
            }
            exporter.outputURL = tempURL
            exporter.outputFileType = .mp4
            await exporter.export()
            guard exporter.status == .completed else {
                try? FileManager.default.removeItem(at: tempURL)
                throw TweakMediaError.downloadFailed
            }
            return tempURL
        }

        var request = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 45)
        request.setValue("https://x.com/", forHTTPHeaderField: "Referer")
        let (downloaded, response) = try await URLSession.shared.download(for: request)
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw TweakMediaError.downloadFailed
        }
        try? FileManager.default.removeItem(at: tempURL)
        try FileManager.default.moveItem(at: downloaded, to: tempURL)
        return tempURL
    }

    static func saveImage(_ image: UIImage) async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { throw TweakMediaError.permissionDenied }
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAsset(from: image)
            }) { ok, err in
                if let err { cont.resume(throwing: TweakMediaError.saveFailed(err.localizedDescription)) }
                else if ok { cont.resume() }
                else { cont.resume(throwing: TweakMediaError.saveFailed("保存图片失败")) }
            }
        }
    }

    static func saveVideo(_ fileURL: URL) async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { throw TweakMediaError.permissionDenied }
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: fileURL)
            }) { ok, err in
                if let err { cont.resume(throwing: TweakMediaError.saveFailed(err.localizedDescription)) }
                else if ok { cont.resume() }
                else { cont.resume(throwing: TweakMediaError.saveFailed("保存视频失败")) }
            }
        }
    }
}
