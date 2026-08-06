/**
 * AI 智能翻译 - Popup Script
 */

const POPUP_I18N = {
  'zh-CN': {
    documentTitle: 'AI 智能翻译',
    appName: 'AI 智能翻译',
    appSubtitle: '多引擎 · 双语对照',
    openSettings: '打开设置',
    settings: '设置',
    sourceLanguage: '源语言',
    targetLanguage: '目标语言',
    automaticDetection: '自动检测',
    simplifiedChinese: '简体中文',
    traditionalChinese: '繁体中文',
    translationEngine: '翻译引擎',
    modelVersion: '模型版本',
    translationMode: '翻译模式',
    bilingualMode: '双语对照',
    immersionMode: '沉浸式',
    startTranslation: '开始翻译',
    translating: '翻译中...',
    translatingNow: '正在翻译...',
    stopTranslation: '停止翻译',
    restoreOriginal: '恢复原始',
    idle: '待命中',
    configureApiKeyWarning: '请先在设置页面配置 API Key',
    goToSettings: '前往设置',
    initializationFailed: '初始化失败',
    providerKeyRequired: '请先配置 {name} 的 API Key',
    translatedCount: '已翻译 {count} 段',
    configureApiKeyFirst: '请先配置 API Key',
    currentWindowTranslatedCount: '当前窗口已翻译 {count} 段',
    currentWindowTranslated: '当前窗口已翻译',
    refreshToView: '请刷新页面查看',
    failed: '失败：{error}',
    translationStopped: '已停止翻译',
    stopFailed: '停止失败',
    originalRestored: '已恢复原始',
    restoreFailed: '恢复失败'
  },
  en: {
    documentTitle: 'AI Translator',
    appName: 'AI Translator',
    appSubtitle: 'Multi-engine · Bilingual',
    openSettings: 'Open settings',
    settings: 'Settings',
    sourceLanguage: 'Source Language',
    targetLanguage: 'Target Language',
    automaticDetection: 'Auto Detect',
    simplifiedChinese: 'Simplified Chinese',
    traditionalChinese: 'Traditional Chinese',
    translationEngine: 'Translation Provider',
    modelVersion: 'Model Version',
    translationMode: 'Translation Mode',
    bilingualMode: 'Bilingual',
    immersionMode: 'Immersive',
    startTranslation: 'Translate Page',
    translating: 'Translating...',
    translatingNow: 'Translating...',
    stopTranslation: 'Stop Translation',
    restoreOriginal: 'Restore Original',
    idle: 'Ready',
    configureApiKeyWarning: 'Configure an API key in Settings first',
    goToSettings: 'Open Settings',
    initializationFailed: 'Initialization failed',
    providerKeyRequired: 'Configure an API key for {name}',
    translatedCount: '{count} sections translated',
    configureApiKeyFirst: 'Configure an API key first',
    currentWindowTranslatedCount: '{count} sections translated in this window',
    currentWindowTranslated: 'Current window translated',
    refreshToView: 'Refresh the page to view the result',
    failed: 'Failed: {error}',
    translationStopped: 'Translation stopped',
    stopFailed: 'Failed to stop translation',
    originalRestored: 'Original content restored',
    restoreFailed: 'Failed to restore original content'
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  // ============ DOM 元素 ============
  const sourceLangSelect = document.getElementById('sourceLang');
  const targetLangSelect = document.getElementById('targetLang');
  const engineList = document.getElementById('engineList');
  const modelSelect = document.getElementById('modelSelect');
  const translateBtn = document.getElementById('translateBtn');
  const stopBtn = document.getElementById('stopBtn');
  const restoreBtn = document.getElementById('restoreBtn');
  const modeBilingual = document.getElementById('modeBilingual');
  const modeImmersion = document.getElementById('modeImmersion');
  const statusBar = document.getElementById('statusBar');
  const statusDot = statusBar.querySelector('.status-dot');
  const statusText = statusBar.querySelector('.status-text');
  const apiKeyWarning = document.getElementById('apiKeyWarning');
  const apiKeyWarningText = document.getElementById('apiKeyWarningText');
  const goSettingsBtn = document.getElementById('goSettingsBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const translateBtnLabel = document.getElementById('translateBtnLabel');

  // ============ 状态 ============
  let settings = {};
  let engines = [];
  let uiLanguage = 'zh-CN';
  let isTranslating = false;
  let statusPollTimer = null;
  let translationRequestId = 0;

  function t(key, replacements = {}) {
    const dictionary = POPUP_I18N[uiLanguage] || POPUP_I18N['zh-CN'];
    const fallback = POPUP_I18N['zh-CN'][key] || key;
    return String(dictionary[key] || fallback).replace(/\{(\w+)\}/g, (_, name) => replacements[name] ?? '');
  }

  function applyTranslations() {
    document.documentElement.lang = uiLanguage;
    document.querySelectorAll('[data-i18n]').forEach(element => {
      element.textContent = t(element.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach(element => {
      element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
    });
    document.title = t('documentTitle');
  }

  // ============ 初始化 ============
  async function init() {
    try {
      await cleanupLegacyPageUi();

      // 获取设置
      const settingsRes = await chrome.runtime.sendMessage({ type: 'getSettings' });
      if (settingsRes && !settingsRes.error) {
        settings = settingsRes;
      }
      uiLanguage = settings.uiLanguage === 'en' ? 'en' : 'zh-CN';
      applyTranslations();

      // 获取引擎信息
      const engineRes = await chrome.runtime.sendMessage({ type: 'getEngineInfo' });
      if (engineRes?.engines) {
        engines = engineRes.engines;
      }

      // 渲染引擎列表
      renderEngines();
      renderModelDropdown();

      // 设置当前值
      sourceLangSelect.value = settings.sourceLang || 'auto';
      targetLangSelect.value = settings.targetLang || 'zh-CN';

      // 设置模式（默认为沉浸式）
      if (settings.mode === 'bilingual') {
        modeBilingual.classList.add('active');
        modeImmersion.classList.remove('active');
      } else {
        modeImmersion.classList.add('active');
        modeBilingual.classList.remove('active');
      }

      // 检查 API Key
      checkApiKey();

      // 检查当前标签页状态
      await checkTabStatus();
    } catch (err) {
      console.error('Popup: 初始化失败', err);
      updateStatus('error', t('initializationFailed'));
    }
  }

  async function cleanupLegacyPageUi() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          document.querySelectorAll('.ai-translate-toolbar, .ai-translate-progress').forEach(el => el.remove());
        }
      });
    } catch (err) {
      // 某些浏览器内置页面不允许脚本注入，忽略即可。
    }
  }

  // ============ 渲染引擎列表 ============
  function renderEngines() {
    engineList.replaceChildren();
    engines.forEach(engine => {
      const item = document.createElement('div');
      item.className = `engine-item ${settings.engine === engine.id ? 'selected' : ''}`.trim();
      item.dataset.engine = engine.id;
      item.title = engine.name;

      const icon = document.createElement('span');
      icon.className = 'engine-icon';
      icon.dataset.provider = engine.id;
      if (engine.iconPath) {
        const image = document.createElement('img');
        image.className = 'provider-logo';
        image.src = chrome.runtime.getURL(engine.iconPath);
        image.alt = '';
        icon.append(image);
      } else {
        icon.innerHTML = `
          <svg class="ui-icon generic-provider-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0z"></path>
            <path d="M12 16v5"></path>
          </svg>
        `;
      }
      const name = document.createElement('span');
      name.className = 'engine-name';
      name.textContent = engine.name;
      const checkMark = document.createElement('span');
      checkMark.className = 'check-mark';
      checkMark.innerHTML = `
        <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m5 12 4 4L19 6"></path>
        </svg>
      `;
      item.append(icon, name, checkMark);
      engineList.append(item);
    });

    // 绑定点击事件
    engineList.querySelectorAll('.engine-item').forEach(item => {
      item.addEventListener('click', async () => {
        const engineId = item.dataset.engine;
        settings.engine = engineId;
        const response = await chrome.runtime.sendMessage({
          type: 'saveSettings',
          settings: { engine: engineId }
        });
        settings = response?.settings || settings;
        renderEngines();
        renderModelDropdown();
        checkApiKey();
      });
    });
  }

  // ============ 渲染模型下拉 ============
  function renderModelDropdown() {
    const engineId = settings.engine;
    const engine = engines.find(e => e.id === engineId);
    if (!engine) return;

    const selectedModel = settings.modelSelections?.[engineId] || engine.defaultModel;
    const models = [...new Set([selectedModel, ...(engine.models || [])].filter(Boolean))];
    modelSelect.replaceChildren();
    models.forEach(model => {
      const option = document.createElement('option');
      option.value = model;
      option.textContent = model;
      option.selected = model === selectedModel;
      modelSelect.append(option);
    });
  }

  // ============ 检查 API Key ============
  function checkApiKey() {
    const currentEngine = settings.engine;
    const hasKey = isProviderConfigured(currentEngine);

    if (hasKey) {
      apiKeyWarning.classList.add('hidden');
    } else {
      const engineInfo = engines.find(e => e.id === currentEngine);
      if (apiKeyWarningText) {
        apiKeyWarningText.textContent =
          t('providerKeyRequired', { name: engineInfo?.name || currentEngine });
      }
      apiKeyWarning.classList.remove('hidden');
    }
  }

  function isProviderConfigured(engineId) {
    const engine = engines.find(item => item.id === engineId);
    return engine?.requiresApiKey === false
      || settings.configuredProviderIds?.includes(engineId);
  }

  // ============ 检查标签页状态 ============
  async function checkTabStatus() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      const response = await chrome.tabs.sendMessage(tab.id, { type: 'getStatus' });
      if (response) {
        setTranslationControls(response.isTranslating);
        if (response.isTranslating) {
          updateStatus('translating', t('translating'));
        } else if (response.translatedCount > 0) {
          updateStatus('ready', t('translatedCount', { count: response.translatedCount }));
        }
      }
    } catch (err) {
      // 标签页可能无法访问
      updateStatus('ready', t('idle'));
    }
  }

  // ============ 更新状态 ============
  function updateStatus(state, text) {
    statusDot.className = 'status-dot';
    if (state === 'translating') statusDot.classList.add('translating');
    if (state === 'error') statusDot.classList.add('error');
    statusText.textContent = text;
  }

  function setTranslationControls(translating) {
    isTranslating = translating;
    translateBtn.disabled = translating;
    translateBtn.classList.toggle('translating', translating);
    if (translateBtnLabel) {
      translateBtnLabel.textContent = translating
        ? t('translating')
        : t('startTranslation');
    }
    stopBtn.classList.toggle('hidden', !translating);
  }

  function clearStatusPolling() {
    if (statusPollTimer) {
      clearInterval(statusPollTimer);
      statusPollTimer = null;
    }
  }

  // ============ 翻译按钮 ============
  translateBtn.addEventListener('click', async () => {
    if (isTranslating) return;

    // 检查 API Key
    const currentEngine = settings.engine;
    const hasKey = isProviderConfigured(currentEngine);
    if (!hasKey) {
      updateStatus('error', t('configureApiKeyFirst'));
      return;
    }

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      // 保存设置
      await chrome.runtime.sendMessage({
        type: 'saveSettings',
        settings: {
          targetLang: targetLangSelect.value,
          sourceLang: sourceLangSelect.value,
          mode: modeBilingual.classList.contains('active') ? 'bilingual' : 'immersion'
        }
      });

      // 发送翻译命令
      updateStatus('translating', t('translatingNow'));
      setTranslationControls(true);
      clearStatusPolling();
      const requestId = ++translationRequestId;

      await chrome.tabs.sendMessage(tab.id, {
        type: 'startTranslation',
        options: {
          engine: settings.engine,
          targetLang: targetLangSelect.value,
          sourceLang: sourceLangSelect.value,
          mode: modeBilingual.classList.contains('active') ? 'bilingual' : 'immersion',
          providerConfigured: isProviderConfigured(settings.engine)
        }
      });

      if (requestId !== translationRequestId) {
        return;
      }

      // 轮询状态
      statusPollTimer = setInterval(async () => {
        try {
          const res = await chrome.tabs.sendMessage(tab.id, { type: 'getStatus' });
          if (requestId !== translationRequestId) {
            clearStatusPolling();
            return;
          }

          if (res && !res.isTranslating) {
            clearStatusPolling();
            setTranslationControls(false);

            if (res.translatedCount > 0) {
              updateStatus('ready', t('currentWindowTranslatedCount', { count: res.translatedCount }));
            } else {
              updateStatus('ready', t('currentWindowTranslated'));
            }
          }
        } catch {
          clearStatusPolling();
          setTranslationControls(false);
          updateStatus('ready', t('refreshToView'));
        }
      }, 1000);
    } catch (err) {
      if (!isTranslating) {
        return;
      }

      console.error('Popup: 翻译失败', err);
      updateStatus('error', t('failed', { error: err.message }));
      clearStatusPolling();
      setTranslationControls(false);
    }
  });

  // ============ 停止按钮 ============
  stopBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      translationRequestId++;
      clearStatusPolling();
      await chrome.tabs.sendMessage(tab.id, { type: 'stopTranslation' });
      setTranslationControls(false);
      updateStatus('ready', t('translationStopped'));
    } catch (err) {
      console.error('Popup: 停止失败', err);
      updateStatus('error', t('stopFailed'));
    }
  });

  // ============ 恢复按钮 ============
  restoreBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      translationRequestId++;
      clearStatusPolling();
      await chrome.tabs.sendMessage(tab.id, { type: 'restorePage' });
      setTranslationControls(false);
      updateStatus('ready', t('originalRestored'));
    } catch (err) {
      console.error('Popup: 恢复失败', err);
      updateStatus('error', t('restoreFailed'));
    }
  });

  // ============ 模式切换 ============
  modeBilingual.addEventListener('click', () => {
    modeBilingual.classList.add('active');
    modeImmersion.classList.remove('active');
    chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: { mode: 'bilingual' }
    });
  });

  modeImmersion.addEventListener('click', () => {
    modeImmersion.classList.add('active');
    modeBilingual.classList.remove('active');
    chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: { mode: 'immersion' }
    });
  });

  // ============ 设置按钮 ============
  settingsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  goSettingsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // ============ 语言选择变化 ============
  sourceLangSelect.addEventListener('change', async () => {
    await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: { sourceLang: sourceLangSelect.value }
    });
  });

  targetLangSelect.addEventListener('change', async () => {
    await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: { targetLang: targetLangSelect.value }
    });
  });

  // ============ 模型选择变化 ============
  modelSelect.addEventListener('change', async () => {
    const engineId = settings.engine;
    const response = await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: { modelSelections: { [engineId]: modelSelect.value } }
    });
    settings = response?.settings || settings;
  });

  // ============ 启动 ============
  init();
});
