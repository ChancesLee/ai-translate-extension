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
    document.querySelectorAll(`${TOOLBAR_SELECTOR}, ${PROGRESS_SELECTOR}`).forEach(el => el.remove());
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
    SELECTION_DEBOUNCE_DELAY: 80, // 划词选区稳定延迟(ms)
    AUTO_TRANSLATE_DELAY: 650, // 自动翻译延迟(ms)
    AUTO_DETECT_SAMPLE_LIMIT: 4000, // 自动语言检测采样长度
    AUTO_DETECT_MIN_TEXT_LENGTH: 80, // 自动语言检测最小文本长度
    VIEWPORT_MARGIN: 160,     // 视口外预加载范围(px)
    MIN_TEXT_LENGTH: 2,       // 最小翻译文本长度
    MIN_SELECTION_LENGTH: 2,   // 划词翻译最小长度
    MAX_SELECTION_LENGTH: 2000, // 划词翻译最大长度
    MAX_TEXT_LENGTH: 5000,    // 单段最大翻译文本长度
    TRANSLATION_ATTR: 'data-ai-translated', // 标记已翻译元素
    ORIGINAL_ATTR: 'data-ai-original',      // 存储原文
    TYPE_ATTR: 'data-ai-translation-type',  // 翻译类型
    EXCLUDED_TAGS: new Set([
      'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE',
      'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
      'SVG', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED',
      'MATH', 'AUDIO', 'VIDEO', 'IMG', 'BR', 'HR',
      'TEMPLATE'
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
    activeProviderConfigured: false,
    selectionTranslationEnabled: true,
    targetLang: 'zh-CN',
    sourceLang: 'auto',
    bilingualStyle: 'below', // 'below' | 'side'
    translationColor: '#2563eb',
    isTranslating: false,
    translatedNodes: new WeakSet(),
    translationCache: new Map(), // 原文 → 译文 临时缓存（页面离开自动销毁）
    observer: null,
    observedRoots: new WeakSet(),
    toolbar: null,
    progressEl: null,
    viewportTranslationEnabled: false,
    pendingViewportTranslation: false,
    viewportScrollTimer: null,
    viewportListenersActive: false,
    translationRunId: 0,
    autoTranslateTimer: null,
    autoTranslationStarted: false,
    selectionTimer: null,
    selectionRequestId: 0,
    isPointerSelecting: false,
    activeSelectionText: ''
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

    // 页面内悬浮工具栏已迁移到浏览器扩展程序栏的 popup / badge
    syncActionStatus('ready');

    // 监听来自 popup / background 的消息
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      handleMessage(message, sender).then(sendResponse).catch(err => {
        sendResponse({ error: err.message });
      });
      return true; // 保持消息通道开放
    });

    chrome.storage.onChanged.addListener(handleStorageSettingsChanged);

    // 监听选中文本翻译
    initSelectionTranslation();

    // 检测当前页面是否已经翻译过
    checkExistingTranslations();
    syncActionStatus((state.translatedCount || 0) > 0 ? 'translated' : 'ready');

    // 页面语言不是中文或本地语言时自动翻译当前可见窗口
    scheduleAutoTranslate();
    if (document.readyState !== 'complete') {
      window.addEventListener('load', scheduleAutoTranslate, { once: true });
    }
  }

  // ============ 消息处理 ============
  async function handleMessage(message, sender) {
    switch (message.type) {
      case 'startTranslation':
        await startTranslation(message.options);
        return { success: true };

      case 'stopTranslation':
        stopTranslation();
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
    const runId = ++state.translationRunId;
    let failed = false;

    // 更新工具栏状态
    updateToolbarState();
    syncActionStatus('translating');

    // 显示进度
    if (!silent) {
      showProgress('正在扫描当前窗口...');
    }

    try {
      observeTranslationRoots();

      // 只获取当前视口附近需要翻译的文本节点
      const textNodes = collectTextNodes(document.body, { visibleOnly: true });
      if (!silent) {
        showProgress(`当前窗口发现 ${textNodes.length} 个文本块，开始翻译...`);
      }

      // 过滤掉太短或已翻译的文本
      const toTranslate = textNodes.filter(item =>
        item.text.length >= CONFIG.MIN_TEXT_LENGTH &&
        !isTextNodeAlreadyTranslated(item.node)
      );

      if (toTranslate.length === 0) {
        syncActionStatus((state.translatedCount || 0) > 0 ? 'translated' : 'ready');
        if (!silent) {
          showToast('当前窗口已翻译完成 ✓');
        }
        return;
      }

      const baseTranslatedCount = state.translatedCount || 0;
      let translatedCount = 0;

      // 先应用缓存中的翻译（切换模式时无需重新请求 API）
      const uncached = [];
      for (const item of toTranslate) {
        if (isTranslationStopped(runId)) {
          return;
        }

        const cached = state.translationCache.get(item.text);
        if (cached !== undefined && cached !== item.text) {
          if (applyTranslation(item, cached)) {
            state.translatedNodes.add(item.node);
            translatedCount++;
            state.translatedCount = baseTranslatedCount + translatedCount;
          }
        } else {
          uncached.push(item);
        }
      }

      // 如果全部命中缓存，直接完成
      if (uncached.length === 0) {
        state.translatedCount = baseTranslatedCount + translatedCount;
        syncActionStatus('translated');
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
          const texts = batch.map(item => item.text);

          try {
            const response = await chrome.runtime.sendMessage({
              type: 'translateBatch',
              texts: texts,
              engineId: state.engine,
              targetLang: state.targetLang,
              sourceLang: state.sourceLang
            });

            if (isTranslationStopped(runId)) {
              return false;
            }

            if (response?.translations) {
              for (let j = 0; j < batch.length; j++) {
                if (isTranslationStopped(runId)) {
                  return false;
                }

                const item = batch[j];
                const translation = response.translations[j];
                if (translation && translation !== item.text) {
                  state.translationCache.set(item.text, translation);
                  if (applyTranslation(item, translation)) {
                    state.translatedNodes.add(item.node);
                    translatedCount++;
                    state.translatedCount = baseTranslatedCount + translatedCount;
                  }
                }
              }
            }
            return true;
          } catch (err) {
            if (isExtensionContextInvalidated(err)) {
              state._abortTranslation = true;
              return false;
            }
            console.error('AI Translate: 批次翻译失败', err);
            return false;
          }
        });

        await Promise.all(chunkPromises);

        // 检查是否被中止
        if (isTranslationStopped(runId)) {
          return;
        }

        // 更新进度
        syncActionStatus('translating');
        if (!silent) {
          const progress = Math.round(Math.min((chunkStart + CONFIG.CONCURRENT_BATCHES) / batches.length, 1) * 100);
          showProgress(`当前窗口翻译中... ${progress}% (${translatedCount}/${toTranslate.length})`);
        }

        // 块间小延迟避免 API 限频
        if (chunkStart + CONFIG.CONCURRENT_BATCHES < batches.length) {
          await sleep(CONFIG.INTER_CHUNK_DELAY);
        }
      }

      state.translatedCount = baseTranslatedCount + translatedCount;
      syncActionStatus('translated');
      if (!silent) {
        showToast(`当前窗口翻译完成！已翻译 ${translatedCount} 段 ✓`);
      }
    } catch (err) {
      if (isExtensionContextInvalidated(err)) {
        return;
      }
      console.error('AI Translate: 翻译出错', err);
      if (!silent && !isTranslationStopped(runId)) {
        showToast('翻译失败: ' + err.message);
      }
      if (!isTranslationStopped(runId)) {
        failed = true;
        syncActionStatus('error');
      }
    } finally {
      if (runId === state.translationRunId) {
        state.isTranslating = false;
        hideProgress();
        updateToolbarState();
        if (!failed) {
          syncActionStatus((state.translatedCount || 0) > 0 ? 'translated' : 'ready');
        }
      }

      if (runId === state.translationRunId &&
          state.pendingViewportTranslation &&
          state.viewportTranslationEnabled &&
          !state._abortTranslation) {
        state.pendingViewportTranslation = false;
        scheduleViewportTranslation(0);
      }
    }
  }

  function stopTranslation(showNotice = true) {
    state.translationRunId++;
    state._abortTranslation = true;
    state.isTranslating = false;
    state.enabled = false;
    state.autoTranslationStarted = true;
    clearTimeout(state.autoTranslateTimer);
    disableViewportTranslation();
    hideProgress();
    updateToolbarState();
    syncActionStatus((state.translatedCount || 0) > 0 ? 'stopped' : 'ready');

    if (showNotice) {
      showToast('已停止翻译，当前译文已保留');
    }
  }

  function isTranslationStopped(runId) {
    return state._abortTranslation || runId !== state.translationRunId;
  }

  function syncActionStatus(status) {
    chrome.runtime.sendMessage({
      type: 'updateActionStatus',
      status,
      translatedCount: state.translatedCount || 0,
      isTranslating: state.isTranslating
    }).catch(() => {});
  }

  function scheduleAutoTranslate() {
    if (state.autoTranslationStarted || state.isTranslating || state.translatedCount > 0) return;

    clearTimeout(state.autoTranslateTimer);
    state.autoTranslateTimer = setTimeout(() => {
      if (state.autoTranslationStarted || state.isTranslating || state.translatedCount > 0) return;
      if (!shouldAutoTranslatePage()) return;

      state.autoTranslationStarted = true;
      showToast('检测到外文页面，正在自动翻译');
      startTranslation({ silent: true });
    }, CONFIG.AUTO_TRANSLATE_DELAY);
  }

  function shouldAutoTranslatePage() {
    if (state.enabled === false) return false;
    if (!hasApiKeyForCurrentEngine()) return false;

    const sample = getPageTextSample();
    if (sample.length < CONFIG.AUTO_DETECT_MIN_TEXT_LENGTH) return false;

    const localLang = normalizeLanguageCode(navigator.language || navigator.userLanguage || '');
    const declaredLang = getDeclaredPageLanguage();
    const detectedLang = declaredLang || detectLanguageFromText(sample);

    if (!detectedLang) {
      return localLang === 'zh' ? hasMostlyNonChineseText(sample) : false;
    }

    return !isPreferredReadableLanguage(detectedLang, localLang);
  }

  function hasApiKeyForCurrentEngine() {
    return state.activeProviderConfigured === true;
  }

  function getPageTextSample() {
    const nodes = collectTextNodes(document.body, { visibleOnly: true });
    let sample = '';

    for (const item of nodes) {
      sample += item.text + ' ';
      if (sample.length >= CONFIG.AUTO_DETECT_SAMPLE_LIMIT) break;
    }

    return sample.trim();
  }

  function getDeclaredPageLanguage() {
    const lang = normalizeLanguageCode(document.documentElement.lang || '');
    if (lang) return lang;

    const meta = document.querySelector('meta[http-equiv="content-language"], meta[name="language"]');
    return normalizeLanguageCode(meta?.content || '');
  }

  function normalizeLanguageCode(lang) {
    return (lang || '')
      .toLowerCase()
      .replace('_', '-')
      .split('-')[0];
  }

  function isPreferredReadableLanguage(lang, localLang) {
    return lang === 'zh' || Boolean(localLang && lang === localLang);
  }

  function detectLanguageFromText(text) {
    const compact = text.replace(/\s+/g, '');
    if (!compact) return '';

    if (countMatches(compact, /[\u4e00-\u9fff]/g) / compact.length >= 0.18) return 'zh';
    if (countMatches(compact, /[\u3040-\u30ff]/g) / compact.length >= 0.08) return 'ja';
    if (countMatches(compact, /[\uac00-\ud7af]/g) / compact.length >= 0.08) return 'ko';
    if (countMatches(compact, /[\u0400-\u04ff]/g) / compact.length >= 0.2) return 'ru';
    if (countMatches(compact, /[\u0600-\u06ff]/g) / compact.length >= 0.12) return 'ar';
    if (countMatches(compact, /[\u0e00-\u0e7f]/g) / compact.length >= 0.12) return 'th';
    if (countMatches(compact, /[\u0590-\u05ff]/g) / compact.length >= 0.12) return 'he';

    if (looksLikeEnglish(text)) return 'en';
    return '';
  }

  function hasMostlyNonChineseText(text) {
    const compact = text.replace(/\s+/g, '');
    if (!compact) return false;

    const chineseCount = countMatches(compact, /[\u4e00-\u9fff]/g);
    return chineseCount / compact.length < 0.08;
  }

  function looksLikeEnglish(text) {
    const words = text.toLowerCase().match(/[a-z]+/g) || [];
    if (words.length < 12) return false;

    const commonWords = new Set([
      'the', 'and', 'you', 'that', 'with', 'this', 'for', 'are',
      'from', 'have', 'not', 'your', 'all', 'can', 'more', 'will'
    ]);
    const matches = words.filter(word => commonWords.has(word)).length;
    return matches / words.length >= 0.08;
  }

  function countMatches(text, pattern) {
    return text.match(pattern)?.length || 0;
  }

  // ============ 文本节点收集 ============
  function collectTextNodes(root, options = {}) {
    const visibleOnly = options.visibleOnly === true;
    const results = [];
    const roots = getSearchRoots(root);
    const seen = new WeakSet();

    for (const searchRoot of roots) {
      const walker = document.createTreeWalker(
        searchRoot,
        NodeFilter.SHOW_TEXT,
        {
          acceptNode(node) {
            return canTranslateTextNode(node)
              ? NodeFilter.FILTER_ACCEPT
              : NodeFilter.FILTER_REJECT;
          }
        }
      );

      let node;
      while ((node = walker.nextNode())) {
        if (seen.has(node)) continue;
        seen.add(node);

        const rawText = node.textContent;
        const text = normalizeText(rawText);
        if (!text || text.length < CONFIG.MIN_TEXT_LENGTH) continue;
        if (isTextNodeAlreadyTranslated(node)) continue;
        if (visibleOnly && !isTextNodeNearViewport(node)) continue;

        // 截断过长文本
        const finalText = text.length > CONFIG.MAX_TEXT_LENGTH
          ? text.substring(0, CONFIG.MAX_TEXT_LENGTH) + '...'
          : text;

        results.push({
          node,
          text: finalText,
          originalText: rawText
        });
      }
    }

    return results;
  }

  // ============ 应用翻译 ============
  function applyTranslation(item, translation) {
    const { node, originalText } = item;
    const parent = node.parentElement;

    if (!parent || !parent.isConnected || !node.isConnected) return false;
    if (isTextNodeAlreadyTranslated(node)) return false;

    if (state.mode === 'bilingual') {
      return applyBilingual(node, parent, originalText, translation);
    } else {
      return applyImmersion(node, originalText, translation);
    }
  }

  function applyBilingual(node, parent, originalText, translation) {
    const span = createTranslationElement('bilingual', originalText, translation);
    const useSideStyle = state.bilingualStyle === 'side' || isInlineElement(parent);
    span.className = useSideStyle
      ? 'ai-translate-bilingual-side'
      : 'ai-translate-bilingual-below';

    if (state.translationColor) {
      span.style.color = state.translationColor;
    }

    parent.insertBefore(span, node.nextSibling);
    return true;
  }

  function applyImmersion(node, originalText, translation) {
    const wrapper = createTranslationElement('immersion', originalText, formatTranslatedText(originalText, translation));
    wrapper.className = 'ai-translate-immersion ai-translate-highlight';
    node.parentNode.replaceChild(wrapper, node);
    return true;
  }

  function createTranslationElement(type, originalText, translatedText) {
    const span = document.createElement('span');
    span.setAttribute(CONFIG.TRANSLATION_ATTR, 'true');
    span.setAttribute(CONFIG.TYPE_ATTR, type);
    span.setAttribute(CONFIG.ORIGINAL_ATTR, originalText);
    span.textContent = translatedText;
    return span;
  }

  // ============ 恢复页面 ============
  function restorePage() {
    stopTranslation(false);

    // 恢复双语元素
    queryAllInOpenRoots(`[${CONFIG.TRANSLATION_ATTR}]`).forEach(el => {
      const original = el.getAttribute(CONFIG.ORIGINAL_ATTR);
      const type = el.getAttribute(CONFIG.TYPE_ATTR);

      if (type === 'immersion') {
        el.replaceWith(document.createTextNode(original || ''));
        return;
      }

      if (type === 'bilingual' ||
          el.classList.contains('ai-translate-bilingual-below') ||
          el.classList.contains('ai-translate-bilingual-side')) {
        removeInsertedWhitespaceBefore(el);
        el.remove();
        return;
      }

      // 兼容旧版本：旧沉浸式翻译直接把属性写在父元素上
      if (original) {
        el.textContent = original;
        el.removeAttribute(CONFIG.ORIGINAL_ATTR);
      }
      el.removeAttribute(CONFIG.TRANSLATION_ATTR);
      el.removeAttribute(CONFIG.TYPE_ATTR);
    });

    // 移除添加的翻译元素
    queryAllInOpenRoots([
      '.ai-translate-bilingual-below',
      '.ai-translate-bilingual-side'
    ].join(',')).forEach(el => {
      removeInsertedWhitespaceBefore(el);
      el.remove();
    });

    state.translatedNodes = new WeakSet();
    state.translatedCount = 0;
    updateToolbarState();
    hideProgress();
    syncActionStatus('ready');
    showToast('已恢复原始 ✓');
  }

  // 检查已存在的翻译
  function checkExistingTranslations() {
    const existing = queryAllInOpenRoots(`[${CONFIG.TRANSLATION_ATTR}]`);
    if (existing.length > 0) {
      state.translatedCount = existing.length;
      updateToolbarState();
    }
  }

  // ============ 单段文本翻译 ============
  async function requestTranslation(text) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const response = await chrome.runtime.sendMessage({
          type: 'translate',
          text: text
        });

        if (response?.error) {
          throw new Error(response.error);
        }

        const translation = typeof response?.translation === 'string'
          ? response.translation.trim()
          : '';

        if (!translation) {
          throw new Error('翻译服务未返回结果');
        }

        return translation;
      } catch (error) {
        if (attempt < 2 && isRetryableSelectionError(error)) {
          await new Promise(resolve => setTimeout(resolve, 400));
          continue;
        }
        throw error;
      }
    }

    throw new Error('划词翻译请求失败');
  }

  function isRetryableSelectionError(error) {
    const message = String(error?.message || '');
    return /API 错误 \((408|425|429|500|502|503|504)\)|网络请求失败|failed to fetch|networkerror|超时|timeout/i
      .test(message);
  }

  function isExtensionContextInvalidated(error) {
    return !chrome.runtime?.id
      || /extension context invalidated/i.test(String(error?.message || ''));
  }

  async function translateText(text) {
    try {
      return await requestTranslation(text);
    } catch (err) {
      if (!isExtensionContextInvalidated(err)) {
        console.error('AI Translate: 翻译文本失败', err);
      }
      return text;
    }
  }

  // ============ 选中文本翻译 ============
  function handleStorageSettingsChanged(changes, areaName) {
    if (areaName !== 'sync' || !changes.settings) return;

    const enabled = changes.settings.newValue?.selectionTranslationEnabled !== false;
    state.selectionTranslationEnabled = enabled;
    if (enabled) return;

    clearTimeout(state.selectionTimer);
    state.selectionRequestId++;
    state.isPointerSelecting = false;
    state.activeSelectionText = '';
    hideInlinePopup();
  }

  function initSelectionTranslation() {
    document.addEventListener('mousedown', handleSelectionPointerDown, true);
    document.addEventListener('mouseup', handleTextSelection, true);
    document.addEventListener('keyup', handleTextSelection, true);
    document.addEventListener('selectionchange', handleSelectionChanged);
    document.addEventListener('touchstart', handleSelectionPointerDown, { capture: true, passive: true });
    document.addEventListener('touchend', handleTextSelection, { capture: true, passive: true });
    window.addEventListener('scroll', hideInlinePopup, { passive: true });
  }

  function handleSelectionPointerDown(e) {
    if (!state.selectionTranslationEnabled) return;
    if (isExtensionUiTarget(e.target)) return;
    state.isPointerSelecting = true;
    hideInlinePopup();
  }

  function handleTextSelection(e) {
    if (!state.selectionTranslationEnabled) {
      hideInlinePopup();
      return;
    }
    if (isExtensionUiTarget(e.target)) {
      return;
    }

    state.isPointerSelecting = false;

    if (e.key === 'Escape') {
      hideInlinePopup();
      return;
    }

    scheduleSelectionTranslation(0);
  }

  function handleSelectionChanged() {
    if (!state.selectionTranslationEnabled) return;
    if (state.isPointerSelecting) return;
    scheduleSelectionTranslation(CONFIG.SELECTION_DEBOUNCE_DELAY);
  }

  function scheduleSelectionTranslation(delay) {
    clearTimeout(state.selectionTimer);
    state.selectionTimer = setTimeout(translateCurrentSelection, delay);
  }

  async function translateCurrentSelection() {
    if (!state.selectionTranslationEnabled) {
      hideInlinePopup();
      return;
    }

    const snapshot = getSelectionSnapshot();

    if (!snapshot) {
      hideInlinePopup();
      return;
    }

    if (snapshot.text === state.activeSelectionText && isInlinePopupVisible()) {
      return;
    }

    const requestId = ++state.selectionRequestId;
    state.activeSelectionText = snapshot.text;
    showInlinePopup(snapshot.rect, snapshot.text, '翻译中...', { loading: true });

    let translation;
    try {
      translation = state.translationCache.has(snapshot.text)
        ? state.translationCache.get(snapshot.text)
        : await requestTranslation(snapshot.text);
    } catch (error) {
      if (requestId !== state.selectionRequestId) return;

      if (isExtensionContextInvalidated(error)) {
        hideInlinePopup();
        return;
      }

      const latest = getSelectionSnapshot();
      if (!latest || latest.text !== snapshot.text) {
        hideInlinePopup();
        return;
      }

      console.error('AI Translate: 划词翻译失败', error);
      showInlinePopup(
        latest.rect,
        snapshot.text,
        formatSelectionTranslationError(error),
        { error: true }
      );
      return;
    }

    if (requestId !== state.selectionRequestId) return;

    if (!state.selectionTranslationEnabled) {
      hideInlinePopup();
      return;
    }

    const latest = getSelectionSnapshot();
    if (!latest || latest.text !== snapshot.text) {
      hideInlinePopup();
      return;
    }

    if (translation) {
      state.translationCache.set(snapshot.text, translation);
      showInlinePopup(latest.rect, snapshot.text, translation);
    } else {
      showInlinePopup(latest.rect, snapshot.text, '翻译服务未返回结果', { error: true });
    }
  }

  function formatSelectionTranslationError(error) {
    const message = String(error?.message || '未知错误')
      .replace(/\s+/g, ' ')
      .trim();

    if (/401|403|API[ -]?Key|鉴权|权限/i.test(message)) {
      return '翻译失败：请检查 API Key 或服务权限';
    }
    if (/429|rate limit|请求过于频繁|限流/i.test(message)) {
      return '翻译失败：请求过于频繁，请稍后重试';
    }
    if (/网络请求失败|failed to fetch|networkerror|超时|timeout/i.test(message)) {
      return '翻译失败：网络连接异常，请稍后重试';
    }

    return `翻译失败：${message.slice(0, 160)}`;
  }

  function getSelectionSnapshot() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return null;
    }

    const text = selection.toString().trim();
    if (text.length < CONFIG.MIN_SELECTION_LENGTH || text.length > CONFIG.MAX_SELECTION_LENGTH) {
      return null;
    }

    try {
      const range = selection.getRangeAt(0).cloneRange();
      const rect = getRangeRect(range);
      range.detach?.();
      if (!rect) return null;
      return { text, rect };
    } catch (e) {
      return null;
    }
  }

  function getRangeRect(range) {
    const rects = Array.from(range.getClientRects())
      .filter(rect => rect.width > 0 || rect.height > 0);

    if (rects.length > 0) {
      return rects[rects.length - 1];
    }

    const rect = range.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return rect;
    }

    return null;
  }

  function showInlinePopup(rect, original, translation, options = {}) {
    let popup = document.querySelector('.ai-translate-inline-popup');
    if (!popup) {
      popup = document.createElement('div');
      popup.className = 'ai-translate-inline-popup';
      document.body.appendChild(popup);
    }

    popup.classList.toggle('loading', options.loading === true);
    popup.classList.toggle('error', options.error === true);

    const translationHtml = options.loading
      ? '<span class="inline-spinner"></span><span>翻译中...</span>'
      : escapeHtml(translation);

    popup.innerHTML = `
      <div class="original">${escapeHtml(original)}</div>
      <div class="translation">${translationHtml}</div>
      <div class="powered-by">Powered by AI Translate</div>
    `;

    positionInlinePopup(popup, rect);
  }

  function positionInlinePopup(popup, rect) {
    popup.style.display = 'block';
    popup.style.visibility = 'hidden';
    popup.style.left = '0px';
    popup.style.top = '0px';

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
    popup.style.visibility = 'visible';
  }

  function hideInlinePopup() {
    clearTimeout(state.selectionTimer);
    state.selectionRequestId++;
    state.activeSelectionText = '';

    const popup = document.querySelector('.ai-translate-inline-popup');
    if (popup) {
      popup.style.display = 'none';
    }
  }

  function isInlinePopupVisible() {
    const popup = document.querySelector('.ai-translate-inline-popup');
    return popup?.style.display === 'block';
  }

  function isExtensionUiTarget(target) {
    const element = target?.nodeType === Node.ELEMENT_NODE
      ? target
      : target?.parentElement;

    return Boolean(
      element?.closest?.('.ai-translate-toolbar') ||
      element?.closest?.('.ai-translate-inline-popup')
    );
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
      <button id="ai-tl-btn-stop" class="danger" title="停止翻译" style="display:none">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
        <span class="tooltip">停止翻译</span>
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

    return;

    // 事件绑定
    toolbar.querySelector('#ai-tl-btn-translate').addEventListener('click', () => {
      if (state.isTranslating) return;
      startTranslation();
    });

    toolbar.querySelector('#ai-tl-btn-stop').addEventListener('click', (e) => {
      if (toolbar.dataset.dragMoved === 'true') {
        toolbar.dataset.dragMoved = 'false';
        e.preventDefault();
        return;
      }

      if (!state.isTranslating) return;
      stopTranslation();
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

    toolbar.querySelector('#ai-tl-btn-minimize').addEventListener('click', (e) => {
      if (toolbar.dataset.dragMoved === 'true') {
        toolbar.dataset.dragMoved = 'false';
        e.preventDefault();
        return;
      }

      setToolbarMinimized(toolbar, !toolbar.classList.contains('minimized'));
      updateToolbarState();
    });

    setToolbarMinimized(toolbar, true);
    updateToolbarState();

    // 拖拽
    makeDraggable(toolbar);
  }

  function setToolbarMinimized(toolbar, minimized) {
    toolbar.classList.toggle('minimized', minimized);
    const buttons = toolbar.querySelectorAll('button:not(#ai-tl-btn-minimize):not(#ai-tl-btn-stop)');
    const dragHandle = toolbar.querySelector('.drag-handle');
    const dividers = toolbar.querySelectorAll('.divider');

    if (minimized) {
      buttons.forEach(b => b.style.display = 'none');
      if (dragHandle) dragHandle.style.display = 'none';
      dividers.forEach(d => d.style.display = 'none');
    } else {
      buttons.forEach(b => b.style.display = '');
      if (dragHandle) dragHandle.style.display = '';
      dividers.forEach(d => d.style.display = '');
    }
  }

  function updateToolbarState() {
    if (!state.toolbar) return;

    const translateBtn = state.toolbar.querySelector('#ai-tl-btn-translate');
    const stopBtn = state.toolbar.querySelector('#ai-tl-btn-stop');
    const minimizeBtn = state.toolbar.querySelector('#ai-tl-btn-minimize');
    const modeBtn = state.toolbar.querySelector('#ai-tl-btn-mode');
    const isMinimized = state.toolbar.classList.contains('minimized');

    state.toolbar.classList.toggle('translating', state.isTranslating);

    if (stopBtn) {
      stopBtn.style.display = state.isTranslating ? '' : 'none';
      stopBtn.title = '停止翻译';
    }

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

    if (minimizeBtn) {
      const svg = minimizeBtn.querySelector('svg');
      const tooltip = minimizeBtn.querySelector('.tooltip');
      minimizeBtn.classList.toggle('active', state.isTranslating && isMinimized);
      minimizeBtn.title = isMinimized
        ? (state.isTranslating ? '翻译中，点击展开' : '展开')
        : '最小化';
      if (tooltip) {
        tooltip.textContent = isMinimized
          ? (state.isTranslating ? '翻译中，点击展开' : '展开')
          : '最小化';
      }
      if (svg) {
        if (isMinimized && state.isTranslating) {
          svg.innerHTML = '<circle cx="12" cy="12" r="10" opacity=".25"/><path d="M12 2A10 10 0 102 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/></path>';
        } else if (isMinimized) {
          svg.innerHTML = '<polyline points="9 6 15 12 9 18"/>';
        } else {
          svg.innerHTML = '<polyline points="6 9 12 15 18 9"/>';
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
    document.querySelectorAll(PROGRESS_SELECTOR).forEach(el => el.remove());
    state.progressEl = null;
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

  function getSearchRoots(root = document.body) {
    const roots = [];
    const visited = new WeakSet();

    function visit(searchRoot) {
      if (!searchRoot || visited.has(searchRoot)) return;
      visited.add(searchRoot);
      roots.push(searchRoot);

      if (!searchRoot.querySelectorAll) return;
      searchRoot.querySelectorAll('*').forEach(el => {
        if (el.shadowRoot) {
          visit(el.shadowRoot);
        }
      });
    }

    visit(root || document.body);
    return roots;
  }

  function queryAllInOpenRoots(selector) {
    const results = [];
    getSearchRoots(document.body).forEach(root => {
      if (root.querySelectorAll) {
        results.push(...root.querySelectorAll(selector));
      }
    });
    return results;
  }

  function normalizeText(text) {
    return (text || '').replace(/\s+/g, ' ').trim();
  }

  function canTranslateTextNode(node) {
    const text = normalizeText(node.textContent);
    if (!text || text.length < CONFIG.MIN_TEXT_LENGTH) return false;
    if (!node.parentElement) return false;
    if (isTextNodeAlreadyTranslated(node)) return false;

    let element = node.parentElement;
    while (element) {
      if (shouldSkipElement(element)) return false;
      element = getComposedParentElement(element);
    }

    return true;
  }

  function shouldSkipElement(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) return true;
    if (CONFIG.EXCLUDED_TAGS.has(element.tagName)) return true;
    if (element.hasAttribute?.(CONFIG.TRANSLATION_ATTR)) return true;
    if (element.hidden || element.getAttribute?.('aria-hidden') === 'true') return true;
    if (element.isContentEditable || element.getAttribute?.('contenteditable') === 'true') return true;

    if (element.classList) {
      for (const cls of CONFIG.EXCLUDED_CLASSES) {
        if (element.classList.contains(cls)) return true;
      }
    }

    const style = window.getComputedStyle(element);
    return style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse';
  }

  function getComposedParentElement(element) {
    if (element.parentElement) return element.parentElement;

    const root = element.getRootNode?.();
    if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
      return root.host;
    }

    return null;
  }

  function isTextNodeAlreadyTranslated(node) {
    return state.translatedNodes.has(node) ||
      hasTranslatedAncestor(node) ||
      hasAdjacentBilingualTranslation(node);
  }

  function hasTranslatedAncestor(node) {
    let element = node.parentElement;
    while (element) {
      if (element.hasAttribute?.(CONFIG.TRANSLATION_ATTR)) return true;
      element = getComposedParentElement(element);
    }
    return false;
  }

  function hasAdjacentBilingualTranslation(node) {
    let sibling = node.nextSibling;
    while (sibling && sibling.nodeType === Node.TEXT_NODE && sibling.textContent.trim() === '') {
      sibling = sibling.nextSibling;
    }

    return sibling?.nodeType === Node.ELEMENT_NODE &&
      sibling.getAttribute?.(CONFIG.TRANSLATION_ATTR) === 'true' &&
      sibling.getAttribute?.(CONFIG.TYPE_ATTR) === 'bilingual' &&
      sibling.getAttribute?.(CONFIG.ORIGINAL_ATTR) === node.textContent;
  }

  function formatTranslatedText(originalText, translation) {
    const leading = originalText.match(/^\s*/)?.[0] || '';
    const trailing = originalText.match(/\s*$/)?.[0] || '';
    return `${leading}${translation}${trailing}`;
  }

  function isInlineElement(element) {
    const display = window.getComputedStyle(element).display;
    return display === 'inline' || display === 'inline-block' || display === 'inline-flex';
  }

  function removeInsertedWhitespaceBefore(element) {
    const previous = element.previousSibling;
    if (previous?.nodeType === Node.TEXT_NODE && previous.textContent === '\n') {
      previous.remove();
    }
  }

  function applyTranslationOptions(options = {}) {
    const keys = [
      'engine', 'targetLang', 'sourceLang', 'mode',
      'bilingualStyle', 'translationColor', 'providerConfigured'
    ];
    for (const key of keys) {
      if (options[key] !== undefined) {
        if (key === 'providerConfigured') {
          state.activeProviderConfigured = options[key] === true;
        } else {
          state[key] = options[key];
        }
      }
    }
  }

  function enableViewportTranslation() {
    if (state.viewportListenersActive) return;
    window.addEventListener('scroll', handleViewportChanged, { passive: true });
    window.addEventListener('resize', handleViewportChanged);
    enableDomObserver();
    state.viewportListenersActive = true;
  }

  function disableViewportTranslation() {
    state.viewportTranslationEnabled = false;
    state.pendingViewportTranslation = false;
    clearTimeout(state.viewportScrollTimer);
    if (state.observer) {
      state.observer.disconnect();
      state.observedRoots = new WeakSet();
    }
    if (!state.viewportListenersActive) return;
    window.removeEventListener('scroll', handleViewportChanged);
    window.removeEventListener('resize', handleViewportChanged);
    state.viewportListenersActive = false;
  }

  function enableDomObserver() {
    if (!document.body || typeof MutationObserver === 'undefined') return;
    if (!state.observer) {
      state.observer = new MutationObserver(handlePageMutated);
    }
    observeTranslationRoots();
  }

  function observeTranslationRoots() {
    if (!state.observer || !document.body) return;

    getSearchRoots(document.body).forEach(root => {
      if (state.observedRoots.has(root)) return;
      state.observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true
      });
      state.observedRoots.add(root);
    });
  }

  function handlePageMutated(mutations) {
    if (!state.viewportTranslationEnabled) return;
    if (mutations.every(isExtensionMutation)) return;
    scheduleViewportTranslation(CONFIG.DEBOUNCE_DELAY);
  }

  function isExtensionMutation(mutation) {
    const nodes = [
      mutation.target,
      ...mutation.addedNodes,
      ...mutation.removedNodes
    ];
    return nodes.every(isExtensionOwnedNode);
  }

  function isExtensionOwnedNode(node) {
    const element = node.nodeType === Node.ELEMENT_NODE
      ? node
      : node.parentElement;

    if (!element) return false;
    if (element.hasAttribute?.(CONFIG.TRANSLATION_ATTR)) return true;
    if (element.matches?.(TOOLBAR_SELECTOR) || element.closest?.(TOOLBAR_SELECTOR)) return true;
    if (element.matches?.(PROGRESS_SELECTOR) || element.closest?.(PROGRESS_SELECTOR)) return true;

    return CONFIG.EXCLUDED_CLASSES.some(cls => element.classList?.contains(cls) || element.closest?.(`.${cls}`));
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
      const clientRects = Array.from(range.getClientRects())
        .filter(rect => rect.width > 0 || rect.height > 0);
      if (clientRects.length > 0) {
        const mergedRect = mergeClientRects(clientRects);
        range.detach?.();
        return mergedRect;
      }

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

  function mergeClientRects(rects) {
    const left = Math.min(...rects.map(rect => rect.left));
    const top = Math.min(...rects.map(rect => rect.top));
    const right = Math.max(...rects.map(rect => rect.right));
    const bottom = Math.max(...rects.map(rect => rect.bottom));

    return {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top
    };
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
    let moved = false;

    el.addEventListener('mousedown', (e) => {
      const canDrag = e.target.closest('.drag-handle') || el.classList.contains('minimized');
      if (e.button !== 0 || !canDrag) return;

      dragging = true;
      moved = false;
      el.dataset.dragMoved = 'false';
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
      if (!moved && Math.hypot(dx, dy) < 3) return;

      moved = true;
      el.classList.add('dragging');
      el.style.right = 'auto';
      el.style.top = 'auto';
      el.style.left = Math.max(0, Math.min(window.innerWidth - el.offsetWidth, startLeft + dx)) + 'px';
      el.style.top = Math.max(0, Math.min(window.innerHeight - el.offsetHeight, startTop + dy)) + 'px';
    });

    document.addEventListener('mouseup', () => {
      if (dragging) {
        dragging = false;
        if (moved) {
          el.dataset.dragMoved = 'true';
        }
        el.classList.remove('dragging');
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
    // Alt/Option+Shift+T - 翻译页面
    if (e.altKey && e.shiftKey && e.code === 'KeyT') {
      e.preventDefault();
      if (!state.isTranslating) startTranslation();
    }
    // Alt/Option+Shift+R - 恢复页面
    if (e.altKey && e.shiftKey && e.code === 'KeyR') {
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
