import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { build } from 'esbuild';

const DEV_URL = 'http://localhost:5173';
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const electronBin = path.resolve('node_modules', '.bin', isWin ? 'electron.cmd' : 'electron');

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

async function compileElectron() {
  fs.mkdirSync(path.resolve('dist-electron'), { recursive: true });
  await Promise.all([
    build({
      entryPoints: ['electron/main.ts'],
      outfile: 'dist-electron/main.cjs',
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      sourcemap: true,
      external: ['electron', 'node:sqlite']
    }),
    build({
      entryPoints: ['electron/preload.ts'],
      outfile: 'dist-electron/preload.cjs',
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      sourcemap: true,
      external: ['electron']
    })
  ]);
}

const viteProc = spawn(npmCmd, ['run', 'dev:vite'], {
  stdio: 'inherit',
  shell: isWin
});

let electronProc = null;
let closing = false;

function cleanup() {
  if (closing) return;
  closing = true;
  if (electronProc && !electronProc.killed) electronProc.kill();
  if (!viteProc.killed) viteProc.kill();
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

await waitForServer(DEV_URL);
await compileElectron();

function startElectron() {
  electronProc = spawn(electronBin, ['.'], {
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: DEV_URL
    }
  });
  electronProc.on('exit', () => {
    if (!closing) cleanup();
  });
}

startElectron();

let debounce = null;
fs.watch(path.resolve('electron'), { recursive: true }, () => {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(async () => {
    console.log('[dev] electron/ changed, rebuilding...');
    try {
      await compileElectron();
      if (electronProc && !electronProc.killed) {
        electronProc.removeAllListeners('exit');
        electronProc.kill();
      }
      startElectron();
    } catch (err) {
      console.error('[dev] electron rebuild failed:', err);
    }
  }, 300);
});
