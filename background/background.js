/**
 * AI 翻译插件 - Background Service Worker
 * 处理 API 调用、消息路由、存储管理
 */

// 静态导入翻译引擎模块
import { translateText, translateBatch } from '../lib/translators.js';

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
  apiKeys: {},
  modelSelections: {},
  bilingualStyle: 'below', // 'below' | 'side'
  fontSize: '14px',
  translationColor: '#2563eb'
};

// ============ Service Worker 生命周期 ============

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.storage.sync.set({ settings: DEFAULT_SETTINGS }, () => {
      console.log('AI 智能翻译插件已安装');
    });
  }
});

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
    case 'deleteApiKey':
      return await deleteApiKey(message.engineId);
    case 'getLanguages':
      return { languages: LANGUAGES };
    case 'getEngineInfo':
      return { engines: getAllEngines() };
    case 'openOptions':
      chrome.runtime.openOptionsPage();
      return { success: true };
    default:
      return { error: '未知消息类型' };
  }
}

// ============ 翻译处理 ============

async function handleTranslate({ text, engineId, targetLang, sourceLang }) {
  const settings = await getSettings();
  const engine = engineId || settings.engine;
  const target = targetLang || settings.targetLang;
  const source = sourceLang || settings.sourceLang;
  const apiKey = settings.apiKeys?.[engine];
  const model = settings.modelSelections?.[engine];

  const result = await translateText(text, engine, target, source, apiKey, model);
  return { translation: result };
}

async function handleTranslateBatch({ texts, engineId, targetLang, sourceLang }) {
  const settings = await getSettings();
  const engine = engineId || settings.engine;
  const target = targetLang || settings.targetLang;
  const source = sourceLang || settings.sourceLang;
  const apiKey = settings.apiKeys?.[engine];
  const model = settings.modelSelections?.[engine];

  const results = await translateBatch(texts, engine, target, source, apiKey, model);
  return { translations: results };
}

// ============ 设置管理 ============

async function getSettings() {
  const data = await chrome.storage.sync.get('settings');
  return { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
}

async function saveSettings(newSettings) {
  const current = await getSettings();
  const merged = { ...current, ...newSettings };
  // 深层合并 apiKeys
  if (newSettings.apiKeys) {
    merged.apiKeys = { ...current.apiKeys, ...newSettings.apiKeys };
  }
  if (newSettings.modelSelections) {
    merged.modelSelections = { ...current.modelSelections, ...newSettings.modelSelections };
  }
  await chrome.storage.sync.set({ settings: merged });
  return { success: true, settings: merged };
}

async function deleteApiKey(engineId) {
  if (!engineId) {
    return { success: false, error: '缺少引擎 ID' };
  }

  const current = await getSettings();
  const apiKeys = { ...current.apiKeys };
  delete apiKeys[engineId];

  const merged = { ...current, apiKeys };
  await chrome.storage.sync.set({ settings: merged });
  return { success: true, settings: merged };
}

// ============ 引擎信息 ============

function getAllEngines() {
  return [
    {
      id: 'deepseek',
      name: 'DeepSeek',
      icon: '🧠',
      models: ['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'],
      defaultModel: 'deepseek-v4-flash',
      apiKeyURL: 'https://platform.deepseek.com/api_keys',
      pricing: '¥1/百万tokens'
    },
    {
      id: 'openai',
      name: 'OpenAI',
      icon: '🤖',
      models: ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'o4-mini'],
      defaultModel: 'gpt-4o-mini',
      apiKeyURL: 'https://platform.openai.com/api-keys',
      pricing: '$2.50/百万tokens'
    },
    {
      id: 'claude',
      name: 'Claude',
      icon: '🧠',
      models: ['claude-sonnet-4-6', 'claude-haiku-4-5', 'claude-opus-4-8'],
      defaultModel: 'claude-haiku-4-5',
      apiKeyURL: 'https://console.anthropic.com/keys',
      pricing: '$3/百万tokens'
    },
    {
      id: 'gemini',
      name: 'Gemini',
      icon: '✨',
      models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
      defaultModel: 'gemini-2.5-flash',
      apiKeyURL: 'https://aistudio.google.com/apikey',
      pricing: '免费额度可用'
    }
  ];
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
