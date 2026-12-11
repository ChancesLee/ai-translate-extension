import SwiftUI
import UniformTypeIdentifiers

struct APISettings: View {
    @ObservedObject var browser: Browser
    @State private var provider: Provider

    init(browser: Browser, provider: Provider) {
        self.browser = browser
        self.provider = provider
    }

    var body: some View {
        Form {
            Section {
                Picker("服务商", selection: $provider) {
                    ForEach(Provider.allCases) { Text($0.name).tag($0) }
                }
            }
            ProviderFields(browser: browser, provider: provider)
                .id(provider)
            Section("术语表") {
                NavigationLink("编辑术语表") { GlossaryEditor(browser: browser) }
            }
            CacheSection(cache: browser.translator.cache)
            BackupSection(browser: browser)
        }
        .navigationTitle("API 配置")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct ProviderFields: View {
    @ObservedObject var browser: Browser
    let provider: Provider
    @State private var model: String
    @State private var endpoint: String
    @State private var key = ""
    @State private var feedback = ""
    @State private var error = false
    @State private var testTask: Task<Void, Never>?

    init(browser: Browser, provider: Provider) {
        self.browser = browser
        self.provider = provider
        model = browser.preferences.model(for: provider)
        endpoint = browser.preferences.customEndpoint
    }

    var body: some View {
        Section {
            if provider == .custom {
                TextField("HTTPS Endpoint", text: $endpoint)
                    .keyboardType(.URL)
                    .textContentType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            }
            TextField("模型 ID", text: $model)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            SecureField(browser.savedKeys.contains(provider) ? "API Key 已保存，填入可替换" : "API Key", text: $key)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button("保存配置", action: save)
            Button("保存并测试连接", action: test)
            if testTask != nil { ProgressView("正在请求翻译…") }
            if browser.savedKeys.contains(provider) {
                Button("移除已保存的 Key", role: .destructive, action: removeKey)
            }
            if !feedback.isEmpty {
                Text(feedback)
                    .font(.footnote)
                    .foregroundStyle(error ? Color.red : Color.secondary)
            }
        } header: {
            Text(provider.name)
        } footer: {
            Text("翻译时，正文会发送到你选用的服务。测试连接会发送一条示例句。")
        }
        .disabled(testTask != nil)
        .onDisappear { testTask?.cancel() }
    }

    private func persist() throws {
        if !key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            try browser.saveKey(key, for: provider)
            key = ""
        }
        var preferences = browser.preferences
        let name = model.trimmingCharacters(in: .whitespacesAndNewlines)
        preferences.models[provider] = name.isEmpty ? nil : name
        if provider == .custom {
            preferences.customEndpoint = endpoint.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        browser.preferences = preferences
    }

    private func save() {
        do {
            try persist()
            report("配置已保存。")
        } catch {
            report(error.localizedDescription, isError: true)
        }
    }

    private func test() {
        do {
            try persist()
        } catch {
            report(error.localizedDescription, isError: true)
            return
        }
        feedback = ""
        testTask = Task {
            defer { testTask = nil }
            do {
                let translation = try await browser.testConnection(for: provider)
                if !Task.isCancelled { report("连接成功。\(translation)") }
            } catch {
                if !Task.isCancelled { report(error.localizedDescription, isError: true) }
            }
        }
    }

    private func removeKey() {
        do {
            try browser.removeKey(for: provider)
            key = ""
            report("已移除 API Key。")
        } catch {
            report(error.localizedDescription, isError: true)
        }
    }

    private func report(_ text: String, isError: Bool = false) {
        feedback = text
        error = isError
    }
}

private struct GlossaryEditor: View {
    @ObservedObject var browser: Browser
    @Environment(\.dismiss) private var dismiss
    @State private var glossary: String

    init(browser: Browser) {
        self.browser = browser
        glossary = browser.preferences.glossary
    }

    var body: some View {
        Form {
            Section {
                TextEditor(text: $glossary)
                    .font(.body.monospaced())
                    .frame(minHeight: 220)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityLabel("术语表")
            } footer: {
                Text("每行填写一条「原文=译文」，例如「For You=为你推荐」。留空译文可保留原词，# 开头的行是注释。")
            }
        }
        .navigationTitle("术语表")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("保存") {
                    browser.preferences.glossary = glossary
                    dismiss()
                }
            }
        }
    }
}

private struct CacheSection: View {
    let cache: TranslationCache
    @State private var summary: TranslationCache.Summary?
    @State private var confirm = false
    @State private var failure = ""

    var body: some View {
        Section("译文缓存") {
            if let summary {
                LabeledContent("条目", value: summary.count.formatted())
                LabeledContent("大小", value: ByteCountFormatter.string(fromByteCount: Int64(summary.bytes), countStyle: .file))
            }
            Button("刷新缓存统计") { Task { summary = await cache.summary() } }
            Button("清空缓存", role: .destructive) { confirm = true }
                .disabled(summary?.count == 0)
            if !failure.isEmpty { Text(failure).foregroundStyle(.red) }
        }
        .task { summary = await cache.summary() }
        .confirmationDialog("清空本机保存的全部译文？", isPresented: $confirm, titleVisibility: .visible) {
            Button("清空译文缓存", role: .destructive) {
                Task {
                    do {
                        try await cache.clear()
                        summary = await cache.summary()
                        failure = ""
                    } catch {
                        failure = "清空缓存失败。\(error.localizedDescription)"
                    }
                }
            }
        }
    }
}

private struct BackupSection: View {
    @ObservedObject var browser: Browser
    @State private var exportDocument = BackupDocument()
    @State private var showingExporter = false
    @State private var showingImporter = false
    @State private var statusMessage = ""
    @State private var isError = false
    @State private var pendingExportSummary = ""

    var body: some View {
        Section {
            Button("导出登录态与配置到文件") {
                Task {
                    do {
                        let result = try await BackupManager.exportData(from: browser)
                        exportDocument = BackupDocument(data: result.data)
                        pendingExportSummary = "已导出 \(result.cookieCount) 条 X 登录 Cookie、\(result.keyCount) 个 API Key 及全部偏好。"
                        showingExporter = true
                    } catch {
                        isError = true
                        statusMessage = "导出失败：\(error.localizedDescription)"
                        Haptics.error()
                    }
                }
            }

            Button("从备份文件恢复") {
                showingImporter = true
            }

            if !statusMessage.isEmpty {
                Text(statusMessage)
                    .font(.footnote)
                    .foregroundStyle(isError ? .red : .secondary)
            }
        } header: {
            Text("备份与恢复（换包/自签免重登）")
        } footer: {
            Text("备份文件包含 X 登录凭证和 API Key，请仅保存在本机「文件」或个人私有目录，切勿分享给他人。")
        }
        .fileExporter(
            isPresented: $showingExporter,
            document: exportDocument,
            contentType: .json,
            defaultFilename: "XTranslate-Backup"
        ) { result in
            switch result {
            case .success:
                isError = false
                statusMessage = pendingExportSummary
                Haptics.success()
            case .failure(let error):
                isError = true
                statusMessage = "保存备份失败：\(error.localizedDescription)"
                Haptics.error()
            }
        }
        .fileImporter(
            isPresented: $showingImporter,
            allowedContentTypes: [.json]
        ) { result in
            switch result {
            case .success(let url):
                Task {
                    let granted = url.startAccessingSecurityScopedResource()
                    defer { if granted { url.stopAccessingSecurityScopedResource() } }
                    do {
                        let data = try Data(contentsOf: url)
                        let restored = try await BackupManager.importData(data, into: browser)
                        isError = false
                        statusMessage = "恢复成功：已写回 \(restored.cookieCount) 条 Cookie 和 \(restored.keyCount) 个 API Key，正在刷新页面。"
                        Haptics.success()
                        browser.showToast("已恢复登录态与配置")
                    } catch {
                        isError = true
                        statusMessage = "恢复失败：\(error.localizedDescription)"
                        Haptics.error()
                    }
                }
            case .failure(let error):
                isError = true
                statusMessage = "读取文件失败：\(error.localizedDescription)"
                Haptics.error()
            }
        }
    }
}
