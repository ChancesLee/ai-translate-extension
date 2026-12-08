import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODEX_NATIVE_HOST } from '../lib/codex-local.js';

const [browser, extensionId] = process.argv.slice(2);
const profiles = {
  darwin: { chrome: 'Library/Application Support/Google/Chrome', edge: 'Library/Application Support/Microsoft Edge' },
  linux: { chrome: '.config/google-chrome', edge: '.config/microsoft-edge' }
};
if (!['chrome', 'edge'].includes(browser) || !/^[a-p]{32}$/.test(extensionId || '')) {
  console.error('请复制扩展 Codex CLI 卡片上的完整安装命令。');
  process.exit(1);
}
const profile = profiles[process.platform]?.[browser];
if (!profile) {
  console.error('此安装命令支持 macOS 和 Linux 上的 Chrome / Edge。');
  process.exit(1);
}
let codexPath;
try {
  codexPath = execFileSync('which', ['codex'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch {
  console.error('找不到 Codex CLI，请在可以运行 codex 命令的终端执行此命令。');
  process.exit(1);
}

const dir = join(homedir(), profile, 'NativeMessagingHosts');
const launcher = join(dir, `${CODEX_NATIVE_HOST}.sh`);
const host = fileURLToPath(new URL('./native-host.mjs', import.meta.url));
const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const path = [dirname(codexPath), dirname(process.execPath), '/usr/bin', '/bin'].join(':');
await mkdir(dir, { recursive: true });
await writeFile(launcher, `#!/bin/sh\nexport PATH=${shellQuote(path)}\nexec ${shellQuote(process.execPath)} ${shellQuote(host)} "$@"\n`, { mode: 0o700 });
await chmod(launcher, 0o700);
await writeFile(join(dir, `${CODEX_NATIVE_HOST}.json`), JSON.stringify({
  name: CODEX_NATIVE_HOST,
  description: 'AI Translate Codex CLI',
  path: launcher,
  type: 'stdio',
  allowed_origins: [`chrome-extension://${extensionId}/`]
}, null, 2) + '\n');
console.log('本机 Codex 已注册。返回扩展设置，点击「读取模型」。');
