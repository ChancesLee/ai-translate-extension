/**
 * AI 智能翻译 - Options Page Script
 */

document.addEventListener('DOMContentLoaded', async () => {
  // ============ 状态 ============
  let settings = {};
  let engines = [];

  // ============ 导航 ============
  const navItems = document.querySelectorAll('.nav-item');
  navItems.forEach(item => {
    item.addEventListener('click', () => {
      // 更新导航
      navItems.forEach(n => n.classList.remove('active'));
      item.classList.add('active');

      // 更新内容区
      const sectionId = item.dataset.section;
      document.querySelectorAll('.content-section').forEach(s => s.classList.remove('active'));
      document.getElementById(`section-${sectionId}`).classList.add('active');
    });
  });

  // ============ 初始化 ============
  async function init() {
    try {
      const settingsRes = await chrome.runtime.sendMessage({ type: 'getSettings' });
      if (settingsRes && !settingsRes.error) {
        settings = settingsRes;
      }

      const engineRes = await chrome.runtime.sendMessage({ type: 'getEngineInfo' });
      if (engineRes?.engines) {
        engines = engineRes.engines;
      }

      renderEngineConfigs();
      renderPreferences();
    } catch (err) {
      console.error('Options: 初始化失败', err);
    }
  }

  // ============ 渲染引擎配置 ============
  function renderEngineConfigs() {
    const container = document.getElementById('engineConfigs');
    container.innerHTML = engines.map(engine => {
      const apiKey = settings.apiKeys?.[engine.id] || '';
      const selectedModel = settings.modelSelections?.[engine.id] || engine.defaultModel;
      const hasKey = !!apiKey;

      return `
        <div class="engine-card" data-engine="${engine.id}">
          <div class="engine-card-header">
            <div class="engine-card-icon">${engine.icon}</div>
            <div class="engine-card-info">
              <h3>${engine.name}</h3>
              <span class="model-info">${engine.models.length} 个模型可用 · ${engine.pricing || ''}</span>
            </div>
            <div class="engine-card-status">
              <span class="status-dot-card ${hasKey ? 'active' : ''}"
                    id="status-${engine.id}"
                    title="${hasKey ? '已配置' : '未配置'}"></span>
            </div>
          </div>
          <div class="engine-card-body">
            <label class="api-key-label">
              API Key
              <input
                type="password"
                id="apikey-${engine.id}"
                placeholder="输入您的 ${engine.name} API Key"
                value="${escapeHtml(apiKey)}"
                autocomplete="off"
              >
            </label>
            <label>
              模型
              <select id="model-${engine.id}" class="model-select">
                ${engine.models.map(m => `
                  <option value="${m}" ${m === selectedModel ? 'selected' : ''}>${m}</option>
                `).join('')}
              </select>
            </label>
            <div class="engine-card-actions">
              <button id="save-key-${engine.id}" class="btn-save-key">
                保存 Key
              </button>
              <button id="delete-key-${engine.id}" class="btn-delete-key" ${!hasKey ? 'disabled' : ''}>
                删除 Key
              </button>
              <button id="test-${engine.id}" class="btn-test" ${!hasKey ? 'disabled' : ''}>
                测试连接
              </button>
            </div>
          </div>
          <div id="key-status-${engine.id}" class="key-status ${hasKey ? 'saved' : ''}">
            ${hasKey ? 'API Key 已持久保存' : '尚未保存 API Key'}
          </div>
          <div id="test-status-${engine.id}" class="test-status"></div>
        </div>
      `;
    }).join('');

    // 绑定事件
    engines.forEach(engine => {
      const apiKeyInput = document.getElementById(`apikey-${engine.id}`);
      const modelSelect = document.getElementById(`model-${engine.id}`);
      const testBtn = document.getElementById(`test-${engine.id}`);
      const saveKeyBtn = document.getElementById(`save-key-${engine.id}`);
      const deleteKeyBtn = document.getElementById(`delete-key-${engine.id}`);

      // API Key 变化时自动保存
      apiKeyInput.addEventListener('blur', async (event) => {
        if (event.relatedTarget === deleteKeyBtn) {
          return;
        }
        if (apiKeyInput.value.trim()) {
          await persistApiKey(engine.id);
        }
      });

      apiKeyInput.addEventListener('keydown', async (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          await persistApiKey(engine.id);
        }
      });

      // 模型选择变化时保存
      modelSelect.addEventListener('change', async () => {
        await chrome.runtime.sendMessage({
          type: 'saveSettings',
          settings: {
            modelSelections: { [engine.id]: modelSelect.value }
          }
        });
      });

      // 保存 API Key
      saveKeyBtn.addEventListener('click', () => persistApiKey(engine.id));

      // 删除 API Key
      deleteKeyBtn.addEventListener('click', () => deleteApiKey(engine.id));

      // 测试连接
      testBtn.addEventListener('click', () => testConnection(engine.id));
    });
  }

  async function persistApiKey(engineId) {
    const apiKeyInput = document.getElementById(`apikey-${engineId}`);
    const modelSelect = document.getElementById(`model-${engineId}`);
    const testBtn = document.getElementById(`test-${engineId}`);
    const deleteKeyBtn = document.getElementById(`delete-key-${engineId}`);
    const newKey = apiKeyInput.value.trim();

    if (!newKey) {
      setKeyStatus(engineId, '请输入 API Key 后再保存', 'error');
      return;
    }

    const response = await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: {
        apiKeys: { [engineId]: newKey },
        modelSelections: { [engineId]: modelSelect.value }
      }
    });

    if (response?.error) {
      setKeyStatus(engineId, `保存失败: ${response.error}`, 'error');
      return;
    }

    settings = response.settings || settings;
    clearTestStatus(engineId);
    updateEngineStatus(engineId, true);
    testBtn.disabled = false;
    deleteKeyBtn.disabled = false;
    setKeyStatus(engineId, 'API Key 已持久保存', 'saved');
  }

  async function deleteApiKey(engineId) {
    const engine = engines.find(item => item.id === engineId);
    const confirmed = confirm(`确定删除 ${engine?.name || engineId} 的 API Key 吗？`);
    if (!confirmed) return;

    const response = await chrome.runtime.sendMessage({
      type: 'deleteApiKey',
      engineId
    });

    if (response?.error) {
      setKeyStatus(engineId, `删除失败: ${response.error}`, 'error');
      return;
    }

    const apiKeyInput = document.getElementById(`apikey-${engineId}`);
    const testBtn = document.getElementById(`test-${engineId}`);
    const deleteKeyBtn = document.getElementById(`delete-key-${engineId}`);

    settings = response.settings || settings;
    apiKeyInput.value = '';
    clearTestStatus(engineId);
    testBtn.disabled = true;
    deleteKeyBtn.disabled = true;
    updateEngineStatus(engineId, false);
    setKeyStatus(engineId, 'API Key 已删除', 'deleted');
  }

  function updateEngineStatus(engineId, hasKey) {
    const dot = document.getElementById(`status-${engineId}`);
    if (dot) {
      dot.classList.toggle('active', hasKey);
      dot.title = hasKey ? '已配置' : '未配置';
    }
  }

  function setKeyStatus(engineId, message, stateName = '') {
    const statusEl = document.getElementById(`key-status-${engineId}`);
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.className = `key-status ${stateName}`.trim();
  }

  function clearTestStatus(engineId) {
    const statusEl = document.getElementById(`test-status-${engineId}`);
    if (!statusEl) return;
    statusEl.textContent = '';
    statusEl.className = 'test-status';
  }

  // ============ 测试连接 ============
  async function testConnection(engineId) {
    const testBtn = document.getElementById(`test-${engineId}`);
    const statusEl = document.getElementById(`test-status-${engineId}`);
    const apiKey = document.getElementById(`apikey-${engineId}`).value.trim();

    if (!apiKey) {
      statusEl.textContent = '请先输入 API Key';
      statusEl.className = 'test-status error';
      return;
    }

    testBtn.disabled = true;
    testBtn.textContent = '测试中...';
    statusEl.textContent = '';
    statusEl.className = 'test-status';

    try {
      // 发送测试翻译请求
      const response = await chrome.runtime.sendMessage({
        type: 'translate',
        text: 'Hello, this is a test message.',
        engineId: engineId,
        targetLang: 'zh-CN',
        sourceLang: 'en'
      });

      if (response?.translation) {
        statusEl.textContent = `✓ 连接成功！测试翻译: "${response.translation}"`;
        statusEl.className = 'test-status success';
        testBtn.classList.add('success');
        testBtn.classList.remove('error');
      } else if (response?.error) {
        throw new Error(response.error);
      } else {
        throw new Error('未知错误');
      }
    } catch (err) {
      statusEl.textContent = `✗ 连接失败: ${err.message}`;
      statusEl.className = 'test-status error';
      testBtn.classList.add('error');
      testBtn.classList.remove('success');
    } finally {
      testBtn.disabled = false;
      testBtn.textContent = '测试连接';
      setTimeout(() => {
        testBtn.classList.remove('success', 'error');
      }, 3000);
    }
  }

  // ============ 偏好设置 ============
  function renderPreferences() {
    document.getElementById('defaultEngine').value = settings.engine || 'deepseek';
    document.getElementById('defaultTargetLang').value = settings.targetLang || 'zh-CN';

    const bilingualStyle = settings.bilingualStyle || 'below';
    document.querySelector(`input[name="bilingualStyle"][value="${bilingualStyle}"]`).checked = true;

    document.getElementById('translationColor').value = settings.translationColor || '#2563eb';
    document.getElementById('fontSize').value = settings.fontSize || '14px';
  }

  // 保存偏好设置
  document.getElementById('savePrefsBtn').addEventListener('click', async () => {
    const prefs = {
      engine: document.getElementById('defaultEngine').value,
      targetLang: document.getElementById('defaultTargetLang').value,
      bilingualStyle: document.querySelector('input[name="bilingualStyle"]:checked').value,
      translationColor: document.getElementById('translationColor').value,
      fontSize: document.getElementById('fontSize').value
    };

    await chrome.runtime.sendMessage({
      type: 'saveSettings',
      settings: prefs
    });

    const indicator = document.getElementById('prefsSaved');
    indicator.classList.add('visible');
    setTimeout(() => indicator.classList.remove('visible'), 2000);
  });

  // ============ 辅助 ============
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ============ 启动 ============
  init();
});
