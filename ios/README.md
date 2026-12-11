# XTranslate

XTranslate 是一个 iOS 16.0+ 的 X 网页客户端，使用 SwiftUI、WebKit 和 SafariServices。工程自带共享的 Xcode Scheme，无需安装依赖或生成工程。

## 真机安装

1. 在 Xcode 中打开 `ios/XTranslate.xcodeproj`，选择 `XTranslate` Scheme 和同名 Target。
2. 在 **Signing & Capabilities** 勾选 **Automatically manage signing**。从 **Team** 选择你的 Personal Team 或开发者团队。可在 **Xcode → Settings → Accounts** 添加 Apple 账户。如果默认 Bundle Identifier 已被占用，换成自己的唯一标识。
3. 连接 iPhone，在手机端选择信任这台 Mac，并在 **设置 → 隐私与安全性 → 开发者模式** 启用开发者模式。
4. 在 Xcode 选择该 iPhone 作为运行设备，按 **Run（⌘R）**。按手机提示完成对开发者证书的信任，然后在 App 内登录 X。

## 配置翻译

双指轻点屏幕，或点击角落的快捷按钮，打开 **翻译控制 → API、术语表与缓存**。选择服务商并填写对应的 API Key。

| 服务商 | API Key 管理页 | 默认模型 |
| --- | --- | --- |
| DeepSeek | [DeepSeek Platform](https://platform.deepseek.com/api_keys) | `deepseek-v4-flash` |
| OpenAI | [OpenAI Platform](https://platform.openai.com/api-keys) | `gpt-4o-mini` |
| Claude | [Anthropic Console](https://console.anthropic.com/keys) | `claude-haiku-4-5` |
| Gemini | [Google AI Studio](https://aistudio.google.com/apikey) | `gemini-2.5-flash` |
| 自定义 | 由你的 OpenAI 兼容服务商提供 | 手动填写模型 ID |

自定义服务填写 HTTPS Endpoint、模型 ID 和 Bearer API Key。Endpoint 可以是 `https://api.example.com/v1` 或完整的 Chat Completions 地址。点 **保存并测试连接** 会用当前目标语言发起一次真实的翻译请求。回到控制面板选择要使用的引擎和模型。

首次使用为手动翻译，点击正文下的「译」即可展开。打开自动翻译后，只翻译进入视口的正文和个人简介。控制面板可选择双语对照或沉浸替换、译文风格及目标语言。术语表按每行一条 `原文=译文` 填写，例如 `For You=为你推荐`。

API Key 存在本机 Keychain，普通设置使用 UserDefaults。译文缓存最多保留 1,000 条，且磁盘 JSON 最大为 2 MiB。可在 API 配置页查看并清空缓存。外部链接用原生 Safari 卡片打开，关闭后返回先前的 X 页面。X 的广告、引导和首页标签识别依赖当前的网页结构。

## 命令行编译

在仓库根目录运行。

```bash
xcodebuild -project ios/XTranslate.xcodeproj -scheme XTranslate -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath "$PWD/ios/.build/DerivedData" CODE_SIGNING_ALLOWED=NO build
```

该命令编译无签名的 iOS 产物。真机运行使用 Xcode 中配置的团队签名。
