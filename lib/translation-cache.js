/**
 * 后台共享的译文缓存：只保存请求指纹与成功译文，不另存原文、地址或密钥。
 * 每个文本独立查找，单条请求可以复用批量请求的结果。
 */
const STORAGE_KEY = 'translationResultCache';
const MAX_ENTRIES = 2500;
const MAX_CHARACTERS = 500000;
const WRITE_DELAY_MS = 300;
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

const entries = new Map();
const pending = new Map();
let loadPromise;
let writeQueue = Promise.resolve();
let writeTimer;
let generation = 0;

function isCacheable(result) {
  return typeof result === 'string' && Boolean(result.trim());
}

function pruneCache() {
  const now = Date.now();
  let characters = 0;
  for (const [key, entry] of entries) {
    if (!Number.isFinite(entry?.expiresAt) || entry.expiresAt <= now || !isCacheable(entry.result)) {
      entries.delete(key);
    } else {
      characters += key.length + JSON.stringify(entry).length;
    }
  }
  while (entries.size > MAX_ENTRIES || characters > MAX_CHARACTERS) {
    const key = entries.keys().next().value;
    characters -= key.length + JSON.stringify(entries.get(key)).length;
    entries.delete(key);
  }
}

async function loadCache() {
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const data = await chrome.storage.local.get(STORAGE_KEY);
        for (const [key, entry] of Object.entries(data[STORAGE_KEY] || {})) {
          if (/^[a-f0-9]{64}$/.test(key)) entries.set(key, entry);
        }
        pruneCache();
      } catch {
        // 缓存不可用时仍允许正常翻译。
        entries.clear();
      }
    })();
  }
  await loadPromise;
}

function persistCache(snapshot) {
  // 并发批次依次落盘，写入时取最新快照，避免较旧结果覆盖新结果。
  writeQueue = writeQueue.catch(() => {}).then(() =>
    chrome.storage.local.set({ [STORAGE_KEY]: snapshot ?? Object.fromEntries(entries) })
  );
  return writeQueue;
}

function scheduleCacheWrite() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = undefined;
    void persistCache().catch(() => {});
  }, WRITE_DELAY_MS);
}

function cancelledError() {
  const error = new Error('翻译已取消');
  error.code = 'TRANSLATION_CANCELLED';
  return error;
}

function subscribe(task, { signal, onUpdate, waitMs }) {
  const { group, index } = task;
  group.subscribers++;
  task.subscribers++;
  return new Promise((resolve, reject) => {
    const finish = (callback, value) => {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      task.subscribers--;
      task.listeners.delete(onUpdate);
      if (--group.subscribers === 0 && !group.finished) group.controller.abort();
      callback(value);
    };
    let settled = false;
    const settle = (callback, value) => {
      if (settled) return;
      settled = true;
      finish(callback, value);
    };
    const cancel = () => settle(reject, cancelledError());
    const timeout = waitMs && setTimeout(() => {
      const error = new Error(`翻译请求超过 ${waitMs / 1000} 秒，已停止等待`);
      error.code = 'TRANSLATION_TIMEOUT';
      settle(reject, error);
    }, waitMs);
    signal?.addEventListener('abort', cancel, { once: true });
    if (onUpdate) {
      task.listeners.add(onUpdate);
      if (task.partial !== undefined) onUpdate(task.partial);
    }
    group.promise.then(results => settle(resolve, results[index]), error => settle(reject, error));
    if (signal?.aborted) cancel();
  });
}

async function withTranslationBatchCache({ contexts, signal, bypassCache = false, refreshCache = false, ...subscription }, operation) {
  if (signal?.aborted) throw cancelledError();
  // “测试连接”始终访问服务。
  if (bypassCache && !refreshCache) {
    return operation(contexts.map((_, index) => index), signal, (_, text) => subscription.onUpdate?.(text));
  }

  await loadCache();
  const encoder = new TextEncoder();
  const keys = await Promise.all(contexts.map(async context => {
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(context)));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }));
  if (signal?.aborted) throw cancelledError();
  const misses = [];
  const group = { controller: new AbortController(), subscribers: 0, finished: false };
  const rows = keys.map((key, index) => {
    const cached = bypassCache ? undefined : entries.get(key);
    if (cached?.expiresAt > Date.now()) {
      entries.delete(key);
      entries.set(key, cached);
      return { cached: cached.result };
    }

    let task = bypassCache ? undefined : pending.get(key);
    if (!task || task.group.controller.signal.aborted) {
      task = { key, index: misses.length, inputIndex: index, group, listeners: new Set(), subscribers: 0 };
      misses.push(task);
      pending.set(key, task);
    }
    return { task };
  });

  if (misses.length) {
    const requestGeneration = generation;
    const publish = (index, text) => {
      const task = misses[index];
      task.partial = text;
      for (const listener of task.listeners) listener(text);
    };
    group.promise = Promise.resolve()
      .then(() => operation(misses.map(task => task.inputIndex), group.controller.signal, publish))
      .then(results => {
        if (group.controller.signal.aborted || requestGeneration !== generation) return results;
        let changed = false;
        for (const task of misses) {
          const { key, index, subscribers } = task;
          const result = results[index];
          if (!subscribers || !isCacheable(result) || pending.get(key) !== task) continue;
          entries.delete(key);
          entries.set(key, { result, expiresAt: Date.now() + TTL_MS });
          changed = true;
        }
        if (changed) {
          pruneCache();
          scheduleCacheWrite();
        }
        return results;
      })
      .finally(() => {
        group.finished = true;
        for (const task of misses) {
          if (pending.get(task.key) === task) pending.delete(task.key);
        }
      });
  }

  const controller = new AbortController();
  const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  try {
    return await Promise.all(rows.map(({ task, cached }) =>
      task ? subscribe(task, { signal: requestSignal, ...subscription }) : cached
    ));
  } finally {
    controller.abort();
  }
}

async function withTranslationCache({ context, ...options }, operation) {
  const [result] = await withTranslationBatchCache({ ...options, contexts: [context] }, async (_, signal, publish) => [
    await operation(signal, options.onUpdate ? text => publish(0, text) : undefined)
  ]);
  return result;
}

async function clearTranslationCache() {
  await loadCache();
  generation++;
  entries.clear();
  pending.clear();
  clearTimeout(writeTimer);
  writeTimer = undefined;
  // 清理前已在途的请求可以完成，但不能重新填回刚清空的缓存。
  await persistCache({});
  return { success: true };
}

export { withTranslationCache, withTranslationBatchCache, clearTranslationCache };
