/**
 * AI 翻译插件 - Background Service Worker
 * 处理 API 调用、消息路由、存储管理
 */

// 静态导入翻译协议与内置服务
import {
  AUTH_TYPES,
  PROTOCOLS,
  TRANSLATION_PROMPT_VERSION,
  TRANSLATION_STYLES,
  getAllTranslators,
  matchGlossary,
  normalizeProvider,
  parseGlossary,
  translateText,
  translateBatch
} from '../lib/translators.js';
import { withTranslationCache, withTranslationBatchCache, clearTranslationCache } from '../lib/translation-cache.js';
import {
  CODEX_LOCAL_ID,
  CODEX_TIMEOUT_MS,
  getCodexModel,
  getCodexEffort,
  requestLocalCodex
} from '../lib/codex-local.js';

const ACTION_POPUP = 'popup/popup.html';
const CUSTOM_PROVIDERS_KEY = 'customProviders';
const PROVIDER_SECRETS_KEY = 'providerSecrets';
const CODEX_MODELS_KEY = 'codexNativeModels';
const GLOSSARY_KEY = 'translationGlossary';
const MAX_DISABLED_HOSTS = 100;
const MAX_DISABLED_HOST_BYTES = 2048;
const actionStates = new Map();
const actionAnimations = new Map();
const actionStatusUpdates = new Map();
const activeTranslationRequests = new Map();
let migrationPromise = null;
let migrationCompleted = false;
let settingsWriteQueue = Promise.resolve();
const TRANSLATING_BADGE_FRAMES = [
  { text: '翻', color: '#2563eb' },
  { text: '译', color: '#0f766e' },
  { text: '中', color: '#f59e0b' }
];

// ============ 翻译相关常量 ============

const LANGUAGES = [
  { code: 'auto', name: '自动检测', native: '自动检测' },
  { code: 'zh-CN', name: '简体中文', native: 'Chinese (Simplified)' },
  { code: 'zh-TW', name: '繁体中文', native: 'Chinese (Traditional)' },
  { code: 'en', name: '英语', native: 'English' },
  { code: 'ja', name: '日语', native: '日本語' },
  { code: 'ko', name: '韩语', native: '한국어' },
  { code: 'fr', name: '法语', native: 'Français' },
  { code: 'de', name: '德语', native: 'Deutsch' },
  { code: 'es', name: '西班牙语', native: 'Español' },
  { code: 'pt', name: '葡萄牙语', native: 'Português' },
  { code: 'ru', name: '俄语', native: 'Русский' },
  { code: 'ar', name: '阿拉伯语', native: 'العربية' },
  { code: 'hi', name: '印地语', native: 'हिन्दी' },
  { code: 'th', name: '泰语', native: 'ไทย' },
  { code: 'vi', name: '越南语', native: 'Tiếng Việt' },
  { code: 'it', name: '意大利语', native: 'Italiano' },
  { code: 'nl', name: '荷兰语', native: 'Nederlands' },
  { code: 'pl', name: '波兰语', native: 'Polski' },
  { code: 'tr', name: '土耳其语', native: 'Türkçe' },
  { code: 'uk', name: '乌克兰语', native: 'Українська' },
  { code: 'sv', name: '瑞典语', native: 'Svenska' },
  { code: 'da', name: '丹麦语', native: 'Dansk' },
  { code: 'fi', name: '芬兰语', native: 'Suomi' },
  { code: 'no', name: '挪威语', native: 'Norsk' },
  { code: 'cs', name: '捷克语', native: 'Čeština' },
  { code: 'hu', name: '匈牙利语', native: 'Magyar' },
  { code: 'ro', name: '罗马尼亚语', native: 'Română' },
  { code: 'el', name: '希腊语', native: 'Ελληνικά' },
  { code: 'he', name: '希伯来语', native: 'עברית' },
  { code: 'id', name: '印尼语', native: 'Bahasa Indonesia' },
  { code: 'ms', name: '马来语', native: 'Bahasa Melayu' },
  { code: 'bn', name: '孟加拉语', native: 'বাংলা' },
  { code: 'fa', name: '波斯语', native: 'فارسی' },
  { code: 'sw', name: '斯瓦希里语', native: 'Kiswahili' },
  { code: 'tl', name: '菲律宾语', native: 'Filipino' }
];

// ============ 默认设置 ============

const DEFAULT_SETTINGS = {
  engine: 'deepseek',
  targetLang: 'zh-CN',
  sourceLang: 'auto',
  translationStyle: 'henan',
  mode: 'immersion', // 'bilingual' | 'immersion'
  enabled: true,
  pageTranslationEnabled: true,
  disabledHosts: [],
  selectionTranslationEnabled: true,
  commentTranslationEnabled: true,
  uiLanguage: 'zh-CN', // 'zh-CN' | 'en'
  modelSelections: {},
  codexReasoningEffort: '',
  bilingualStyle: 'below', // 'below' | 'side'
  fontSize: '14px',
  translationColor: '#2563eb'
};

// ============ Service Worker 生命周期 ============

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS });
    console.log('AI 智能翻译插件已安装');
  }
  await migrateLegacyApiKeys();
});

migrateLegacyApiKeys().catch(error => {
  console.warn('API Key 迁移失败:', error.message);
});

if (chrome.storage.local.setAccessLevel) {
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(error => {
    console.warn('本机密钥存储访问级别设置失败:', error.message);
  });
}

// ============ 消息处理 ============

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse).catch(err => sendResponse({
    error: err.message,
    code: err.code || 'UNKNOWN_ERROR'
  }));
  return true; // 保持消息通道开放以进行异步响应
});

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'translation-stream') return;
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());
  const send = message => {
    if (controller.signal.aborted) return;
    try {
      port.postMessage(message);
    } catch {
      controller.abort();
    }
  };

  function translate(message) {
    port.onMessage.removeListener(translate);
    handleTranslate(message, controller.signal, text => send({ type: 'partial', text })).then(
      result => send({ type: 'complete', ...result }),
      error => send({ type: 'error', error: error.message, code: error.code })
    );
  }
  port.onMessage.addListener(translate);
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'translate':
      return await withTranslationRequest(message, sender, signal => handleTranslate(message, signal));
    case 'translateBatch':
      return await withTranslationRequest(message, sender, signal => handleTranslateBatch(message, signal, sender));
    case 'cancelTranslation': {
      const key = getTranslationRequestKey(message, sender);
      activeTranslationRequests.get(key)?.abort();
      return { success: true };
    }
    case 'getSettings':
      return await getSettings(message.includeGlossary !== false);
    case 'clearTranslationCache':
      await clearTranslationCache();
      await invalidateSelectionCaches();
      return { success: true };
    case 'saveSettings':
      return await saveSettings(message.settings);
    case 'setDisabledHost':
      return await saveSettings({}, message);
    case 'saveApiKey':
      return await saveApiKey(message.engineId, message.apiKey);
    case 'deleteApiKey':
      return await deleteApiKey(message.engineId);
    case 'saveCustomProvider':
      return await saveCustomProvider(message.provider);
    case 'deleteCustomProvider':
      return await deleteCustomProvider(message.engineId);
    case 'updateActionStatus':
      return await updateActionStatus(message, sender.tab?.id);
    case 'getLanguages':
      return { languages: LANGUAGES };
    case 'getEngineInfo':
      return { engines: await getAllEngines(), protocols: getProtocolOptions() };
    case 'refreshCodexModels':
      return await refreshCodexModels();
    case 'openOptions':
      chrome.runtime.openOptionsPage();
      return { success: true };
    default:
      return { error: '未知消息类型' };
  }
}

class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

// ============ 扩展图标状态 ============

async function updateActionStatus({ status, translatedCount }, tabId) {
  if (!tabId) return { success: false };

  const nextState = { status, translatedCount: translatedCount || 0 };
  actionStates.set(tabId, nextState);
  if (status !== 'translating') {
    stopActionAnimation(tabId);
  }

  // 按标签页串行更新，避免较早的“翻译中”在完成状态之后恢复动画。
  const previousUpdate = actionStatusUpdates.get(tabId) || Promise.resolve();
  const update = previousUpdate.catch(() => {}).then(async () => {
    if (actionStates.get(tabId) !== nextState) return;

    if (status === 'translating') {
      await Promise.all([
        chrome.action.setPopup({ tabId, popup: '' }),
        chrome.action.setTitle({ tabId, title: 'AI 智能翻译：翻译中，点击停止' })
      ]);
      if (actionStates.get(tabId) === nextState) {
        startActionAnimation(tabId);
      }
      return;
    }

    const badge = getBadgeInfo(status, translatedCount);
    await Promise.all([
      chrome.action.setPopup({ tabId, popup: ACTION_POPUP }),
      chrome.action.setBadgeText({ tabId, text: badge.text }),
      chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color }),
      chrome.action.setTitle({ tabId, title: badge.title })
    ]);
  });
  actionStatusUpdates.set(tabId, update);

  try {
    await update;
    return { success: true };
  } finally {
    if (actionStatusUpdates.get(tabId) === update) {
      actionStatusUpdates.delete(tabId);
    }
  }
}

function getBadgeInfo(status, translatedCount = 0) {
  switch (status) {
    case 'translating':
      return {
        text: '翻',
        color: '#f59e0b',
        title: 'AI 智能翻译：翻译中'
      };
    case 'translated':
      return {
        text: translatedCount > 0 ? String(Math.min(translatedCount, 99)) : '✓',
        color: '#16a34a',
        title: translatedCount > 0
          ? `AI 智能翻译：已翻译 ${translatedCount} 段`
          : 'AI 智能翻译：已翻译'
      };
    case 'stopped':
      return {
        text: '停',
        color: '#64748b',
        title: 'AI 智能翻译：已停止'
      };
    case 'error':
      return {
        text: '!',
        color: '#dc2626',
        title: 'AI 智能翻译：翻译失败'
      };
    default:
      return {
        text: '',
        color: '#64748b',
        title: 'AI 智能翻译'
      };
  }
}

function startActionAnimation(tabId) {
  if (actionAnimations.has(tabId) || actionStates.get(tabId)?.status !== 'translating') return;

  let frameIndex = 0;
  const applyFrame = () => {
    if (actionStates.get(tabId)?.status !== 'translating') {
      stopActionAnimation(tabId);
      return;
    }
    const frame = TRANSLATING_BADGE_FRAMES[frameIndex % TRANSLATING_BADGE_FRAMES.length];
    frameIndex++;
    chrome.action.setBadgeText({ tabId, text: frame.text }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: frame.color }).catch(() => {});
    chrome.action.setTitle({ tabId, title: 'AI 智能翻译：翻译中，点击停止' }).catch(() => {});
  };

  applyFrame();
  actionAnimations.set(tabId, setInterval(applyFrame, 500));
}

function stopActionAnimation(tabId) {
  const timer = actionAnimations.get(tabId);
  if (timer) {
    clearInterval(timer);
    actionAnimations.delete(tabId);
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    updateActionStatus({ status: 'ready' }, tabId).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  stopActionAnimation(tabId);
  actionStates.delete(tabId);
  actionStatusUpdates.delete(tabId);
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;

  const state = actionStates.get(tab.id) || {};
  let isTranslating = state.status === 'translating';
  let translatedCount = state.translatedCount || 0;

  if (!isTranslating) {
    try {
      const tabStatus = await chrome.tabs.sendMessage(tab.id, { type: 'getStatus' });
      isTranslating = tabStatus?.isTranslating === true;
      translatedCount = tabStatus?.translatedCount || translatedCount;
    } catch (err) {
      isTranslating = false;
    }
  }

  if (!isTranslating) {
    await chrome.action.setPopup({ tabId: tab.id, popup: ACTION_POPUP });
    return;
  }

  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'stopTranslation' });
    await updateActionStatus({
      status: translatedCount > 0 ? 'stopped' : 'ready',
      translatedCount
    }, tab.id);
  } catch (err) {
    await updateActionStatus({ status: 'error' }, tab.id);
  }
});

// ============ 翻译处理 ============

function getTranslationRequestKey(message, sender) {
  if (typeof message.requestId !== 'string' || !message.requestId || message.requestId.length > 200) {
    return null;
  }
  // 取消仅作用于发起请求的页面 / 扩展页面，避免其他标签页误取消。
  return JSON.stringify([
    sender.id, sender.tab?.id, sender.frameId,
    sender.documentId || sender.url, message.requestId
  ]);
}

async function withTranslationRequest(message, sender, operation) {
  const key = getTranslationRequestKey(message, sender);
  const controller = new AbortController();
  if (key) activeTranslationRequests.set(key, controller);
  try {
    return await operation(controller.signal);
  } finally {
    if (key && activeTranslationRequests.get(key) === controller) {
      activeTranslationRequests.delete(key);
    }
  }
}

async function withTranslationActivity(operation) {
  // 只在有实际模型请求时维持后台活动，不能依赖图标动画维持 Service Worker。
  // 请求已有超时控制，成功、失败或超时后均清除此计时器；不产生模型请求。
  const activityTimer = setInterval(() => {
    chrome.runtime.getPlatformInfo().catch(() => {});
  }, 20000);
  try {
    return await operation();
  } finally {
    clearInterval(activityTimer);
  }
}

function getTranslationModelOptions(provider, model, settings) {
  if (provider.id !== CODEX_LOCAL_ID) return { model };
  return {
    model: getCodexModel(provider, model)?.id || model,
    reasoningEffort: getCodexEffort(provider, model, settings.codexReasoningEffort),
    timeoutMs: CODEX_TIMEOUT_MS
  };
}

async function getTranslationConfig({ engineId, targetLang, sourceLang, translationContext }, settings) {
  const engine = engineId || settings.engine;
  const target = targetLang || settings.targetLang;
  const source = sourceLang || settings.sourceLang;
  const [provider, secrets, glossaryText] = await Promise.all([getProviderById(engine), getProviderSecrets(), getGlossary()]);
  if (!provider) throw new Error(`未找到翻译服务: ${engine}`);

  const apiKey = engine === CODEX_LOCAL_ID ? '' : secrets[engine] || '';
  const configuredModel = settings.modelSelections?.[engine] || provider.defaultModel;
  const { model, ...modelOptions } = getTranslationModelOptions(provider, configuredModel, settings);
  const translationStyle = settings.translationStyle;
  const context = translationContext === 'ui' ? 'ui' : 'body';
  // 持久化前只保留哈希，更换服务、密钥、模型或提示词时重新查找。
  const cachePrefix = [
    TRANSLATION_PROMPT_VERSION, provider.id, provider.protocol, provider.endpoint,
    provider.authType, apiKey, model, target, source, translationStyle, context,
    modelOptions.reasoningEffort || ''
  ];
  const glossary = parseGlossary(glossaryText);
  return {
    args: [provider, target, source, apiKey, model],
    modelOptions: { ...modelOptions, translationStyle, translationContext: context },
    getTextOptions(text) {
      const glossaryMatches = matchGlossary(text, glossary);
      const context = [...cachePrefix, text];
      if (glossaryMatches.length) context.push(glossaryMatches);
      return { context, glossaryMatches };
    }
  };
}

async function handleTranslate(message, signal, onUpdate) {
  const { text, selection, bypassCache } = message;
  const settings = await getInternalSettings();
  const { args, modelOptions, getTextOptions } = await getTranslationConfig(message, settings);
  const { context, glossaryMatches } = getTextOptions(text);
  const waitMs = selection === true && !modelOptions.timeoutMs ? 25000 : undefined;
  const result = await withTranslationCache({
    context,
    signal,
    onUpdate,
    waitMs,
    bypassCache: bypassCache === true,
    refreshCache: selection === true && bypassCache === true
  }, (sharedSignal, publish) => withTranslationActivity(() =>
    translateText(text, ...args, {
      ...modelOptions,
      glossaryMatches,
      signal: sharedSignal,
      onUpdate: publish
    })
  ));
  return { translation: result };
}

async function handleTranslateBatch(message, signal, sender) {
  const { texts, bypassCache } = message;
  const settings = await getInternalSettings();
  if (settings.pageTranslationEnabled === false) {
    throw new AppError('PAGE_TRANSLATION_DISABLED', '整页翻译已关闭，请先打开整页翻译开关');
  }
  const { args, modelOptions, getTextOptions } = await getTranslationConfig(message, settings);
  const rows = texts.map(getTextOptions);
  let rateLimited = false;
  const results = await withTranslationBatchCache({
    contexts: rows.map(row => row.context),
    signal,
    bypassCache: bypassCache === true
  }, (indices, sharedSignal) => withTranslationActivity(() =>
    translateBatch(indices.map(index => texts[index]), ...args, {
      ...modelOptions,
      glossaryMatches: indices.map(index => rows[index].glossaryMatches),
      signal: sharedSignal,
      onRateLimit: () => {
        if (rateLimited) return;
        rateLimited = true;
        if (sender.tab?.id !== undefined && Number.isSafeInteger(message.runId)) {
          chrome.tabs.sendMessage(sender.tab.id, { type: 'translationRateLimited', runId: message.runId }, {
            documentId: sender.documentId
          }).catch(() => {});
        }
      }
    })
  ));
  return { translations: results, rateLimited };
}

// ============ 设置管理 ============

async function getGlossary() {
  const data = await chrome.storage.local.get(GLOSSARY_KEY);
  return typeof data[GLOSSARY_KEY] === 'string' ? data[GLOSSARY_KEY] : '';
}

async function invalidateSelectionCaches() {
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(tabs.filter(tab => tab.id !== undefined).map(tab =>
    chrome.tabs.sendMessage(tab.id, { type: 'invalidateSelectionCache' })
  ));
}

function normalizeHostname(value) {
  if (typeof value !== 'string') return '';
  const input = value.trim().toLowerCase();
  if (!input || /[\s/\\?#@]/.test(input) || (input.includes(':') && !input.endsWith(']'))) return '';
  try {
    return new URL(`http://${input}`).hostname.replace(/\.$/, '');
  } catch {
    return '';
  }
}

function normalizeDisabledHosts(hosts) {
  if (!Array.isArray(hosts)) return [];
  const result = [];
  let bytes = 2;
  for (const host of new Set(hosts.map(normalizeHostname).filter(Boolean))) {
    bytes += host.length + 3;
    if (result.length >= MAX_DISABLED_HOSTS || bytes > MAX_DISABLED_HOST_BYTES) break;
    result.push(host);
  }
  return result;
}

async function getSettings(includeGlossary = true) {
  const settings = await getInternalSettings();
  const providers = await getAllEngines();
  const secrets = await getProviderSecrets();
  const configuredProviderIds = providers
    .filter(provider => provider.id === CODEX_LOCAL_ID
      ? provider.codexModels.length > 0
      : provider.requiresApiKey === false || Boolean(secrets[provider.id]))
    .map(provider => provider.id);
  const activeProvider = providers.find(provider => provider.id === settings.engine);
  const effectiveSettings = activeProvider
    ? settings
    : { ...settings, engine: DEFAULT_SETTINGS.engine };
  return {
    ...effectiveSettings,
    ...(includeGlossary ? { glossary: await getGlossary() } : {}),
    configuredProviderIds,
    activeProviderConfigured: configuredProviderIds.includes(effectiveSettings.engine)
  };
}

async function getInternalSettings() {
  await migrateLegacyApiKeys();
  const data = await chrome.storage.sync.get('settings');
  const storedSettings = data.settings || {};
  const modelSelections = {
    ...DEFAULT_SETTINGS.modelSelections,
    ...(storedSettings.modelSelections || {})
  };
  // 官方已停用这两个旧名称；读取旧配置时使用当前 V4 Flash（请求层关闭思考）。
  if (['deepseek-chat', 'deepseek-reasoner'].includes(modelSelections.deepseek)) {
    modelSelections.deepseek = 'deepseek-v4-flash';
  }
  return {
    ...DEFAULT_SETTINGS,
    ...storedSettings,
    disabledHosts: normalizeDisabledHosts(storedSettings.disabledHosts),
    translationStyle: TRANSLATION_STYLES.has(storedSettings.translationStyle)
      ? storedSettings.translationStyle : DEFAULT_SETTINGS.translationStyle,
    modelSelections
  };
}

function saveSettings(newSettings, hostChange) {
  const write = settingsWriteQueue.then(() => applySettings(newSettings, hostChange));
  settingsWriteQueue = write.catch(() => {});
  return write;
}

async function applySettings(newSettings = {}, hostChange) {
  if (newSettings.apiKeys && typeof newSettings.apiKeys === 'object') {
    for (const [engineId, apiKey] of Object.entries(newSettings.apiKeys)) {
      if (apiKey) await saveApiKey(engineId, apiKey, false);
    }
  }

  const current = await getInternalSettings();
  const allowedKeys = [
    'engine', 'targetLang', 'sourceLang', 'mode', 'enabled',
    'pageTranslationEnabled', 'selectionTranslationEnabled', 'commentTranslationEnabled', 'uiLanguage', 'modelSelections',
    'bilingualStyle', 'fontSize', 'translationColor', 'codexReasoningEffort', 'translationStyle'
  ];
  const safeSettings = {};
  for (const key of allowedKeys) {
    if (newSettings[key] !== undefined) safeSettings[key] = newSettings[key];
  }

  if (safeSettings.engine && !(await getProviderById(safeSettings.engine))) {
    return { success: false, error: '选择的翻译服务不存在' };
  }
  if (safeSettings.uiLanguage && !['zh-CN', 'en'].includes(safeSettings.uiLanguage)) {
    return { success: false, error: '不支持的界面语言' };
  }
  if (
    safeSettings.pageTranslationEnabled !== undefined
    && typeof safeSettings.pageTranslationEnabled !== 'boolean'
  ) {
    return { success: false, error: '整页翻译开关值无效' };
  }
  if (
    safeSettings.commentTranslationEnabled !== undefined
    && typeof safeSettings.commentTranslationEnabled !== 'boolean'
  ) {
    return { success: false, error: '评论翻译开关值无效' };
  }
  if (
    safeSettings.selectionTranslationEnabled !== undefined
    && typeof safeSettings.selectionTranslationEnabled !== 'boolean'
  ) {
    return { success: false, error: '划词翻译开关值无效' };
  }

  if (safeSettings.translationStyle !== undefined && !TRANSLATION_STYLES.has(safeSettings.translationStyle)) {
    return { success: false, error: '不支持的译文风格' };
  }
  const merged = { ...current, ...safeSettings };
  if (newSettings.disabledHosts !== undefined) {
    merged.disabledHosts = normalizeDisabledHosts(newSettings.disabledHosts);
  }
  if (hostChange) {
    const hostname = normalizeHostname(hostChange.hostname);
    if (!hostname) return { success: false, error: '网站域名无效' };
    const hosts = current.disabledHosts.filter(host => host !== hostname);
    if (hostChange.disabled) hosts.push(hostname);
    merged.disabledHosts = normalizeDisabledHosts(hosts);
    if (merged.disabledHosts.length !== hosts.length) {
      return { success: false, code: 'DISABLED_HOSTS_LIMIT', error: '网站列表已满' };
    }
  }
  if (safeSettings.pageTranslationEnabled === true && current.pageTranslationEnabled === false) {
    merged.enabled = true;
  }
  if (newSettings.modelSelections) {
    merged.modelSelections = { ...current.modelSelections, ...newSettings.modelSelections };
  }
  await chrome.storage.sync.set({ settings: merged });
  if (typeof newSettings.glossary === 'string' && newSettings.glossary !== await getGlossary()) {
    await chrome.storage.local.set({ [GLOSSARY_KEY]: newSettings.glossary });
    await invalidateSelectionCaches();
  }
  return { success: true, settings: await getSettings(!hostChange) };
}

async function saveApiKey(engineId, apiKey, includeSettings = true) {
  if (!engineId) {
    return { success: false, error: '缺少服务 ID' };
  }

  const provider = await getProviderById(engineId);
  if (!provider) {
    return { success: false, error: '翻译服务不存在' };
  }

  const normalizedKey = String(apiKey || '').trim();
  if (!normalizedKey) {
    return { success: false, error: 'API Key 不能为空' };
  }

  const secrets = await getProviderSecrets();
  secrets[engineId] = normalizedKey;
  await chrome.storage.local.set({ [PROVIDER_SECRETS_KEY]: secrets });
  return includeSettings
    ? { success: true, settings: await getSettings() }
    : { success: true };
}

async function deleteApiKey(engineId) {
  if (!engineId) {
    return { success: false, error: '缺少引擎 ID' };
  }

  const secrets = await getProviderSecrets();
  delete secrets[engineId];
  await chrome.storage.local.set({ [PROVIDER_SECRETS_KEY]: secrets });
  return { success: true, settings: await getSettings() };
}

// ============ 引擎信息 ============

async function getAllEngines() {
  const [customProviders, data] = await Promise.all([
    getCustomProviders(), chrome.storage.local.get(CODEX_MODELS_KEY)
  ]);
  const codexModels = data[CODEX_MODELS_KEY] || [];
  return getAllTranslators(customProviders).map(provider => provider.id === CODEX_LOCAL_ID
    ? { ...provider, codexModels, models: [provider.defaultModel, ...codexModels.map(model => model.id)] }
    : provider);
}

async function refreshCodexModels() {
  const result = await requestLocalCodex({ type: 'models' }, AbortSignal.timeout(20000));
  if (!Array.isArray(result.models) || !result.models.length) throw new Error('Codex 未返回可用的文本模型');
  await chrome.storage.local.set({ [CODEX_MODELS_KEY]: result.models });
  const [engines, settings] = await Promise.all([getAllEngines(), getSettings()]);
  return { engines, settings };
}

async function getProviderById(engineId) {
  const providers = await getAllEngines();
  return providers.find(provider => provider.id === engineId) || null;
}

async function getCustomProviders() {
  const data = await chrome.storage.local.get(CUSTOM_PROVIDERS_KEY);
  return Array.isArray(data[CUSTOM_PROVIDERS_KEY]) ? data[CUSTOM_PROVIDERS_KEY] : [];
}

async function getProviderSecrets() {
  const data = await chrome.storage.local.get(PROVIDER_SECRETS_KEY);
  const secrets = data[PROVIDER_SECRETS_KEY];
  return secrets && typeof secrets === 'object' ? { ...secrets } : {};
}

function getProtocolOptions() {
  return Object.values(PROTOCOLS).map(protocol => ({
    id: protocol.id,
    name: protocol.name,
    defaultAuthType: protocol.defaultAuthType
  }));
}

async function saveCustomProvider(rawProvider = {}) {
  const provider = validateCustomProvider(rawProvider);
  const originPattern = getEndpointOriginPattern(provider.endpoint);
  const hasPermission = await chrome.permissions.contains({ origins: [originPattern] });
  if (!hasPermission) {
    return { success: false, error: `尚未授权访问 ${originPattern}` };
  }

  const customProviders = await getCustomProviders();
  const existingIndex = customProviders.findIndex(item => item.id === provider.id);
  if (existingIndex >= 0) {
    customProviders[existingIndex] = provider;
  } else {
    customProviders.push(provider);
  }
  await chrome.storage.local.set({ [CUSTOM_PROVIDERS_KEY]: customProviders });

  const current = await getInternalSettings();
  await chrome.storage.sync.set({
    settings: {
      ...current,
      modelSelections: {
        ...current.modelSelections,
        [provider.id]: provider.defaultModel
      }
    }
  });

  return {
    success: true,
    provider,
    settings: await getSettings()
  };
}

async function deleteCustomProvider(engineId) {
  const customProviders = await getCustomProviders();
  const provider = customProviders.find(item => item.id === engineId);
  if (!provider) {
    return { success: false, error: '只能删除用户自定义服务' };
  }

  await chrome.storage.local.set({
    [CUSTOM_PROVIDERS_KEY]: customProviders.filter(item => item.id !== engineId)
  });

  const secrets = await getProviderSecrets();
  delete secrets[engineId];
  await chrome.storage.local.set({ [PROVIDER_SECRETS_KEY]: secrets });

  const current = await getInternalSettings();
  const modelSelections = { ...current.modelSelections };
  delete modelSelections[engineId];
  await chrome.storage.sync.set({
    settings: {
      ...current,
      engine: current.engine === engineId ? DEFAULT_SETTINGS.engine : current.engine,
      modelSelections
    }
  });

  return { success: true, settings: await getSettings() };
}

function validateCustomProvider(rawProvider) {
  const id = String(rawProvider.id || `custom-${crypto.randomUUID()}`).trim();
  const name = String(rawProvider.name || '').trim();
  const protocol = String(rawProvider.protocol || 'openai-compatible').trim();
  const endpoint = String(rawProvider.endpoint || '').trim();
  const defaultModel = String(rawProvider.defaultModel || '').trim();
  const authType = String(rawProvider.authType || PROTOCOLS[protocol]?.defaultAuthType || 'bearer');

  if (!/^custom-[a-zA-Z0-9_-]+$/.test(id)) throw new Error('自定义服务 ID 无效');
  if (!name || name.length > 50) throw new Error('服务名称长度应为 1-50 个字符');
  if (!PROTOCOLS[protocol]) throw new Error('不支持的 API 协议');
  if (!AUTH_TYPES.has(authType)) throw new Error('不支持的鉴权方式');
  if (!defaultModel || defaultModel.length > 120) throw new Error('模型 ID 长度应为 1-120 个字符');
  if (!endpoint || endpoint.length > 1000) throw new Error('API Endpoint 无效');

  getEndpointOriginPattern(endpoint);
  return normalizeProvider({
    id,
    name,
    icon: '🔌',
    protocol,
    endpoint,
    authType,
    models: [defaultModel],
    defaultModel,
    builtin: false
  });
}

function getEndpointOriginPattern(endpoint) {
  let url;
  try {
    url = new URL(String(endpoint).replaceAll('{model}', 'model'));
  } catch {
    throw new Error('API Endpoint 格式无效');
  }

  if (url.username || url.password) throw new Error('API Endpoint 不能包含账号或密码');
  const isLocalHttp = url.protocol === 'http:'
    && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('远程服务必须使用 HTTPS；HTTP 仅允许本机地址');
  }

  return `${url.protocol}//${url.hostname}/*`;
}

async function migrateLegacyApiKeys() {
  if (migrationCompleted) return;
  if (migrationPromise) return migrationPromise;

  migrationPromise = (async () => {
    const data = await chrome.storage.sync.get('settings');
    const storedSettings = data.settings || {};
    const legacyKeys = storedSettings.apiKeys;
    if (!legacyKeys || typeof legacyKeys !== 'object') {
      return;
    }

    const secrets = await getProviderSecrets();
    for (const [engineId, apiKey] of Object.entries(legacyKeys)) {
      if (apiKey && !secrets[engineId]) secrets[engineId] = apiKey;
    }
    if (Object.keys(legacyKeys).length > 0) {
      await chrome.storage.local.set({ [PROVIDER_SECRETS_KEY]: secrets });
    }

    const cleanedSettings = { ...storedSettings };
    delete cleanedSettings.apiKeys;
    await chrome.storage.sync.set({ settings: cleanedSettings });
  })();

  try {
    await migrationPromise;
    migrationCompleted = true;
  } finally {
    migrationPromise = null;
  }
}

// ============ 快捷键处理 ============

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  const settings = await getSettings();
  if (settings.pageTranslationEnabled === false) return;

  switch (command) {
    case 'toggle-translate':
      settings.enabled = !settings.enabled;
      await saveSettings({ enabled: settings.enabled });
      chrome.tabs.sendMessage(tab.id, {
        type: settings.enabled ? 'startTranslation' : 'restorePage'
      }).catch(() => {});
      break;

    case 'toggle-bilingual':
      settings.mode = settings.mode === 'bilingual' ? 'immersion' : 'bilingual';
      await saveSettings({ mode: settings.mode });
      chrome.tabs.sendMessage(tab.id, {
        type: 'changeMode',
        mode: settings.mode
      }).catch(() => {});
      break;
  }
});

console.log('AI 智能翻译 Background Service Worker 已启动');
