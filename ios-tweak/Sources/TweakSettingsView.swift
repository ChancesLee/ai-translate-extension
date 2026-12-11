import SwiftUI

struct TweakSettingsView: View {
    @ObservedObject var store: TweakStore
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("接管官方「翻译帖子」", isOn: $store.preferences.enabled)
                    Toggle("自动翻译外文帖子", isOn: $store.preferences.autoTranslate)
                        .disabled(!store.preferences.enabled)
                    HStack {
                        Text("翻译风格")
                        Spacer()
                        ForEach(TranslationStyle.allCases) { style in
                            let selected = store.preferences.style == style
                            Button {
                                store.preferences.style = style
                            } label: {
                                Text(style.label)
                                    .font(.subheadline.weight(selected ? .semibold : .regular))
                                    .foregroundStyle(selected ? Color.accentColor : Color.primary)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .background(
                                        selected ? Color.accentColor.opacity(0.14) : Color.secondary.opacity(0.1),
                                        in: Capsule()
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    Picker("目标语言", selection: $store.preferences.targetLanguage) {
                        ForEach(Preferences.languages, id: \.code) { language in
                            Text(language.name).tag(language.code)
                        }
                    }
                    Picker("AI 引擎", selection: $store.preferences.provider) {
                        ForEach(Provider.allCases) { provider in
                            Text(provider.name).tag(provider)
                        }
                    }
                    TweakModelPicker(store: store, provider: store.preferences.provider)
                } header: {
                    Text("XTranslate 原生插件")
                } footer: {
                    Text(store.isReadyToIntercept
                         ? "已就绪：点击推文原生的「翻译帖子」或简介翻译将自动走你的 AI 引擎。"
                         : "请先在下方配置当前引擎的 API Key。")
                }

                Section("增强功能") {
                    Toggle("过滤广告推广帖子", isOn: $store.preferences.blockAds)
                    Toggle("长按保存图片 / GIF / 视频", isOn: $store.preferences.enableMediaDownload)
                }

                Section("API、术语表与缓存") {
                    NavigationLink {
                        TweakAPIConfigView(store: store, provider: store.preferences.provider)
                    } label: {
                        HStack {
                            Label("配置 API Key 与自定义端点", systemImage: "key")
                            Spacer()
                            if store.savedKeys.contains(store.preferences.provider) {
                                Text("已配置")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                    NavigationLink {
                        TweakGlossaryView(store: store)
                    } label: {
                        Label("自定义术语表", systemImage: "text.book.closed")
                    }
                    TweakCacheRow(cache: store.translator.cache)
                }

                Section {
                    NavigationLink {
                        TweakLogView(store: store)
                    } label: {
                        Label("运行日志（\(store.logs.count)）", systemImage: "terminal")
                    }
                } footer: {
                    Text("随时在任意页面「三指轻点屏幕」即可呼出此面板。")
                }
            }
            .navigationTitle("XTranslate")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
    }
}

private struct TweakModelPicker: View {
    @ObservedObject var store: TweakStore
    let provider: Provider

    var body: some View {
        let current = store.preferences.model(for: provider)
        let additional = !current.isEmpty && !provider.models.contains(current) ? [current] : []
        let available = provider.models + additional
        if available.isEmpty {
            LabeledContent("模型", value: "请在 API 配置中填写")
        } else {
            Picker("模型", selection: Binding(
                get: { current },
                set: { store.preferences.models[provider] = $0 }
            )) {
                ForEach(available, id: \.self) { Text($0).tag($0) }
            }
        }
    }
}

private struct TweakAPIConfigView: View {
    @ObservedObject var store: TweakStore
    @State private var provider: Provider
    @State private var model: String
    @State private var endpoint: String
    @State private var apiKey = ""
    @State private var feedback = ""
    @State private var isError = false
    @State private var testing = false

    init(store: TweakStore, provider: Provider) {
        self.store = store
        _provider = State(initialValue: provider)
        _model = State(initialValue: store.preferences.model(for: provider))
        _endpoint = State(initialValue: store.preferences.customEndpoint)
    }

    var body: some View {
        Form {
            Section {
                Picker("服务商", selection: $provider) {
                    ForEach(Provider.allCases) { Text($0.name).tag($0) }
                }
                .onChange(of: provider) { next in
                    model = store.preferences.model(for: next)
                    apiKey = ""
                    feedback = ""
                }
            }

            Section("连接信息") {
                if provider == .custom {
                    TextField("HTTPS Endpoint（如 https://api.xxx.com/v1）", text: $endpoint)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                TextField("模型 ID", text: $model)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                SecureField(
                    store.savedKeys.contains(provider) ? "已保存 Key（留空保持不变）" : "输入 API Key",
                    text: $apiKey
                )
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            }

            Section {
                Button("保存配置") { save() }
                Button(testing ? "测试中…" : "保存并测试连接") {
                    save()
                    test()
                }
                .disabled(testing)

                if store.savedKeys.contains(provider) {
                    Button("删除此服务商 Key", role: .destructive) {
                        try? store.removeKey(for: provider)
                        apiKey = ""
                        isError = false
                        feedback = "已删除 \(provider.name) 的 API Key。"
                    }
                }

                if !feedback.isEmpty {
                    Text(feedback)
                        .font(.footnote)
                        .foregroundStyle(isError ? .red : .secondary)
                }
            }
        }
        .navigationTitle("API 配置")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func save() {
        store.preferences.provider = provider
        if provider == .custom {
            store.preferences.customEndpoint = endpoint.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let cleanModel = model.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanModel.isEmpty {
            store.preferences.models[provider] = cleanModel
        }
        let cleanKey = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanKey.isEmpty {
            do {
                try store.saveKey(cleanKey, for: provider)
                apiKey = ""
                isError = false
                feedback = "已保存 \(provider.name) 配置。"
            } catch {
                isError = true
                feedback = error.localizedDescription
            }
        } else {
            isError = false
            feedback = "已更新模型与端点配置。"
        }
    }

    private func test() {
        testing = true
        isError = false
        feedback = ""
        Task {
            do {
                let result = try await store.testConnection(for: provider)
                isError = false
                feedback = "连接成功，返回译文：\(result)"
            } catch {
                isError = true
                feedback = "测试失败：\(error.localizedDescription)"
            }
            testing = false
        }
    }
}

private struct TweakGlossaryView: View {
    @ObservedObject var store: TweakStore
    @Environment(\.dismiss) private var dismiss
    @State private var text: String

    init(store: TweakStore) {
        self.store = store
        _text = State(initialValue: store.preferences.glossary)
    }

    var body: some View {
        Form {
            Section {
                TextEditor(text: $text)
                    .font(.body.monospaced())
                    .frame(minHeight: 220)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            } footer: {
                Text("每行一条「原文=译文」，留空译文表示保留原文，# 开头为注释。")
            }
        }
        .navigationTitle("术语表")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("保存") {
                    store.preferences.glossary = text
                    dismiss()
                }
            }
        }
    }
}

private struct TweakCacheRow: View {
    let cache: TranslationCache
    @State private var summary: TranslationCache.Summary?

    var body: some View {
        HStack {
            Label("本地译文缓存", systemImage: "internaldrive")
            Spacer()
            if let summary {
                Text("\(summary.count) 条")
                    .foregroundStyle(.secondary)
            }
            Button("清空", role: .destructive) {
                Task {
                    try? await cache.clear()
                    summary = await cache.summary()
                }
            }
            .buttonStyle(.borderless)
            .disabled((summary?.count ?? 0) == 0)
        }
        .task { summary = await cache.summary() }
    }
}

private struct TweakLogView: View {
    @ObservedObject var store: TweakStore

    var body: some View {
        List {
            if store.logs.isEmpty {
                Text("暂无记录。点击任意推文的「翻译帖子」后这里会显示调用链路。")
                    .foregroundStyle(.secondary)
            } else {
                ForEach(store.logs, id: \.self) { line in
                    Text(line)
                        .font(.caption.monospaced())
                        .textSelection(.enabled)
                }
            }
        }
        .navigationTitle("运行日志")
        .navigationBarTitleDisplayMode(.inline)
    }
}
