import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { endianness, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { CODEX_AUTO_MODEL, CODEX_TIMEOUT_MS } from '../lib/codex-local.js';

// 用空目录启动 Codex，避免向翻译请求加载当前项目的指令和配置。
const workDir = await mkdtemp(join(tmpdir(), 'ai-translate-codex-'));
process.once('exit', () => rmSync(workDir, { recursive: true, force: true }));
const cliEnvironment = { ...process.env };
delete cliEnvironment.OPENAI_API_KEY;
delete cliEnvironment.CODEX_API_KEY;
delete cliEnvironment.OPENAI_BASE_URL;
const openaiConfig = ['-c', 'model_provider="openai"', '-c', 'forced_login_method="chatgpt"'];
const controller = new AbortController();
const APP_SERVER_IDLE_MS = 60000;
const RPC_TIMEOUT_MS = 8000;
const disabledFeatures = ['shell_tool', 'apps', 'plugins', 'multi_agent', 'view_image', 'hooks', 'image_generation', 'memories', 'skill_mcp_dependency_install'];
let appServer;
let appServerStartup;

async function withCodex(args, signal, operation) {
  signal.throwIfAborted();
  const child = spawn('codex', args, {
    cwd: workDir,
    env: cliEnvironment,
    signal,
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true
  });
  let startError;
  child.on('error', error => { startError = error; });
  child.stdin.on('error', () => {});
  const exit = new Promise(resolve => child.once('close', resolve));
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const abort = () => lines.close();
  signal.addEventListener('abort', abort, { once: true });
  async function* messages() {
    for await (const line of lines) {
      if (line.trim()) yield JSON.parse(line);
    }
    signal.throwIfAborted();
    const code = await exit;
    if (startError?.code === 'ENOENT') throw new Error('找不到 Codex CLI，请确认终端中的 codex 命令可用');
    if (code !== 0) throw new Error('Codex CLI 执行失败，请检查版本和 ChatGPT 登录状态');
  }

  try {
    return await operation(child.stdin, messages());
  } finally {
    signal.removeEventListener('abort', abort);
    lines.close();
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

async function listModels(signal) {
  const args = ['app-server', '--stdio', ...openaiConfig, '--disable', 'apps', '--disable', 'plugins'];
  return withCodex(args, signal, async (stdin, messages) => {
    const send = (method, params, id) => stdin.write(`${JSON.stringify({ method, params, id })}\n`);
    send('initialize', { clientInfo: { name: 'ai_translate_extension', version: '1.0.0' } }, 0);
    const models = new Map();
    for await (const message of messages) {
      if (message.id === undefined || message.method) continue;
      if (message.error) throw new Error(message.error.message || 'Codex 未返回模型列表');
      if (message.id === 0) {
        send('initialized');
        send('model/list', { limit: 100 }, 1);
      } else if (message.id === 1) {
        for (const item of message.result.data) {
          if (item.hidden || item.inputModalities?.includes('text') === false) continue;
          const id = item.model || item.id;
          models.set(id, {
            id,
            name: item.displayName || id,
            isDefault: item.isDefault === true,
            efforts: (item.supportedReasoningEfforts || []).map(option => option.reasoningEffort)
          });
        }
        if (!message.result.nextCursor) return [...models.values()];
        send('model/list', { limit: 100, cursor: message.result.nextCursor }, 1);
      }
    }
    throw new Error('Codex 未返回模型列表');
  });
}

async function translateWithExec({ model, effort, instructions, text }, signal) {
  const args = [
    '-a', 'never', 'exec', '--json', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check',
    '--sandbox', 'read-only', ...openaiConfig,
    '--disable', 'shell_tool', '--disable', 'apps', '--disable', 'plugins',
    '--disable', 'multi_agent', '--disable', 'view_image', '-c', 'web_search="disabled"',
    '-c', `developer_instructions=${JSON.stringify(instructions)}`
  ];
  if (model !== CODEX_AUTO_MODEL) args.push('--model', model);
  if (effort) args.push('-c', `model_reasoning_effort=${JSON.stringify(effort)}`);
  args.push('-');
  return withCodex(args, signal, async (stdin, events) => {
    stdin.end(JSON.stringify({ source_text: text }));
    let translation = '';
    let completed = false;
    for await (const event of events) {
      if (event.type === 'turn.failed') throw new Error(event.error?.message || 'Codex 翻译失败');
      if (event.type === 'turn.completed') completed = true;
      if (event.type === 'item.completed' && event.item.type === 'agent_message') {
        translation = event.item.text.trim();
      }
    }
    if (!completed || !translation) throw new Error('Codex 未返回完整译文');
    return translation;
  });
}

function openAppServer(mcpNames = []) {
  const args = [
    '-a', 'never', 'app-server', '--stdio', ...openaiConfig,
    ...disabledFeatures.flatMap(feature => ['--disable', feature]),
    '-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0',
    ...mcpNames.flatMap(name => ['-c', `mcp_servers.${name}.enabled=false`])
  ];
  const child = spawn('codex', args, {
    cwd: workDir, env: cliEnvironment, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map();
  const turns = new Map();
  let nextId = 0;
  let closed = false;

  const connection = { request, notify, close, turns };
  function close(error = new Error('Codex app-server 已停止')) {
    if (closed) return;
    closed = true;
    if (appServer === connection) appServer = undefined;
    controller.signal.removeEventListener('abort', stop);
    lines.close();
    child.stdin.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    for (const finish of pending.values()) finish(error);
    for (const turn of turns.values()) turn.reject(error);
  }

  function write(message) {
    if (closed) throw new Error('Codex app-server 连接已断开');
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => close(new Error(`Codex app-server 响应超时（${method}）`)), RPC_TIMEOUT_MS);
      const finish = (error, result) => {
        clearTimeout(timer);
        pending.delete(id);
        if (error) reject(error);
        else resolve(result);
      };
      pending.set(id, finish);
      try {
        write({ id, method, params });
      } catch (error) {
        finish(error);
      }
    });
  }

  function notify(method) {
    write({ method });
  }

  const stop = () => close();
  controller.signal.addEventListener('abort', stop, { once: true });
  child.on('error', close);
  child.stdin.on('error', close);
  child.once('close', stop);
  lines.on('error', close);
  lines.on('line', line => {
    if (!line.trim() || closed) return;
    try {
      const { id, method, params, result, error } = JSON.parse(line);
      if (method && id !== undefined) {
        // 翻译桥接不提供工具调用或审批。
        write({ id, error: { code: -32601, message: 'Unsupported request' } });
      } else if (id !== undefined) {
        pending.get(id)?.(error ? new Error(error.message) : null, result);
      } else if (method) {
        turns.get(params?.threadId)?.receive(method, params);
      }
    } catch (error) {
      close(error);
    }
  });
  return connection;
}

async function startAppServer(mcpNames = []) {
  controller.signal.throwIfAborted();
  const connection = openAppServer(mcpNames);
  try {
    await connection.request('initialize', { clientInfo: { name: 'ai_translate_extension', version: '1.0.0' } });
    connection.notify('initialized');
    const { config } = await connection.request('config/read', { cwd: workDir });
    if (config.web_search !== 'disabled' || disabledFeatures.some(feature => config.features?.[feature] !== false)) {
      throw new Error('Codex app-server 未应用隔离设置');
    }
    const enabledMcp = Object.entries(config.mcp_servers || {})
      .filter(([, server]) => server.enabled !== false).map(([name]) => name);
    if (enabledMcp.length) {
      if (mcpNames.length || enabledMcp.some(name => !/^[A-Za-z0-9_-]+$/.test(name))) {
        throw new Error('Codex app-server 未能禁用 MCP 服务');
      }
      connection.close();
      return startAppServer(enabledMcp);
    }
    appServer = connection;
    return connection;
  } catch (error) {
    connection.close();
    throw error;
  }
}

function getAppServer() {
  if (appServer) return Promise.resolve(appServer);
  appServerStartup ||= startAppServer().finally(() => { appServerStartup = undefined; });
  return appServerStartup;
}

async function translateWithAppServer({ model, effort, instructions, text }, signal, onUpdate) {
  const connection = await getAppServer();
  signal.throwIfAborted();
  const { thread, cwd, approvalPolicy, sandbox } = await connection.request('thread/start', {
    cwd: workDir, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only',
    model: model === CODEX_AUTO_MODEL ? undefined : model,
    developerInstructions: instructions
  });
  const threadId = thread.id;
  let startTurn;
  let completed = false;
  let abort;
  try {
    signal.throwIfAborted();
    if (!thread.ephemeral || cwd !== workDir || approvalPolicy !== 'never' ||
        sandbox?.type !== 'readOnly' || sandbox.networkAccess !== false) {
      throw new Error('Codex 翻译线程未应用隔离设置');
    }
    const translation = new Promise((resolve, reject) => {
      let itemId;
      let partial = '';
      let final = '';
      let streamed = false;
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      connection.turns.set(threadId, {
        reject,
        receive(method, params) {
          if (method === 'item/agentMessage/delta' && params.delta) {
            if (itemId !== params.itemId) {
              itemId = params.itemId;
              partial = '';
            }
            streamed = true;
            partial += params.delta;
            if (!signal.aborted) onUpdate?.(partial);
          } else if (method === 'item/completed' && params.item.type === 'agentMessage' && params.item.phase !== 'commentary') {
            final = params.item.text.trim();
          } else if (method === 'turn/completed') {
            completed = true;
            const { turn } = params;
            if (turn.status === 'completed' && streamed && final) resolve(final);
            else reject(new Error(turn.error?.message || 'Codex app-server 未返回完整的流式译文'));
          }
        }
      });
      startTurn = connection.request('turn/start', {
        threadId,
        effort: effort || undefined,
        input: [{ type: 'text', text: JSON.stringify({ source_text: text }), text_elements: [] }]
      });
      startTurn.catch(reject);
    });
    return await translation;
  } finally {
    if (abort) signal.removeEventListener('abort', abort);
    connection.turns.delete(threadId);
    if (startTurn && !completed) {
      const started = await startTurn.catch(() => null);
      if (started) {
        await connection.request('turn/interrupt', { threadId, turnId: started.turn.id }).catch(() => {});
      }
    }
    await connection.request('thread/unsubscribe', { threadId }).catch(() => {});
  }
}

async function translate(body, signal, onUpdate) {
  try {
    const appSignal = AbortSignal.any([signal, AbortSignal.timeout(80000)]);
    return await translateWithAppServer(body, appSignal, onUpdate);
  } catch {
    signal.throwIfAborted();
    onUpdate?.('');
    return translateWithExec(body, signal);
  }
}

const littleEndian = endianness() === 'LE';
const maxInputBytes = 256 * 1024;
const requests = new Map();
let input = Buffer.alloc(0);
let idleTimer;

function reply(payload) {
  if (controller.signal.aborted) return;
  let body = Buffer.from(JSON.stringify(payload), 'utf8');
  if (body.length > 1024 * 1024) {
    if (payload.type === 'partial') return;
    body = Buffer.from(JSON.stringify({ id: payload.id, error: 'Codex 返回的译文太长，请分段翻译' }));
  }
  const header = Buffer.alloc(4);
  if (littleEndian) header.writeUInt32LE(body.length);
  else header.writeUInt32BE(body.length);
  process.stdout.write(Buffer.concat([header, body]));
}

async function handleRequest(body, requestSignal) {
  if (body?.type === 'models') {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(18000)]);
    return { models: await listModels(signal) };
  }
  if (body?.type !== 'translate' || typeof body.model !== 'string' ||
      !/^\w[\w./:-]{0,119}$/.test(body.model) ||
      (body.effort && (typeof body.effort !== 'string' || !/^[a-z]{1,16}$/.test(body.effort))) ||
      typeof body.instructions !== 'string' || typeof body.text !== 'string' || !body.text.trim()) {
    throw new Error('Codex 翻译请求格式无效');
  }
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(CODEX_TIMEOUT_MS - 5000)]);
  const onUpdate = body.stream === true
    ? text => { if (!signal.aborted) reply({ id: body.id, type: 'partial', text }); }
    : undefined;
  return { translation: await translate(body, signal, onUpdate) };
}

function scheduleIdleShutdown() {
  clearTimeout(idleTimer);
  if (!requests.size && !controller.signal.aborted) idleTimer = setTimeout(shutdown, APP_SERVER_IDLE_MS);
}

async function dispatch(body) {
  const id = body?.id;
  if (!Number.isSafeInteger(id)) return;
  if (body.type === 'cancel') {
    requests.get(id)?.abort();
    return;
  }
  const request = new AbortController();
  requests.set(id, request);
  clearTimeout(idleTimer);
  const signal = AbortSignal.any([controller.signal, request.signal]);
  try {
    const result = await handleRequest(body, signal);
    if (!signal.aborted) reply({ id, ...result });
  } catch (error) {
    if (!signal.aborted) {
      reply({ id, error: error.name === 'TimeoutError' ? '本机 Codex 响应超时，可降低思考强度后重试' : error.message });
    }
  } finally {
    requests.delete(id);
    scheduleIdleShutdown();
  }
}

// 同一个 native messaging 端口接收多个请求，每条进度和结果均用请求 ID 路由。
function readMessage(chunk) {
  input = Buffer.concat([input, chunk]);
  try {
    while (input.length >= 4) {
      const length = littleEndian ? input.readUInt32LE(0) : input.readUInt32BE(0);
      if (length > maxInputBytes) throw new Error('原文太长，请分段翻译');
      if (input.length < length + 4) return;
      const body = JSON.parse(input.toString('utf8', 4, length + 4));
      input = input.subarray(length + 4);
      void dispatch(body);
    }
  } catch (error) {
    reply({ error: error.message });
    shutdown();
  }
}

function shutdown() {
  clearTimeout(idleTimer);
  controller.abort();
  process.stdin.destroy();
}

process.stdin.on('data', readMessage);
process.stdin.once('end', shutdown);
process.stdout.once('error', shutdown);
process.once('SIGTERM', shutdown);
scheduleIdleShutdown();
