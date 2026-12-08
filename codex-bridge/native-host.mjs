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

async function translate({ model, effort, instructions, text }, signal) {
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

const controller = new AbortController();
const littleEndian = endianness() === 'LE';
const maxInputBytes = 256 * 1024;
let input = Buffer.alloc(0);

function reply(payload) {
  if (controller.signal.aborted) return;
  let body = Buffer.from(JSON.stringify(payload), 'utf8');
  if (body.length > 1024 * 1024) body = Buffer.from(JSON.stringify({ error: 'Codex 返回的译文太长，请分段翻译' }));
  const header = Buffer.alloc(4);
  if (littleEndian) header.writeUInt32LE(body.length);
  else header.writeUInt32BE(body.length);
  process.stdout.write(Buffer.concat([header, body]), () => process.stdin.destroy());
}

async function handleRequest(body) {
  if (body?.type === 'models') {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]);
    return { models: await listModels(signal) };
  }
  if (body?.type !== 'translate' || typeof body.model !== 'string' ||
      !/^\w[\w./:-]{0,119}$/.test(body.model) ||
      (body.effort && (typeof body.effort !== 'string' || !/^[a-z]{1,16}$/.test(body.effort))) ||
      typeof body.instructions !== 'string' || typeof body.text !== 'string' || !body.text.trim()) {
    throw new Error('Codex 翻译请求格式无效');
  }
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(CODEX_TIMEOUT_MS - 5000)]);
  return { translation: await translate(body, signal) };
}

// 浏览器为每个请求打开一个端口，关闭端口时中止正在进行的 CLI 调用。
function readMessage(chunk) {
  input = Buffer.concat([input, chunk]);
  if (input.length < 4) return;
  const length = littleEndian ? input.readUInt32LE(0) : input.readUInt32BE(0);
  if (length <= maxInputBytes && input.length < length + 4) return;
  process.stdin.off('data', readMessage);
  process.stdin.resume();
  void (async () => {
    try {
      if (length > maxInputBytes) throw new Error('原文太长，请分段翻译');
      reply(await handleRequest(JSON.parse(input.toString('utf8', 4, length + 4))));
    } catch (error) {
      reply({ error: error.name === 'TimeoutError' ? '本机 Codex 响应超时，可降低思考强度后重试' : error.message });
    }
  })();
}

process.stdin.on('data', readMessage);
process.stdin.once('end', () => controller.abort());
process.stdout.once('error', () => controller.abort());
process.once('SIGTERM', () => {
  controller.abort();
  process.stdin.destroy();
});
