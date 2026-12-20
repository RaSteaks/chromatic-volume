import { clamp, type Vec3 } from './model';
export type Interpolation = 'trilinear' | 'tetrahedral';
export interface CubeLut {
  name: string;
  size: number;
  min: Vec3;
  max: Vec3;
  data: Vec3[];
}
const MAX_FILE_SIZE = 32 * 1024 * 1024;

export async function readCubeFile(file: File) {
  if (file.size > MAX_FILE_SIZE) throw new Error('LUT 文件不能超过 32 MB。');
  // Hash the original bytes. Decoding first would silently strip a UTF-8 BOM.
  const bytes = await file.arrayBuffer();
  const [digest, lut] = await Promise.all([
    crypto.subtle?.digest('SHA-256', bytes),
    readCubeRows(new TextDecoder().decode(bytes), file.name),
  ]);
  const sha256 = digest
    ? Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('')
    : '';
  return { ...lut, sha256 };
}

async function readCubeRows(text: string, name: string) {
  const rows = parseCubeChunks(text, name);
  let step = rows.next();
  if (step.done) return step.value;
  // A 65³ table has 274,625 rows. Yield between batches so the browser can
  // paint and handle input without copying the entire table between threads.
  const channel = new MessageChannel();
  try {
    while (!step.done) {
      await new Promise<void>((resolve) => {
        channel.port1.onmessage = () => resolve();
        channel.port2.postMessage(null);
      });
      step = rows.next();
    }
    return step.value;
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
}
const HEADERS = [
  'LUT_3D_SIZE',
  'DOMAIN_MIN',
  'DOMAIN_MAX',
  'LUT_3D_INPUT_RANGE',
];
export function parseCube(text: string, name = '导入 LUT'): CubeLut {
  const rows = parseCubeChunks(text, name);
  let step = rows.next();
  while (!step.done) step = rows.next();
  return step.value;
}
function* parseCubeChunks(
  text: string,
  name: string,
): Generator<void, CubeLut> {
  if (text.length > MAX_FILE_SIZE) throw new Error('LUT 文件不能超过 32 MB。');
  let size = 0;
  let min: Vec3 = [0, 0, 0],
    max: Vec3 = [1, 1, 1];
  const data: Vec3[] = [];
  const headers = new Set<string>();
  // Walk the source string directly, retaining only the current row and
  // numeric nodes. A final newline is optional, including with CRLF input.
  let start = 0;
  let rows = 0;
  while (start < text.length) {
    if (++rows % 4096 === 0) yield;
    const newline = text.indexOf('\n', start);
    const end = newline < 0 ? text.length : newline;
    const raw = text.slice(start, end);
    start = end + 1;
    const comment = raw.indexOf('#');
    const line = (comment < 0 ? raw : raw.slice(0, comment)).trim();
    if (!line) continue;
    if (line.startsWith('TITLE ')) continue;
    const tokens = line.split(/\s+/);
    const key = tokens[0];
    if (HEADERS.includes(key)) {
      if (headers.has(key)) throw new Error(`重复的 ${key} 声明。`);
      headers.add(key);
      if (data.length) throw new Error('LUT 头信息必须在采样数据之前。');
      const values = tokens.slice(1).map(Number);
      if (key === 'LUT_3D_SIZE') {
        size = values[0];
        if (
          values.length !== 1 ||
          !Number.isInteger(size) ||
          size < 2 ||
          size > 65
        )
          throw new Error('仅支持尺寸为 2–65 的三维 .cube LUT。');
      } else if (key === 'LUT_3D_INPUT_RANGE') {
        // Resolve's spelling of one input domain shared by all three channels.
        if (values.length !== 2 || values.some((v) => !Number.isFinite(v)))
          throw new Error('LUT_3D_INPUT_RANGE 必须包含两个有限数值。');
        min = [values[0], values[0], values[0]];
        max = [values[1], values[1], values[1]];
      } else {
        if (values.length !== 3 || values.some((v) => !Number.isFinite(v)))
          throw new Error('DOMAIN 必须包含三个有限数值。');
        if (key === 'DOMAIN_MIN') min = values as Vec3;
        else max = values as Vec3;
      }
      if (
        headers.has('LUT_3D_INPUT_RANGE') &&
        (headers.has('DOMAIN_MIN') || headers.has('DOMAIN_MAX'))
      )
        throw new Error(
          'LUT_3D_INPUT_RANGE 与 DOMAIN_MIN / DOMAIN_MAX 不能同时声明。',
        );
      continue;
    }
    if (key.startsWith('LUT_1D_'))
      throw new Error(`不支持一维 shaper（${key}）；请选择纯三维 .cube LUT。`);
    if (/^[A-Za-z_]/.test(key)) throw new Error(`不支持 ${key} 声明。`);
    const values = tokens.map(Number);
    if (!size || values.length !== 3 || values.some((v) => !Number.isFinite(v)))
      throw new Error(
        'LUT 数据格式无效：需要先声明 LUT_3D_SIZE，每行包含三个有限数值。',
      );
    data.push(values as Vec3);
    if (data.length > size ** 3)
      throw new Error('LUT 采样行数超过声明的尺寸。');
  }
  if (!size || data.length !== size ** 3)
    throw new Error(
      `LUT 采样数量不符：需要 ${size ** 3} 行，实际 ${data.length} 行。`,
    );
  if (min.some((v, i) => v >= max[i]))
    throw new Error('输入范围的上限必须大于下限（DOMAIN_MAX > DOMAIN_MIN）。');
  return { name, size, min, max, data };
}
export function applyLut(
  rgb: Vec3,
  lut: CubeLut,
  interpolation: Interpolation = 'trilinear',
): Vec3 {
  const last = lut.size - 1;
  const position = (axis: number) =>
    clamp((rgb[axis] - lut.min[axis]) / (lut.max[axis] - lut.min[axis])) * last;
  const r = position(0),
    g = position(1),
    b = position(2);
  const red = Math.floor(r),
    green = Math.floor(g),
    blue = Math.floor(b);
  const fr = r - red,
    fg = g - green,
    fb = b - blue;
  // .cube is red-fastest. At the upper domain endpoint the adjacent
  // vertex is the node itself, never the first node of the next row.
  const base = red + lut.size * (green + lut.size * blue);
  const dr = red < last ? 1 : 0;
  const dg = green < last ? lut.size : 0;
  const db = blue < last ? lut.size * lut.size : 0;
  const output: Vec3 = [0, 0, 0];

  if (interpolation === 'tetrahedral') {
    // Three comparisons sort the fractions and their strides. Swapping
    // strictly preserves R/G/B order on a shared face, as in a stable sort.
    let u = fr,
      v = fg,
      w = fb;
    let first = dr,
      second = dg,
      third = db;
    if (u < v) {
      [u, v] = [v, u];
      [first, second] = [second, first];
    }
    if (v < w) {
      [v, w] = [w, v];
      [second, third] = [third, second];
    }
    if (u < v) {
      [u, v] = [v, u];
      [first, second] = [second, first];
    }
    const p0 = lut.data[base];
    const p1 = lut.data[base + first];
    const p2 = lut.data[base + first + second];
    const p3 = lut.data[base + first + second + third];
    for (let c = 0; c < 3; c++) {
      output[c] =
        (1 - u) * p0[c] + (u - v) * p1[c] + (v - w) * p2[c] + w * p3[c];
    }
    return output;
  }
  for (let z = 0; z < 2; z++)
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const sample = lut.data[base + x * dr + y * dg + z * db];
        const weight =
          (x ? fr : 1 - fr) * (y ? fg : 1 - fg) * (z ? fb : 1 - fb);
        output[0] += sample[0] * weight;
        output[1] += sample[1] * weight;
        output[2] += sample[2] * weight;
      }
  return output;
}
