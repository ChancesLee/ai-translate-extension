import SwiftUI

struct ControlPanel: View {
    @ObservedObject var browser: Browser
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section("翻译") {
                    Toggle("自动翻译推文", isOn: $browser.preferences.autoTranslate)
                    Picker("显示模式", selection: $browser.preferences.displayMode) {
                        ForEach(DisplayMode.allCases) { mode in Text(mode.label).tag(mode) }
                    }
                    .pickerStyle(.segmented)
                    HStack {
                        Text("风格")
                        Spacer()
                        ForEach(TranslationStyle.allCases) { style in
                            StylePill(style: style, selection: $browser.preferences.style)
                        }
                    }
                    .buttonStyle(.plain)
                    Picker("目标语言", selection: $browser.preferences.targetLanguage) {
                        ForEach(Preferences.languages, id: \.code) { language in
                            Text(language.name).tag(language.code)
                        }
                    }
                    Picker("引擎", selection: $browser.preferences.provider) {
                        ForEach(Provider.allCases) { provider in Text(provider.name).tag(provider) }
                    }
                    ModelPicker(browser: browser, provider: browser.preferences.provider)
                }
                Section("X 网页净化") {
                    Toggle("隐藏打开 App 引导", isOn: $browser.preferences.hideAppPrompts)
                    Toggle("屏蔽推广推文", isOn: $browser.preferences.hidePromoted)
                    Toggle("隐藏为你推荐", isOn: $browser.preferences.hideForYou)
                }
                Section {
                    NavigationLink {
                        APISettings(browser: browser, provider: browser.preferences.provider)
                    } label: {
                        Label("API、术语表与缓存", systemImage: "key")
                    }
                }
                Section("页面操作") {
                    Button {
                        dismiss()
                        browser.reload()
                    } label: {
                        Label("刷新当前页", systemImage: "arrow.clockwise")
                    }
                    Button {
                        dismiss()
                        browser.scrollToTop()
                    } label: {
                        Label("回到顶部", systemImage: "arrow.up.to.line")
                    }
                    Button {
                        dismiss()
                        browser.goBack()
                    } label: {
                        Label("返回上一页", systemImage: "chevron.backward")
                    }
                    .disabled(!browser.canGoBack)
                }
            }
            .navigationTitle("翻译控制")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
    }
}

private struct StylePill: View {
    let style: TranslationStyle
    @Binding var selection: TranslationStyle

    var body: some View {
        let selected = selection == style
        Button {
            selection = style
        } label: {
            Text(style.label)
                .font(.subheadline.weight(selected ? .semibold : .regular))
                .foregroundStyle(selected ? Color.accentColor : Color.primary)
                .padding(.horizontal, 11)
                .padding(.vertical, 7)
                .background(selected ? Color.accentColor.opacity(0.13) : Color.secondary.opacity(0.09), in: Capsule())
        }
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private struct ModelPicker: View {
    @ObservedObject var browser: Browser
    let provider: Provider

    var body: some View {
        let current = browser.preferences.model(for: provider)
        let additional = !current.isEmpty && !provider.models.contains(current) ? [current] : []
        let available = provider.models + additional
        if available.isEmpty {
            LabeledContent("模型", value: "在 API 配置中填写")
        } else {
            Picker("模型", selection: Binding(
                get: { current },
                set: { browser.preferences.models[provider] = $0 }
            )) {
                ForEach(available, id: \.self) { Text($0).tag($0) }
            }
        }
    }
}
