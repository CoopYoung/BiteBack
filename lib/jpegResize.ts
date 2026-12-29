/**
 * Pure TypeScript baseline JPEG decode, downscale and re-encode.
 * Used to shrink receipt photos on native Expo Go, where no image
 * manipulator package is installed and none may be added.
 * Progressive, arithmetic and 12-bit JPEGs are not decoded; callers
 * keep the original photo when decode returns null.
 */

export interface RgbImage {
  width: number;
  height: number;
  /** RGB bytes, 3 per pixel. */
  data: Uint8Array;
}

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7,
  14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
];

interface HuffTable {
  lookup: Int32Array; // 16-bit prefix -> (length << 8) | symbol, -1 if longer than 16 (unused)
  maxLen: number;
}

function buildHuff(counts: Uint8Array, symbols: Uint8Array): HuffTable {
  const lookup = new Int32Array(1 << 16).fill(-1);
  let code = 0;
  let k = 0;
  let maxLen = 0;
  for (let len = 1; len <= 16; len += 1) {
    for (let i = 0; i < counts[len - 1]; i += 1) {
      const shift = 16 - len;
      const start = code << shift;
      const end = start + (1 << shift);
      lookup.fill((len << 8) | symbols[k], start, end);
      k += 1;
      code += 1;
      maxLen = len;
    }
    code <<= 1;
  }
  return { lookup, maxLen };
}

class BitReader {
  private pos: number;
  private bitBuf = 0;
  private bitCount = 0;
  marker = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array, start: number) {
    this.bytes = bytes;
    this.pos = start;
  }
  get offset(): number {
    return this.pos;
  }
  private fill(): void {
    while (this.bitCount <= 24) {
      let byte = 0;
      if (this.marker !== 0 || this.pos >= this.bytes.length) {
        byte = 0;
      } else {
        byte = this.bytes[this.pos];
        this.pos += 1;
        if (byte === 0xff) {
          let next = this.bytes[this.pos];
          while (next === 0xff) {
            this.pos += 1;
            next = this.bytes[this.pos];
          }
          this.pos += 1;
          if (next !== 0x00) {
            this.marker = next ?? 0xd9;
            this.pos -= 2;
            byte = 0;
            // unread marker: keep position at marker start
            this.markerSeenAt = this.pos;
          }
        }
      }
      this.bitBuf = (this.bitBuf << 8) | byte;
      this.bitCount += 8;
    }
  }
  markerSeenAt = -1;
  peek16(): number {
    if (this.bitCount < 16) this.fill();
    return (this.bitBuf >>> (this.bitCount - 16)) & 0xffff;
  }
  drop(n: number): void {
    this.bitCount -= n;
  }
  readBits(n: number): number {
    if (n === 0) return 0;
    if (this.bitCount < n) this.fill();
    const value = (this.bitBuf >>> (this.bitCount - n)) & ((1 << n) - 1);
    this.bitCount -= n;
    return value;
  }
  decodeHuff(table: HuffTable): number {
    const entry = table.lookup[this.peek16()];
    if (entry < 0) throw new Error('bad huffman code');
    this.drop(entry >> 8);
    return entry & 0xff;
  }
  restart(): void {
    this.bitBuf = 0;
    this.bitCount = 0;
    this.marker = 0;
  }
  /** Move to the next restart marker and consume it. */
  seekRestart(): boolean {
    this.restart();
    let p = this.pos;
    while (p + 1 < this.bytes.length) {
      if (this.bytes[p] === 0xff) {
        const m = this.bytes[p + 1];
        if (m >= 0xd0 && m <= 0xd7) {
          this.pos = p + 2;
          return true;
        }
        if (m !== 0x00 && m !== 0xff) return false;
      }
      p += 1;
    }
    return false;
  }
}

function receiveExtend(reader: BitReader, n: number): number {
  if (n === 0) return 0;
  const v = reader.readBits(n);
  return v < 1 << (n - 1) ? v - (1 << n) + 1 : v;
}

const IDCT_COS: Float64Array = (() => {
  const table = new Float64Array(64);
  for (let x = 0; x < 8; x += 1) {
    for (let u = 0; u < 8; u += 1) {
      table[x * 8 + u] = (u === 0 ? Math.SQRT1_2 : 1) * Math.cos(((2 * x + 1) * u * Math.PI) / 16) * 0.5;
    }
  }
  return table;
})();

function idct(block: Float64Array, out: Float64Array): void {
  const tmp = new Float64Array(64);
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      let sum = 0;
      for (let u = 0; u < 8; u += 1) sum += IDCT_COS[x * 8 + u] * block[y * 8 + u];
      tmp[y * 8 + x] = sum;
    }
  }
  for (let x = 0; x < 8; x += 1) {
    for (let y = 0; y < 8; y += 1) {
      let sum = 0;
      for (let v = 0; v < 8; v += 1) sum += IDCT_COS[y * 8 + v] * tmp[v * 8 + x];
      out[y * 8 + x] = sum;
    }
  }
}

interface FrameComponent {
  id: number;
  h: number;
  v: number;
  quantId: number;
  dcTable?: HuffTable;
  acTable?: HuffTable;
  pred: number;
  plane: Uint8Array;
  planeWidth: number;
  planeHeight: number;
}

export function readJpegOrientation(bytes: Uint8Array): number {
  let p = 2;
  while (p + 4 <= bytes.length) {
    if (bytes[p] !== 0xff) return 1;
    const marker = bytes[p + 1];
    if (marker === 0xda || marker === 0xd9) return 1;
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (marker === 0xe1 && bytes[p + 4] === 0x45 && bytes[p + 5] === 0x78 && bytes[p + 6] === 0x69 && bytes[p + 7] === 0x66) {
      const tiff = p + 10;
      const le = bytes[tiff] === 0x49;
      const rd16 = (o: number) => (le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]);
      const rd32 = (o: number) =>
        le
          ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0
          : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
      try {
        const ifd = tiff + rd32(tiff + 4);
        const count = rd16(ifd);
        for (let i = 0; i < count; i += 1) {
          const entry = ifd + 2 + i * 12;
          if (rd16(entry) === 0x0112) {
            const value = rd16(entry + 8);
            return value >= 1 && value <= 8 ? value : 1;
          }
        }
      } catch {
        return 1;
      }
      return 1;
    }
    p += 2 + len;
  }
  return 1;
}

export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let p = 2;
  while (p + 9 <= bytes.length) {
    if (bytes[p] !== 0xff) return null;
    const marker = bytes[p + 1];
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[p + 5] << 8) | bytes[p + 6], width: (bytes[p + 7] << 8) | bytes[p + 8] };
    }
    if (marker === 0xda) return null;
    p += 2 + len;
  }
  return null;
}

export function decodeJpeg(bytes: Uint8Array): RgbImage | null {
  try {
    return decodeJpegInner(bytes);
  } catch {
    return null;
  }
}

function decodeJpegInner(bytes: Uint8Array): RgbImage | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const quant: (Uint16Array | undefined)[] = [];
  const dcTables: (HuffTable | undefined)[] = [];
  const acTables: (HuffTable | undefined)[] = [];
  let components: FrameComponent[] = [];
  let width = 0;
  let height = 0;
  let restartInterval = 0;
  let p = 2;
  let adobeTransform = -1;

  while (p + 4 <= bytes.length) {
    if (bytes[p] !== 0xff) {
      p += 1;
      continue;
    }
    const marker = bytes[p + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) {
      p += marker === 0xff ? 1 : 2;
      continue;
    }
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    const seg = p + 4;
    if (marker === 0xdb) {
      let q = seg;
      const end = p + 2 + len;
      while (q < end) {
        const precision = bytes[q] >> 4;
        const id = bytes[q] & 0x0f;
        q += 1;
        const table = new Uint16Array(64);
        for (let i = 0; i < 64; i += 1) {
          if (precision) {
            table[ZIGZAG[i]] = (bytes[q] << 8) | bytes[q + 1];
            q += 2;
          } else {
            table[ZIGZAG[i]] = bytes[q];
            q += 1;
          }
        }
        quant[id] = table;
      }
    } else if (marker === 0xc4) {
      let q = seg;
      const end = p + 2 + len;
      while (q < end) {
        const cls = bytes[q] >> 4;
        const id = bytes[q] & 0x0f;
        q += 1;
        const counts = bytes.subarray(q, q + 16);
        let total = 0;
        for (let i = 0; i < 16; i += 1) total += counts[i];
        q += 16;
        const symbols = bytes.subarray(q, q + total);
        q += total;
        const table = buildHuff(counts, symbols);
        if (cls === 0) dcTables[id] = table;
        else acTables[id] = table;
      }
    } else if (marker === 0xc0 || marker === 0xc1) {
      height = (bytes[seg + 1] << 8) | bytes[seg + 2];
      width = (bytes[seg + 3] << 8) | bytes[seg + 4];
      const n = bytes[seg + 5];
      components = [];
      for (let i = 0; i < n; i += 1) {
        const o = seg + 6 + i * 3;
        components.push({
          id: bytes[o],
          h: bytes[o + 1] >> 4,
          v: bytes[o + 1] & 0x0f,
          quantId: bytes[o + 2],
          pred: 0,
          plane: new Uint8Array(0),
          planeWidth: 0,
          planeHeight: 0,
        });
      }
    } else if (marker >= 0xc2 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return null; // progressive / lossless / arithmetic
    } else if (marker === 0xdd) {
      restartInterval = (bytes[seg] << 8) | bytes[seg + 1];
    } else if (marker === 0xee) {
      if (bytes[seg] === 0x41 && bytes[seg + 1] === 0x64 && bytes[seg + 2] === 0x6f && bytes[seg + 3] === 0x62 && bytes[seg + 4] === 0x65) {
        adobeTransform = bytes[seg + 11];
      }
    } else if (marker === 0xda) {
      if (components.length === 0 || width === 0 || height === 0) return null;
      const n = bytes[seg];
      const scan: FrameComponent[] = [];
      for (let i = 0; i < n; i += 1) {
        const id = bytes[seg + 1 + i * 2];
        const t = bytes[seg + 2 + i * 2];
        const comp = components.find((c) => c.id === id);
        if (!comp) return null;
        comp.dcTable = dcTables[t >> 4];
        comp.acTable = acTables[t & 0x0f];
        scan.push(comp);
      }
      if (scan.length !== components.length) return null; // non-interleaved multi-scan baseline not supported
      decodeScan(bytes, p + 2 + len, components, scan, width, height, quant, restartInterval);
      return toRgb(components, width, height, adobeTransform);
    } else if (marker === 0xd9) {
      return null;
    }
    p += 2 + len;
  }
  return null;
}

function decodeScan(
  bytes: Uint8Array,
  start: number,
  components: FrameComponent[],
  scan: FrameComponent[],
  width: number,
  height: number,
  quant: (Uint16Array | undefined)[],
  restartInterval: number,
): void {
  const hMax = Math.max(...components.map((c) => c.h));
  const vMax = Math.max(...components.map((c) => c.v));
  const mcusX = Math.ceil(width / (8 * hMax));
  const mcusY = Math.ceil(height / (8 * vMax));
  for (const c of components) {
    c.planeWidth = mcusX * c.h * 8;
    c.planeHeight = mcusY * c.v * 8;
    c.plane = new Uint8Array(c.planeWidth * c.planeHeight);
    c.pred = 0;
  }
  const reader = new BitReader(bytes, start);
  const coef = new Float64Array(64);
  const spatial = new Float64Array(64);
  let sinceRestart = 0;
  const totalMcus = mcusX * mcusY;

  for (let m = 0; m < totalMcus; m += 1) {
    if (restartInterval > 0 && sinceRestart === restartInterval && m !== 0) {
      reader.seekRestart();
      for (const c of components) c.pred = 0;
      sinceRestart = 0;
    }
    sinceRestart += 1;
    const mcuX = m % mcusX;
    const mcuY = Math.floor(m / mcusX);
    for (const c of scan) {
      const qt = quant[c.quantId];
      if (!qt || !c.dcTable || !c.acTable) throw new Error('missing table');
      for (let by = 0; by < c.v; by += 1) {
        for (let bx = 0; bx < c.h; bx += 1) {
          coef.fill(0);
          const t = reader.decodeHuff(c.dcTable);
          c.pred += receiveExtend(reader, t);
          coef[0] = c.pred * qt[0];
          let k = 1;
          while (k < 64) {
            const rs = reader.decodeHuff(c.acTable);
            const r = rs >> 4;
            const s = rs & 0x0f;
            if (s === 0) {
              if (r === 15) {
                k += 16;
                continue;
              }
              break;
            }
            k += r;
            if (k > 63) break;
            coef[ZIGZAG[k]] = receiveExtend(reader, s) * qt[ZIGZAG[k]];
            k += 1;
          }
          idct(coef, spatial);
          const blockX = (mcuX * c.h + bx) * 8;
          const blockY = (mcuY * c.v + by) * 8;
          for (let y = 0; y < 8; y += 1) {
            const row = (blockY + y) * c.planeWidth + blockX;
            for (let x = 0; x < 8; x += 1) {
              const value = Math.round(spatial[y * 8 + x] + 128);
              c.plane[row + x] = value < 0 ? 0 : value > 255 ? 255 : value;
            }
          }
        }
      }
    }
  }
}

function toRgb(components: FrameComponent[], width: number, height: number, adobeTransform: number): RgbImage {
  const hMax = Math.max(...components.map((c) => c.h));
  const vMax = Math.max(...components.map((c) => c.v));
  const data = new Uint8Array(width * height * 3);
  const sample = (c: FrameComponent, x: number, y: number) => {
    const sx = Math.min(c.planeWidth - 1, Math.floor((x * c.h) / hMax));
    const sy = Math.min(c.planeHeight - 1, Math.floor((y * c.v) / vMax));
    return c.plane[sy * c.planeWidth + sx];
  };
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  if (components.length === 1) {
    const c = components[0];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const g = sample(c, x, y);
        const o = (y * width + x) * 3;
        data[o] = g;
        data[o + 1] = g;
        data[o + 2] = g;
      }
    }
    return { width, height, data };
  }
  const [c1, c2, c3, c4] = components;
  const cmyk = components.length === 4;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 3;
      if (cmyk && c4) {
        const cc = sample(c1, x, y);
        const mm = sample(c2, x, y);
        const yy = sample(c3, x, y);
        const kk = sample(c4, x, y);
        if (adobeTransform === 0) {
          data[o] = cc;
          data[o + 1] = mm;
          data[o + 2] = yy;
        } else {
          data[o] = Math.round((cc * kk) / 255);
          data[o + 1] = Math.round((mm * kk) / 255);
          data[o + 2] = Math.round((yy * kk) / 255);
        }
        continue;
      }
      const yy = sample(c1, x, y);
      const cb = sample(c2, x, y) - 128;
      const cr = sample(c3, x, y) - 128;
      data[o] = clamp(yy + 1.402 * cr);
      data[o + 1] = clamp(yy - 0.344136 * cb - 0.714136 * cr);
      data[o + 2] = clamp(yy + 1.772 * cb);
    }
  }
  return { width, height, data };
}

export function applyOrientation(image: RgbImage, orientation: number): RgbImage {
  if (orientation <= 1 || orientation > 8) return image;
  const { width: w, height: h, data } = image;
  const swap = orientation >= 5;
  const outW = swap ? h : w;
  const outH = swap ? w : h;
  const out = new Uint8Array(outW * outH * 3);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let dx = x;
      let dy = y;
      switch (orientation) {
        case 2: dx = w - 1 - x; dy = y; break;
        case 3: dx = w - 1 - x; dy = h - 1 - y; break;
        case 4: dx = x; dy = h - 1 - y; break;
        case 5: dx = y; dy = x; break;
        case 6: dx = h - 1 - y; dy = x; break;
        case 7: dx = h - 1 - y; dy = w - 1 - x; break;
        case 8: dx = y; dy = w - 1 - x; break;
      }
      const s = (y * w + x) * 3;
      const d = (dy * outW + dx) * 3;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
    }
  }
  return { width: outW, height: outH, data: out };
}

/** Box-filter downscale. Returns the input when it is already within the target. */
export function downscaleRgb(image: RgbImage, targetWidth: number, targetHeight: number): RgbImage {
  const tw = Math.max(1, Math.round(targetWidth));
  const th = Math.max(1, Math.round(targetHeight));
  if (tw >= image.width && th >= image.height) return image;
  const out = new Uint8Array(tw * th * 3);
  const xRatio = image.width / tw;
  const yRatio = image.height / th;
  for (let ty = 0; ty < th; ty += 1) {
    const y0 = Math.floor(ty * yRatio);
    const y1 = Math.max(y0 + 1, Math.min(image.height, Math.floor((ty + 1) * yRatio)));
    for (let tx = 0; tx < tw; tx += 1) {
      const x0 = Math.floor(tx * xRatio);
      const x1 = Math.max(x0 + 1, Math.min(image.width, Math.floor((tx + 1) * xRatio)));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const s = (y * image.width + x) * 3;
          r += image.data[s];
          g += image.data[s + 1];
          b += image.data[s + 2];
          n += 1;
        }
      }
      const d = (ty * tw + tx) * 3;
      out[d] = Math.round(r / n);
      out[d + 1] = Math.round(g / n);
      out[d + 2] = Math.round(b / n);
    }
  }
  return { width: tw, height: th, data: out };
}

// Standard JPEG encoder tables (ITU T.81 Annex K).
const STD_LUM_QUANT = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22,
  29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103,
  121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const STD_CHR_QUANT = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];
const DC_LUM_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_LUM_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_CHR_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const DC_CHR_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_LUM_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_LUM_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71,
  0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72,
  0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37,
  0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
  0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83,
  0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3,
  0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
];
const AC_CHR_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const AC_CHR_VALS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22,
  0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1,
  0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36,
  0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
  0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a,
  0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a,
  0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba,
  0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
];

function scaledQuant(base: number[], quality: number): Uint8Array {
  const q = Math.min(100, Math.max(1, Math.round(quality)));
  const scale = q < 50 ? 5000 / q : 200 - q * 2;
  const out = new Uint8Array(64);
  for (let i = 0; i < 64; i += 1) {
    out[i] = Math.min(255, Math.max(1, Math.floor((base[i] * scale + 50) / 100)));
  }
  return out;
}

function huffCodes(bits: number[], vals: number[]): { code: Uint32Array; size: Uint8Array } {
  const code = new Uint32Array(256);
  const size = new Uint8Array(256);
  let k = 0;
  let c = 0;
  for (let len = 1; len <= 16; len += 1) {
    for (let i = 0; i < bits[len - 1]; i += 1) {
      code[vals[k]] = c;
      size[vals[k]] = len;
      k += 1;
      c += 1;
    }
    c <<= 1;
  }
  return { code, size };
}

class BitWriter {
  bytes: number[] = [];
  private buf = 0;
  private count = 0;
  write(code: number, size: number): void {
    for (let i = size - 1; i >= 0; i -= 1) {
      this.buf = (this.buf << 1) | ((code >> i) & 1);
      this.count += 1;
      if (this.count === 8) {
        this.bytes.push(this.buf & 0xff);
        if ((this.buf & 0xff) === 0xff) this.bytes.push(0x00);
        this.buf = 0;
        this.count = 0;
      }
    }
  }
  flush(): void {
    while (this.count !== 0) this.write(1, 1);
  }
}

const FDCT_COS: Float64Array = (() => {
  const table = new Float64Array(64);
  for (let u = 0; u < 8; u += 1) {
    for (let x = 0; x < 8; x += 1) {
      table[u * 8 + x] = (u === 0 ? Math.SQRT1_2 : 1) * Math.cos(((2 * x + 1) * u * Math.PI) / 16) * 0.5;
    }
  }
  return table;
})();

function fdct(block: Float64Array, out: Float64Array): void {
  const tmp = new Float64Array(64);
  for (let y = 0; y < 8; y += 1) {
    for (let u = 0; u < 8; u += 1) {
      let sum = 0;
      for (let x = 0; x < 8; x += 1) sum += FDCT_COS[u * 8 + x] * block[y * 8 + x];
      tmp[y * 8 + u] = sum;
    }
  }
  for (let u = 0; u < 8; u += 1) {
    for (let v = 0; v < 8; v += 1) {
      let sum = 0;
      for (let y = 0; y < 8; y += 1) sum += FDCT_COS[v * 8 + y] * tmp[y * 8 + u];
      out[v * 8 + u] = sum;
    }
  }
}

export function encodeJpeg(image: RgbImage, quality = 70): Uint8Array {
  const lumQ = scaledQuant(STD_LUM_QUANT, quality);
  const chrQ = scaledQuant(STD_CHR_QUANT, quality);
  const dcL = huffCodes(DC_LUM_BITS, DC_LUM_VALS);
  const acL = huffCodes(AC_LUM_BITS, AC_LUM_VALS);
  const dcC = huffCodes(DC_CHR_BITS, DC_CHR_VALS);
  const acC = huffCodes(AC_CHR_BITS, AC_CHR_VALS);
  const out: number[] = [];
  const word = (v: number) => out.push((v >> 8) & 0xff, v & 0xff);
  out.push(0xff, 0xd8);
  out.push(0xff, 0xe0);
  word(16);
  out.push(0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00);
  const dqt = (id: number, table: Uint8Array) => {
    out.push(0xff, 0xdb);
    word(67);
    out.push(id);
    for (let i = 0; i < 64; i += 1) out.push(table[ZIGZAG[i]]);
  };
  dqt(0, lumQ);
  dqt(1, chrQ);
  out.push(0xff, 0xc0);
  word(17);
  out.push(8);
  word(image.height);
  word(image.width);
  out.push(3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1);
  const dht = (cls: number, id: number, bits: number[], vals: number[]) => {
    out.push(0xff, 0xc4);
    word(3 + 16 + vals.length);
    out.push((cls << 4) | id);
    for (let i = 0; i < 16; i += 1) out.push(bits[i]);
    for (const v of vals) out.push(v);
  };
  dht(0, 0, DC_LUM_BITS, DC_LUM_VALS);
  dht(1, 0, AC_LUM_BITS, AC_LUM_VALS);
  dht(0, 1, DC_CHR_BITS, DC_CHR_VALS);
  dht(1, 1, AC_CHR_BITS, AC_CHR_VALS);
  out.push(0xff, 0xda);
  word(12);
  out.push(3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0);

  const writer = new BitWriter();
  const { width, height, data } = image;
  const blocksX = Math.ceil(width / 8);
  const blocksY = Math.ceil(height / 8);
  const preds = [0, 0, 0];
  const block = new Float64Array(64);
  const freq = new Float64Array(64);
  const pixel = (x: number, y: number, channel: number) => {
    const sx = Math.min(width - 1, x);
    const sy = Math.min(height - 1, y);
    return data[(sy * width + sx) * 3 + channel];
  };
  const writeBlock = (component: number, quantTable: Uint8Array) => {
    fdct(block, freq);
    const dc = component === 0 ? dcL : dcC;
    const ac = component === 0 ? acL : acC;
    const quantized = new Int32Array(64);
    for (let i = 0; i < 64; i += 1) quantized[i] = Math.round(freq[i] / quantTable[i]);
    const diff = quantized[0] - preds[component];
    preds[component] = quantized[0];
    const category = (v: number) => (v === 0 ? 0 : Math.floor(Math.log2(Math.abs(v))) + 1);
    const bitsOf = (v: number, size: number) => (v < 0 ? v - 1 + (1 << size) : v);
    const dcSize = category(diff);
    writer.write(dc.code[dcSize], dc.size[dcSize]);
    if (dcSize) writer.write(bitsOf(diff, dcSize), dcSize);
    let run = 0;
    for (let k = 1; k < 64; k += 1) {
      const value = quantized[ZIGZAG[k]];
      if (value === 0) {
        run += 1;
        continue;
      }
      while (run > 15) {
        writer.write(ac.code[0xf0], ac.size[0xf0]);
        run -= 16;
      }
      const size = category(value);
      const rs = (run << 4) | size;
      writer.write(ac.code[rs], ac.size[rs]);
      writer.write(bitsOf(value, size), size);
      run = 0;
    }
    if (run > 0) writer.write(ac.code[0x00], ac.size[0x00]);
  };

  for (let by = 0; by < blocksY; by += 1) {
    for (let bx = 0; bx < blocksX; bx += 1) {
      for (let y = 0; y < 8; y += 1) {
        for (let x = 0; x < 8; x += 1) {
          const px = bx * 8 + x;
          const py = by * 8 + y;
          const r = pixel(px, py, 0);
          const g = pixel(px, py, 1);
          const b = pixel(px, py, 2);
          block[y * 8 + x] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
        }
      }
      writeBlock(0, lumQ);
      for (let component = 1; component <= 2; component += 1) {
        for (let y = 0; y < 8; y += 1) {
          for (let x = 0; x < 8; x += 1) {
            const px = bx * 8 + x;
            const py = by * 8 + y;
            const r = pixel(px, py, 0);
            const g = pixel(px, py, 1);
            const b = pixel(px, py, 2);
            block[y * 8 + x] =
              component === 1
                ? -0.168736 * r - 0.331264 * g + 0.5 * b
                : 0.5 * r - 0.418688 * g - 0.081312 * b;
          }
        }
        writeBlock(component, chrQ);
      }
    }
  }
  writer.flush();
  for (const b of writer.bytes) out.push(b);
  out.push(0xff, 0xd9);
  return Uint8Array.from(out);
}

/**
 * Lanczos (a = 3) upscale, separable. Sharper than bilinear, which matters for
 * small receipt text. Returns the input when the target is not larger.
 */
export function upscaleRgb(image: RgbImage, targetWidth: number, targetHeight: number): RgbImage {
  const tw = Math.max(1, Math.round(targetWidth));
  const th = Math.max(1, Math.round(targetHeight));
  if (tw <= image.width && th <= image.height) return image;
  const a = 3;
  const weightsFor = (srcSize: number, dstSize: number) => {
    const scale = dstSize / srcSize;
    const filterScale = scale < 1 ? scale : 1;
    const support = a / filterScale;
    const rows: Array<{ start: number; weights: Float64Array }> = [];
    for (let d = 0; d < dstSize; d += 1) {
      const center = (d + 0.5) / scale - 0.5;
      const start = Math.max(0, Math.ceil(center - support));
      const end = Math.min(srcSize - 1, Math.floor(center + support));
      const weights = new Float64Array(Math.max(1, end - start + 1));
      let sum = 0;
      for (let sIdx = start; sIdx <= end; sIdx += 1) {
        const x = (sIdx - center) * filterScale;
        let w: number;
        if (Math.abs(x) < 1e-9) w = 1;
        else if (Math.abs(x) >= a) w = 0;
        else {
          const px = Math.PI * x;
          w = (a * Math.sin(px) * Math.sin(px / a)) / (px * px);
        }
        weights[sIdx - start] = w;
        sum += w;
      }
      if (sum !== 0) {
        for (let i = 0; i < weights.length; i += 1) weights[i] = (weights[i] ?? 0) / sum;
      }
      rows.push({ start, weights });
    }
    return rows;
  };

  const horiz = weightsFor(image.width, tw);
  const tmp = new Float32Array(tw * image.height * 3);
  for (let y = 0; y < image.height; y += 1) {
    for (let tx = 0; tx < tw; tx += 1) {
      const row = horiz[tx];
      if (!row) continue;
      const { start, weights } = row;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < weights.length; i += 1) {
        const sx = Math.min(image.width - 1, start + i);
        const s = (y * image.width + sx) * 3;
        const w = weights[i] ?? 0;
        r += (image.data[s] ?? 0) * w;
        g += (image.data[s + 1] ?? 0) * w;
        b += (image.data[s + 2] ?? 0) * w;
      }
      const d = (y * tw + tx) * 3;
      tmp[d] = r;
      tmp[d + 1] = g;
      tmp[d + 2] = b;
    }
  }

  const vert = weightsFor(image.height, th);
  const out = new Uint8Array(tw * th * 3);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  for (let ty = 0; ty < th; ty += 1) {
    const row = vert[ty];
    if (!row) continue;
    const { start, weights } = row;
    for (let tx = 0; tx < tw; tx += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < weights.length; i += 1) {
        const sy = Math.min(image.height - 1, start + i);
        const s = (sy * tw + tx) * 3;
        const w = weights[i] ?? 0;
        r += (tmp[s] ?? 0) * w;
        g += (tmp[s + 1] ?? 0) * w;
        b += (tmp[s + 2] ?? 0) * w;
      }
      const d = (ty * tw + tx) * 3;
      out[d] = clamp(r);
      out[d + 1] = clamp(g);
      out[d + 2] = clamp(b);
    }
  }
  return { width: tw, height: th, data: out };
}
