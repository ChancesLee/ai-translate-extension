/**
 * 生成扩展所需的所有图标 PNG 文件
 * 使用原始 PNG 二进制编码，无需外部依赖
 * 运行: node generate-icons.js
 */

const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

// ============ PNG 编码器 ============

function createPNG(width, height, pixelCallback) {
  // 签名
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;  // bit depth
  ihdrData[9] = 6;  // color type: RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace
  const ihdr = createChunk('IHDR', ihdrData);

  // IDAT - 图像数据
  const rawData = Buffer.alloc(height * (1 + width * 4)); // filter byte + RGBA per row
  for (let y = 0; y < height; y++) {
    const rowOffset = y * (1 + width * 4);
    rawData[rowOffset] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const pixelOffset = rowOffset + 1 + x * 4;
      const pixel = pixelCallback(x, y, width, height);
      rawData[pixelOffset] = pixel.r;
      rawData[pixelOffset + 1] = pixel.g;
      rawData[pixelOffset + 2] = pixel.b;
      rawData[pixelOffset + 3] = pixel.a;
    }
  }

  const compressed = zlib.deflateSync(rawData, { level: 9 });
  const idat = createChunk('IDAT', compressed);

  // IEND
  const iend = createChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdr, idat, iend]);
}

function createChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);

  const typeBuffer = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuffer, data]);
  const crc = crc32(crcInput);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc >>> 0, 0);

  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

// CRC32 实现
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[i] = c;
}

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// ============ 颜色工具 ============

function lerpColor(c1, c2, t) {
  return {
    r: Math.round(c1.r + (c2.r - c1.r) * t),
    g: Math.round(c1.g + (c2.g - c1.g) * t),
    b: Math.round(c1.b + (c2.b - c1.b) * t),
    a: 255
  };
}

function hexToRgb(hex) {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
    a: 255
  };
}

// ============ 图标绘制 ============

function drawRoundedRect(x, y, w, h, r) {
  return (px, py) => {
    if (px < x || px >= x + w || py < y || py >= y + h) return false;
    // 圆角检测
    const cx = px - x;
    const cy = py - y;
    if (cx < r && cy < r && (cx - r) ** 2 + (cy - r) ** 2 > r ** 2) return false;
    if (cx >= w - r && cy < r && (cx - (w - r)) ** 2 + (cy - r) ** 2 > r ** 2) return false;
    if (cx < r && cy >= h - r && (cx - r) ** 2 + (cy - (h - r)) ** 2 > r ** 2) return false;
    if (cx >= w - r && cy >= h - r && (cx - (w - r)) ** 2 + (cy - (h - r)) ** 2 > r ** 2) return false;
    return true;
  };
}

function drawTranslateSymbol(size) {
  return (px, py, cx, cy) => {
    // 简化的翻译图标：一个圆形 + 箭头
    const dx = (px - cx) / size;
    const dy = (py - cy) / size;

    // 中心圆形区域
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 0.25) return true;

    // 水平线
    if (Math.abs(dy) < 0.04 && Math.abs(dx) < 0.35) return true;

    // 箭头
    if (dx > 0.05 && dx < 0.35 && Math.abs(dy) < 0.04) return true;
    if (dx > 0.25 && dx < 0.35 && Math.abs(dy) < 0.1) return true;
    if (dx > 0.25 && dy > 0 && dy < 0.1 && dy > (dx - 0.35) * 1.5) return true;

    return false;
  };
}

function pixelCallback(x, y, width, height) {
  const cx = width / 2;
  const cy = height / 2;
  const size = Math.min(width, height);

  // 背景渐变：蓝色到紫色
  const bgStart = hexToRgb('#2563eb');
  const bgEnd = hexToRgb('#7c3aed');

  // 对角线渐变
  const t = (x + y) / (width + height);
  const bg = lerpColor(bgStart, bgEnd, t);

  // 圆角矩形背景
  const radius = size * 0.22;
  const inRect = drawRoundedRect(
    size * 0.02, size * 0.02,
    size * 0.96, size * 0.96,
    radius
  )(x, y);

  if (!inRect) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  // 翻译符号（白色）
  const isSymbol = drawTranslateSymbol(size)(x, y, cx, cy);

  if (isSymbol) {
    return { r: 255, g: 255, b: 255, a: 255 };
  }

  return bg;
}

// ============ 生成所有尺寸 ============

const sizes = [16, 32, 48, 128];
const iconsDir = path.join(__dirname, 'icons');

// 确保目录存在
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

sizes.forEach(size => {
  const png = createPNG(size, size, pixelCallback);
  const filePath = path.join(iconsDir, `icon${size}.png`);
  fs.writeFileSync(filePath, png);
  console.log(`✓ 已生成 icon${size}.png (${size}x${size})`);
});

console.log('\n所有图标已生成完毕！');
