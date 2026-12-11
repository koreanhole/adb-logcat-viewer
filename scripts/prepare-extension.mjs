import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const root = process.cwd();
const distDir = resolve(root, 'dist');
const publicDir = resolve(root, 'public');
const iconsDir = resolve(distDir, 'icons');

mkdirSync(distDir, { recursive: true });
mkdirSync(iconsDir, { recursive: true });
mkdirSync(resolve(distDir, 'assets'), { recursive: true });

cpSync(resolve(publicDir, 'manifest.json'), resolve(distDir, 'manifest.json'));

const scrcpyServerBin = resolve(root, 'node_modules/@yume-chan/fetch-scrcpy-server/server.bin');
if (!existsSync(scrcpyServerBin)) {
  throw new Error('Missing scrcpy-server binary. Run "npx fetch-scrcpy-server 3.3.3" first.');
}
cpSync(scrcpyServerBin, resolve(distDir, 'assets/scrcpy-server.bin'));

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Generates a crisp geometric icon (dark slate tile with green/amber/red log bars)
 * without external image dependencies.
 */
function createIconPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const bg = [20, 24, 31, 255];
  const border = [48, 56, 68, 255];
  const green = [61, 220, 132, 255];
  const amber = [245, 166, 35, 255];
  const red = [239, 83, 80, 255];
  const textLine = [148, 163, 184, 255];

  const barHeight = Math.max(2, Math.floor(size * 0.12));
  const pad = Math.max(2, Math.floor(size * 0.16));
  const row1Y = Math.floor(size * 0.24);
  const row2Y = Math.floor(size * 0.45);
  const row3Y = Math.floor(size * 0.66);

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      let color = bg;
      if (x === 0 || y === 0 || x === size - 1 || y === size - 1) {
        color = border;
      } else if (x >= pad && x < size - pad) {
        const badgeEnd = pad + Math.max(2, Math.floor(size * 0.16));
        if (y >= row1Y && y < row1Y + barHeight) {
          color = x < badgeEnd ? green : textLine;
        } else if (y >= row2Y && y < row2Y + barHeight && x < size - Math.floor(pad * 1.4)) {
          color = x < badgeEnd ? amber : textLine;
        } else if (y >= row3Y && y < row3Y + barHeight && x < size - Math.floor(pad * 1.1)) {
          color = x < badgeEnd ? red : textLine;
        }
      }
      const idx = rowStart + 1 + x * 4;
      raw[idx] = color[0];
      raw[idx + 1] = color[1];
      raw[idx + 2] = color[2];
      raw[idx + 3] = color[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

for (const size of [16, 48, 128]) {
  const customIcon = resolve(publicDir, `icons/icon-${size}.png`);
  const outIcon = resolve(iconsDir, `icon-${size}.png`);
  if (existsSync(customIcon)) {
    cpSync(customIcon, outIcon);
  } else {
    writeFileSync(outIcon, createIconPng(size));
  }
}

console.log('Prepared dist/ with manifest.json and icons.');
