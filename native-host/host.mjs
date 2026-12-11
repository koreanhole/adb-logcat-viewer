import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG_PATH = path.join(__dirname, 'config.json');

export function resolveAdbTarget(
  env = process.env,
  configPath = DEFAULT_CONFIG_PATH
) {
  let host = '127.0.0.1';
  let port = 5037;

  if (fs.existsSync(configPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (typeof cfg?.adbHost === 'string' && cfg.adbHost.trim()) {
        host = cfg.adbHost.trim();
      }
      if (Number.isFinite(Number(cfg?.adbPort)) && Number(cfg.adbPort) > 0) {
        port = Number(cfg.adbPort);
      }
    } catch {
      // Ignore malformed config.json
    }
  }

  if (typeof env.ADB_SERVER_SOCKET === 'string') {
    const match = env.ADB_SERVER_SOCKET.match(/^tcp:([^:]+):(\d+)$/);
    if (match) {
      host = match[1];
      port = Number(match[2]);
    }
  }

  if (typeof env.ADB_HOST === 'string' && env.ADB_HOST.trim()) {
    host = env.ADB_HOST.trim();
  }
  if (env.ADB_PORT && Number.isFinite(Number(env.ADB_PORT)) && Number(env.ADB_PORT) > 0) {
    port = Number(env.ADB_PORT);
  }

  return { host, port };
}

const { host: ADB_HOST, port: ADB_PORT } = resolveAdbTarget();
const CHUNK_SIZE = 48 * 1024;

const sockets = new Map();
let inputBuffer = Buffer.alloc(0);

function sendMessage(msg) {
  const json = Buffer.from(JSON.stringify(msg), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]));
}

function openTcpSocket() {
  return new Promise((resolvePromise, rejectPromise) => {
    const socket = net.createConnection({ host: ADB_HOST, port: ADB_PORT });
    let settled = false;

    socket.once('connect', () => {
      settled = true;
      resolvePromise(socket);
    });

    socket.once('error', (err) => {
      if (!settled) {
        settled = true;
        rejectPromise(err);
      }
    });
  });
}

async function handleConnect(id) {
  let socket;
  try {
    socket = await openTcpSocket();
  } catch (err) {
    sendMessage({
      type: 'error',
      id,
      message: err instanceof Error ? err.message : String(err)
    });
    return;
  }

  sockets.set(id, socket);
  sendMessage({ type: 'connected', id });

  socket.on('data', (chunk) => {
    for (let offset = 0; offset < chunk.length; offset += CHUNK_SIZE) {
      const slice = chunk.subarray(offset, offset + CHUNK_SIZE);
      sendMessage({ type: 'data', id, data: slice.toString('base64') });
    }
  });

  socket.on('error', (err) => {
    sendMessage({ type: 'error', id, message: err.message });
  });

  socket.on('close', () => {
    sockets.delete(id);
    sendMessage({ type: 'closed', id });
  });
}

function handleMessage(msg) {
  if (!msg || typeof msg.type !== 'string') return;
  const id = msg.id;

  if (msg.type === 'connect') {
    void handleConnect(id);
    return;
  }

  if (msg.type === 'write') {
    const socket = sockets.get(id);
    if (socket && !socket.destroyed && typeof msg.data === 'string') {
      socket.write(Buffer.from(msg.data, 'base64'));
    }
    return;
  }

  if (msg.type === 'close') {
    const socket = sockets.get(id);
    if (socket) {
      sockets.delete(id);
      socket.destroy();
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.stdin.on('data', (chunk) => {
    inputBuffer = Buffer.concat([inputBuffer, chunk]);
    while (inputBuffer.length >= 4) {
      const msgLen = inputBuffer.readUInt32LE(0);
      if (inputBuffer.length < 4 + msgLen) break;
      const raw = inputBuffer.subarray(4, 4 + msgLen).toString('utf8');
      inputBuffer = inputBuffer.subarray(4 + msgLen);
      try {
        handleMessage(JSON.parse(raw));
      } catch {
        // Ignore malformed frame
      }
    }
  });

  process.stdin.on('end', () => {
    for (const socket of sockets.values()) {
      socket.destroy();
    }
    sockets.clear();
    process.exit(0);
  });
}
