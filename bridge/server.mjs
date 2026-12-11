import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 27183);
const SERIAL_RE = /^[A-Za-z0-9._:-]+$/;

export function isValidSerial(serial) {
  return typeof serial === 'string' && serial.length > 0 && serial.length <= 128 && SERIAL_RE.test(serial);
}

export function resolveAdbPath() {
  if (process.env.ADB_PATH && existsSync(process.env.ADB_PATH)) {
    return process.env.ADB_PATH;
  }
  const macDefault = resolve(homedir(), 'Library/Android/sdk/platform-tools/adb');
  if (existsSync(macDefault)) {
    return macDefault;
  }
  return 'adb';
}

export function parseAdbDevicesOutput(output) {
  const devices = [];
  const lines = String(output || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('List of devices attached')) {
      continue;
    }

    const parts = line.split(/\s+/);
    if (parts.length < 2) {
      continue;
    }

    const serial = parts[0];
    const state = parts[1];
    let model = '';
    let product = '';
    let device = '';

    for (const token of parts.slice(2)) {
      const colonIdx = token.indexOf(':');
      if (colonIdx <= 0) continue;
      const key = token.slice(0, colonIdx);
      const val = token.slice(colonIdx + 1);
      if (key === 'model') model = val;
      else if (key === 'product') product = val;
      else if (key === 'device') device = val;
    }

    devices.push({ serial, state, model, product, device });
  }

  return devices;
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, payload) {
  setCorsHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function execAdb(adbPath, args) {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(adbPath, args, { timeout: 10000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        rejectPromise(new Error(stderr?.trim() || err.message));
        return;
      }
      resolvePromise(stdout);
    });
  });
}

export function createBridgeServer() {
  const adbPath = resolveAdbPath();

  return createServer(async (req, res) => {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/api/health') {
      try {
        const version = (await execAdb(adbPath, ['version'])).split(/\r?\n/)[0] || 'adb';
        sendJson(res, 200, { ok: true, adbPath, version });
      } catch (err) {
        sendJson(res, 500, { ok: false, adbPath, error: err.message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/devices') {
      try {
        const out = await execAdb(adbPath, ['devices', '-l']);
        const devices = parseAdbDevicesOutput(out);
        sendJson(res, 200, { devices });
      } catch (err) {
        sendJson(res, 500, { error: err.message, devices: [] });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/logcat/clear') {
      const serial = url.searchParams.get('serial') || '';
      if (!isValidSerial(serial)) {
        sendJson(res, 400, { error: 'Invalid device serial' });
        return;
      }
      try {
        await execAdb(adbPath, ['-s', serial, 'logcat', '-c']);
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, 500, { error: err.message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/logcat/stream') {
      const serial = url.searchParams.get('serial') || '';
      if (!isValidSerial(serial)) {
        sendJson(res, 400, { error: 'Invalid device serial' });
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive'
      });

      const child = spawn(adbPath, ['-s', serial, 'logcat', '-v', 'threadtime'], {
        stdio: ['ignore', 'pipe', 'pipe']
      });

      let remainder = '';
      let batch = [];
      let flushTimer = null;

      const flush = () => {
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        if (batch.length === 0 || res.writableEnded) return;
        const lines = batch;
        batch = [];
        res.write(`data: ${JSON.stringify({ lines })}\n\n`);
      };

      const scheduleFlush = () => {
        if (!flushTimer) {
          flushTimer = setTimeout(flush, 50);
        }
      };

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        const text = remainder + chunk;
        const lines = text.split(/\r?\n/);
        remainder = lines.pop() ?? '';
        for (const line of lines) {
          if (line.length > 0) {
            batch.push(line);
          }
        }
        if (batch.length >= 200) {
          flush();
        } else if (batch.length > 0) {
          scheduleFlush();
        }
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (errText) => {
        if (!res.writableEnded) {
          res.write(`event: bridge-error\ndata: ${JSON.stringify({ error: errText.trim() })}\n\n`);
        }
      });

      child.on('exit', (code) => {
        flush();
        if (!res.writableEnded) {
          res.write(`event: bridge-exit\ndata: ${JSON.stringify({ code })}\n\n`);
          res.end();
        }
      });

      const heartbeat = setInterval(() => {
        if (!res.writableEnded) {
          res.write(': heartbeat\n\n');
        }
      }, 15000);

      req.on('close', () => {
        clearInterval(heartbeat);
        if (flushTimer) clearTimeout(flushTimer);
        if (!child.killed) {
          child.kill('SIGTERM');
        }
      });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const server = createBridgeServer();
  server.listen(PORT, HOST, () => {
    console.log(`ADB Logcat Bridge listening on http://${HOST}:${PORT} (adb: ${resolveAdbPath()})`);
  });
}
