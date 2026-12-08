/**
 * AI 智能翻译 - Options Page Script
 */

import { CODEX_LOCAL_ID, CODEX_AUTO_MODEL, renderCodexEfforts } from '../lib/codex-local.js';

const OPTIONS_I18N = {
  'zh-CN': {
    documentTitle: '设置 - AI 智能翻译',
    appName: 'AI 智能翻译',
    settingsNavigation: '设置导航',
    navApiKeys: '模型配置',
    navPreferences: '偏好设置',
    navAbout: '关于',
    apiSectionTitle: 'API 密钥配置',
    apiSectionDescription: '配置内置服务，或添加任意兼容协议的 API。API Key 只保存在本机扩展存储中。',
    addCustomProvider: '＋ 添加自定义模型',
    addCustomProviderTitle: '添加自定义服务',
    editCustomProviderTitle: '编辑自定义服务',
    providerEditorHelpPrefix: '填写 API 地址；OpenAI 兼容接口也支持以 /v1 等版本路径结尾的 Base URL，自动补全 /chat/completions。路径中可以用 ',
    providerEditorHelpSuffix: ' 代替模型 ID。',
    cancel: '取消',
    providerName: '服务名称',
    providerNamePlaceholder: '例如：公司 AI 网关',
    apiProtocol: 'API 协议',
    authType: '鉴权方式',
    authQueryKey: 'URL 参数 key',
    authNone: '无需鉴权',
    apiEndpoint: 'API 地址（Base URL / 完整 Endpoint）',
    defaultModelId: '默认模型 ID',
    apiKeyOptional: 'API Key（可稍后填写）',
    apiKeyLocalPlaceholder: '不会随 Chrome 账号同步',
    saveProvider: '保存服务',
    customProviderHelpTitle: '💡 自定义服务说明',
    customProviderHelpOpenAI: ' 兼容接口适用于大多数第三方模型平台和本地网关。',
    customProviderHelpAnd: ' 和 ',
    customProviderHelpNative: ' 适用于对应原生协议。',
    customProviderHelpHttps: '远程地址必须使用 HTTPS；HTTP 仅允许 localhost 或 127.0.0.1。',
    customProviderHelpPermission: '保存自定义服务时，浏览器会单独请求该 API 域名的访问权限。',
    customProviderSecurity: '🔒 API Key 仅发送给您配置的模型服务；导出普通设置时不应包含密钥。',
    preferencesTitle: '偏好设置',
    preferencesDescription: '自定义翻译行为、界面语言和显示样式。',
    generalPreferencesTitle: '常规设置',
    generalPreferencesDescription: '设置界面语言和默认翻译行为。',
    interfaceLanguage: '界面语言',
    interfaceLanguageHint: '立即预览，保存后下次继续使用。',
    defaultEngine: '默认翻译引擎',
    configureApiKey: '前往配置 API',
    defaultSourceLanguage: '默认源语言',
    defaultSourceLanguageHint: '推荐使用自动检测。',
    defaultTargetLanguage: '默认目标语言',
    translationStyle: '译文风格',
    styleHenan: '河南口语',
    styleNatural: '自然地道',
    styleFormal: '严谨书面',
    defaultTargetLanguageHint: '与扩展弹窗使用相同的语言列表。',
    selectionTranslation: '划词翻译',
    commentTranslation: 'X 帖子与评论翻译按钮',
    commentTranslationHint: '在 X 正文下添加翻译按钮，点击后翻译当前已显示的内容；可独立于整页和划词翻译使用。',
    pageTranslation: '整页翻译',
    pageTranslationHint: '开启后会自动翻译外语网页，并在滚动时继续调用模型；关闭后保留划词和 X 翻译按钮。',
    translationCacheTitle: '译文缓存',
    translationCacheHint: '在本机保存最多 2500 条成功结果，7 天内可在整页、划词和 X 翻译之间复用。',
    glossaryTitle: '术语表 / 保留词',
    glossaryHint: '每行一条。用「原文=译文」指定译法。只写「原文」或「原文=」会保留原文。以 # 开头的行是注释。',
    clearTranslationCache: '清除保存的译文',
    translationCacheCleared: '已清除保存的译文，网页当前显示的译文不受影响。',
    translationCacheClearFailed: '清除失败：{error}',
    selectionTranslationHint: '选中文本后自动调用当前模型翻译。',
    defaultTranslationMode: '默认翻译模式',
    immersionMode: '沉浸式',
    immersionModeHint: '使用译文替换原文。',
    bilingualMode: '双语对照',
    bilingualModeHint: '同时保留原文与译文。',
    bilingualPreferencesTitle: '双语显示',
    bilingualPreferencesDescription: '选择原文和译文的排列方式。',
    belowDisplay: '下方显示',
    belowDisplayHint: '译文显示在原文下方。',
    sideDisplay: '侧边显示',
    sideDisplayHint: '译文显示在原文旁边。',
    appearancePreferencesTitle: '文字外观',
    appearancePreferencesDescription: '调整译文颜色和字号。',
    translationColor: '翻译颜色',
    translationColorHint: '确保在网页背景上保持清晰可读。',
    translationColorHex: '颜色十六进制值',
    resetColor: '重置颜色',
    translationFontSize: '翻译字体大小',
    translationFontSizeHint: '仅影响网页中的译文。',
    fontSmall: '小 (12px)',
    fontMedium: '中 (14px)',
    fontLarge: '大 (16px)',
    fontExtraLarge: '特大 (18px)',
    livePreview: '实时预览',
    livePreviewDescription: '设置更改会立即显示在这里。',
    previewOriginal: 'AI translation helps you read information from around the world.',
    previewTranslation: 'AI 翻译帮助你阅读来自世界各地的信息。',
    allChangesSaved: '所有更改均已保存',
    restoreDefaults: '恢复默认',
    saveSettings: '保存设置',
    aboutTitle: '关于 AI 智能翻译',
    aboutDescription: '一款强大的浏览器 AI 翻译插件，支持多种主流 AI 引擎，提供双语对照和沉浸式翻译体验。',
    featureProviders: '支持内置厂商与用户自定义 API 服务',
    featureModes: '双语对照 / 沉浸式双模式',
    featureLanguages: '中英日韩等 30+ 种语言',
    featureSelection: '选中文本即时翻译',
    featureSecurity: 'API Key 本地存储，安全可靠',
    featureDarkMode: '适配深色模式',
    featureShortcuts: '快捷键操作 (Alt+T 翻译, Alt+B 切换模式)',
    featureShortcutsMac: '快捷键操作（⌥T 翻译，⌥B 切换模式）',
    shortcutsTitle: '快捷键',
    shortcutToggleTranslation: '翻译 / 取消翻译当前页面',
    shortcutToggleMode: '切换双语 / 沉浸式模式',
    shortcutTranslatePage: '翻译页面（页面内快捷键）',
    shortcutRestorePage: '恢复原始页面（页面内快捷键）',
    builtinProvider: '内置预设',
    customProvider: '自定义服务',
    configured: '已配置',
    unconfigured: '未配置',
    apiKeySavedPlaceholder: '已保存；输入新 Key 可替换',
    apiKeyInputPlaceholder: '输入 {name} API Key',
    apiKeyNotRequired: '此服务无需 API Key',
    apiKeyLabel: 'API Key',
    modelIdLabel: '模型 ID',
    codexSetup: '首次使用时，在项目目录运行下方安装命令。回来点「读取模型」，就能选择模型和思考强度。',
    codexInstallCommand: '一次性安装命令',
    codexLocal: '使用本机已登录的 Codex',
    codexModelsPending: '请先读取模型',
    codexReadingModels: '正在读取…',
    codexModelLabel: '模型',
    codexModelAuto: 'Codex 默认模型',
    codexEffort: '思考强度',
    codexRefreshModels: '读取模型',
    codexModelsLoaded: 'Codex 模型列表已更新',
    modelIdPlaceholder: '输入模型 ID',
    saveKey: '保存 Key',
    deleteKey: '删除 Key',
    testConnection: '测试连接',
    editProvider: '编辑服务',
    deleteProvider: '删除服务',
    keyStored: 'API Key 已保存在本机',
    keyMissing: '尚未保存 API Key',
    noApiKeyRequired: '无需 API Key',
    modelRequired: '模型 ID 不能为空',
    modelSaveFailed: '模型保存失败：{error}',
    modelSaved: '模型 ID 已保存',
    enterApiKey: '请输入 API Key 后再保存',
    saveFailed: '保存失败：{error}',
    unknownError: '未知错误',
    deleteKeyConfirm: '确定删除 {name} 的 API Key 吗？',
    apiKeyDeleted: 'API Key 已删除',
    saveKeyFirst: '请先保存 API Key',
    testing: '测试中...',
    noTranslationResult: '未返回翻译结果',
    connectionSuccess: '✓ 连接成功：{translation}',
    connectionFailed: '✗ 连接失败：{error}',
    providerSaveFailed: '保存服务失败',
    providerSavedKeyFailed: '服务已保存，但 API Key 保存失败：{error}',
    deleteProviderConfirm: '确定删除自定义服务“{name}”吗？其本机 API Key 也会删除。',
    invalidEndpoint: 'API Endpoint 格式无效',
    endpointCredentials: 'API Endpoint 不能包含账号或密码',
    endpointHttpsRequired: '远程服务必须使用 HTTPS；HTTP 仅允许 localhost 或 127.0.0.1',
    engineListLoadFailed: '无法读取翻译服务列表',
    initializationFailed: '初始化失败：{error}',
    automaticDetection: '自动检测',
    engineConfigured: '● 已配置，可直接用于翻译',
    engineUnconfigured: '● 尚未配置 API Key',
    unsavedChanges: '有未保存的更改',
    saving: '正在保存…',
    saved: '✓ 设置已保存',
    saveSettingsFailed: '保存失败：{error}',
    invalidColor: '请输入有效颜色，例如 #2563EB',
    defaultsRestored: '已恢复默认值，保存后生效'
  },
  en: {
    documentTitle: 'Settings - AI Translator',
    appName: 'AI Translator',
    settingsNavigation: 'Settings navigation',
    navApiKeys: 'Model Configuration',
    navPreferences: 'Preferences',
    navAbout: 'About',
    apiSectionTitle: 'API Key Configuration',
    apiSectionDescription: 'Configure built-in providers or add any compatible API. API keys stay in local extension storage.',
    addCustomProvider: '+ Add custom model',
    addCustomProviderTitle: 'Add custom provider',
    editCustomProviderTitle: 'Edit custom provider',
    providerEditorHelpPrefix: 'Enter the API endpoint. OpenAI-compatible APIs also accept a base URL ending in a version path such as /v1; /chat/completions is appended automatically. Use ',
    providerEditorHelpSuffix: ' in the path as the model ID placeholder.',
    cancel: 'Cancel',
    providerName: 'Provider name',
    providerNamePlaceholder: 'Example: Company AI Gateway',
    apiProtocol: 'API protocol',
    authType: 'Authentication',
    authQueryKey: 'URL query parameter: key',
    authNone: 'No authentication',
    apiEndpoint: 'API URL (Base URL / full endpoint)',
    defaultModelId: 'Default model ID',
    apiKeyOptional: 'API Key (optional)',
    apiKeyLocalPlaceholder: 'Not synced with your Chrome account',
    saveProvider: 'Save provider',
    customProviderHelpTitle: '💡 Custom provider notes',
    customProviderHelpOpenAI: '-compatible APIs work with most third-party model platforms and local gateways.',
    customProviderHelpAnd: ' and ',
    customProviderHelpNative: ' use their respective native protocols.',
    customProviderHelpHttps: 'Remote endpoints must use HTTPS. HTTP is allowed only for localhost or 127.0.0.1.',
    customProviderHelpPermission: 'The browser requests access to each custom API domain when you save it.',
    customProviderSecurity: '🔒 API keys are sent only to the providers you configure and are excluded from normal settings exports.',
    preferencesTitle: 'Preferences',
    preferencesDescription: 'Customize translation behavior, interface language, and display style.',
    generalPreferencesTitle: 'General',
    generalPreferencesDescription: 'Choose the interface language and default translation behavior.',
    interfaceLanguage: 'Interface language',
    interfaceLanguageHint: 'Preview immediately and keep using it after saving.',
    defaultEngine: 'Default translation provider',
    configureApiKey: 'Configure API key',
    defaultSourceLanguage: 'Default source language',
    defaultSourceLanguageHint: 'Automatic detection is recommended.',
    defaultTargetLanguage: 'Default target language',
    translationStyle: 'Translation style',
    styleHenan: 'Colloquial Henan Chinese',
    styleNatural: 'Natural',
    styleFormal: 'Formal',
    defaultTargetLanguageHint: 'Uses the same language list as the extension popup.',
    selectionTranslation: 'Selection translation',
    commentTranslation: 'Translation buttons on X',
    commentTranslationHint: 'Add a button below posts and replies on X. Click to translate the text currently shown, independently of page and selection translation.',
    pageTranslation: 'Page translation',
    pageTranslationHint: 'Automatically translate foreign-language pages and make further model requests as you scroll. Turning it off keeps selection translation and X buttons available.',
    translationCacheTitle: 'Translation cache',
    translationCacheHint: 'Keep up to 2,500 results on this device for reuse across page, selection, and X translations within 7 days.',
    glossaryTitle: 'Glossary / Keep as written',
    glossaryHint: 'Enter one term per line. Use source=translation to set a translation. Use source or source= to keep the source as written. Start a line with # to add a comment.',
    clearTranslationCache: 'Clear saved translations',
    translationCacheCleared: 'Saved translations cleared. Translations already displayed on web pages are unchanged.',
    translationCacheClearFailed: 'Could not clear translations: {error}',
    selectionTranslationHint: 'Automatically translate selected text with the current model.',
    defaultTranslationMode: 'Default translation mode',
    immersionMode: 'Immersive',
    immersionModeHint: 'Replace the original text with the translation.',
    bilingualMode: 'Bilingual',
    bilingualModeHint: 'Keep the original and translation together.',
    bilingualPreferencesTitle: 'Bilingual display',
    bilingualPreferencesDescription: 'Choose how the original and translation are arranged.',
    belowDisplay: 'Below',
    belowDisplayHint: 'Show the translation below the original.',
    sideDisplay: 'Side by side',
    sideDisplayHint: 'Show the translation beside the original.',
    appearancePreferencesTitle: 'Text appearance',
    appearancePreferencesDescription: 'Adjust translation color and font size.',
    translationColor: 'Translation color',
    translationColorHint: 'Keep translated text readable on page backgrounds.',
    translationColorHex: 'Color hex value',
    resetColor: 'Reset color',
    translationFontSize: 'Translation font size',
    translationFontSizeHint: 'Only affects translated text on webpages.',
    fontSmall: 'Small (12px)',
    fontMedium: 'Medium (14px)',
    fontLarge: 'Large (16px)',
    fontExtraLarge: 'Extra large (18px)',
    livePreview: 'Live preview',
    livePreviewDescription: 'Changes appear here immediately.',
    previewOriginal: 'AI translation helps you read information from around the world.',
    previewTranslation: 'Translated text will appear here using your selected style.',
    allChangesSaved: 'All changes are saved',
    restoreDefaults: 'Restore defaults',
    saveSettings: 'Save settings',
    aboutTitle: 'About AI Translator',
    aboutDescription: 'A powerful browser extension with multiple AI providers, bilingual display, and immersive translation.',
    featureProviders: 'Built-in providers and custom API services',
    featureModes: 'Bilingual and immersive modes',
    featureLanguages: '30+ languages',
    featureSelection: 'Instant translation for selected text',
    featureSecurity: 'API keys stored locally',
    featureDarkMode: 'Dark mode support',
    featureShortcuts: 'Shortcuts (Alt+T to translate, Alt+B to switch mode)',
    featureShortcutsMac: 'Shortcuts (⌥T to translate, ⌥B to switch mode)',
    shortcutsTitle: 'Keyboard shortcuts',
    shortcutToggleTranslation: 'Translate or restore the current page',
    shortcutToggleMode: 'Switch bilingual or immersive mode',
    shortcutTranslatePage: 'Translate page (in-page shortcut)',
    shortcutRestorePage: 'Restore original page (in-page shortcut)',
    builtinProvider: 'Built-in preset',
    customProvider: 'Custom provider',
    configured: 'Configured',
    unconfigured: 'Not configured',
    apiKeySavedPlaceholder: 'Saved; enter a new key to replace it',
    apiKeyInputPlaceholder: 'Enter {name} API key',
    apiKeyNotRequired: 'This provider does not require an API key',
    apiKeyLabel: 'API Key',
    modelIdLabel: 'Model ID',
    codexSetup: 'Run the setup command once in the project folder. Then click Load models to choose a model and reasoning effort.',
    codexInstallCommand: 'One-time setup command',
    codexLocal: 'Uses your local Codex sign-in',
    codexModelsPending: 'Load models first',
    codexReadingModels: 'Loading…',
    codexModelLabel: 'Model',
    codexModelAuto: 'Codex default model',
    codexEffort: 'Reasoning effort',
    codexRefreshModels: 'Load models',
    codexModelsLoaded: 'Codex model list updated',
    modelIdPlaceholder: 'Enter a model ID',
    saveKey: 'Save key',
    deleteKey: 'Delete key',
    testConnection: 'Test connection',
    editProvider: 'Edit provider',
    deleteProvider: 'Delete provider',
    keyStored: 'API key is stored locally',
    keyMissing: 'No API key saved',
    noApiKeyRequired: 'No API key required',
    modelRequired: 'Model ID is required',
    modelSaveFailed: 'Could not save model: {error}',
    modelSaved: 'Model ID saved',
    enterApiKey: 'Enter an API key before saving',
    saveFailed: 'Save failed: {error}',
    unknownError: 'Unknown error',
    deleteKeyConfirm: 'Delete the API key for {name}?',
    apiKeyDeleted: 'API key deleted',
    saveKeyFirst: 'Save the API key first',
    testing: 'Testing...',
    noTranslationResult: 'No translation returned',
    connectionSuccess: '✓ Connected: {translation}',
    connectionFailed: '✗ Connection failed: {error}',
    providerSaveFailed: 'Could not save provider',
    providerSavedKeyFailed: 'Provider saved, but the API key failed to save: {error}',
    deleteProviderConfirm: 'Delete custom provider “{name}” and its local API key?',
    invalidEndpoint: 'Invalid API endpoint',
    endpointCredentials: 'The API endpoint cannot include a username or password',
    endpointHttpsRequired: 'Remote providers must use HTTPS. HTTP is allowed only for localhost or 127.0.0.1',
    engineListLoadFailed: 'Unable to load the provider list',
    initializationFailed: 'Initialization failed: {error}',
    automaticDetection: 'Automatic detection',
    engineConfigured: '● Configured and ready to translate',
    engineUnconfigured: '● API key not configured',
    unsavedChanges: 'You have unsaved changes',
    saving: 'Saving…',
    saved: '✓ Settings saved',
    saveSettingsFailed: 'Save failed: {error}',
    invalidColor: 'Enter a valid color, such as #2563EB',
    defaultsRestored: 'Defaults restored; save to apply'
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  let settings = {};
  let engines = [];
  let protocols = [];
  let languages = [];
  let uiLanguage = 'zh-CN';
  let savedPreferencesSnapshot = '';
  const platformName = navigator.userAgentData?.platform || navigator.platform || '';
  const isMacOS = /mac|iphone|ipad|ipod/i.test(platformName);

  const providerEditor = document.getElementById('providerEditor');
  const providerEditorStatus = document.getElementById('providerEditorStatus');
  const providerProtocol = document.getElementById('providerProtocol');
  const providerAuthType = document.getElementById('providerAuthType');

  function t(key, replacements = {}) {
    const dictionary = OPTIONS_I18N[uiLanguage] || OPTIONS_I18N['zh-CN'];
    const fallback = OPTIONS_I18N['zh-CN'][key] || key;
    return String(dictionary[key] || fallback).replace(/\{(\w+)\}/g, (_, name) => replacements[name] ?? '');
  }

  function applyTranslations() {
    document.documentElement.lang = uiLanguage;
    document.querySelectorAll('[data-i18n]').forEach(element => {
      element.textContent = t(element.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(element => {
      element.placeholder = t(element.dataset.i18nPlaceholder);
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach(element => {
      element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
    });
    renderShortcutKeys();
    document.title = t('documentTitle');
  }

  function renderShortcutKeys() {
    document.querySelectorAll('[data-shortcut-key="alt"]').forEach(element => {
      element.textContent = isMacOS ? '⌥' : 'Alt';
      element.setAttribute('aria-label', isMacOS ? 'Option' : 'Alt');
    });
    document.querySelectorAll('[data-shortcut-key="shift"]').forEach(element => {
      element.textContent = isMacOS ? '⇧' : 'Shift';
      element.setAttribute('aria-label', 'Shift');
    });
    const feature = document.querySelector('[data-i18n="featureShortcuts"]');
    if (feature && isMacOS) feature.textContent = t('featureShortcutsMac');
  }

  function activateSection(sectionName) {
    const targetSection = isAvailableSection(sectionName) ? sectionName : 'engines';
    document.querySelectorAll('.nav-item').forEach(nav => {
      const active = nav.dataset.section === targetSection;
      nav.classList.toggle('active', active);
      if (active) nav.setAttribute('aria-current', 'page');
      else nav.removeAttribute('aria-current');
    });
    document.querySelectorAll('.content-section').forEach(section => {
      section.classList.toggle('active', section.id === `section-${targetSection}`);
    });
  }

  function isAvailableSection(sectionName) {
    return ['engines', 'preferences', 'about'].includes(sectionName);
  }

  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
      activateSection(item.dataset.section);
      history.replaceState(null, '', `#${item.dataset.section}`);
    });
  });

  async function loadData() {
    const [settingsResponse, engineResponse, languageResponse] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'getSettings' }),
      chrome.runtime.sendMessage({ type: 'getEngineInfo' }),
      chrome.runtime.sendMessage({ type: 'getLanguages' })
    ]);

    if (settingsResponse?.error) throw new Error(settingsResponse.error);
    if (!engineResponse?.engines) throw new Error(t('engineListLoadFailed'));

    settings = settingsResponse;
    engines = engineResponse.engines;
    protocols = engineResponse.protocols || [];
    languages = languageResponse?.languages || [];
    uiLanguage = settings.uiLanguage === 'en' ? 'en' : 'zh-CN';
    applyTranslations();
    renderProtocolOptions();
    renderEngineConfigs();
    renderPreferences();
  }

  function renderProtocolOptions() {
    const currentValue = providerProtocol.value;
    providerProtocol.replaceChildren();
    protocols.forEach(protocol => {
      const option = document.createElement('option');
      option.value = protocol.id;
      option.textContent = getProtocolName(protocol);
      providerProtocol.append(option);
    });
    if (protocols.some(protocol => protocol.id === currentValue)) {
      providerProtocol.value = currentValue;
    }
  }

  function getProtocolName(protocol) {
    if (uiLanguage === 'zh-CN') return protocol.name;
    const englishNames = {
      'openai-compatible': 'OpenAI-compatible Chat Completions',
      'anthropic': 'Anthropic Messages',
      'gemini': 'Gemini GenerateContent'
    };
    return englishNames[protocol.id] || protocol.name;
  }

  function renderEngineConfigs() {
    const container = document.getElementById('engineConfigs');
    container.replaceChildren();
    engines.forEach(engine => container.append(createEngineCard(engine)));
  }

  function createEngineCard(engine) {
    const configuredIds = new Set(settings.configuredProviderIds || []);
    const isCodex = engine.id === CODEX_LOCAL_ID;
    const hasKey = isCodex ? Boolean(engine.codexModels.length) : configuredIds.has(engine.id);
    const requiresApiKey = engine.requiresApiKey !== false;
    const selectedModel = settings.modelSelections?.[engine.id] || engine.defaultModel || '';

    const card = createElement('div', 'engine-card');
    card.dataset.engine = engine.id;

    const header = createElement('div', 'engine-card-header');
    const icon = createElement('div', 'engine-card-icon');
    renderProviderIcon(icon, engine);
    header.append(icon);
    const info = createElement('div', 'engine-card-info');
    info.append(createElement('h3', '', engine.name));
    const protocol = protocols.find(item => item.id === engine.protocol);
    const protocolName = protocol ? getProtocolName(protocol) : engine.protocol;
    info.append(createElement(
      'span',
      'model-info',
      isCodex ? t('codexLocal') : `${engine.builtin ? t('builtinProvider') : t('customProvider')} · ${protocolName}`
    ));
    header.append(info);

    const statusWrap = createElement('div', 'engine-card-status');
    const statusDot = createElement('span', `status-dot-card ${hasKey ? 'active' : ''}`.trim());
    statusDot.id = `status-${engine.id}`;
    statusDot.title = hasKey ? t('configured') : t('unconfigured');
    statusWrap.append(statusDot);
    header.append(statusWrap);
    card.append(header);
    if (isCodex) {
      renderCodexCardBody(card, engine, selectedModel);
      return card;
    }

    const body = createElement('div', 'engine-card-body');
    const apiKeyInput = document.createElement('input');
    apiKeyInput.type = 'password';
    apiKeyInput.id = `apikey-${engine.id}`;
    apiKeyInput.autocomplete = 'off';
    apiKeyInput.disabled = !requiresApiKey;
    apiKeyInput.placeholder = requiresApiKey
      ? (hasKey ? t('apiKeySavedPlaceholder') : t('apiKeyInputPlaceholder', { name: engine.name }))
      : t('apiKeyNotRequired');
    body.append(createField(t('apiKeyLabel'), apiKeyInput, 'api-key-label'));

    const modelInput = document.createElement('input');
    modelInput.type = 'text';
    modelInput.id = `model-${engine.id}`;
    modelInput.className = 'model-select';
        modelInput.value = selectedModel;
    modelInput.placeholder = t('modelIdPlaceholder');
    const datalist = document.createElement('datalist');
    datalist.id = `models-${engine.id}`;
    modelInput.setAttribute('list', datalist.id);
    (engine.models || []).forEach(model => datalist.append(new Option('', model)));
    const modelField = createField(t('modelIdLabel'), modelInput);
    modelField.append(datalist);
    body.append(modelField);

    const actions = createElement('div', 'engine-card-actions');
    const saveKeyButton = createButton(t('saveKey'), 'btn-save-key');
    const deleteKeyButton = createButton(t('deleteKey'), 'btn-delete-key');
    const testButton = createButton(t('testConnection'), 'btn-test');
    saveKeyButton.disabled = !requiresApiKey;
    deleteKeyButton.disabled = !requiresApiKey || !hasKey;
    testButton.disabled = requiresApiKey && !hasKey;
    actions.append(saveKeyButton, deleteKeyButton, testButton);

    let editProviderButton = null;
    let deleteProviderButton = null;
    if (!engine.builtin) {
      editProviderButton = createButton(t('editProvider'), 'btn-test');
      deleteProviderButton = createButton(t('deleteProvider'), 'btn-delete-key');
      actions.append(editProviderButton, deleteProviderButton);
    }
    body.append(actions);
    card.append(body);

    const keyStatus = createElement(
      'div',
      `key-status ${hasKey ? 'saved' : ''}`.trim(),
      requiresApiKey ? (hasKey ? t('keyStored') : t('keyMissing')) : t('noApiKeyRequired')
    );
    keyStatus.id = `key-status-${engine.id}`;
    keyStatus.setAttribute('role', 'status');
    keyStatus.setAttribute('aria-live', 'polite');
    card.append(keyStatus);
    const testStatus = createElement('div', 'test-status');
    testStatus.id = `test-status-${engine.id}`;
    testStatus.setAttribute('role', 'status');
    testStatus.setAttribute('aria-live', 'polite');
    card.append(testStatus);

    apiKeyInput.addEventListener('input', () => {
      const hasStoredKey = settings.configuredProviderIds?.includes(engine.id);
      testButton.disabled = requiresApiKey && !hasStoredKey && !apiKeyInput.value.trim();
    });
    apiKeyInput.addEventListener('blur', async event => {
      const actionButtons = [
        saveKeyButton,
        deleteKeyButton,
        testButton,
        editProviderButton,
        deleteProviderButton
      ];
      if (actionButtons.includes(event.relatedTarget)) return;
      if (apiKeyInput.value.trim()) await persistApiKey(engine.id);
    });
    apiKeyInput.addEventListener('keydown', async event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      await persistApiKey(engine.id);
    });
    modelInput.addEventListener('change', async () => {
      const model = modelInput.value.trim();
      if (!model) {
        setKeyStatus(engine.id, t('modelRequired'), 'error');
        return;
      }
      await saveEngineModelSettings(engine.id, { modelSelections: { [engine.id]: model } });
    });
    saveKeyButton.addEventListener('click', () => persistApiKey(engine.id));
    deleteKeyButton.addEventListener('click', () => deleteApiKey(engine.id));
    testButton.addEventListener('click', () => testConnection(engine.id));
    editProviderButton?.addEventListener('click', () => openProviderEditor(engine));
    deleteProviderButton?.addEventListener('click', () => deleteCustomProvider(engine.id));

    return card;
  }

  function renderCodexCardBody(card, engine, selectedModel) {
    const modelsReady = engine.codexModels.length > 0;
    const body = createElement('div', 'engine-card-body');
    const model = createElement('select', 'model-select');
    const effort = createElement('select', 'model-select');
    model.disabled = effort.disabled = !modelsReady;
    if (modelsReady) {
      const choices = [...new Set([...engine.models, selectedModel])];
      for (const id of choices) {
        const name = id === CODEX_AUTO_MODEL ? t('codexModelAuto') : engine.codexModels.find(item => item.id === id)?.name || id;
        model.append(new Option(name, id));
      }
      model.value = selectedModel;
      renderCodexEfforts(effort, engine, model.value, settings.codexReasoningEffort, uiLanguage);
    } else {
      model.append(new Option(t('codexModelsPending')));
      effort.append(new Option(t('codexModelsPending')));
    }
    model.addEventListener('change', async () => {
      await saveEngineModelSettings(engine.id, { modelSelections: { [engine.id]: model.value }, codexReasoningEffort: '' });
      model.value = settings.modelSelections?.[engine.id] || engine.defaultModel;
      renderCodexEfforts(effort, engine, model.value, settings.codexReasoningEffort, uiLanguage);
    });
    effort.addEventListener('change', async () => {
      await saveEngineModelSettings(engine.id, { codexReasoningEffort: effort.value });
      renderCodexEfforts(effort, engine, model.value, settings.codexReasoningEffort, uiLanguage);
    });
    const loadButton = createButton(t('codexRefreshModels'), 'btn-save-key');
    loadButton.addEventListener('click', () => loadCodexModels(card, loadButton));
    body.append(createField(t('codexModelLabel'), model), createField(t('codexEffort'), effort), loadButton);
    card.append(body);

    const status = createElement('div', 'key-status');
    status.id = `key-status-${engine.id}`;
    status.setAttribute('role', 'status');
    card.append(status);

    const setup = createElement('details', 'codex-setup');
    setup.open = !modelsReady;
    setup.append(createElement('summary', '', t('codexInstallCommand')));
    setup.append(createElement('p', '', t('codexSetup')));
    const command = document.createElement('input');
    command.type = 'text';
    command.readOnly = true;
    command.className = 'model-select';
    command.setAttribute('aria-label', t('codexInstallCommand'));
    const browser = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';
    command.value = `node codex-bridge/install.mjs ${browser} ${chrome.runtime.id}`;
    command.addEventListener('focus', () => command.select());
    setup.append(command);
    card.append(setup);
  }

  async function saveEngineModelSettings(engineId, changes) {
    const response = await chrome.runtime.sendMessage({ type: 'saveSettings', settings: changes });
    if (response?.error) {
      setKeyStatus(engineId, t('modelSaveFailed', { error: response.error }), 'error');
      return;
    }
    settings = response.settings || settings;
    setKeyStatus(engineId, t('modelSaved'), 'saved');
  }

  async function loadCodexModels(card, button) {
    button.disabled = true;
    button.textContent = t('codexReadingModels');
    try {
      const response = await chrome.runtime.sendMessage({ type: 'refreshCodexModels' });
      if (!response?.engines) throw new Error(response?.error || t('engineListLoadFailed'));
      engines = response.engines;
      settings = response.settings;
      card.replaceWith(createEngineCard(engines.find(engine => engine.id === CODEX_LOCAL_ID)));
      updateEngineStatus(CODEX_LOCAL_ID, true);
      setKeyStatus(CODEX_LOCAL_ID, t('codexModelsLoaded'), 'saved');
    } catch (error) {
      setKeyStatus(CODEX_LOCAL_ID, error.message, 'error');
      card.querySelector('details').open = true;
    } finally {
      button.disabled = false;
      button.textContent = t('codexRefreshModels');
    }
  }

  async function persistApiKey(engineId) {
    const input = document.getElementById(`apikey-${engineId}`);
    const apiKey = input.value.trim();
    if (!apiKey) {
      setKeyStatus(engineId, t('enterApiKey'), 'error');
      return false;
    }

    const response = await chrome.runtime.sendMessage({ type: 'saveApiKey', engineId, apiKey });
    if (response?.error || response?.success === false) {
      setKeyStatus(engineId, t('saveFailed', { error: response?.error || t('unknownError') }), 'error');
      return false;
    }

    settings = response.settings || settings;
    input.value = '';
    input.placeholder = t('apiKeySavedPlaceholder');
    updateEngineStatus(engineId, true);
    const deleteButton = input.closest('.engine-card')?.querySelector('.btn-delete-key');
    const testButton = input.closest('.engine-card')?.querySelector('.btn-test');
    if (deleteButton) deleteButton.disabled = false;
    if (testButton) testButton.disabled = false;
    clearTestStatus(engineId);
    setKeyStatus(engineId, t('keyStored'), 'saved');
    return true;
  }

  async function deleteApiKey(engineId) {
    const engine = engines.find(item => item.id === engineId);
    if (!confirm(t('deleteKeyConfirm', { name: engine?.name || engineId }))) return;

    const response = await chrome.runtime.sendMessage({ type: 'deleteApiKey', engineId });
    if (response?.error || response?.success === false) {
      setKeyStatus(engineId, t('saveFailed', { error: response?.error || t('unknownError') }), 'error');
      return;
    }

    settings = response.settings || settings;
    const card = document.querySelector(`.engine-card[data-engine="${engineId}"]`);
    const input = document.getElementById(`apikey-${engineId}`);
    input.value = '';
    input.placeholder = t('apiKeyInputPlaceholder', { name: engine?.name || engineId });
    card?.querySelector('.btn-delete-key')?.setAttribute('disabled', '');
    card?.querySelector('.btn-test')?.setAttribute('disabled', '');
    updateEngineStatus(engineId, false);
    clearTestStatus(engineId);
    setKeyStatus(engineId, t('apiKeyDeleted'), 'deleted');
  }

  async function testConnection(engineId) {
    const engine = engines.find(item => item.id === engineId);
    const input = document.getElementById(`apikey-${engineId}`);
    const testButton = input.closest('.engine-card').querySelector('.btn-test');
    const status = document.getElementById(`test-status-${engineId}`);

    if (input.value.trim() && !(await persistApiKey(engineId))) return;
    if (engine?.requiresApiKey !== false && !settings.configuredProviderIds?.includes(engineId)) {
      status.textContent = t('saveKeyFirst');
      status.className = 'test-status error';
      return;
    }

    testButton.disabled = true;
    testButton.textContent = t('testing');
    status.textContent = '';
    status.className = 'test-status';

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'translate',
        text: 'Hello, this is a test message.',
        bypassCache: true,
        engineId,
        targetLang: 'zh-CN',
        sourceLang: 'en'
      });
      if (!response?.translation) throw new Error(response?.error || t('noTranslationResult'));
      status.textContent = t('connectionSuccess', { translation: response.translation });
      status.className = 'test-status success';
      testButton.classList.add('success');
    } catch (error) {
      status.textContent = t('connectionFailed', { error: error.message });
      status.className = 'test-status error';
      testButton.classList.add('error');
    } finally {
      testButton.disabled = false;
      testButton.textContent = t('testConnection');
      setTimeout(() => testButton.classList.remove('success', 'error'), 3000);
    }
  }

  function openProviderEditor(engine = null) {
    providerEditor.classList.remove('hidden');
    document.getElementById('providerEditorTitle').textContent = engine
      ? t('editCustomProviderTitle')
      : t('addCustomProviderTitle');
    document.getElementById('providerId').value = engine?.id || '';
    document.getElementById('providerName').value = engine?.name || '';
    document.getElementById('providerEndpoint').value = engine?.endpoint || '';
    document.getElementById('providerModel').value = settings.modelSelections?.[engine?.id]
      || engine?.defaultModel
      || '';
    document.getElementById('providerApiKey').value = '';
    providerProtocol.value = engine?.protocol || protocols[0]?.id || 'openai-compatible';
    const protocol = protocols.find(item => item.id === providerProtocol.value);
    providerAuthType.value = engine?.authType || protocol?.defaultAuthType || 'bearer';
    syncProviderKeyInput();
    providerEditorStatus.textContent = '';
    providerEditorStatus.className = 'test-status';
    providerEditor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeProviderEditor() {
    providerEditor.classList.add('hidden');
    providerEditor.reset();
    document.getElementById('providerId').value = '';
    providerEditorStatus.textContent = '';
    providerEditorStatus.className = 'test-status';
  }

  providerProtocol.addEventListener('change', () => {
    const protocol = protocols.find(item => item.id === providerProtocol.value);
    if (protocol) providerAuthType.value = protocol.defaultAuthType;
    syncProviderKeyInput();
  });
  providerAuthType.addEventListener('change', syncProviderKeyInput);

  function syncProviderKeyInput() {
    const input = document.getElementById('providerApiKey');
    const keyNotRequired = providerAuthType.value === 'none';
    input.disabled = keyNotRequired;
    input.placeholder = keyNotRequired
      ? t('apiKeyNotRequired')
      : t('apiKeyLocalPlaceholder');
    if (keyNotRequired) input.value = '';
  }

  document.getElementById('addProviderBtn').addEventListener('click', () => openProviderEditor());
  document.getElementById('cancelProviderBtn').addEventListener('click', closeProviderEditor);

  providerEditor.addEventListener('submit', async event => {
    event.preventDefault();
    providerEditorStatus.textContent = '';
    providerEditorStatus.className = 'test-status';

    const provider = {
      id: document.getElementById('providerId').value.trim(),
      name: document.getElementById('providerName').value.trim(),
      protocol: providerProtocol.value,
      authType: providerAuthType.value,
      endpoint: document.getElementById('providerEndpoint').value.trim(),
      defaultModel: document.getElementById('providerModel').value.trim()
    };

    try {
      const originPattern = getEndpointOriginPattern(provider.endpoint);
      const granted = await chrome.permissions.request({ origins: [originPattern] });
      if (!granted) throw new Error(t('permissionDenied', { origin: originPattern }));

      const saveResponse = await chrome.runtime.sendMessage({ type: 'saveCustomProvider', provider });
      if (saveResponse?.error || saveResponse?.success === false) {
        throw new Error(saveResponse?.error || t('providerSaveFailed'));
      }

      const apiKey = document.getElementById('providerApiKey').value.trim();
      if (apiKey) {
        const keyResponse = await chrome.runtime.sendMessage({
          type: 'saveApiKey',
          engineId: saveResponse.provider.id,
          apiKey
        });
        if (keyResponse?.error || keyResponse?.success === false) {
          throw new Error(t('providerSavedKeyFailed', {
            error: keyResponse?.error || t('unknownError')
          }));
        }
      }

      closeProviderEditor();
      await loadData();
    } catch (error) {
      providerEditorStatus.textContent = error.message;
      providerEditorStatus.className = 'test-status error';
    }
  });

  async function deleteCustomProvider(engineId) {
    const engine = engines.find(item => item.id === engineId);
    if (!confirm(t('deleteProviderConfirm', { name: engine?.name || engineId }))) return;

    const response = await chrome.runtime.sendMessage({ type: 'deleteCustomProvider', engineId });
    if (response?.error || response?.success === false) {
      setKeyStatus(engineId, t('saveFailed', { error: response?.error || t('unknownError') }), 'error');
      return;
    }
    await loadData();
  }

  function getEndpointOriginPattern(endpoint) {
    let url;
    try {
      url = new URL(endpoint.replaceAll('{model}', 'model'));
    } catch {
      throw new Error(t('invalidEndpoint'));
    }
    if (url.username || url.password) throw new Error(t('endpointCredentials'));
    const isLocalHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !isLocalHttp) {
      throw new Error(t('endpointHttpsRequired'));
    }
    return `${url.protocol}//${url.hostname}/*`;
  }

  function renderPreferences() {
    document.getElementById('uiLanguage').value = uiLanguage;

    const defaultEngine = document.getElementById('defaultEngine');
    defaultEngine.replaceChildren();
    const configuredIds = new Set(settings.configuredProviderIds || []);
    engines.forEach(engine => {
      const option = document.createElement('option');
      option.value = engine.id;
      const configured = configuredIds.has(engine.id);
      option.textContent = `${engine.name} · ${configured ? t('configured') : t('unconfigured')}`;
      defaultEngine.append(option);
    });
    defaultEngine.value = engines.some(engine => engine.id === settings.engine)
      ? settings.engine
      : (engines[0]?.id || '');

    populateLanguageSelect(document.getElementById('defaultSourceLang'), true, settings.sourceLang || 'auto');
    populateLanguageSelect(document.getElementById('defaultTargetLang'), false, settings.targetLang || 'zh-CN');
    document.getElementById('translationStyle').value = settings.translationStyle || 'henan';
    document.getElementById('translationGlossary').value = settings.glossary || '';
    document.getElementById('selectionTranslationEnabled').checked =
      settings.selectionTranslationEnabled !== false;
    document.getElementById('commentTranslationEnabled').checked =
      settings.commentTranslationEnabled !== false;
    document.getElementById('pageTranslationEnabled').checked =
      settings.pageTranslationEnabled !== false;
    setRadioValue('translationMode', settings.mode || 'immersion');
    setRadioValue('bilingualStyle', settings.bilingualStyle || 'below');

    const color = normalizeColor(settings.translationColor) || '#2563eb';
    document.getElementById('translationColor').value = color;
    document.getElementById('translationColorText').value = color.toUpperCase();
    document.getElementById('fontSize').value = settings.fontSize || '14px';
    updateDefaultEngineStatus();
    updatePreferencePreview();
    savedPreferencesSnapshot = serializePreferences();
    setPreferencesStatus('saved', 'allChangesSaved');
    document.getElementById('savePrefsBtn').disabled = true;
  }

  document.getElementById('clearTranslationCacheBtn').addEventListener('click', async event => {
    const button = event.currentTarget;
    const status = document.getElementById('translationCacheStatus');
    button.disabled = true;
    status.textContent = '';
    status.className = 'test-status';
    try {
      const response = await chrome.runtime.sendMessage({ type: 'clearTranslationCache' });
      if (!response?.success) throw new Error(response?.error || t('unknownError'));
      status.textContent = t('translationCacheCleared');
      status.className = 'test-status success';
    } catch (error) {
      status.textContent = t('translationCacheClearFailed', { error: error.message });
      status.className = 'test-status error';
    } finally {
      button.disabled = false;
    }
  });

  function populateLanguageSelect(select, includeAuto, selectedValue) {
    select.replaceChildren();
    languages
      .filter(language => includeAuto || language.code !== 'auto')
      .forEach(language => {
        const option = document.createElement('option');
        option.value = language.code;
        option.textContent = language.code === 'auto'
          ? t('automaticDetection')
          : (uiLanguage === 'zh-CN' ? language.name : language.native);
        select.append(option);
      });
    select.value = [...select.options].some(option => option.value === selectedValue)
      ? selectedValue
      : (includeAuto ? 'auto' : 'zh-CN');
  }

  function setRadioValue(name, value) {
    const input = document.querySelector(`input[name="${name}"][value="${value}"]`);
    if (input) input.checked = true;
  }

  function normalizeColor(value) {
    const color = String(value || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : '';
  }

  function getPreferenceValues() {
    return {
      uiLanguage: document.getElementById('uiLanguage').value,
      engine: document.getElementById('defaultEngine').value,
      sourceLang: document.getElementById('defaultSourceLang').value,
      targetLang: document.getElementById('defaultTargetLang').value,
      translationStyle: document.getElementById('translationStyle').value,
      glossary: document.getElementById('translationGlossary').value,
      selectionTranslationEnabled: document.getElementById('selectionTranslationEnabled').checked,
      commentTranslationEnabled: document.getElementById('commentTranslationEnabled').checked,
      pageTranslationEnabled: document.getElementById('pageTranslationEnabled').checked,
      mode: document.querySelector('input[name="translationMode"]:checked')?.value || 'immersion',
      bilingualStyle: document.querySelector('input[name="bilingualStyle"]:checked')?.value || 'below',
      translationColor: normalizeColor(document.getElementById('translationColorText').value),
      fontSize: document.getElementById('fontSize').value
    };
  }

  function serializePreferences() {
    return JSON.stringify(getPreferenceValues());
  }

  function setPreferencesStatus(state, key, replacements = {}) {
    const status = document.getElementById('prefsStatus');
    status.className = `preferences-status ${state}`.trim();
    status.textContent = t(key, replacements);
  }

  function markPreferencesDirty(messageKey = 'unsavedChanges') {
    const dirty = serializePreferences() !== savedPreferencesSnapshot;
    document.getElementById('savePrefsBtn').disabled = !dirty;
    setPreferencesStatus(dirty ? 'dirty' : 'saved', dirty ? messageKey : 'allChangesSaved');
  }

  function updateDefaultEngineStatus() {
    const engineId = document.getElementById('defaultEngine').value;
    const configured = settings.configuredProviderIds?.includes(engineId);
    const status = document.getElementById('defaultEngineStatus');
    status.textContent = configured ? t('engineConfigured') : t('engineUnconfigured');
    status.className = `pref-field-status ${configured ? 'configured' : 'unconfigured'}`;
    document.getElementById('goApiSettingsBtn').classList.toggle('hidden', configured);
  }

  function updatePreferencePreview() {
    const values = getPreferenceValues();
    const preview = document.getElementById('previewContent');
    const translation = document.getElementById('previewTranslation');
    preview.classList.toggle('immersion', values.mode === 'immersion');
    preview.classList.toggle('side', values.mode === 'bilingual' && values.bilingualStyle === 'side');
    translation.style.color = values.translationColor || '#2563eb';
    translation.style.fontSize = values.fontSize;
    document.getElementById('previewModeBadge').textContent = values.mode === 'bilingual'
      ? t('bilingualMode')
      : t('immersionMode');
  }

  function refreshLocalizedPreferences() {
    const values = getPreferenceValues();
    populateLanguageSelect(document.getElementById('defaultSourceLang'), true, values.sourceLang);
    populateLanguageSelect(document.getElementById('defaultTargetLang'), false, values.targetLang);
    renderProtocolOptions();
    renderEngineConfigs();
    const selectedEngine = document.getElementById('defaultEngine');
    [...selectedEngine.options].forEach(option => {
      const engine = engines.find(item => item.id === option.value);
      const configured = settings.configuredProviderIds?.includes(option.value);
      option.textContent = `${engine?.name || option.value} · ${configured ? t('configured') : t('unconfigured')}`;
    });
    updateDefaultEngineStatus();
    updatePreferencePreview();
  }

  document.querySelectorAll(
    '#section-preferences select, #section-preferences input[type="radio"], #section-preferences input[type="checkbox"]'
  ).forEach(control => {
    control.addEventListener('change', () => {
      if (control.id === 'uiLanguage') {
        uiLanguage = control.value === 'en' ? 'en' : 'zh-CN';
        applyTranslations();
        refreshLocalizedPreferences();
      }
      if (control.id === 'defaultEngine') updateDefaultEngineStatus();
      updatePreferencePreview();
      markPreferencesDirty();
    });
  });

  const glossaryField = document.getElementById('translationGlossary');
  glossaryField.addEventListener('input', () => markPreferencesDirty());
  const colorPicker = document.getElementById('translationColor');
  const colorText = document.getElementById('translationColorText');
  colorPicker.addEventListener('input', () => {
    colorText.value = colorPicker.value.toUpperCase();
    colorText.setCustomValidity('');
    updatePreferencePreview();
    markPreferencesDirty();
  });
  colorText.addEventListener('input', () => {
    const color = normalizeColor(colorText.value);
    colorText.setCustomValidity(color ? '' : t('invalidColor'));
    if (color) colorPicker.value = color;
    updatePreferencePreview();
    markPreferencesDirty();
  });

  document.getElementById('resetColorBtn').addEventListener('click', () => {
    colorPicker.value = '#2563eb';
    colorText.value = '#2563EB';
    colorText.setCustomValidity('');
    updatePreferencePreview();
    markPreferencesDirty();
  });

  document.getElementById('goApiSettingsBtn').addEventListener('click', () => {
    activateSection('engines');
    history.replaceState(null, '', '#engines');
    document.getElementById('section-engines').scrollIntoView({ block: 'start' });
  });

  window.addEventListener('hashchange', () => {
    const section = location.hash.slice(1);
    if (isAvailableSection(section)) activateSection(section);
  });

  document.getElementById('resetPrefsBtn').addEventListener('click', () => {
    uiLanguage = 'zh-CN';
    document.getElementById('uiLanguage').value = uiLanguage;
    document.getElementById('defaultEngine').value = engines.some(engine => engine.id === 'deepseek')
      ? 'deepseek'
      : (engines[0]?.id || '');
    populateLanguageSelect(document.getElementById('defaultSourceLang'), true, 'auto');
    populateLanguageSelect(document.getElementById('defaultTargetLang'), false, 'zh-CN');
    document.getElementById('translationStyle').value = 'henan';
    glossaryField.value = '';
    document.getElementById('selectionTranslationEnabled').checked = true;
    document.getElementById('commentTranslationEnabled').checked = true;
    document.getElementById('pageTranslationEnabled').checked = true;
    setRadioValue('translationMode', 'immersion');
    setRadioValue('bilingualStyle', 'below');
    colorPicker.value = '#2563eb';
    colorText.value = '#2563EB';
    document.getElementById('fontSize').value = '14px';
    applyTranslations();
    refreshLocalizedPreferences();
    markPreferencesDirty('defaultsRestored');
  });

  document.getElementById('savePrefsBtn').addEventListener('click', async () => {
    const saveButton = document.getElementById('savePrefsBtn');
    const values = getPreferenceValues();
    if (!values.translationColor) {
      colorText.setCustomValidity(t('invalidColor'));
      colorText.reportValidity();
      setPreferencesStatus('error', 'invalidColor');
      return;
    }

    saveButton.disabled = true;
    saveButton.textContent = t('saving');
    setPreferencesStatus('saving', 'saving');

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'saveSettings',
        settings: values
      });
      if (response?.error || response?.success === false) {
        throw new Error(response?.error || t('unknownError'));
      }
      settings = response.settings || { ...settings, ...values };
      savedPreferencesSnapshot = JSON.stringify(values);
      if (serializePreferences() === savedPreferencesSnapshot) {
        setPreferencesStatus('success', 'saved');
      } else {
        markPreferencesDirty();
      }
    } catch (error) {
      setPreferencesStatus('error', 'saveSettingsFailed', { error: error.message });
      saveButton.disabled = false;
    } finally {
      saveButton.textContent = t('saveSettings');
    }
  });

  function createElement(tagName, className = '', text = '') {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function createField(labelText, control, className = '') {
    const label = createElement('label', className);
    label.append(document.createTextNode(labelText), control);
    return label;
  }

  function createButton(text, className) {
    const button = createElement('button', className, text);
    button.type = 'button';
    return button;
  }

  function renderProviderIcon(container, engine) {
    container.dataset.provider = engine.id;
    if (!engine.iconPath) {
      container.textContent = engine.icon || '🔌';
      return;
    }

    const image = document.createElement('img');
    image.className = 'provider-logo';
    image.src = chrome.runtime.getURL(engine.iconPath);
    image.alt = '';
    container.append(image);
  }

  function updateEngineStatus(engineId, configured) {
    const dot = document.getElementById(`status-${engineId}`);
    if (dot) {
      dot.classList.toggle('active', configured);
      dot.title = configured ? t('configured') : t('unconfigured');
    }
    const engine = engines.find(item => item.id === engineId);
    const option = document.querySelector(`#defaultEngine option[value="${engineId}"]`);
    if (option) {
      option.textContent = `${engine?.name || engineId} · ${configured ? t('configured') : t('unconfigured')}`;
    }
    if (document.getElementById('defaultEngine').value === engineId) {
      updateDefaultEngineStatus();
    }
  }

  function setKeyStatus(engineId, message, stateName = '') {
    const status = document.getElementById(`key-status-${engineId}`);
    if (!status) return;
    status.textContent = message;
    status.className = `key-status ${stateName}`.trim();
  }

  function clearTestStatus(engineId) {
    const status = document.getElementById(`test-status-${engineId}`);
    if (!status) return;
    status.textContent = '';
    status.className = 'test-status';
  }

  try {
    await loadData();
    const initialSection = location.hash.slice(1);
    if (isAvailableSection(initialSection)) {
      activateSection(initialSection);
    }
  } catch (error) {
    console.error('Options: 初始化失败', error);
    const container = document.getElementById('engineConfigs');
    container.textContent = t('initializationFailed', { error: error.message });
  }
});
