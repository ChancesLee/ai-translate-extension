/**
 * AI 智能翻译 - Content Script
 * 负责页面文本提取、翻译结果应用、工具栏交互
 */

(function () {
  'use strict';

  const CONTENT_SCRIPT_FLAG = '__AI_TRANSLATE_CONTENT_SCRIPT_READY__';
  const TOOLBAR_SELECTOR = '.ai-translate-toolbar';
  const PROGRESS_SELECTOR = '.ai-translate-progress';
  const COMMENT_TEXT_SELECTOR = 'article[data-testid="tweet"] [data-testid="tweetText"]';
  const COMMENT_UI_CLASS = 'ai-translate-comment';

  if (window[CONTENT_SCRIPT_FLAG]) {
    document.querySelectorAll(`${TOOLBAR_SELECTOR}, ${PROGRESS_SELECTOR}`).forEach(el => el.remove());
    return;
  }
  window[CONTENT_SCRIPT_FLAG] = true;

  // ============ 配置 ============
  const CONFIG = {
    BATCH_SIZE: 8,            // 每批短文本的最大数量
    MAX_BATCH_TEXT_LENGTH: 2400, // 每批短文本的总字符上限
    LONG_TEXT_THRESHOLD: 600, // 长正文独立请求，优先返回
    CONCURRENT_BATCHES: 3,    // 并发批次数
    INTER_BATCH_DELAY: 50,    // 同一并发任务的批次间延迟(ms)
    REQUEST_TIMEOUT_MS: 65000, // 后台单批 60 秒上限外，再预留消息传输时间
    SELECTION_REQUEST_TIMEOUT_MS: 30000, // 后台划词 25 秒上限外的兜底
    COMMENT_SCAN_DELAY: 300, // X 动态内容扫描间隔，不随每次 DOM 变化重新计时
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
      'ai-translate-immersion', 'ai-translate-loading', COMMENT_UI_CLASS
    ]
  };

  // ============ 状态管理 ============
  let state = {
    enabled: true,
    pageTranslationEnabled: true,
    mode: 'immersion',       // 'bilingual' | 'immersion'
    engine: 'deepseek',
    activeProviderConfigured: false,
    selectionTranslationEnabled: true,
    commentTranslationEnabled: true,
    targetLang: 'zh-CN',
    sourceLang: 'auto',
    bilingualStyle: 'below', // 'below' | 'side'
    translationColor: '#2563eb',
    isTranslating: false,
    translationError: '',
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
    translationMessageId: 0,
    pageAbortController: null,
    autoTranslateTimer: null,
    autoTranslationStarted: false,
    selectionTimer: null,
    selectionRequestId: 0,
    selectionAbortController: null,
    commentObserver: null,
    commentScanTimer: null,
    commentRecords: new Map(),
    commentResultId: 0,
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
    initCommentTranslation();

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
        if (!state.pageTranslationEnabled) {
          return { success: false, error: '整页翻译已关闭，请先打开整页翻译开关' };
        }
        // 这里只确认命令已接受，完成状态由 getStatus 获取，避免消息等待整页翻译。
        startTranslation(message.options).catch(err => {
          state.isTranslating = false;
          state.translationError = '无法启动翻译，请刷新页面后重试';
          disableViewportTranslation();
          hideProgress();
          updateToolbarState();
          syncActionStatus('error');
          console.error('AI Translate: 无法启动翻译', err);
        });
        return { success: true };

      case 'stopTranslation':
        stopTranslation();
        return { success: true };

      case 'restorePage':
        restorePage();
        state.translationCache.clear();
        return { success: true };

      case 'changeMode':
        if (!state.pageTranslationEnabled) {
          return { success: false, error: '整页翻译已关闭，请先打开整页翻译开关' };
        }
        if (state.isTranslating) return { success: false, error: '翻译进行中，请稍后再试' };
        state.mode = message.mode;
        restorePage();
        await startTranslation();
        return { success: true };

      case 'updateSettings': {
        const { pageTranslationEnabled, commentTranslationEnabled, ...otherSettings } = message.settings || {};
        Object.assign(state, otherSettings);
        if (typeof pageTranslationEnabled === 'boolean') {
          setPageTranslationEnabled(pageTranslationEnabled);
        }
        if (typeof commentTranslationEnabled === 'boolean') {
          setCommentTranslationEnabled(commentTranslationEnabled);
        }
        return { success: true };
      }

      case 'getStatus':
        return {
          enabled: state.enabled,
          pageTranslationEnabled: state.pageTranslationEnabled,
          mode: state.mode,
          isTranslating: state.isTranslating,
          translatedCount: state.translatedCount || 0,
          translationError: state.translationError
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
    if (!state.pageTranslationEnabled) {
      if (!silent) showToast('整页翻译已关闭，请先打开整页翻译开关');
      return;
    }
    applyTranslationOptions(options);
    state.enabled = true;
    state.viewportTranslationEnabled = true;
    enableViewportTranslation();

    if (state.isTranslating) {
      state.pendingViewportTranslation = true;
      return;
    }

    clearTimeout(state.viewportScrollTimer);
    state.pendingViewportTranslation = false;
    state.isTranslating = true;
    state.translationError = '';
    state._abortTranslation = false;
    state._accessExpiredNotified = false;
    const runId = ++state.translationRunId;
    const pageController = new AbortController();
    state.pageAbortController = pageController;
    let failed = false;
    let stopRemainingBatches = false;

    // 更新工具栏状态
    updateToolbarState();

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
        if (!silent) {
          showToast('当前窗口已翻译完成 ✓');
        }
        return;
      }

      const baseTranslatedCount = state.translatedCount || 0;
      let translatedCount = 0;

      // 先应用缓存中的翻译（切换模式时无需重新请求 API）
      const uncachedByText = new Map();
      for (const item of toTranslate) {
        if (isTranslationStopped(runId)) {
          return;
        }

        const cached = state.translationCache.get(item.text);
        if (cached !== undefined) {
          // 原样返回也是有效结果，不再重复请求无需翻译的文本。
          if (cached !== item.text && applyTranslation(item, cached)) {
            state.translatedNodes.add(item.node);
            translatedCount++;
            state.translatedCount = baseTranslatedCount + translatedCount;
          }
        } else {
          const items = uncachedByText.get(item.text) || [];
          items.push(item);
          uncachedByText.set(item.text, items);
        }
      }

      // 相同原文只提交一次，返回后应用到各个对应节点。
      const uncached = Array.from(uncachedByText.values());

      // 如果全部命中缓存，直接完成
      if (uncached.length === 0) {
        state.translatedCount = baseTranslatedCount + translatedCount;
        if (!silent) {
          showToast(`当前窗口翻译完成！已翻译 ${translatedCount} 段（缓存）✓`);
        }
        return;
      }

      // 正文优先且长段独立请求，避免与导航标签混在一起等待或触发整批回退。
      const batches = buildTranslationBatches(uncached);

      // 只有真正需要调用模型时才显示翻译动画，本地扫描和缓存命中不显示。
      syncActionStatus('translating');

      // 每个并发任务完成后立即领取下一批，不被同组最慢的请求阻塞。
      let nextBatch = 0;
      let completedBatches = 0;
      const processBatches = async () => {
        while (nextBatch < batches.length) {
          if (isTranslationStopped(runId) || stopRemainingBatches) return;
          const batch = batches[nextBatch++];
          const texts = batch.map(items => items[0].text);

          try {
            const response = await sendTranslationRequest({
              type: 'translateBatch',
              texts: texts,
              engineId: state.engine,
              targetLang: state.targetLang,
              sourceLang: state.sourceLang
            }, { signal: pageController.signal });

            if (response?.error) {
              const error = new Error(response.error);
              error.code = response.code;
              throw error;
            }

            if (isTranslationStopped(runId)) {
              return false;
            }

            if (!Array.isArray(response?.translations) ||
                response.translations.length !== batch.length) {
              const error = new Error('翻译服务返回的结果不完整，已保留原文');
              error.code = 'TRANSLATION_INVALID_RESULT';
              throw error;
            }

            for (let j = 0; j < batch.length; j++) {
              if (isTranslationStopped(runId)) {
                return false;
              }

              const items = batch[j];
              const text = items[0].text;
              const result = response.translations[j];
              if (typeof result !== 'string' || !result.trim()) {
                failed = true;
                state.translationError ||= '部分文本未返回有效译文，已保留原文；可手动重试或检查模型';
                continue;
              }
              const translation = result.trim();
              state.translationCache.set(text, translation);
              if (translation !== text) {
                for (const item of items) {
                  if (applyTranslation(item, translation)) {
                    state.translatedNodes.add(item.node);
                    translatedCount++;
                    state.translatedCount = baseTranslatedCount + translatedCount;
                  }
                }
              }
            }
          } catch (err) {
            if (isTranslationStopped(runId)) return false;
            if (isExtensionContextInvalidated(err) && err.code !== 'TRANSLATION_CHANNEL_CLOSED') {
              state._abortTranslation = true;
              return false;
            }
            failed = true;
            state.translationError = typeof err.code === 'string' && err.code.startsWith('TRANSLATION_')
              ? err.message
              : '翻译请求失败，已停止后续批次；请检查模型和服务配置后重试';
            // 内容或格式异常只影响本批；连接、鉴权、超时等请求错误才停止后续批次。
            if (!['TRANSLATION_INVALID_RESULT', 'TRANSLATION_TRUNCATED'].includes(err.code)) {
              stopRemainingBatches = true;
            }
            if (err.code === 'ACCESS_EXPIRED') {
              state._abortTranslation = true;
              state.access = { ...(state.access || {}), status: 'expired', configurationLocked: true };
              if (!state._accessExpiredNotified) {
                state._accessExpiredNotified = true;
                showToast('体验已结束，请点击扩展图标获取或使用积分');
              }
              return false;
            }
            console.error('AI Translate: 批次翻译失败', err);
          } finally {
            completedBatches++;
            if (!silent && !isTranslationStopped(runId)) {
              const progress = Math.round(completedBatches / batches.length * 100);
              showProgress(`当前窗口翻译中... ${progress}% (${translatedCount}/${toTranslate.length})`);
            }
          }
          if (nextBatch < batches.length && !stopRemainingBatches && !isTranslationStopped(runId)) {
            await sleep(CONFIG.INTER_BATCH_DELAY);
          }
        }
      };
      await Promise.all(Array.from(
        { length: Math.min(CONFIG.CONCURRENT_BATCHES, batches.length) },
        () => processBatches()
      ));
      if (isTranslationStopped(runId) || stopRemainingBatches) return;

      state.translatedCount = baseTranslatedCount + translatedCount;
      if (!silent && !failed) {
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
        state.translationError = '翻译处理失败，已保留原文和已有译文，请手动重试';
      }
    } finally {
      if (runId === state.translationRunId) {
        state.pageAbortController = null;
        state.isTranslating = false;
        hideProgress();
        updateToolbarState();
        if (failed) {
          // 出错后停止监听触发的重试，避免持续消耗 Token。
          disableViewportTranslation();
          syncActionStatus('error');
          showToast(state.translationError || '部分翻译失败，已保留原文，请手动重试');
        } else {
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
    state.pageAbortController?.abort();
    state.pageAbortController = null;
    state._abortTranslation = true;
    state.isTranslating = false;
    state.translationError = '';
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
    try {
      chrome.runtime.sendMessage({
        type: 'updateActionStatus',
        status,
        translatedCount: state.translatedCount || 0,
        isTranslating: state.isTranslating
      }).catch(() => {});
    } catch {
      // 重载扩展后旧页面上下文可能已失效，不能阻止本地错误提示和状态清理。
    }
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
    if (!state.pageTranslationEnabled) return false;
    if (state.enabled === false) return false;
    if (state.access?.status === 'expired') return false;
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

  function buildTranslationBatches(groups) {
    const prioritized = groups.map(items => ({ items, priority: getTranslationPriority(items) }))
      .sort((left, right) => left.priority - right.priority);
    const batches = [];
    let batch = [];
    let textLength = 0;

    for (const { items } of prioritized) {
      const length = items[0].text.length;
      if (length >= CONFIG.LONG_TEXT_THRESHOLD) {
        if (batch.length > 0) batches.push(batch);
        batch = [];
        textLength = 0;
        batches.push([items]);
        continue;
      }
      if (batch.length >= CONFIG.BATCH_SIZE || textLength + length > CONFIG.MAX_BATCH_TEXT_LENGTH) {
        batches.push(batch);
        batch = [];
        textLength = 0;
      }
      batch.push(items);
      textLength += length;
    }
    if (batch.length > 0) batches.push(batch);
    return batches;
  }

  function getTranslationPriority(items) {
    if (items[0].text.length >= CONFIG.LONG_TEXT_THRESHOLD) return 0;
    if (items.some(item => item.node.parentElement?.closest('h1, h2, h3'))) return 1;
    if (items.some(item => item.node.parentElement?.closest('article, main, [role="main"], blockquote, p'))) return 2;
    return 3;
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
    // 自动整页翻译不能替换用户正在划选或查看译文的原文，否则选区会消失。
    if ((state.isPointerSelecting || state.activeSelectionText) && isNodeInSelection(node)) return false;

    if (state.mode === 'bilingual') {
      return applyBilingual(node, parent, originalText, translation);
    } else {
      return applyImmersion(node, originalText, translation);
    }
  }

  function isNodeInSelection(node) {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return false;
    try {
      for (let index = 0; index < selection.rangeCount; index++) {
        if (selection.getRangeAt(index).intersectsNode(node)) return true;
      }
    } catch {
      // 选区或节点刚被网页移除时交给下一轮扫描。
      return true;
    }
    return false;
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
  function restorePage(showNotice = true) {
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
    if (showNotice) showToast('已恢复原始 ✓');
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
  async function sendTranslationRequest(message, { signal, timeoutMs = CONFIG.REQUEST_TIMEOUT_MS } = {}) {
    const cancelledError = () => Object.assign(new Error('翻译已取消'), { code: 'TRANSLATION_CANCELLED' });
    if (signal?.aborted) throw cancelledError();
    const requestId = `${Date.now()}-${++state.translationMessageId}`;
    let timeout;
    let cancel;
    const cancelBackgroundRequest = () => {
      try {
        chrome.runtime.sendMessage({ type: 'cancelTranslation', requestId }).catch(() => {});
      } catch {
        // 扩展已重新加载时无法通知旧后台，页面仍需结束等待。
      }
    };
    try {
      return await new Promise((resolve, reject) => {
        cancel = () => {
          cancelBackgroundRequest();
          reject(cancelledError());
        };
        signal?.addEventListener('abort', cancel, { once: true });
        timeout = setTimeout(() => {
          cancelBackgroundRequest();
          reject(Object.assign(new Error('等待翻译后台超时，已停止等待，请稍后重试；若反复出现，请重新加载扩展并刷新网页'), {
            code: 'TRANSLATION_TIMEOUT'
          }));
        }, timeoutMs);
        chrome.runtime.sendMessage({ ...message, requestId }).then(resolve, reject);
      });
    } catch (error) {
      if (isExtensionContextInvalidated(error) ||
          /message (?:channel|port) closed|listener indicated an asynchronous response|receiving end does not exist|could not establish connection/i.test(String(error?.message || ''))) {
        const interrupted = new Error('与翻译后台的连接已中断，未自动重试。请重新加载扩展，再刷新网页一次');
        interrupted.code = 'TRANSLATION_CHANNEL_CLOSED';
        throw interrupted;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      if (cancel) signal?.removeEventListener('abort', cancel);
    }
  }

  async function requestTranslation(text, signal) {
    // 划词只发一次请求；慢响应、限流和网络错误直接展示，避免重复等待。
    const response = await sendTranslationRequest({
      type: 'translate',
      text,
      selection: true
    }, { signal, timeoutMs: CONFIG.SELECTION_REQUEST_TIMEOUT_MS });

    if (response?.error) {
      const error = new Error(response.error);
      error.code = response.code;
      throw error;
    }

    const translation = typeof response?.translation === 'string'
      ? response.translation.trim()
      : '';
    if (!translation) throw new Error('翻译服务未返回结果');
    return translation;
  }

  function isExtensionContextInvalidated(error) {
    return !chrome.runtime?.id
      || /extension context invalidated/i.test(String(error?.message || ''));
  }

  async function translateText(text) {
    try {
      return await requestTranslation(text);
    } catch (err) {
      if (err.code === 'ACCESS_EXPIRED') {
        state.access = { ...(state.access || {}), status: 'expired', configurationLocked: true };
        showToast('体验已结束，请点击扩展图标获取或使用积分');
      }
      if (!isExtensionContextInvalidated(err)) {
        console.error('AI Translate: 翻译文本失败', err);
      }
      throw err;
    }
  }

  // ============ 翻译开关与选中文本翻译 ============
  function setPageTranslationEnabled(enabled) {
    if (state.pageTranslationEnabled === enabled) return;
    state.pageTranslationEnabled = enabled;
    if (!enabled) {
      // 停止请求、移除滚动 / DOM 监听并恢复原文；划词翻译设置保持独立。
      restorePage(false);
      return;
    }
    state.enabled = true;
    state.autoTranslationStarted = false;
    scheduleAutoTranslate();
  }

  function handleStorageSettingsChanged(changes, areaName) {
    if (areaName !== 'sync' || !changes.settings) return;

    const settings = changes.settings.newValue || {};
    state.uiLanguage = settings.uiLanguage || 'zh-CN';
    // 配置变化后停止旧请求并清空页面缓存，避免把旧模型的结果用于新请求。
    if (['engine', 'sourceLang', 'targetLang', 'modelSelections'].some(key =>
      JSON.stringify(changes.settings.oldValue?.[key]) !== JSON.stringify(settings[key])
    )) {
      stopTranslation(false);
      hideInlinePopup();
      state.translationCache.clear();
      applyTranslationOptions(settings);
      state.modelSelections = settings.modelSelections || {};
      state.commentRecords.forEach(resetCommentTranslation);
    }
    setCommentTranslationEnabled(settings.commentTranslationEnabled !== false);
    const pageEnabled = settings.pageTranslationEnabled !== false;
    if (!state.pageTranslationEnabled && pageEnabled) {
      // 在关闭期间可能更改了翻译设置，重新开启时使用已保存的最新配置。
      if (['engine', 'sourceLang', 'targetLang'].some(key =>
        settings[key] !== undefined && settings[key] !== state[key]
      ) || JSON.stringify(settings.modelSelections || {}) !== JSON.stringify(state.modelSelections || {})) {
        state.translationCache.clear();
      }
      applyTranslationOptions(settings);
      state.modelSelections = settings.modelSelections || {};
    }
    setPageTranslationEnabled(pageEnabled);
    const enabled = settings.selectionTranslationEnabled !== false;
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

    state.selectionAbortController?.abort();
    const controller = new AbortController();
    state.selectionAbortController = controller;
    const requestId = ++state.selectionRequestId;
    state.activeSelectionText = snapshot.text;
    showInlinePopup(snapshot.rect, snapshot.text, '翻译中...', { loading: true });

    let translation;
    try {
      translation = state.translationCache.has(snapshot.text)
        ? state.translationCache.get(snapshot.text)
        : await requestTranslation(snapshot.text, controller.signal);
    } catch (error) {
      if (requestId !== state.selectionRequestId) return;

      if (isExtensionContextInvalidated(error) && error.code !== 'TRANSLATION_CHANNEL_CLOSED') {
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
    } finally {
      if (state.selectionAbortController === controller) {
        state.selectionAbortController = null;
      }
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

    if (error?.code === 'TRANSLATION_TIMEOUT') {
      return `翻译超时：${message}`;
    }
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
    const hadActiveSelection = Boolean(state.activeSelectionText);
    clearTimeout(state.selectionTimer);
    state.selectionRequestId++;
    state.selectionAbortController?.abort();
    state.selectionAbortController = null;
    state.activeSelectionText = '';

    const popup = document.querySelector('.ai-translate-inline-popup');
    if (popup) {
      popup.style.display = 'none';
    }
    if (hadActiveSelection && state.viewportTranslationEnabled) {
      // 选区关闭后用已返回的缓存补上暂缓替换的正文。
      scheduleViewportTranslation();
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
      element?.closest?.('.ai-translate-inline-popup') ||
      element?.closest?.(`.${COMMENT_UI_CLASS}`)
    );
  }

  // ============ X 帖子与评论翻译按钮 ============
  function commentLabel(key) {
    const labels = {
      translate: ['翻译', 'Translate'],
      cancel: ['取消翻译', 'Cancel translation'],
      loading: ['翻译中…', 'Translating…'],
      hide: ['收起译文', 'Hide translation'],
      show: ['显示译文', 'Show translation'],
      retry: ['重试翻译', 'Retry translation'],
      title: ['翻译这条已显示的正文', 'Translate the text currently shown'],
      tooLong: ['这条内容较长，请分段划词翻译。', 'This text is too long. Please translate smaller selections.']
    };
    return labels[key][state.uiLanguage === 'en' ? 1 : 0];
  }

  function initCommentTranslation() {
    if (!state.commentTranslationEnabled || state.commentObserver || !document.body) return;
    if (!['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'].includes(location.hostname)) return;

    state.commentObserver = new MutationObserver(mutations => {
      if (mutations.some(mutation => !isExtensionMutation(mutation))) scheduleCommentScan();
    });
    state.commentObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
    scanCommentButtons();
  }

  function setCommentTranslationEnabled(enabled) {
    state.commentTranslationEnabled = enabled;
    if (enabled) {
      initCommentTranslation();
      if (state.commentObserver) scheduleCommentScan();
      return;
    }
    state.commentObserver?.disconnect();
    state.commentObserver = null;
    clearTimeout(state.commentScanTimer);
    state.commentScanTimer = null;
    state.commentRecords.forEach(record => {
      resetCommentTranslation(record);
      record.host.remove();
    });
    state.commentRecords.clear();
  }

  function scheduleCommentScan() {
    if (!state.commentObserver || state.commentScanTimer !== null) return;
    state.commentScanTimer = setTimeout(() => {
      state.commentScanTimer = null;
      scanCommentButtons();
    }, CONFIG.COMMENT_SCAN_DELAY);
  }

  function scanCommentButtons() {
    if (!state.commentTranslationEnabled) return;
    // X 会回收列表节点；移出页面的请求和按钮记录必须一起释放。
    state.commentRecords.forEach((record, body) => {
      if (!body.isConnected || !body.matches(COMMENT_TEXT_SELECTOR)) {
        resetCommentTranslation(record);
        record.host.remove();
        state.commentRecords.delete(body);
      }
    });

    document.querySelectorAll(COMMENT_TEXT_SELECTOR).forEach(body => {
      if (body.closest('button, [role="button"], [contenteditable="true"]')) return;
      const source = readCommentSource(body);
      if (!source) {
        const existing = state.commentRecords.get(body);
        if (existing) {
          resetCommentTranslation(existing);
          existing.host.remove();
          state.commentRecords.delete(body);
        }
        return;
      }

      let record = state.commentRecords.get(body);
      if (!record) {
        record = createCommentButton(body, source);
        state.commentRecords.set(body, record);
      } else if (source !== record.source) {
        resetCommentTranslation(record);
        record.source = source;
      }

      // 引用帖的正文可能位于整块可点击卡片内，按钮放到卡片外，避免嵌套交互元素。
      const article = body.closest('article[data-testid="tweet"]');
      const link = body.closest('a, [role="link"]');
      const anchor = link && article.contains(link) ? link : body;
      if (record.host.previousElementSibling !== anchor) anchor.after(record.host);
      renderCommentButton(record);
    });
  }

  function readCommentSource(body) {
    // 只读正文，保持链接文字、表情和段落；整页翻译已替换的部分取回原文。
    const copy = body.cloneNode(true);
    copy.querySelectorAll(`[${CONFIG.TRANSLATION_ATTR}]`).forEach(element => {
      if (element.getAttribute(CONFIG.TYPE_ATTR) === 'bilingual') {
        element.remove();
      } else {
        element.replaceWith(document.createTextNode(element.getAttribute(CONFIG.ORIGINAL_ATTR) || element.textContent));
      }
    });
    copy.querySelectorAll(`.${COMMENT_UI_CLASS}, script, style, button, [role="button"], [hidden], [aria-hidden="true"]`).forEach(element => element.remove());
    copy.querySelectorAll('img').forEach(element => element.replaceWith(document.createTextNode(element.getAttribute('alt') || '')));
    copy.querySelectorAll('br').forEach(element => element.replaceWith(document.createTextNode('\n')));
    copy.querySelectorAll('p, div, li').forEach(element => element.append(document.createTextNode('\n')));
    return (copy.textContent || '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function createCommentButton(body, source) {
    const host = document.createElement('div');
    host.className = COMMENT_UI_CLASS;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ai-translate-comment-button';
    const output = document.createElement('div');
    output.className = 'ai-translate-comment-result';
    output.id = `ai-translate-comment-result-${++state.commentResultId}`;
    output.dir = 'auto';
    output.hidden = true;
    output.setAttribute('role', 'status');
    output.setAttribute('aria-live', 'polite');
    button.setAttribute('aria-controls', output.id);
    host.append(button, output);

    const record = { body, source, host, button, output, translation: '', error: '', controller: null, version: 0 };
    host.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (event.target === button) toggleCommentTranslation(record);
    });
    // 保留按钮的键盘操作，同时阻止 X 把事件当作打开帖子或其他快捷操作。
    ['mousedown', 'mouseup', 'keydown', 'keyup'].forEach(type => {
      host.addEventListener(type, event => event.stopPropagation());
    });
    return record;
  }

  function renderCommentButton(record) {
    const loading = Boolean(record.controller);
    if (record.body.isConnected) {
      record.host.style.color = window.getComputedStyle(record.body).color;
    }
    record.host.classList.toggle('loading', loading);
    record.host.classList.toggle('error', Boolean(record.error));
    record.button.title = commentLabel('title');
    record.button.textContent = commentLabel(loading ? 'cancel' : record.error ? 'retry' : record.translation ? (record.output.hidden ? 'show' : 'hide') : 'translate');
    record.button.setAttribute('aria-expanded', String(!record.output.hidden));
    record.output.setAttribute('aria-busy', String(loading));
    if (loading) record.output.textContent = commentLabel('loading');
  }

  function resetCommentTranslation(record) {
    record.version++;
    record.controller?.abort();
    record.controller = null;
    record.translation = '';
    record.error = '';
    record.output.textContent = '';
    record.output.hidden = true;
    renderCommentButton(record);
  }

  async function toggleCommentTranslation(record) {
    if (!state.commentTranslationEnabled || !record.body.isConnected) return;
    hideInlinePopup();
    if (record.controller) {
      resetCommentTranslation(record);
      return;
    }
    const source = readCommentSource(record.body);
    if (source !== record.source) {
      resetCommentTranslation(record);
      record.source = source;
    }
    if (record.translation) {
      record.output.hidden = !record.output.hidden;
      renderCommentButton(record);
      return;
    }
    if (!source) return;
    if (source.length > CONFIG.MAX_TEXT_LENGTH) {
      record.error = commentLabel('tooLong');
      record.output.textContent = record.error;
      record.output.hidden = false;
      renderCommentButton(record);
      return;
    }

    const controller = new AbortController();
    const version = ++record.version;
    record.controller = controller;
    record.error = '';
    record.output.hidden = false;
    renderCommentButton(record);
    try {
      const translation = await requestTranslation(source, controller.signal);
      if (version !== record.version || !record.body.isConnected || state.commentRecords.get(record.body) !== record) return;
      if (readCommentSource(record.body) !== source) {
        resetCommentTranslation(record);
        scheduleCommentScan();
        return;
      }
      record.translation = translation;
      record.output.textContent = translation;
    } catch (error) {
      if (version !== record.version || !record.body.isConnected || state.commentRecords.get(record.body) !== record) return;
      if (readCommentSource(record.body) !== source) {
        resetCommentTranslation(record);
        scheduleCommentScan();
        return;
      }
      record.error = formatSelectionTranslationError(error);
      record.output.textContent = record.error;
    } finally {
      if (version === record.version) {
        record.controller = null;
        renderCommentButton(record);
      }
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
    if (isExtensionOwnedNode(mutation.target)) return true;
    if (mutation.type !== 'childList') return false;

    // 插入译文时 target 是网页原有父节点，应检查实际增删节点。
    // 沉浸式替换移除的原文节点已被记录，不能把它当成页面新增内容。
    const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
    return nodes.length > 0 && nodes.every(node =>
      isExtensionOwnedNode(node) || state.translatedNodes.has(node)
    );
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
