/**
 * AI 智能翻译 - Content Script
 * 负责页面文本提取、翻译结果应用、工具栏交互
 */

(function () {
  'use strict';

  const CONTENT_SCRIPT_FLAG = '__AI_TRANSLATE_CONTENT_SCRIPT_READY__';
  const TOOLBAR_SELECTOR = '.ai-translate-toolbar';
  const PROGRESS_SELECTOR = '.ai-translate-progress';

  if (window[CONTENT_SCRIPT_FLAG]) {
    removeDuplicateElements(TOOLBAR_SELECTOR);
    removeDuplicateElements(PROGRESS_SELECTOR);
    return;
  }
  window[CONTENT_SCRIPT_FLAG] = true;

  // ============ 配置 ============
  const CONFIG = {
    BATCH_SIZE: 25,           // 每批翻译的文本块数
    CONCURRENT_BATCHES: 3,    // 并发批次数
    INTER_CHUNK_DELAY: 50,    // 批次块间延迟(ms)
    DEBOUNCE_DELAY: 50,       // DOM 变化防抖延迟
    SCROLL_DEBOUNCE_DELAY: 250, // 滚动后延迟翻译(ms)
    VIEWPORT_MARGIN: 160,     // 视口外预加载范围(px)
    MIN_TEXT_LENGTH: 2,       // 最小翻译文本长度
    MAX_TEXT_LENGTH: 5000,    // 单段最大翻译文本长度
    TRANSLATION_ATTR: 'data-ai-translated', // 标记已翻译元素
    ORIGINAL_ATTR: 'data-ai-original',      // 存储原文
    EXCLUDED_TAGS: new Set([
      'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE',
      'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
      'SVG', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED',
      'MATH', 'AUDIO', 'VIDEO', 'IMG', 'BR', 'HR'
    ]),
    EXCLUDED_CLASSES: [
      'ai-translate-toolbar', 'ai-translate-progress',
      'ai-translate-toast', 'ai-translate-inline-popup',
      'ai-translate-bilingual-below', 'ai-translate-bilingual-side',
      'ai-translate-immersion', 'ai-translate-loading'
    ]
  };

  // ============ 状态管理 ============
  let state = {
    enabled: true,
    mode: 'immersion',       // 'bilingual' | 'immersion'
    engine: 'deepseek',
    targetLang: 'zh-CN',
    sourceLang: 'auto',
    bilingualStyle: 'below', // 'below' | 'side'
    translationColor: '#2563eb',
    isTranslating: false,
    translatedNodes: new WeakSet(),
    translationCache: new Map(), // 原文 → 译文 临时缓存（页面离开自动销毁）
    observer: null,
    toolbar: null,
    progressEl: null,
    viewportTranslationEnabled: false,
    pendingViewportTranslation: false,
    viewportScrollTimer: null,
    viewportListenersActive: false
  };

  // ============ 初始化 ============
  async function init() {
    // 加载设置
    try {
      const response = await chrome.runtime.sendMessage({ type: 'getSettings' });
      if (response && !response.error) {
        Object.assign(state, response);
      }
    } catch (e) {
      console.warn('AI Translate: 无法加载设置', e);
    }

    // 清理重复注入遗留的旧 UI，避免拖拽时露出多个悬浮窗
    removeExistingExtensionUi();

    // 创建工具栏
    createToolbar();
    createProgressIndicator();

    // 监听来自 popup / background 的消息
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      handleMessage(message, sender).then(sendResponse).catch(err => {
        sendResponse({ error: err.message });
      });
      return true; // 保持消息通道开放
    });

    // 监听选中文本翻译
    document.addEventListener('mouseup', handleTextSelection);

    // 检测当前页面是否已经翻译过
    checkExistingTranslations();
  }

  // ============ 消息处理 ============
  async function handleMessage(message, sender) {
    switch (message.type) {
      case 'startTranslation':
        await startTranslation(message.options);
        return { success: true };

      case 'restorePage':
        restorePage();
        state.translationCache.clear();
        return { success: true };

      case 'changeMode':
        if (state.isTranslating) return { success: false, error: '翻译进行中，请稍后再试' };
        state.mode = message.mode;
        restorePage();
        await startTranslation();
        return { success: true };

      case 'updateSettings':
        Object.assign(state, message.settings);
        return { success: true };

      case 'getStatus':
        return {
          enabled: state.enabled,
          mode: state.mode,
          isTranslating: state.isTranslating,
          translatedCount: state.translatedCount || 0
        };

      case 'translateSelection':
        const translated = await translateText(message.text);
        return { translation: translated };

      default:
        return { error: '未知消息类型' };
    }
  }

  // ============ 翻译流程 ============
  async function startTranslation(options = {}) {
    const silent = options.silent === true;
    applyTranslationOptions(options);
    state.enabled = true;
    state.viewportTranslationEnabled = true;
    enableViewportTranslation();

    if (state.isTranslating) {
      state.pendingViewportTranslation = true;
      return;
    }

    state.isTranslating = true;
    state._abortTranslation = false;

    // 更新工具栏状态
    updateToolbarState();

    // 显示进度
    if (!silent) {
      showProgress('正在扫描当前窗口...');
    }

    try {
      // 只获取当前视口附近需要翻译的文本节点
      const textNodes = collectTextNodes(document.body, { visibleOnly: true });
      if (!silent) {
        showProgress(`当前窗口发现 ${textNodes.length} 个文本块，开始翻译...`);
      }

      // 过滤掉太短或已翻译的文本
      const toTranslate = textNodes.filter(item =>
        item.text.length >= CONFIG.MIN_TEXT_LENGTH &&
        !state.translatedNodes.has(item.node)
      );

      if (toTranslate.length === 0) {
        if (!silent) {
          showToast('当前窗口已翻译完成 ✓');
        }
        return;
      }

      let translatedCount = 0;

      // 先应用缓存中的翻译（切换模式时无需重新请求 API）
      const uncached = [];
      for (const item of toTranslate) {
        const cached = state.translationCache.get(item.text);
        if (cached !== undefined && cached !== item.text) {
          applyTranslation(item, cached);
          state.translatedNodes.add(item.node);
          translatedCount++;
        } else {
          uncached.push(item);
        }
      }

      // 如果全部命中缓存，直接完成
      if (uncached.length === 0) {
        state.translatedCount = (state.translatedCount || 0) + translatedCount;
        if (!silent) {
          showToast(`当前窗口翻译完成！已翻译 ${translatedCount} 段（缓存）✓`);
        }
        return;
      }

      // 分批翻译未缓存的文本
      const batches = [];
      for (let i = 0; i < uncached.length; i += CONFIG.BATCH_SIZE) {
        batches.push(uncached.slice(i, i + CONFIG.BATCH_SIZE));
      }

      // 分块并发处理批次
      for (let chunkStart = 0; chunkStart < batches.length; chunkStart += CONFIG.CONCURRENT_BATCHES) {
        const chunk = batches.slice(chunkStart, chunkStart + CONFIG.CONCURRENT_BATCHES);

        const chunkPromises = chunk.map(async (batch, chunkIdx) => {
          const globalIdx = chunkStart + chunkIdx;
          const texts = batch.map(item => item.text);

          try {
            const response = await chrome.runtime.sendMessage({
              type: 'translateBatch',
              texts: texts,
              engineId: state.engine,
              targetLang: state.targetLang,
              sourceLang: state.sourceLang
            });

            if (state._abortTranslation) {
              return false;
            }

            if (response?.translations) {
              for (let j = 0; j < batch.length; j++) {
                const item = batch[j];
                const translation = response.translations[j];
                if (translation && translation !== item.text) {
                  state.translationCache.set(item.text, translation);
                  applyTranslation(item, translation);
                  state.translatedNodes.add(item.node);
                  translatedCount++;
                }
              }
            }
            return true;
          } catch (err) {
            console.error('AI Translate: 批次翻译失败', err);
            return false;
          }
        });

        await Promise.all(chunkPromises);

        // 检查是否被中止
        if (state._abortTranslation) {
          return;
        }

        // 更新进度
        if (!silent) {
          const progress = Math.round(Math.min((chunkStart + CONFIG.CONCURRENT_BATCHES) / batches.length, 1) * 100);
          showProgress(`当前窗口翻译中... ${progress}% (${translatedCount}/${toTranslate.length})`);
        }

        // 块间小延迟避免 API 限频
        if (chunkStart + CONFIG.CONCURRENT_BATCHES < batches.length) {
          await sleep(CONFIG.INTER_CHUNK_DELAY);
        }
      }

      state.translatedCount = (state.translatedCount || 0) + translatedCount;
      if (!silent) {
        showToast(`当前窗口翻译完成！已翻译 ${translatedCount} 段 ✓`);
      }
    } catch (err) {
      console.error('AI Translate: 翻译出错', err);
      if (!silent) {
        showToast('翻译失败: ' + err.message);
      }
    } finally {
      state.isTranslating = false;
      hideProgress();
      updateToolbarState();

      if (state.pendingViewportTranslation && state.viewportTranslationEnabled && !state._abortTranslation) {
        state.pendingViewportTranslation = false;
        scheduleViewportTranslation(0);
      }
    }
  }

  // ============ 文本节点收集 ============
  function collectTextNodes(root, options = {}) {
    const visibleOnly = options.visibleOnly === true;
    const results = [];
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          // 跳过空文本
          const text = node.textContent.trim();
          if (!text || text.length < CONFIG.MIN_TEXT_LENGTH) {
            return NodeFilter.FILTER_REJECT;
          }

          // 跳过排除的标签
          let parent = node.parentElement;
          while (parent) {
            if (CONFIG.EXCLUDED_TAGS.has(parent.tagName)) {
              return NodeFilter.FILTER_REJECT;
            }
            // 跳过我们的翻译元素
            if (parent.hasAttribute?.(CONFIG.TRANSLATION_ATTR)) {
              return NodeFilter.FILTER_REJECT;
            }
            // 跳过排除的 class
            if (parent.className && typeof parent.className === 'string') {
              for (const cls of CONFIG.EXCLUDED_CLASSES) {
                if (parent.classList.contains(cls)) {
                  return NodeFilter.FILTER_REJECT;
                }
              }
            }
            // 跳过 contenteditable
            if (parent.getAttribute?.('contenteditable') === 'true') {
              return NodeFilter.FILTER_REJECT;
            }
            // 跳过隐藏元素
            if (parent.offsetParent === null && parent.tagName !== 'BODY' && parent.tagName !== 'HTML') {
              const style = window.getComputedStyle(parent);
              if (style.display === 'none' || style.visibility === 'hidden') {
                return NodeFilter.FILTER_REJECT;
              }
            }
            parent = parent.parentElement;
          }

          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    let node;
    const seen = new Set();
    while ((node = walker.nextNode())) {
      const text = node.textContent.trim();
      if (visibleOnly && !isTextNodeNearViewport(node)) continue;

      // 去重（同一个父元素下可能被多次遍历）
      const key = node.parentElement ? node.parentElement : node;
      if (seen.has(key)) continue;
      seen.add(key);

      // 截断过长文本
      const finalText = text.length > CONFIG.MAX_TEXT_LENGTH
        ? text.substring(0, CONFIG.MAX_TEXT_LENGTH) + '...'
        : text;

      results.push({ node, text: finalText });
    }

    return results;
  }

  // ============ 应用翻译 ============
  function applyTranslation(item, translation) {
    const { node } = item;
    const parent = node.parentElement;

    if (!parent || !parent.isConnected) return;

    if (state.mode === 'bilingual') {
      applyBilingual(node, parent, translation);
    } else {
      applyImmersion(node, parent, translation);
    }
  }

  function applyBilingual(node, parent, translation) {
    // 如果父元素只有一个文本节点，直接添加翻译
    if (parent.childNodes.length === 1 && parent.childNodes[0] === node) {
      const span = document.createElement('span');
      span.setAttribute(CONFIG.TRANSLATION_ATTR, 'true');
      span.className = state.bilingualStyle === 'side'
        ? 'ai-translate-bilingual-side'
        : 'ai-translate-bilingual-below';
      span.textContent = translation;

      if (state.bilingualStyle === 'side') {
        parent.appendChild(span);
      } else {
        parent.appendChild(document.createTextNode('\n'));
        parent.appendChild(span);
      }
    } else {
      // 替换文本节点为翻译后的双语内容
      try {
        const range = document.createRange();
        range.selectNodeContents(node);
        // 用包装的 span 替换
        const wrapper = document.createElement('span');
        wrapper.setAttribute(CONFIG.TRANSLATION_ATTR, 'true');
        wrapper.style.display = state.bilingualStyle === 'side' ? 'inline' : 'block';
        wrapper.textContent = translation;
        wrapper.className = 'ai-translate-bilingual-below';
        range.deleteContents();
        range.insertNode(wrapper);
        range.insertNode(document.createTextNode('\n'));
      } catch (e) {
        // 备用方案：在父元素后插入
        const div = document.createElement('div');
        div.setAttribute(CONFIG.TRANSLATION_ATTR, 'true');
        div.className = 'ai-translate-bilingual-below';
        div.textContent = translation;
        parent.insertAdjacentElement('afterend', div);
      }
    }
  }

  function applyImmersion(node, parent, translation) {
    // 先保存原文，再覆盖
    const originalText = node.textContent;
    node.textContent = translation;
    parent.setAttribute(CONFIG.TRANSLATION_ATTR, 'true');
    parent.setAttribute(CONFIG.ORIGINAL_ATTR, originalText);
  }

  // ============ 恢复页面 ============
  function restorePage() {
    // 中止进行中的翻译
    state._abortTranslation = true;
    state.isTranslating = false;
    state.enabled = false;
    disableViewportTranslation();

    // 恢复双语元素
    document.querySelectorAll(`[${CONFIG.TRANSLATION_ATTR}]`).forEach(el => {
      const original = el.getAttribute(CONFIG.ORIGINAL_ATTR);
      if (original) {
        el.textContent = original;
        el.removeAttribute(CONFIG.ORIGINAL_ATTR);
      }
      el.removeAttribute(CONFIG.TRANSLATION_ATTR);
    });

    // 移除添加的翻译元素
    document.querySelectorAll([
      '.ai-translate-bilingual-below',
      '.ai-translate-bilingual-side'
    ].join(',')).forEach(el => {
      el.remove();
    });

    state.translatedNodes = new WeakSet();
    state.translatedCount = 0;
    updateToolbarState();
    hideProgress();
    showToast('已恢复原始 ✓');
  }

  // 检查已存在的翻译
  function checkExistingTranslations() {
    const existing = document.querySelectorAll(`[${CONFIG.TRANSLATION_ATTR}]`);
    if (existing.length > 0) {
      state.translatedCount = existing.length;
      updateToolbarState();
    }
  }

  // ============ 单段文本翻译 ============
  async function translateText(text) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'translate',
        text: text,
        engineId: state.engine,
        targetLang: state.targetLang,
        sourceLang: state.sourceLang
      });
      return response?.translation || text;
    } catch (err) {
      console.error('AI Translate: 翻译文本失败', err);
      return text;
    }
  }

  // ============ 选中文本翻译 ============
  async function handleTextSelection(e) {
    // 忽略工具栏上的点击
    if (e.target.closest('.ai-translate-toolbar') ||
        e.target.closest('.ai-translate-inline-popup')) {
      return;
    }

    const selection = window.getSelection();
    const text = selection?.toString()?.trim();

    if (!text || text.length < 4 || text.length > 2000) {
      hideInlinePopup();
      return;
    }

    // 延迟显示，避免每次选择都触发
    clearTimeout(handleTextSelection._timeout);
    handleTextSelection._timeout = setTimeout(async () => {
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();

      // 翻译
      const translation = await translateText(text);

      if (translation && translation !== text) {
        showInlinePopup(rect, text, translation);
      }
    }, 500);
  }

  function showInlinePopup(rect, original, translation) {
    let popup = document.querySelector('.ai-translate-inline-popup');
    if (!popup) {
      popup = document.createElement('div');
      popup.className = 'ai-translate-inline-popup';
      document.body.appendChild(popup);

      // 点击其他地方关闭
      document.addEventListener('click', (e) => {
        if (!popup.contains(e.target)) {
          hideInlinePopup();
        }
      }, { once: true });
    }

    popup.innerHTML = `
      <div class="original">${escapeHtml(original)}</div>
      <div class="translation">${escapeHtml(translation)}</div>
      <div class="powered-by">Powered by AI Translate</div>
    `;

    // 定位弹窗
    const popupRect = popup.getBoundingClientRect();
    let top = rect.bottom + window.scrollY + 8;
    let left = rect.left + window.scrollX;

    // 确保不超出视口
    if (top + popupRect.height > window.innerHeight + window.scrollY) {
      top = rect.top + window.scrollY - popupRect.height - 8;
    }
    if (left + popupRect.width > window.innerWidth + window.scrollX) {
      left = window.innerWidth + window.scrollX - popupRect.width - 8;
    }
    if (left < window.scrollX) left = window.scrollX + 8;

    popup.style.top = top + 'px';
    popup.style.left = left + 'px';
    popup.style.display = 'block';
  }

  function hideInlinePopup() {
    const popup = document.querySelector('.ai-translate-inline-popup');
    if (popup) {
      popup.style.display = 'none';
    }
  }

  // ============ 工具栏创建 ============
  function createToolbar() {
    if (state.toolbar?.isConnected) return;

    document.querySelectorAll(TOOLBAR_SELECTOR).forEach(el => el.remove());

    const toolbar = document.createElement('div');
    toolbar.className = 'ai-translate-toolbar';
    toolbar.id = 'ai-translate-toolbar';
    toolbar.innerHTML = `
      <div class="drag-handle"><svg width="12" height="4" viewBox="0 0 12 4"><circle cx="2" cy="2" r="1.2" fill="currentColor"/><circle cx="6" cy="2" r="1.2" fill="currentColor"/><circle cx="10" cy="2" r="1.2" fill="currentColor"/></svg></div>
      <button id="ai-tl-btn-translate" title="翻译当前窗口">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/></svg>
        <span class="tooltip">翻译当前窗口</span>
      </button>
      <button id="ai-tl-btn-mode" title="切换翻译模式">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="8" height="6" rx="1"/><rect x="14" y="15" width="8" height="6" rx="1"/><path d="M8 6v2a2 2 0 01-2 2H4"/><path d="M20 15v2a2 2 0 01-2 2h-2"/><path d="M6 9v12"/><path d="M18 15V3"/></svg>
        <span class="tooltip">切换模式</span>
      </button>
      <button id="ai-tl-btn-restore" title="恢复原始">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.5 17.5A9 9 0 102 12"/></svg>
        <span class="tooltip">恢复原始</span>
      </button>
      <div class="divider"></div>
      <button id="ai-tl-btn-settings" title="设置">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>
        <span class="tooltip">设置</span>
      </button>
      <button id="ai-tl-btn-minimize" title="最小化">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
        <span class="tooltip">最小化</span>
      </button>
    `;

    document.body.appendChild(toolbar);
    state.toolbar = toolbar;

    // 事件绑定
    toolbar.querySelector('#ai-tl-btn-translate').addEventListener('click', () => {
      if (state.isTranslating) return;
      startTranslation();
    });

    toolbar.querySelector('#ai-tl-btn-mode').addEventListener('click', async () => {
      if (state.isTranslating) return;
      state.mode = state.mode === 'bilingual' ? 'immersion' : 'bilingual';
      await chrome.runtime.sendMessage({
        type: 'saveSettings',
        settings: { mode: state.mode }
      });
      updateToolbarState();
      restorePage();
      await startTranslation();
      showToast(`已切换为${state.mode === 'bilingual' ? '双语对照' : '沉浸式'}模式`);
    });

    toolbar.querySelector('#ai-tl-btn-restore').addEventListener('click', () => {
      restorePage();
      state.translationCache.clear();
    });

    toolbar.querySelector('#ai-tl-btn-settings').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'openOptions' });
    });

    toolbar.querySelector('#ai-tl-btn-minimize').addEventListener('click', () => {
      toolbar.classList.toggle('minimized');
      const buttons = toolbar.querySelectorAll('button:not(#ai-tl-btn-minimize)');
      const dragHandle = toolbar.querySelector('.drag-handle');
      const dividers = toolbar.querySelectorAll('.divider');
      const chevronSvg = toolbar.querySelector('#ai-tl-btn-minimize svg');

      if (toolbar.classList.contains('minimized')) {
        buttons.forEach(b => b.style.display = 'none');
        if (dragHandle) dragHandle.style.display = 'none';
        dividers.forEach(d => d.style.display = 'none');
        if (chevronSvg) chevronSvg.innerHTML = '<polyline points="9 6 15 12 9 18"/>';
      } else {
        buttons.forEach(b => b.style.display = '');
        if (dragHandle) dragHandle.style.display = '';
        dividers.forEach(d => d.style.display = '');
        if (chevronSvg) chevronSvg.innerHTML = '<polyline points="6 9 12 15 18 9"/>';
      }
    });

    // 拖拽
    makeDraggable(toolbar);
  }

  function updateToolbarState() {
    if (!state.toolbar) return;

    const translateBtn = state.toolbar.querySelector('#ai-tl-btn-translate');
    const modeBtn = state.toolbar.querySelector('#ai-tl-btn-mode');

    if (translateBtn) {
      translateBtn.classList.toggle('active', state.isTranslating);
      const svg = translateBtn.querySelector('svg');
      if (svg) {
        if (state.isTranslating) {
          svg.innerHTML = '<circle cx="12" cy="12" r="10" opacity=".3"/><path d="M12 2A10 10 0 102 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/></path>';
        } else {
          svg.innerHTML = '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"/>';
        }
      }
    }

    if (modeBtn) {
      const svg = modeBtn.querySelector('svg');
      if (svg) {
        if (state.mode === 'bilingual') {
          svg.innerHTML = '<rect x="2" y="3" width="8" height="6" rx="1"/><rect x="14" y="15" width="8" height="6" rx="1"/><path d="M8 6v2a2 2 0 01-2 2H4"/><path d="M20 15v2a2 2 0 01-2 2h-2"/><path d="M6 9v12"/><path d="M18 15V3"/>';
        } else {
          svg.innerHTML = '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 8h18"/><path d="M8 3v18"/>';
        }
      }
    }
  }

  // ============ 进度指示器 ============
  function createProgressIndicator() {
    if (state.progressEl?.isConnected) return;

    document.querySelectorAll(PROGRESS_SELECTOR).forEach(el => el.remove());

    const el = document.createElement('div');
    el.className = 'ai-translate-progress';
    el.id = 'ai-translate-progress';
    el.innerHTML = '<div class="spinner"></div><span class="text"></span>';
    document.body.appendChild(el);
    state.progressEl = el;
  }

  function showProgress(msg) {
    if (state.progressEl) {
      state.progressEl.querySelector('.text').textContent = msg;
      state.progressEl.classList.add('visible');
    }
  }

  function hideProgress() {
    if (state.progressEl) {
      state.progressEl.classList.remove('visible');
    }
  }

  // ============ Toast ============
  function showToast(message) {
    // 移除已有 toast
    const existing = document.querySelector('.ai-translate-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'ai-translate-toast';
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('fadeout');
      setTimeout(() => toast.remove(), 300);
    }, 2500);
  }

  // ============ 辅助函数 ============
  function removeExistingExtensionUi() {
    document.querySelectorAll(`${TOOLBAR_SELECTOR}, ${PROGRESS_SELECTOR}`).forEach(el => el.remove());
    state.toolbar = null;
    state.progressEl = null;
  }

  function removeDuplicateElements(selector) {
    const elements = document.querySelectorAll(selector);
    elements.forEach((el, index) => {
      if (index > 0) el.remove();
    });
  }

  function applyTranslationOptions(options = {}) {
    const keys = ['engine', 'targetLang', 'sourceLang', 'mode', 'bilingualStyle', 'translationColor'];
    for (const key of keys) {
      if (options[key] !== undefined) {
        state[key] = options[key];
      }
    }
  }

  function enableViewportTranslation() {
    if (state.viewportListenersActive) return;
    window.addEventListener('scroll', handleViewportChanged, { passive: true });
    window.addEventListener('resize', handleViewportChanged);
    state.viewportListenersActive = true;
  }

  function disableViewportTranslation() {
    state.viewportTranslationEnabled = false;
    state.pendingViewportTranslation = false;
    clearTimeout(state.viewportScrollTimer);
    if (!state.viewportListenersActive) return;
    window.removeEventListener('scroll', handleViewportChanged);
    window.removeEventListener('resize', handleViewportChanged);
    state.viewportListenersActive = false;
  }

  function handleViewportChanged() {
    if (!state.viewportTranslationEnabled) return;
    scheduleViewportTranslation();
  }

  function scheduleViewportTranslation(delay = CONFIG.SCROLL_DEBOUNCE_DELAY) {
    clearTimeout(state.viewportScrollTimer);
    state.viewportScrollTimer = setTimeout(() => {
      if (!state.viewportTranslationEnabled) return;
      startTranslation({ silent: true });
    }, delay);
  }

  function isTextNodeNearViewport(node) {
    const parent = node.parentElement;
    if (!parent) return false;

    const rect = getTextNodeRect(node) || parent.getBoundingClientRect();
    if (!rect) return false;

    return isRectNearViewport(rect);
  }

  function getTextNodeRect(node) {
    try {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      range.detach?.();
      if (rect.width > 0 || rect.height > 0) {
        return rect;
      }
    } catch (e) {
      return null;
    }
    return null;
  }

  function isRectNearViewport(rect) {
    const margin = CONFIG.VIEWPORT_MARGIN;
    return rect.bottom >= -margin &&
      rect.top <= window.innerHeight + margin &&
      rect.right >= -margin &&
      rect.left <= window.innerWidth + margin;
  }

  function makeDraggable(el) {
    const handle = el.querySelector('.drag-handle');
    if (!handle) return;

    let startX, startY, startLeft, startTop;
    let dragging = false;

    handle.addEventListener('mousedown', (e) => {
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = el.getBoundingClientRect();
      startLeft = rect.left;
      startTop = rect.top;
      el.style.transition = 'none';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      el.style.right = 'auto';
      el.style.top = 'auto';
      el.style.left = Math.max(0, Math.min(window.innerWidth - el.offsetWidth, startLeft + dx)) + 'px';
      el.style.top = Math.max(0, Math.min(window.innerHeight - el.offsetHeight, startTop + dy)) + 'px';
    });

    document.addEventListener('mouseup', () => {
      if (dragging) {
        dragging = false;
        el.style.transition = '';
      }
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // ============ 键盘快捷键 ============
  document.addEventListener('keydown', (e) => {
    // Alt+Shift+T - 翻译页面
    if (e.altKey && e.shiftKey && e.key === 'T') {
      e.preventDefault();
      if (!state.isTranslating) startTranslation();
    }
    // Alt+Shift+R - 恢复页面
    if (e.altKey && e.shiftKey && e.key === 'R') {
      e.preventDefault();
      restorePage();
    }
  });

  // ============ 启动 ============
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
