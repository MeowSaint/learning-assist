import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function wrapPngAsIco(pngBuffer, size = 256) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = ICO
  header.writeUInt16LE(1, 4); // count: 1 image

  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size; // width (0 means 256)
  entry[1] = size >= 256 ? 0 : size; // height (0 means 256)
  entry[2] = 0; // color palette
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngBuffer.length, 8); // bytes in resource
  entry.writeUInt32LE(header.length + entry.length, 12); // image offset

  return Buffer.concat([header, entry, pngBuffer]);
}

function roundedRectSignedDist(px, py, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(px - cx) - (halfW - radius);
  const dy = Math.abs(py - cy) - (halfH - radius);
  const outX = Math.max(dx, 0);
  const outY = Math.max(dy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(dx, dy), 0) - radius;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function renderAppIconRgba() {
  const buf = Buffer.alloc(SIZE * SIZE * 4);
  const cx = (SIZE - 1) / 2;
  const cy = (SIZE - 1) / 2;
  const half = 114;
  const radius = 50;

  // Sharp, clean geometric "L" emblem dimensions (centered nicely)
  const lLeft = 84;
  const lStroke = 32;
  const lTop = 64;
  const lBottom = 192;
  const lRight = 178;

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const idx = (y * SIZE + x) * 4;
      const dist = roundedRectSignedDist(x, y, cx, cy, half, half, radius);

      // Antialiased outer alpha
      const bodyAlpha = clamp01(0.5 - dist);
      if (bodyAlpha <= 0) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      // Indigo (#4f46e5) -> Sky/Violet (#6366f1 / #38bdf8 highlight) diagonal gradient
      const gradT = clamp01((x + y) / (2 * (SIZE - 1)));
      let r = lerp(79, 99, gradT);
      let g = lerp(70, 102, gradT);
      let b = lerp(229, 241, gradT);

      // Subtle top-left radial glow
      const glowDist = Math.hypot(x - 78, y - 68) / 145;
      const glow = Math.pow(clamp01(1 - glowDist), 2) * 0.28;
      r = lerp(r, 129, glow);
      g = lerp(g, 199, glow);
      b = lerp(b, 255, glow);

      // Subtle glossy inner rim
      if (dist > -4.5 && dist < -0.5) {
        const rimT = 0.22 * clamp01(1 - (y / SIZE) * 0.5);
        r = lerp(r, 255, rimT);
        g = lerp(g, 255, rimT);
        b = lerp(b, 255, rimT);
      }

      // Crisp centered white "L" emblem with soft edge antialiasing
      const dVert = roundedRectSignedDist(
        x,
        y,
        lLeft + lStroke / 2,
        (lTop + lBottom) / 2,
        lStroke / 2,
        (lBottom - lTop) / 2,
        8
      );
      const dHoriz = roundedRectSignedDist(
        x,
        y,
        (lLeft + lRight) / 2,
        lBottom - lStroke / 2,
        (lRight - lLeft) / 2,
        lStroke / 2,
        8
      );
      const lDist = Math.min(dVert, dHoriz);
      const lAlpha = clamp01(0.5 - lDist);

      // Soft drop shadow beneath the "L"
      const dVertShadow = roundedRectSignedDist(
        x,
        y - 4,
        lLeft + lStroke / 2,
        (lTop + lBottom) / 2,
        lStroke / 2,
        (lBottom - lTop) / 2,
        8
      );
      const dHorizShadow = roundedRectSignedDist(
        x,
        y - 4,
        (lLeft + lRight) / 2,
        lBottom - lStroke / 2,
        (lRight - lLeft) / 2,
        lStroke / 2,
        8
      );
      const shadowAlpha = clamp01(0.5 - Math.min(dVertShadow, dHorizShadow)) * 0.22;
      r = lerp(r, 15, shadowAlpha);
      g = lerp(g, 23, shadowAlpha);
      b = lerp(b, 42, shadowAlpha);

      r = lerp(r, 255, lAlpha);
      g = lerp(g, 255, lAlpha);
      b = lerp(b, 255, lAlpha);

      buf[idx] = Math.round(r);
      buf[idx + 1] = Math.round(g);
      buf[idx + 2] = Math.round(b);
      buf[idx + 3] = Math.round(bodyAlpha * 255);
    }
  }

  return buf;
}

const buildDir = path.resolve('build');
fs.mkdirSync(buildDir, { recursive: true });

const rgba = renderAppIconRgba();
const png = encodeRgbaPng(SIZE, SIZE, rgba);
const ico = wrapPngAsIco(png, SIZE);

fs.writeFileSync(path.join(buildDir, 'icon.png'), png);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), ico);
console.log(`[generate-icon] wrote build/icon.png (${png.length} B) and build/icon.ico (${ico.length} B)`);
