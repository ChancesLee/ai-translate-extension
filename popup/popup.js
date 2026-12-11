/**
 * AI 智能翻译 - Popup Script
 */

import { CODEX_LOCAL_ID, CODEX_AUTO_MODEL, renderCodexEfforts } from '../lib/codex-local.js';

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
    codexEffort: '思考强度',
    codexModelAuto: 'Codex 默认模型',
    codexSetupRequired: '请先在设置中连接 Codex CLI 并读取模型',
    codexModelsPending: '请先在设置中读取模型',
    translationStyle: '译文风格',
    styleHenan: '河南口语',
    styleNatural: '自然地道',
    styleFormal: '严谨书面',
    translationMode: '翻译模式',
    pageTranslation: '整页翻译',
    pageTranslationHint: '关闭后停止翻译并保留当前译文，不影响划词翻译。',
    pageTranslationOff: '整页翻译已关闭',
    pageTranslationSaveFailed: '保存整页翻译开关失败，请重试',
    disableSiteAutoTranslation: '此网站不自动翻译',
    siteAutoTranslationSaveFailed: '保存网站设置失败，请重试',
    disabledHostsLimit: '网站列表已满，请先移除一个网站',
    translationStyleSaveFailed: '保存译文风格失败，请重试',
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
    codexEffort: 'Reasoning effort',
    codexModelAuto: 'Codex default model',
    codexSetupRequired: 'Connect Codex CLI and load models in Settings first',
    codexModelsPending: 'Load models in Settings first',
    translationStyle: 'Translation style',
    styleHenan: 'Colloquial Henan Chinese',
    styleNatural: 'Natural',
    styleFormal: 'Formal',
    translationMode: 'Translation Mode',
    pageTranslation: 'Page translation',
    pageTranslationHint: 'Turn off to stop translating and keep current translations. Selection translation stays available.',
    pageTranslationOff: 'Page translation is off',
    pageTranslationSaveFailed: 'Could not save the page translation setting. Please try again.',
    disableSiteAutoTranslation: 'Skip auto-translation on this site',
    siteAutoTranslationSaveFailed: 'Could not save the site setting. Please try again.',
    disabledHostsLimit: 'The website list is full. Remove a site first.',
    translationStyleSaveFailed: 'Could not save the translation style. Please try again.',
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
  const translationStyleSelect = document.getElementById('translationStyle');
  const engineList = document.getElementById('engineList');
  const modelSelect = document.getElementById('modelSelect');
  const codexEffortSection = document.getElementById('codexEffortSection');
  const codexEffortSelect = document.getElementById('codexEffortSelect');
  const pageTranslationToggle = document.getElementById('pageTranslationEnabled');
  const siteAutoTranslationToggle = document.getElementById('disableSiteAutoTranslation');
  const siteAutoTranslationSection = document.getElementById('siteAutoTranslationSection');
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
  let hostname = '';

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
      const settingsRes = await chrome.runtime.sendMessage({ type: 'getSettings', includeGlossary: false });
      if (settingsRes && !settingsRes.error) {
        settings = settingsRes;
      }
      uiLanguage = settings.uiLanguage === 'en' ? 'en' : 'zh-CN';
      applyTranslations();
      pageTranslationToggle.checked = settings.pageTranslationEnabled !== false;
      pageTranslationToggle.disabled = false;
      await loadSiteAutoTranslation();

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
      translationStyleSelect.value = settings.translationStyle || 'henan';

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

  async function loadSiteAutoTranslation() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!/^https?:\/\//i.test(tab?.url || '')) return;
    hostname = new URL(tab.url).hostname.toLowerCase().replace(/\.$/, '');
    if (!hostname) return;
    document.getElementById('siteAutoTranslationHost').textContent = hostname;
    siteAutoTranslationToggle.checked = settings.disabledHosts?.includes(hostname) === true;
    siteAutoTranslationToggle.disabled = false;
    siteAutoTranslationSection.classList.remove('hidden');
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
    const isCodex = engineId === CODEX_LOCAL_ID;
    const codexPending = isCodex && !engine.codexModels.length;

    const selectedModel = settings.modelSelections?.[engineId] || engine.defaultModel;
    const models = [...new Set([selectedModel, ...(engine.models || [])].filter(Boolean))];
    modelSelect.replaceChildren();
    models.forEach(model => {
      const option = document.createElement('option');
      option.value = model;
      option.textContent = isCodex
        ? (model === CODEX_AUTO_MODEL ? t('codexModelAuto') : engine.codexModels.find(item => item.id === model)?.name || model)
        : model;
      option.selected = model === selectedModel;
      modelSelect.append(option);
    });
    if (codexPending) modelSelect.replaceChildren(new Option(t('codexModelsPending')));
    modelSelect.disabled = codexPending;
    codexEffortSection.classList.toggle('hidden', !isCodex);
    if (isCodex) {
      renderCodexEfforts(codexEffortSelect, engine, selectedModel, settings.codexReasoningEffort, uiLanguage);
      if (codexPending) codexEffortSelect.replaceChildren(new Option(t('codexModelsPending')));
      codexEffortSelect.disabled = codexPending;
    }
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
          currentEngine === CODEX_LOCAL_ID
            ? t('codexSetupRequired')
            : t('providerKeyRequired', { name: engineInfo?.name || currentEngine });
      }
      apiKeyWarning.classList.remove('hidden');
    }
  }

  function isProviderConfigured(engineId) {
    const engine = engines.find(item => item.id === engineId);
    if (engineId === CODEX_LOCAL_ID) return Boolean(engine?.codexModels?.length);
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
    translateBtn.disabled = translating || settings.pageTranslationEnabled === false;
    translateBtn.classList.toggle('translating', translating);
    if (translateBtnLabel) {
      translateBtnLabel.textContent = settings.pageTranslationEnabled === false
        ? t('pageTranslationOff')
        : (translating ? t('translating') : t('startTranslation'));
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

  siteAutoTranslationToggle.addEventListener('change', async () => {
    siteAutoTranslationToggle.disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'setDisabledHost', hostname, disabled: siteAutoTranslationToggle.checked
      });
      if (response?.success !== true) {
        updateStatus('error', t(response?.code === 'DISABLED_HOSTS_LIMIT' ? 'disabledHostsLimit' : 'siteAutoTranslationSaveFailed'));
        return;
      }
      settings.disabledHosts = response.settings.disabledHosts;
    } catch {
      updateStatus('error', t('siteAutoTranslationSaveFailed'));
    } finally {
      siteAutoTranslationToggle.checked = settings.disabledHosts?.includes(hostname) === true;
      siteAutoTranslationToggle.disabled = false;
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'sync' || !changes.settings) return;
    const stored = changes.settings.newValue;
    settings.disabledHosts = stored?.disabledHosts || [];
    siteAutoTranslationToggle.checked = settings.disabledHosts.includes(hostname);
    settings.translationStyle = stored?.translationStyle || 'henan';
    translationStyleSelect.value = settings.translationStyle;
    const enabled = stored?.pageTranslationEnabled !== false;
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
      updateStatus('error', t(currentEngine === CODEX_LOCAL_ID ? 'codexSetupRequired' : 'configureApiKeyFirst'));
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

  translationStyleSelect.addEventListener('change', async () => {
    translationStyleSelect.disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'saveSettings',
        settings: { translationStyle: translationStyleSelect.value }
      });
      if (response?.success !== true) throw new Error(t('translationStyleSaveFailed'));
      settings = response.settings;
    } catch {
      updateStatus('error', t('translationStyleSaveFailed'));
    } finally {
      translationStyleSelect.value = settings.translationStyle || 'henan';
      translationStyleSelect.disabled = false;
    }
  });

  // ============ 模型选择变化 ============
  modelSelect.addEventListener('change', async () => {
    const engineId = settings.engine;
    const response = await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: {
        modelSelections: { [engineId]: modelSelect.value },
        ...(engineId === CODEX_LOCAL_ID ? { codexReasoningEffort: '' } : {})
      }
    });
    settings = response?.settings || settings;
    renderModelDropdown();
    if (response?.error) updateStatus('error', response.error);
  });

  codexEffortSelect.addEventListener('change', async () => {
    if (settings.engine !== CODEX_LOCAL_ID) return;
    const response = await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: { codexReasoningEffort: codexEffortSelect.value }
    });
    settings = response?.settings || settings;
    renderModelDropdown();
    if (response?.error) updateStatus('error', response.error);
  });

  // ============ 启动 ============
  init();
});
