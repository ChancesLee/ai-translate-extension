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
    pageTranslation: '整页翻译',
    pageTranslationHint: '关闭后恢复原文，不影响划词翻译。',
    pageTranslationOff: '整页翻译已关闭',
    pageTranslationSaveFailed: '保存整页翻译开关失败，请重试',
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
    restoreFailed: '恢复失败',
    fullAccess: '全功能使用时长',
    trialNotStarted: '体验未开始',
    trialActive: '体验中',
    lifetimeActive: '永久版',
    lifetimeTime: '永久',
    accessExpired: '已锁定',
    trialStartsOnFirstTranslation: '首次翻译后开始 2 小时体验计时',
    accessActiveHint: '到期前可使用全部翻译和模型配置功能',
    lifetimeActiveHint: '已解锁全部翻译和模型配置功能',
    accessExpiredHint: '模型与 API Key 已保留，解锁永久版后继续使用',
    openPurchaseCenter: '永久解锁',
    trialExpiredStatus: '体验已结束，请解锁永久版继续',
    trialStarting: '正在启动 2 小时体验...'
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
    pageTranslation: 'Page translation',
    pageTranslationHint: 'Turn off to restore the page. Selection translation stays available.',
    pageTranslationOff: 'Page translation is off',
    pageTranslationSaveFailed: 'Could not save the page translation setting. Please try again.',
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
    restoreFailed: 'Failed to restore original content',
    fullAccess: 'Full-access time',
    trialNotStarted: 'Trial not started',
    trialActive: 'Trial active',
    lifetimeActive: 'Lifetime',
    lifetimeTime: 'Lifetime',
    accessExpired: 'Locked',
    trialStartsOnFirstTranslation: 'Your 2-hour trial starts with the first translation',
    accessActiveHint: 'All translation and model settings remain available until expiry',
    lifetimeActiveHint: 'All translation and model configuration features are permanently unlocked',
    accessExpiredHint: 'Models and API keys are preserved. Unlock lifetime access to continue',
    openPurchaseCenter: 'Unlock Lifetime Access',
    trialExpiredStatus: 'Trial ended. Unlock lifetime access to continue',
    trialStarting: 'Starting your 2-hour trial...'
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  // ============ DOM 元素 ============
  const sourceLangSelect = document.getElementById('sourceLang');
  const targetLangSelect = document.getElementById('targetLang');
  const engineList = document.getElementById('engineList');
  const modelSelect = document.getElementById('modelSelect');
  const pageTranslationToggle = document.getElementById('pageTranslationEnabled');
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
  const accessCard = document.getElementById('accessCard');
  const accessTime = document.getElementById('accessTime');
  const accessBadge = document.getElementById('accessBadge');
  const accessHint = document.getElementById('accessHint');
  const openPurchaseCenterBtn = document.getElementById('openPurchaseCenterBtn');

  // ============ 状态 ============
  let settings = {};
  let engines = [];
  let uiLanguage = 'zh-CN';
  let isTranslating = false;
  let statusPollTimer = null;
  let accessTimer = null;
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
      pageTranslationToggle.checked = settings.pageTranslationEnabled !== false;
      pageTranslationToggle.disabled = false;
      renderAccessStatus();
      startAccessTimer();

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
        if (isAccessExpired()) return;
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
    applyAccessControls();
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
    modelSelect.disabled = isAccessExpired();
    document.getElementById('modelSection')?.classList.toggle('locked', isAccessExpired());
  }

  function isAccessExpired() {
    return settings.commerce?.accessControlEnabled === true && settings.access?.status === 'expired';
  }

  function getAccessRemainingSeconds() {
    const access = settings.access || {};
    if (access.status === 'lifetime') return 0;
    if (access.status === 'not_started') return access.remainingSeconds || 2 * 60 * 60;
    if (access.status !== 'active' || !access.accessUntil) return 0;
    return Math.max(0, Math.ceil((access.accessUntil - Date.now()) / 1000));
  }

  function formatDuration(totalSeconds) {
    const seconds = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return [hours, minutes, remainder].map(value => String(value).padStart(2, '0')).join(':');
  }

  function renderAccessStatus() {
    const accessControlEnabled = settings.commerce?.accessControlEnabled === true;
    accessCard.classList.toggle('hidden', !accessControlEnabled);
    if (!accessControlEnabled) {
      applyAccessControls();
      return;
    }
    const access = settings.access || {
      status: 'not_started',
      remainingSeconds: 2 * 60 * 60,
      trialMinutes: 120,
      rewardMinutes: 30
    };
    let remainingSeconds = getAccessRemainingSeconds();
    const lifetime = access.lifetimeUnlocked === true || access.status === 'lifetime';

    if (!lifetime && access.status === 'active' && remainingSeconds <= 0) {
      access.status = 'expired';
      access.configurationLocked = true;
      access.remainingSeconds = 0;
      remainingSeconds = 0;
    }

    const expired = access.status === 'expired';
    accessCard.classList.toggle('expired', expired);
    accessCard.classList.toggle('lifetime', lifetime);
    accessTime.textContent = lifetime ? t('lifetimeTime') : formatDuration(remainingSeconds);
    accessBadge.textContent = lifetime
      ? t('lifetimeActive')
      : (access.status === 'not_started'
      ? t('trialNotStarted')
      : (expired ? t('accessExpired') : t('trialActive')));
    accessHint.textContent = lifetime
      ? t('lifetimeActiveHint')
      : (access.status === 'not_started'
      ? t('trialStartsOnFirstTranslation')
      : (expired ? t('accessExpiredHint') : t('accessActiveHint')));
    openPurchaseCenterBtn.classList.toggle('hidden', lifetime || settings.commerce?.buyoutEnabled !== true);

    applyAccessControls();
  }

  function applyAccessControls() {
    const locked = isAccessExpired();
    engineList.classList.toggle('locked', locked);
    modelSelect.disabled = locked;
    document.getElementById('modelSection')?.classList.toggle('locked', locked);
    setTranslationControls(isTranslating);
    if (locked) {
      apiKeyWarning.classList.add('hidden');
      updateStatus('error', t('trialExpiredStatus'));
    }
  }

  function startAccessTimer() {
    if (accessTimer) clearInterval(accessTimer);
    accessTimer = null;
    if (settings.commerce?.accessControlEnabled !== true) return;
    accessTimer = setInterval(renderAccessStatus, 1000);
  }

  // ============ 检查 API Key ============
  function checkApiKey() {
    if (isAccessExpired()) {
      apiKeyWarning.classList.add('hidden');
      return;
    }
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
    if (settings.pageTranslationEnabled === false) {
      setTranslationControls(false);
      updateStatus('ready', t('pageTranslationOff'));
      return;
    }
    if (isAccessExpired()) return;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      const response = await chrome.tabs.sendMessage(tab.id, { type: 'getStatus' });
      if (settings.pageTranslationEnabled === false) return;
      if (response) {
        setTranslationControls(response.isTranslating);
        if (response.isTranslating) {
          updateStatus('translating', t('translating'));
        } else if (response.translationError) {
          updateStatus('error', t('failed', { error: response.translationError }));
        } else if (response.translatedCount > 0) {
          updateStatus('ready', t('translatedCount', { count: response.translatedCount }));
        }
      }
    } catch (err) {
      // 标签页可能无法访问
      updateStatus('ready', t(settings.pageTranslationEnabled === false ? 'pageTranslationOff' : 'idle'));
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
    translating = Boolean(translating && settings.pageTranslationEnabled !== false);
    isTranslating = translating;
    translateBtn.disabled = translating || isAccessExpired() || settings.pageTranslationEnabled === false;
    translateBtn.classList.toggle('translating', translating);
    if (translateBtnLabel) {
      translateBtnLabel.textContent = isAccessExpired()
        ? t('accessExpired')
        : (settings.pageTranslationEnabled === false
          ? t('pageTranslationOff')
          : (translating ? t('translating') : t('startTranslation')));
    }
    stopBtn.classList.toggle('hidden', !translating);
  }

  function clearStatusPolling() {
    if (statusPollTimer) {
      clearInterval(statusPollTimer);
      statusPollTimer = null;
    }
  }

  // ============ 整页翻译开关 ============
  function applyPageTranslationState(enabled) {
    settings.pageTranslationEnabled = enabled;
    pageTranslationToggle.checked = enabled;
    if (!enabled) {
      translationRequestId++;
      clearStatusPolling();
    }
    setTranslationControls(isTranslating);
    if (!isTranslating) {
      updateStatus('ready', t(enabled ? 'idle' : 'pageTranslationOff'));
    }
  }

  pageTranslationToggle.addEventListener('change', async () => {
    const enabled = pageTranslationToggle.checked;
    pageTranslationToggle.disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'saveSettings',
        settings: { pageTranslationEnabled: enabled }
      });
      if (response?.success !== true) throw new Error(t('pageTranslationSaveFailed'));
      settings = response.settings || { ...settings, pageTranslationEnabled: enabled };
      applyPageTranslationState(settings.pageTranslationEnabled !== false);
      if (settings.pageTranslationEnabled !== false) await checkTabStatus();
    } catch (error) {
      pageTranslationToggle.checked = settings.pageTranslationEnabled !== false;
      updateStatus('error', t('pageTranslationSaveFailed'));
    } finally {
      pageTranslationToggle.disabled = false;
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'sync' || !changes.settings) return;
    const enabled = changes.settings.newValue?.pageTranslationEnabled !== false;
    if (enabled !== (settings.pageTranslationEnabled !== false)) {
      applyPageTranslationState(enabled);
    }
  });

  // ============ 翻译按钮 ============
  translateBtn.addEventListener('click', async () => {
    if (isTranslating || settings.pageTranslationEnabled === false) return;

    // 检查 API Key
    const currentEngine = settings.engine;
    const hasKey = isProviderConfigured(currentEngine);
    if (!hasKey) {
      updateStatus('error', t('configureApiKeyFirst'));
      return;
    }

    if (settings.commerce?.accessControlEnabled === true) {
      updateStatus('ready', t('trialStarting'));
      const accessResponse = await chrome.runtime.sendMessage({ type: 'beginAccess' });
      if (accessResponse?.error) {
        if (accessResponse.code === 'ACCESS_EXPIRED') {
          settings.access = { ...(settings.access || {}), status: 'expired', configurationLocked: true };
          renderAccessStatus();
        }
        updateStatus('error', accessResponse.error);
        return;
      }
      settings.access = accessResponse;
      renderAccessStatus();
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

      const response = await chrome.tabs.sendMessage(tab.id, {
        type: 'startTranslation',
        options: {
          engine: settings.engine,
          targetLang: targetLangSelect.value,
          sourceLang: sourceLangSelect.value,
          mode: modeBilingual.classList.contains('active') ? 'bilingual' : 'immersion',
          providerConfigured: isProviderConfigured(settings.engine)
        }
      });
      if (response?.error || response?.success === false) {
        throw new Error(response.error || t('pageTranslationOff'));
      }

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

            if (res.translationError) {
              updateStatus('error', t('failed', { error: res.translationError }));
            } else if (res.translatedCount > 0) {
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
    if (isAccessExpired()) return;
    const engineId = settings.engine;
    const response = await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: { modelSelections: { [engineId]: modelSelect.value } }
    });
    settings = response?.settings || settings;
  });

  openPurchaseCenterBtn.addEventListener('click', () => {
    if (settings.commerce?.buyoutEnabled !== true) return;
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#purchase') });
  });

  window.addEventListener('unload', () => {
    if (accessTimer) clearInterval(accessTimer);
  });

  // ============ 启动 ============
  init();
});
