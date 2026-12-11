import Foundation

enum Provider: String, CaseIterable, Codable, Identifiable {
    case deepseek, openai, claude, gemini, custom

    var id: String { rawValue }

    var name: String {
        switch self {
        case .deepseek: "DeepSeek"
        case .openai: "OpenAI"
        case .claude: "Claude"
        case .gemini: "Gemini"
        case .custom: "自定义"
        }
    }

    var apiProtocol: APIProtocol {
        switch self {
        case .deepseek, .openai, .custom: .openAI
        case .claude: .anthropic
        case .gemini: .gemini
        }
    }

    var endpoint: String {
        switch self {
        case .deepseek: "https://api.deepseek.com/v1/chat/completions"
        case .openai: "https://api.openai.com/v1/chat/completions"
        case .claude: "https://api.anthropic.com/v1/messages"
        case .gemini: "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        case .custom: ""
        }
    }

    var models: [String] {
        switch self {
        case .deepseek: ["deepseek-v4-flash", "deepseek-v4-pro"]
        case .openai: ["gpt-4o-mini", "gpt-4.1", "gpt-4o", "gpt-4-turbo", "o4-mini"]
        case .claude: ["claude-haiku-4-5", "claude-sonnet-4-6", "claude-opus-4-8"]
        case .gemini: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"]
        case .custom: []
        }
    }
}

enum APIProtocol: String {
    case openAI = "openai-compatible"
    case anthropic = "anthropic-messages"
    case gemini = "gemini-generate-content"
}

enum TranslationStyle: String, CaseIterable, Codable, Identifiable {
    case natural, formal, henan

    var id: String { rawValue }

    var label: String {
        switch self {
        case .natural: "自然"
        case .formal: "正式"
        case .henan: "河南话"
        }
    }
}

enum DisplayMode: String, CaseIterable, Codable, Identifiable {
    case bilingual, immersion

    var id: String { rawValue }
    var label: String { self == .bilingual ? "双语对照" : "沉浸替换" }
}

struct Preferences: Codable, Equatable {
    var autoTranslate = false
    var displayMode: DisplayMode = .bilingual
    var style: TranslationStyle = .natural
    var targetLanguage = "zh-CN"
    var provider: Provider = .deepseek
    var models: [Provider: String] = [:]
    var customEndpoint = ""
    var glossary = ""
    var hideAppPrompts = true
    var hidePromoted = true
    var hideForYou = true
    var showShortcut = true

    static let languages: [(code: String, name: String)] = [
        ("zh-CN", "简体中文"), ("zh-TW", "繁体中文"), ("en", "英语"), ("ja", "日语"),
        ("ko", "韩语"), ("fr", "法语"), ("de", "德语"), ("es", "西班牙语"),
        ("pt", "葡萄牙语"), ("ru", "俄语"), ("ar", "阿拉伯语"), ("hi", "印地语"),
        ("th", "泰语"), ("vi", "越南语"), ("it", "意大利语"), ("nl", "荷兰语"),
        ("pl", "波兰语"), ("tr", "土耳其语"), ("uk", "乌克兰语"), ("sv", "瑞典语"),
        ("da", "丹麦语"), ("fi", "芬兰语"), ("no", "挪威语"), ("cs", "捷克语"),
        ("hu", "匈牙利语")
    ]

    func model(for provider: Provider) -> String {
        models[provider] ?? provider.models.first ?? ""
    }

    func options(for provider: Provider) -> TranslationOptions {
        TranslationOptions(
            provider: provider, model: model(for: provider),
            endpoint: provider == .custom ? customEndpoint : provider.endpoint,
            targetLanguage: targetLanguage, style: style, glossary: glossary
        )
    }
}
