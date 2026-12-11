import SafariServices
import SwiftUI
import WebKit

struct BrowserScreen: View {
    @ObservedObject var browser: Browser

    var body: some View {
        ZStack {
            Color(uiColor: browser.popup == nil ? browser.theme?.color ?? .systemBackground : .systemBackground)
                .ignoresSafeArea()
            WebSurface(webView: browser.webView)
                .ignoresSafeArea(.container, edges: .bottom)

            if let error = browser.startupError {
                VStack(spacing: 12) {
                    Image(systemName: "wifi.exclamationmark")
                        .font(.title2)
                        .accessibilityHidden(true)
                    Text(error)
                        .multilineTextAlignment(.center)
                    Button("重新加载", action: browser.reload)
                        .buttonStyle(.borderedProminent)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding()
                .background(Color(uiColor: .systemBackground))
            }

            if let popup = browser.popup {
                VStack(spacing: 0) {
                    HStack {
                        Text("登录窗口")
                            .font(.subheadline.weight(.semibold))
                        Spacer()
                        Button("关闭", action: browser.closePopup)
                    }
                    .padding()
                    Divider()
                    WebSurface(webView: popup)
                }
                .background(Color(uiColor: .systemBackground))
            }

            if let toast = browser.toastMessage {
                VStack {
                    Text(toast)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(.ultraThinMaterial, in: Capsule())
                        .overlay { Capsule().strokeBorder(.primary.opacity(0.1)) }
                        .shadow(color: .black.opacity(0.15), radius: 10, y: 4)
                        .padding(.top, 12)
                    Spacer()
                }
                .transition(.move(edge: .top).combined(with: .opacity))
                .allowsHitTesting(false)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: browser.toastMessage)
        .confirmationDialog(
            browser.pendingMedia?.title ?? "媒体操作",
            isPresented: Binding(
                get: { browser.pendingMedia != nil },
                set: { if !$0 { browser.pendingMedia = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("保存到相册", action: browser.savePendingMedia)
            Button("分享", action: browser.sharePendingMedia)
            Button("取消", role: .cancel) { browser.pendingMedia = nil }
        }
        .sheet(
            isPresented: Binding(
                get: { browser.shareItems != nil },
                set: { if !$0 { browser.shareItems = nil } }
            )
        ) {
            if let items = browser.shareItems {
                ShareSheet(items: items)
                    .ignoresSafeArea()
            }
        }
        .sheet(item: $browser.sheet) { sheet in
            switch sheet {
            case .controls:
                ControlPanel(browser: browser)
                    .presentationDetents([.medium, .large])
                    .presentationDragIndicator(.visible)
            case .external(let url):
                SafariSheet(url: url) { browser.sheet = nil }
            }
        }
    }
}

private struct WebSurface: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

private struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

private struct SafariSheet: UIViewControllerRepresentable {
    let url: URL
    let onClose: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onClose: onClose) }

    func makeUIViewController(context: Context) -> SFSafariViewController {
        let controller = SFSafariViewController(url: url)
        controller.dismissButtonStyle = .close
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ uiViewController: SFSafariViewController, context: Context) {}

    final class Coordinator: NSObject, SFSafariViewControllerDelegate {
        let onClose: () -> Void

        init(onClose: @escaping () -> Void) { self.onClose = onClose }

        func safariViewControllerDidFinish(_ controller: SFSafariViewController) { onClose() }
    }
}
