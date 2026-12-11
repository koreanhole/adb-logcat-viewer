import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const ADB_HOST = '127.0.0.1';
const ADB_PORT = Number(process.env.ADB_PORT || 5037);
const CHUNK_SIZE = 48 * 1024;

const sockets = new Map();
let inputBuffer = Buffer.alloc(0);

function resolveAdbPath() {
  if (process.env.ADB_PATH && existsSync(process.env.ADB_PATH)) {
    return process.env.ADB_PATH;
  }
  const macSdkAdb = resolve(homedir(), 'Library/Android/sdk/platform-tools/adb');
  if (existsSync(macSdkAdb)) {
    return macSdkAdb;
  }
  return 'adb';
}

function ensureAdbServer() {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(resolveAdbPath(), ['start-server'], { timeout: 10000 }, (err, _stdout, stderr) => {
      if (err) {
        rejectPromise(new Error(stderr?.trim() || err.message));
        return;
      }
      resolvePromise();
    });
  });
}

function sendMessage(msg) {
  const json = Buffer.from(JSON.stringify(msg), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]));
}

function openTcpSocket(id) {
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
    socket = await openTcpSocket(id);
  } catch (err) {
    if (err && err.code === 'ECONNREFUSED') {
      try {
        await ensureAdbServer();
        socket = await openTcpSocket(id);
      } catch (retryErr) {
        sendMessage({
          type: 'error',
          id,
          message: retryErr instanceof Error ? retryErr.message : String(retryErr)
        });
        return;
      }
    } else {
      sendMessage({
        type: 'error',
        id,
        message: err instanceof Error ? err.message : String(err)
      });
      return;
    }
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
