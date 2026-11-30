#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';

const PORT = Number(process.env.PORT || 3000);
const LOCAL_URL = `http://127.0.0.1:${PORT}`;
const HEALTH_URL = `${LOCAL_URL}/api/health`;
const ROOT = process.cwd();

function getBin(name) {
  const localBin = resolve(ROOT, 'node_modules', '.bin', name);
  return existsSync(localBin) ? localBin : name;
}

function getLanIp() {
  const nets = networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return null;
}

async function isServerReady() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(HEALTH_URL, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForServer(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isServerReady()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

let nextProc = null;
let tunnelProc = null;
let shuttingDown = false;

function cleanup(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  if (tunnelProc && !tunnelProc.killed) {
    tunnelProc.kill('SIGTERM');
  }
  if (nextProc && !nextProc.killed) {
    nextProc.kill('SIGTERM');
  }
  setTimeout(() => process.exit(exitCode), 250);
}

process.on('SIGINT', () => cleanup(0));
process.on('SIGTERM', () => cleanup(0));

async function main() {
  const alreadyRunning = await isServerReady();

  if (alreadyRunning) {
    console.log(`[MilkFlow] Server already running on port ${PORT}. Reusing it for tunnel...`);
  } else {
    console.log(`[MilkFlow] Starting Next.js server on 0.0.0.0:${PORT}...`);
    nextProc = spawn(getBin('next'), ['start', '-H', '0.0.0.0', '-p', String(PORT)], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });

    nextProc.stdout.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) console.log(`[next] ${text}`);
    });
    nextProc.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) console.error(`[next] ${text}`);
    });
    nextProc.on('exit', (code) => {
      if (!shuttingDown) {
        console.error(`[MilkFlow] Next.js exited unexpectedly (code ${code ?? 'unknown'}).`);
        cleanup(code || 1);
      }
    });

    const ready = await waitForServer(25000);
    if (!ready) {
      console.error(`[MilkFlow] Timed out waiting for ${HEALTH_URL}.`);
      cleanup(1);
      return;
    }
  }

  console.log('[MilkFlow] Starting Cloudflare public tunnel...');
  tunnelProc = spawn(getBin('cloudflared'), ['tunnel', '--url', LOCAL_URL], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });

  let printedBanner = false;
  const tunnelUrlRegex = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

  const handleTunnelOutput = (chunk) => {
    const text = chunk.toString();
    const match = text.match(tunnelUrlRegex);
    if (match && !printedBanner) {
      printedBanner = true;
      const publicUrl = match[0];
      const lanIp = getLanIp();

      console.log('');
      console.log('============================================================');
      console.log('  MilkFlow CRM is LIVE & Port-Forwarded');
      console.log('============================================================');
      console.log(`  Local:        http://localhost:${PORT}`);
      if (lanIp) {
        console.log(`  Wi-Fi LAN:    http://${lanIp}:${PORT}`);
      }
      console.log(`  Public URL:   ${publicUrl}`);
      console.log('============================================================');
      console.log('  Press Ctrl+C to stop sharing.');
      console.log('');
    }
    if (/error|failed/i.test(text) && !/metrics/i.test(text)) {
      console.error(`[tunnel] ${text.trim()}`);
    }
  };

  tunnelProc.stdout.on('data', handleTunnelOutput);
  tunnelProc.stderr.on('data', handleTunnelOutput);

  tunnelProc.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[MilkFlow] Tunnel exited (code ${code ?? 'unknown'}).`);
      cleanup(code || 1);
    }
  });
}

main().catch((err) => {
  console.error('[MilkFlow] Fatal error:', err);
  cleanup(1);
});
