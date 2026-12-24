import zlib from 'node:zlib';

const WIDTH = 800;
const HEIGHT = 520;

const DISTRICT_COORDS = {
  highlands: { x: 400, y: 210, label: 'HIGHLANDS', tier: 3 },
  rivertown: { x: 255, y: 155, label: 'RIVERTOWN', tier: 2 },
  fallrock: { x: 540, y: 155, label: 'FALLROCK', tier: 2 },
  'el peso': { x: 410, y: 315, label: 'EL PESO', tier: 2 },
  dustbowl: { x: 145, y: 215, label: 'DUSTBOWL', tier: 1 },
  redstone: { x: 195, y: 325, label: 'REDSTONE', tier: 1 },
  fairfield: { x: 300, y: 265, label: 'FAIRFIELD', tier: 1 },
  rustvale: { x: 505, y: 260, label: 'RUSTVALE', tier: 1 },
  loneford: { x: 640, y: 215, label: 'LONEFORD', tier: 1 },
  cascadas: { x: 610, y: 330, label: 'CASCADAS', tier: 1 },
  'looty bay': { x: 400, y: 425, label: 'LOOTY BAY', tier: 0 },
  downtown: { x: 490, y: 430, label: 'DOWNTOWN', tier: 0 },
  palmside: { x: 400, y: 415, label: 'PALMSIDE', tier: 0 },
  'sunny beach': { x: 315, y: 440, label: 'SUNNY BEACH', tier: 0 },
  'loraine hills': { x: 320, y: 390, label: 'LORAINE HILLS', tier: 0 },
  "lenny's motel": { x: 115, y: 110, label: 'LENNY MOTEL', tier: 0 },
  'sales center': { x: 675, y: 110, label: 'SALES CENTER', tier: 0 },
  prison: { x: 400, y: 95, label: 'PRISON', tier: 0 },
};

// Compact 3x5 pixel bitmap font for crisp zero-dependency PNG labels
const FONT_3X5 = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['011', '100', '100', '100', '011'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['011', '100', '101', '101', '011'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '010'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'],
  N: ['101', '111', '111', '111', '101'],
  O: ['010', '101', '101', '101', '010'],
  P: ['110', '101', '110', '100', '100'],
  Q: ['010', '101', '101', '111', '001'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['110', '001', '010', '100', '111'],
  '3': ['110', '001', '010', '001', '110'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '110', '001', '110'],
  '6': ['011', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '110'],
  '-': ['000', '000', '111', '000', '000'],
  ':': ['000', '010', '000', '010', '000'],
  ' ': ['000', '000', '000', '000', '000'],
  '/': ['001', '001', '010', '100', '100'],
};

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, pixels) {
  const rowSize = width * 4 + 1;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * rowSize;
    raw[rowStart] = 0; // filter None
    pixels.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createCanvas() {
  const buf = Buffer.alloc(WIDTH * HEIGHT * 4);
  const setPx = (x, y, r, g, b, a = 255) => {
    const ix = Math.trunc(x);
    const iy = Math.trunc(y);
    if (ix < 0 || ix >= WIDTH || iy < 0 || iy >= HEIGHT) return;
    const idx = (iy * WIDTH + ix) * 4;
    if (a >= 255) {
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    } else {
      const alpha = a / 255;
      buf[idx] = Math.round(r * alpha + buf[idx] * (1 - alpha));
      buf[idx + 1] = Math.round(g * alpha + buf[idx + 1] * (1 - alpha));
      buf[idx + 2] = Math.round(b * alpha + buf[idx + 2] * (1 - alpha));
      buf[idx + 3] = 255;
    }
  };

  const fillRect = (x, y, w, h, r, g, b, a = 255) => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) setPx(x + dx, y + dy, r, g, b, a);
    }
  };

  const fillCircle = (cx, cy, rad, r, g, b, a = 255) => {
    const r2 = rad * rad;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (dx * dx + dy * dy <= r2) setPx(cx + dx, cy + dy, r, g, b, a);
      }
    }
  };

  const drawRing = (cx, cy, rad, thickness, r, g, b, a = 255) => {
    const outer = rad * rad;
    const inner = Math.max(0, rad - thickness) ** 2;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 <= outer && d2 >= inner) setPx(cx + dx, cy + dy, r, g, b, a);
      }
    }
  };

  const drawText = (x, y, text, scale, r, g, b) => {
    const str = String(text ?? '').toUpperCase();
    let cx = Math.trunc(x);
    for (const ch of str) {
      const glyph = FONT_3X5[ch] || FONT_3X5[' '];
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 3; col++) {
          if (glyph[row][col] === '1') {
            fillRect(cx + col * scale, y + row * scale, scale, scale, r, g, b, 255);
          }
        }
      }
      cx += 4 * scale;
    }
  };

  return { buf, fillRect, fillCircle, drawRing, drawText };
}

function findDistrictCoord(name) {
  const low = String(name ?? '').toLowerCase().trim();
  if (DISTRICT_COORDS[low]) return DISTRICT_COORDS[low];
  for (const [k, v] of Object.entries(DISTRICT_COORDS)) {
    if (low.includes(k) || k.includes(low)) return v;
  }
  return { x: 400, y: 260, label: low.toUpperCase() };
}

export function renderTacticalMapPng({ db, guildId }) {
  const c = createCanvas();

  // Dark radar background
  c.fillRect(0, 0, WIDTH, HEIGHT, 10, 18, 30, 255);

  // Subtle radar grid
  for (let x = 0; x < WIDTH; x += 40) c.fillRect(x, 0, 1, HEIGHT, 22, 38, 60, 255);
  for (let y = 0; y < HEIGHT; y += 40) c.fillRect(0, y, WIDTH, 1, 22, 38, 60, 255);

  // Looty Bay sea area
  c.fillRect(210, 368, 380, 108, 12, 42, 68, 255);
  c.drawRing(400, 210, 155, 2, 36, 75, 110, 160);

  // Title bar
  c.fillRect(0, 0, WIDTH, 44, 15, 28, 48, 255);
  c.drawText(20, 15, 'NAPL TACTICAL MAP - ROB RUN', 2, 0, 194, 255);

  // Draw districts & hubs
  for (const d of Object.values(DISTRICT_COORDS)) {
    const color = d.tier === 3
      ? [244, 162, 97]
      : (d.tier === 2 ? [100, 180, 255] : (d.tier === 1 ? [130, 160, 190] : [70, 190, 180]));
    c.fillCircle(d.x, d.y, d.tier === 3 ? 10 : 6, color[0], color[1], color[2], 190);
    c.drawText(d.x - (d.label.length * 4), d.y + 12, d.label, 1, 190, 210, 230);
  }

  // Draw saved map pins (ally = cyan/blue, enemy = red)
  const pins = db.listMapPins(guildId);
  const pinOffsets = new Map();
  for (const pin of pins) {
    const base = findDistrictCoord(pin.district);
    const n = pinOffsets.get(pin.district) ?? 0;
    pinOffsets.set(pin.district, n + 1);
    const px = base.x + ((n % 3) - 1) * 18;
    const py = base.y - 16 - Math.floor(n / 3) * 16;
    if (pin.kind === 'ally') {
      c.fillCircle(px, py, 8, 0, 168, 255, 255);
      c.drawRing(px, py, 11, 2, 200, 240, 255, 220);
    } else {
      c.fillCircle(px, py, 8, 230, 57, 70, 255);
      c.drawRing(px, py, 11, 2, 255, 160, 170, 220);
    }
    c.drawText(px + 12, py - 3, pin.label.slice(0, 10), 1, 255, 255, 255);
  }

  // Draw active SOS alerts (orange double ring)
  const activeSos = db.listRecentSosAlerts(guildId, 5).filter((s) => s.status === 'active');
  for (const sos of activeSos) {
    const base = findDistrictCoord(sos.district);
    c.drawRing(base.x, base.y, 20, 3, 255, 150, 0, 255);
    c.drawRing(base.x, base.y, 28, 2, 255, 80, 0, 200);
    c.drawText(base.x - 10, base.y - 34, 'SOS', 2, 255, 180, 40);
  }

  // Legend footer
  c.fillRect(0, HEIGHT - 34, WIDTH, 34, 15, 28, 48, 255);
  c.fillCircle(28, HEIGHT - 17, 6, 0, 168, 255, 255);
  c.drawText(42, HEIGHT - 20, `NAPL BASE`, 1, 220, 235, 250);
  c.fillCircle(170, HEIGHT - 17, 6, 230, 57, 70, 255);
  c.drawText(184, HEIGHT - 20, 'ENEMY BASE', 1, 220, 235, 250);
  c.drawRing(325, HEIGHT - 17, 7, 2, 255, 150, 0, 255);
  c.drawText(340, HEIGHT - 20, `ACTIVE SOS: ${activeSos.length}`, 1, 255, 200, 100);
  c.drawText(580, HEIGHT - 20, `PINS: ${pins.length}`, 1, 180, 200, 220);

  return encodePngRgba(WIDTH, HEIGHT, c.buf);
}
