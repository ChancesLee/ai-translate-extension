/**
 * 后台共享的译文缓存：只保存请求指纹与成功译文，不另存原文、地址或密钥。
 * 单条与批量分别按完整输入匹配，避免把批量上下文中的译文混用于独立句子。
 */
const STORAGE_KEY = 'translationResultCache';
const MAX_ENTRIES = 300;
const MAX_CHARACTERS = 500000;
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

const entries = new Map();
const pending = new Map();
let loadPromise;
let writeQueue = Promise.resolve();
let generation = 0;

function isCacheable(result) {
  const isText = value => typeof value === 'string' && Boolean(value.trim());
  return isText(result) || (
    Array.isArray(result) && result.length > 0 && result.every(isText)
  );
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

function persistCache() {
  // 并发批次依次落盘，写入时取最新快照，避免较旧结果覆盖新结果。
  writeQueue = writeQueue.catch(() => {}).then(() =>
    chrome.storage.local.set({ [STORAGE_KEY]: Object.fromEntries(entries) })
  );
  return writeQueue;
}

function cancelledError() {
  const error = new Error('翻译已取消');
  error.code = 'TRANSLATION_CANCELLED';
  return error;
}

function copyResult(result) {
  return Array.isArray(result) ? [...result] : result;
}

function subscribe(task, signal) {
  task.subscribers++;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', cancel);
      task.subscribers--;
      callback(value);
      // 一个页面取消，不应中断其他页面仍在等待的同一请求。
      if (task.subscribers === 0 && !task.finished) task.controller.abort();
    };
    const cancel = () => finish(reject, cancelledError());
    signal?.addEventListener('abort', cancel, { once: true });
    task.promise.then(
      result => finish(resolve, copyResult(result)),
      error => finish(reject, error)
    );
    if (signal?.aborted) cancel();
  });
}

async function withTranslationCache({ context, signal, timeoutMs = 60000, bypassCache = false }, operation) {
  if (signal?.aborted) throw cancelledError();
  // “测试连接”始终访问服务，不能用缓存掩盖失效的密钥或连接问题。
  if (bypassCache) return operation(signal);

  await loadCache();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(context)));
  const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (signal?.aborted) throw cancelledError();
  pruneCache();
  const cached = entries.get(key);
  if (cached) {
    entries.delete(key);
    entries.set(key, cached);
    return copyResult(cached.result);
  }

  // 保留划词和整页各自的超时语义，只合并等待时限相同的请求。
  const pendingKey = key + ':' + timeoutMs;
  let task = pending.get(pendingKey);
  if (!task || task.controller.signal.aborted) {
    task = { controller: new AbortController(), subscribers: 0, finished: false };
    const requestGeneration = generation;
    task.promise = Promise.resolve()
      .then(() => operation(task.controller.signal))
      .then(async result => {
        if (!task.controller.signal.aborted && requestGeneration === generation && isCacheable(result)) {
          entries.delete(key);
          entries.set(key, { result: copyResult(result), expiresAt: Date.now() + TTL_MS });
          pruneCache();
          await persistCache().catch(() => {});
        }
        return result;
      })
      .finally(() => {
        task.finished = true;
        if (pending.get(pendingKey) === task) pending.delete(pendingKey);
      });
    pending.set(pendingKey, task);
  }
  return subscribe(task, signal);
}

async function clearTranslationCache() {
  await loadCache();
  generation++;
  entries.clear();
  // 清理前已在途的请求可以完成，但不能重新填回刚清空的缓存。
  await persistCache();
  return { success: true };
}

export { withTranslationCache, clearTranslationCache };
