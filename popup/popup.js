/**
 * AI 智能翻译 - Popup Script
 */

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
  const goSettingsBtn = document.getElementById('goSettingsBtn');
  const settingsBtn = document.getElementById('settingsBtn');

  // ============ 状态 ============
  let settings = {};
  let engines = [];
  let isTranslating = false;
  let statusPollTimer = null;
  let translationRequestId = 0;

  // ============ 初始化 ============
  async function init() {
    try {
      await cleanupLegacyPageUi();

      // 获取设置
      const settingsRes = await chrome.runtime.sendMessage({ type: 'getSettings' });
      if (settingsRes && !settingsRes.error) {
        settings = settingsRes;
      }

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
      updateStatus('error', '初始化失败');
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
    engineList.innerHTML = engines.map(engine => `
      <div class="engine-item ${settings.engine === engine.id ? 'selected' : ''}"
           data-engine="${engine.id}"
           title="${engine.name}">
        <span class="engine-icon">${engine.icon}</span>
        <span class="engine-name">${engine.name}</span>
        <span class="check-mark">✓</span>
      </div>
    `).join('');

    // 绑定点击事件
    engineList.querySelectorAll('.engine-item').forEach(item => {
      item.addEventListener('click', async () => {
        const engineId = item.dataset.engine;
        settings.engine = engineId;
        await chrome.runtime.sendMessage({
          type: 'saveSettings',
          settings: { engine: engineId }
        });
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
    if (!engine || !engine.models) return;

    const selectedModel = settings.modelSelections?.[engineId] || engine.defaultModel;

    modelSelect.innerHTML = engine.models.map(m =>
      `<option value="${m}" ${m === selectedModel ? 'selected' : ''}>${m}</option>`
    ).join('');
  }

  // ============ 检查 API Key ============
  function checkApiKey() {
    const currentEngine = settings.engine;
    const hasKey = settings.apiKeys?.[currentEngine];

    if (hasKey) {
      apiKeyWarning.classList.add('hidden');
    } else {
      const engineInfo = engines.find(e => e.id === currentEngine);
      apiKeyWarning.querySelector('span').textContent =
        `⚠️ 请先配置 ${engineInfo?.name || currentEngine} 的 API Key`;
      apiKeyWarning.classList.remove('hidden');
    }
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
          updateStatus('translating', '翻译中...');
        } else if (response.translatedCount > 0) {
          updateStatus('ready', `已翻译 ${response.translatedCount} 段`);
        }
      }
    } catch (err) {
      // 标签页可能无法访问
      updateStatus('ready', '待命中');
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
    translateBtn.querySelector('span').textContent = '🌐';
    translateBtn.querySelector('span').nextSibling.textContent = translating ? '翻译中...' : '开始翻译';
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
    const hasKey = settings.apiKeys?.[currentEngine];
    if (!hasKey) {
      updateStatus('error', '请先配置 API Key');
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
      updateStatus('translating', '正在翻译...');
      setTranslationControls(true);
      clearStatusPolling();
      const requestId = ++translationRequestId;

      await chrome.tabs.sendMessage(tab.id, {
        type: 'startTranslation',
        options: {
          engine: settings.engine,
          targetLang: targetLangSelect.value,
          sourceLang: sourceLangSelect.value,
          mode: modeBilingual.classList.contains('active') ? 'bilingual' : 'immersion'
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
              updateStatus('ready', `当前窗口已翻译 ${res.translatedCount} 段`);
            } else {
              updateStatus('ready', '当前窗口已翻译');
            }
          }
        } catch {
          clearStatusPolling();
          setTranslationControls(false);
          updateStatus('ready', '请刷新页面查看');
        }
      }, 1000);
    } catch (err) {
      if (!isTranslating) {
        return;
      }

      console.error('Popup: 翻译失败', err);
      updateStatus('error', `失败: ${err.message}`);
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
      updateStatus('ready', '已停止翻译');
    } catch (err) {
      console.error('Popup: 停止失败', err);
      updateStatus('error', '停止失败');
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
      updateStatus('ready', '已恢复原始');
    } catch (err) {
      console.error('Popup: 恢复失败', err);
      updateStatus('error', '恢复失败');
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
    await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: { modelSelections: { [engineId]: modelSelect.value } }
    });
  });

  // ============ 启动 ============
  init();
});
