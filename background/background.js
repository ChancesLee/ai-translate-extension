/**
 * AI 翻译插件 - Background Service Worker
 * 处理 API 调用、消息路由、存储管理
 */

// 静态导入翻译协议与内置服务
import {
  AUTH_TYPES,
  PROTOCOLS,
  getAllTranslators,
  normalizeProvider,
  translateText,
  translateBatch
} from '../lib/translators.js';

const ACTION_POPUP = 'popup/popup.html';
const CUSTOM_PROVIDERS_KEY = 'customProviders';
const PROVIDER_SECRETS_KEY = 'providerSecrets';
const actionStates = new Map();
const actionAnimations = new Map();
let migrationPromise = null;
let migrationCompleted = false;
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
  mode: 'immersion', // 'bilingual' | 'immersion'
  enabled: true,
  selectionTranslationEnabled: true,
  uiLanguage: 'zh-CN', // 'zh-CN' | 'en'
  modelSelections: {},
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
  handleMessage(message, sender).then(sendResponse).catch(err => sendResponse({ error: err.message }));
  return true; // 保持消息通道开放以进行异步响应
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'translate':
      return await handleTranslate(message);
    case 'translateBatch':
      return await handleTranslateBatch(message);
    case 'getSettings':
      return await getSettings();
    case 'saveSettings':
      return await saveSettings(message.settings);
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
    case 'openOptions':
      chrome.runtime.openOptionsPage();
      return { success: true };
    default:
      return { error: '未知消息类型' };
  }
}

// ============ 扩展图标状态 ============

async function updateActionStatus({ status, translatedCount }, tabId) {
  if (!tabId) return { success: false };

  actionStates.set(tabId, { status, translatedCount: translatedCount || 0 });

  if (status === 'translating') {
    await chrome.action.setPopup({ tabId, popup: '' });
    await chrome.action.setTitle({ tabId, title: 'AI 智能翻译：翻译中，点击停止' });
    startActionAnimation(tabId);
    return { success: true };
  }

  stopActionAnimation(tabId);
  await chrome.action.setPopup({ tabId, popup: ACTION_POPUP });

  const badge = getBadgeInfo(status, translatedCount);
  await chrome.action.setBadgeText({ tabId, text: badge.text });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color });
  await chrome.action.setTitle({ tabId, title: badge.title });

  return { success: true };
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
  if (actionAnimations.has(tabId)) return;

  let frameIndex = 0;
  const applyFrame = () => {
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

async function handleTranslate({ text, engineId, targetLang, sourceLang }) {
  const settings = await getInternalSettings();
  const engine = engineId || settings.engine;
  const target = targetLang || settings.targetLang;
  const source = sourceLang || settings.sourceLang;
  const provider = await getProviderById(engine);
  const secrets = await getProviderSecrets();
  const apiKey = secrets[engine] || '';
  const model = settings.modelSelections?.[engine] || provider?.defaultModel;

  if (!provider) {
    throw new Error(`未找到翻译服务: ${engine}`);
  }

  const result = await translateText(text, provider, target, source, apiKey, model);
  return { translation: result };
}

async function handleTranslateBatch({ texts, engineId, targetLang, sourceLang }) {
  const settings = await getInternalSettings();
  const engine = engineId || settings.engine;
  const target = targetLang || settings.targetLang;
  const source = sourceLang || settings.sourceLang;
  const provider = await getProviderById(engine);
  const secrets = await getProviderSecrets();
  const apiKey = secrets[engine] || '';
  const model = settings.modelSelections?.[engine] || provider?.defaultModel;

  if (!provider) {
    throw new Error(`未找到翻译服务: ${engine}`);
  }

  const results = await translateBatch(texts, provider, target, source, apiKey, model);
  return { translations: results };
}

// ============ 设置管理 ============

async function getSettings() {
  const settings = await getInternalSettings();
  const providers = await getAllEngines();
  const secrets = await getProviderSecrets();
  const configuredProviderIds = providers
    .filter(provider => provider.requiresApiKey === false || Boolean(secrets[provider.id]))
    .map(provider => provider.id);
  const activeProvider = providers.find(provider => provider.id === settings.engine);
  const effectiveSettings = activeProvider
    ? settings
    : { ...settings, engine: DEFAULT_SETTINGS.engine };
  const effectiveProvider = activeProvider
    || providers.find(provider => provider.id === DEFAULT_SETTINGS.engine);

  return {
    ...effectiveSettings,
    configuredProviderIds,
    activeProviderConfigured: effectiveProvider
      ? effectiveProvider.requiresApiKey === false || configuredProviderIds.includes(effectiveProvider.id)
      : false
  };
}

async function getInternalSettings() {
  await migrateLegacyApiKeys();
  const data = await chrome.storage.sync.get('settings');
  const storedSettings = data.settings || {};
  return {
    ...DEFAULT_SETTINGS,
    ...storedSettings,
    modelSelections: {
      ...DEFAULT_SETTINGS.modelSelections,
      ...(storedSettings.modelSelections || {})
    }
  };
}

async function saveSettings(newSettings = {}) {
  if (newSettings.apiKeys && typeof newSettings.apiKeys === 'object') {
    for (const [engineId, apiKey] of Object.entries(newSettings.apiKeys)) {
      if (apiKey) await saveApiKey(engineId, apiKey, false);
    }
  }

  const current = await getInternalSettings();
  const allowedKeys = [
    'engine', 'targetLang', 'sourceLang', 'mode', 'enabled',
    'selectionTranslationEnabled', 'uiLanguage', 'modelSelections',
    'bilingualStyle', 'fontSize', 'translationColor'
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
    safeSettings.selectionTranslationEnabled !== undefined
    && typeof safeSettings.selectionTranslationEnabled !== 'boolean'
  ) {
    return { success: false, error: '划词翻译开关值无效' };
  }

  const merged = { ...current, ...safeSettings };
  if (newSettings.modelSelections) {
    merged.modelSelections = { ...current.modelSelections, ...newSettings.modelSelections };
  }
  await chrome.storage.sync.set({ settings: merged });
  return { success: true, settings: await getSettings() };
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
  const customProviders = await getCustomProviders();
  return getAllTranslators(customProviders);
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
