const CODEX_LOCAL_ID = 'codex-local';
const CODEX_NATIVE_HOST = 'com.ai_translate_extension.codex';
const CODEX_AUTO_MODEL = 'auto';
const CODEX_TIMEOUT_MS = 120000;
const nativeRequests = new Map();
let nativePort;
let nextNativeRequestId = 0;

function getNativePort() {
  if (nativePort) return nativePort;
  const port = chrome.runtime.connectNative(CODEX_NATIVE_HOST);
  nativePort = port;
  port.onMessage.addListener(response => {
    if (response?.id === undefined && response?.error) {
      for (const request of nativeRequests.values()) request.finish(new Error(response.error));
      return;
    }
    const request = nativeRequests.get(response?.id);
    if (!request) return;
    if (response.type === 'partial') request.onUpdate?.(response.text);
    else request.finish(response.error ? new Error(response.error) : null, response);
  });
  port.onDisconnect.addListener(() => {
    if (nativePort !== port) return;
    nativePort = undefined;
    const message = chrome.runtime.lastError?.message || '';
    const description = /not found|forbidden/i.test(message)
      ? '浏览器还未注册本机 Codex，请先运行设置页的安装命令'
      : `与本机 Codex 的连接已断开${message ? `（${message}）` : ''}`;
    for (const request of nativeRequests.values()) request.finish(new Error(description));
  });
  return port;
}

function requestLocalCodex(request, signal, onUpdate) {
  signal.throwIfAborted();
  if (!chrome.runtime.connectNative) throw new Error('扩展尚未获得本机应用连接权限，请重新加载扩展，并确认浏览器显示的新权限');

  return new Promise((resolve, reject) => {
    const port = getNativePort();
    const id = ++nextNativeRequestId;
    function finish(error, response) {
      signal.removeEventListener('abort', cancel);
      nativeRequests.delete(id);
      if (error) reject(error);
      else resolve(response);
    }
    const cancel = () => {
      finish(signal.reason);
      try {
        port.postMessage({ type: 'cancel', id });
      } catch {
        // 端口若已断开，本机进程会自行中止。
      }
    };
    nativeRequests.set(id, { finish, onUpdate });
    signal.addEventListener('abort', cancel, { once: true });
    try {
      port.postMessage({ ...request, id, stream: Boolean(onUpdate) });
    } catch (error) {
      finish(error);
    }
  });
}

function getCodexModel(provider, selectedModel) {
  const models = provider?.codexModels || [];
  return selectedModel === CODEX_AUTO_MODEL
    ? models.find(model => model.isDefault) || models[0]
    : models.find(model => model.id === selectedModel);
}

function getCodexEffort(provider, model, effort) {
  return getCodexModel(provider, model)?.efforts.includes(effort) ? effort : '';
}

function renderCodexEfforts(select, provider, model, effort, language) {
  const zh = language !== 'en';
  const labels = zh ? { none: '关闭', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高', ultra: '超高' } : {};
  const choices = getCodexModel(provider, model)?.efforts || [];
  select.replaceChildren(new Option(zh ? '模型默认' : 'Model default', ''));
  choices.forEach(value => select.append(new Option(labels[value] || value, value)));
  select.value = getCodexEffort(provider, model, effort);
}

export {
  CODEX_LOCAL_ID,
  CODEX_NATIVE_HOST,
  CODEX_AUTO_MODEL,
  CODEX_TIMEOUT_MS,
  getCodexModel,
  getCodexEffort,
  renderCodexEfforts,
  requestLocalCodex
};
