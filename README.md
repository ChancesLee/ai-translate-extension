# AI 智能翻译 - Edge/Chrome 浏览器扩展

一款强大的浏览器 AI 翻译插件，支持接入多种主流 AI 引擎（DeepSeek、OpenAI、Claude、Gemini），提供双语对照和沉浸式翻译体验。

## ✨ 功能特色

- 🤖 **多引擎支持** — DeepSeek、OpenAI (GPT-4o)、Claude、Gemini 任意切换
- 📖 **双语对照模式** — 原文和翻译并排显示，学习语言利器
- 📝 **沉浸式模式** — 翻译直接替换原文，像阅读母语一样自然
- 🌐 **30+ 语言** — 覆盖中英日韩法德西俄等主流语言
- 💬 **划词翻译** — 选中任意文本即时弹出翻译
- 🔒 **安全本地存储** — API Key 仅保存在浏览器本地，不上传任何第三方
- 🎨 **深色模式** — 自动适配系统深色模式
- ⌨️ **快捷键** — `Alt+T` 翻译页面 / `Alt+B` 切换模式
- 🎯 **智能文本识别** — 自动跳过代码块、输入框、隐藏元素
- ⏱️ **2 小时全功能体验** — 首次翻译开始计时，到期后保留模型与 API Key
- 🔓 **永久买断** — 2 小时全功能体验后，可通过微信支付、支付宝或 PayPal 永久解锁

## 📦 安装方法

### Edge 浏览器
1. 打开 Edge，访问 `edge://extensions/`
2. 开启左下角「开发人员模式」
3. 点击「加载解压缩的扩展」
4. 选择本项目文件夹 `ai-translate-extension/`

### Chrome 浏览器
1. 打开 Chrome，访问 `chrome://extensions/`
2. 开启右上角「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择本项目文件夹 `ai-translate-extension/`

## 🔑 配置 API Key

安装扩展后，点击扩展图标 → 点击「API 设置」，或右键扩展图标 → 选项。

### 获取 API Key：

| 引擎 | 获取地址 | 价格参考 |
|------|---------|---------|
| **DeepSeek** | [platform.deepseek.com](https://platform.deepseek.com/api_keys) | ¥1/百万tokens |
| **OpenAI** | [platform.openai.com](https://platform.openai.com/api-keys) | $2.50/百万tokens (gpt-4o-mini) |
| **Claude** | [console.anthropic.com](https://console.anthropic.com/keys) | $3/百万tokens |
| **Gemini** | [aistudio.google.com](https://aistudio.google.com/apikey) | 免费额度可用 |

> 💡 **推荐**：DeepSeek 性价比最高，Gemini 有免费额度适合试用。

## ⌨️ 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Alt + T` | 翻译 / 取消翻译当前页面 |
| `Alt + B` | 切换双语 / 沉浸式模式 |
| `Alt + Shift + T` | 页面内翻译快捷键 |
| `Alt + Shift + R` | 页面内恢复原始快捷键 |

## 📁 项目结构

```
ai-translate-extension/
├── manifest.json           # 扩展配置 (Manifest V3)
├── background/
│   └── background.js       # Service Worker, API 调用
├── content/
│   ├── content.js          # 页面注入脚本，DOM 处理
│   └── content.css         # 页面内翻译样式
├── popup/
│   ├── popup.html          # 弹出窗口
│   ├── popup.js            # 弹出窗口逻辑
│   └── popup.css           # 弹出窗口样式
├── options/
│   ├── options.html        # API 设置页面
│   ├── options.js          # 设置页面逻辑
│   └── options.css         # 设置页面样式
├── lib/
│   └── translators.js      # 各 AI 引擎翻译适配器
├── _locales/
│   └── zh_CN/
│       └── messages.json   # 中文语言包
├── reward-page/            # 部署到官网的 Google Rewarded Web 页面
├── PAYMENT_BACKEND.md      # 买断支付后台接口契约与上线清单
├── icons/                  # 扩展图标 (16/32/48/128)
└── README.md
```

## 🛠️ 技术栈

- **Manifest V3** — 最新的 Chrome 扩展标准
- **Service Worker** — 后台 API 调用
- **Content Script** — 页面文本提取与翻译注入
- **chrome.storage.sync** — 设置云端同步
- **原生 DOM API** — 零依赖，无需任何前端框架

## 🔓 付费与计时（已停用保留）

当前不限使用时长，翻译和模型配置不受试用到期影响。计时卡片、永久买断、
广告和积分入口均隐藏，翻译无需启动 `pay-alibaba` 支付后台。

`background/background.js` 中的 `ACCESS_CONTROL_ENABLED`、`BUYOUT_FEATURE_ENABLED`
和 `REWARD_FEATURE_ENABLED` 均为 `false`。试用、积分、支付和授权代码及旧记录保留；
停用期间不启动试用、不写入计时记录，也不将设备伪装为已购买永久版。

以后恢复商业化时需明确开启相应开关，并检查原有试用到期时间。当前保留的
`PAYMENT_API_BASE_URL` 仍是本地沙箱地址，不能直接用于正式收款；上线前需配置
生产 HTTPS 地址、正式价格及公网异步通知。

模型 API Key 仍需自行配置。调用 DeepSeek、OpenAI、Claude、Gemini 等模型产生的
API 费用仍由用户自行承担。

## 🎬 Google 激励广告（已停用保留）

积分与广告代码仍保留，但 `REWARD_FEATURE_ENABLED` 默认为 `false`，设置页入口
已隐藏，后台奖励和兑换接口也会拒绝调用。如果以后重新启用，原有规则为：完整观看
Google Rewarded Web 广告获得 1 积分；每个积分从领取时起独立有效 5 天，
兑换时优先使用最早到期的积分，
每积分增加 30 分钟使用时长。每天最多领取 6 次。

广告页面位于 `reward-page/`，需要部署到你自己控制的 HTTPS 域名，例如：

```text
https://你的域名/reward/
```

默认使用 Google 官方测试广告单元，不产生收益。正式上线前请按
`reward-page/README.md` 替换为自己的 Google Ad Manager 广告单元，并同步配置后台的
`REWARD_PAGE_URL` 与 `manifest.json` 的 `externally_connectable` 域名。

## 📝 开发计划

- [ ] PDF 文件翻译
- [ ] 图片文字 OCR 翻译
- [ ] 自定义翻译样式
- [ ] 翻译历史记录
- [ ] 单词本功能
- [ ] Firefox 支持
