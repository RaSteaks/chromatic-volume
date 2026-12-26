import { el } from '../dom';
import { canvasSettings, displayChannels } from '../display';
import type { Vec3 } from '../model';
import { bayerChannel, simulateBayer } from '../science/bayer';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import {
  axes,
  codeLimits,
  codeRanges,
  codeSpan,
  createCanvas,
  css,
  frame,
  INK,
  label,
  polyline,
  readoutTable,
  segmented,
  SERIES,
  step,
  ticks,
  type CodeRange,
} from './plot';

type Image = Vec3[][];
const clip = (v: number) => Math.min(Math.max(v, 0), 1);

/** Procedural test chart (sRGB-encoded): saturated edges, a thin line pattern and a soft ramp. */
function testImage(width: number, height: number): Image {
  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const u = x / (width - 1),
        v = y / (height - 1);
      let rgb: Vec3 = [0.12 + 0.25 * u, 0.16 + 0.1 * v, 0.55 - 0.2 * u];
      const dx = x - width * 0.3,
        dy = y - height * 0.45;
      if (dx * dx + dy * dy < (height * 0.3) ** 2) rgb = [0.92, 0.12, 0.1];
      if (
        x > width * 0.55 &&
        x < width * 0.8 &&
        y > height * 0.12 &&
        y < height * 0.52
      )
        rgb = [0.12, 0.75, 0.25];
      if (Math.abs(y - (height * 0.75 - (x - width * 0.5) * 0.35)) < 0.8)
        rgb = [0.98, 0.9, 0.15];
      if (x > width * 0.6 && y > height * 0.62)
        rgb = x % 2 === 0 ? [0.95, 0.95, 0.95] : [0.08, 0.08, 0.1];
      return rgb;
    }),
  );
}
function drawImage(
  ctx: CanvasRenderingContext2D,
  image: Image,
  x0: number,
  y0: number,
  size: number,
  grid = true,
) {
  image.forEach((row, y) =>
    row.forEach((rgb, x) => {
      ctx.fillStyle = css(rgb);
      ctx.fillRect(x0 + x * size, y0 + y * size, size + 0.5, size + 0.5);
    }),
  );
  if (grid && size >= 6) {
    ctx.strokeStyle = '#00000038';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= image[0].length; x++) {
      ctx.moveTo(Math.round(x0 + x * size) + 0.5, y0);
      ctx.lineTo(Math.round(x0 + x * size) + 0.5, y0 + image.length * size);
    }
    for (let y = 0; y <= image.length; y++) {
      ctx.moveTo(x0, Math.round(y0 + y * size) + 0.5);
      ctx.lineTo(x0 + image[0].length * size, Math.round(y0 + y * size) + 0.5);
    }
    ctx.stroke();
  }
}
/** Fit `cols × rows` panels of `w × h` pixels into the canvas. */
function layout(
  width: number,
  height: number,
  w: number,
  h: number,
  cols: number,
  rows: number,
) {
  const gap = 18,
    titleSpace = 22;
  const size = Math.max(
    1,
    Math.floor(
      Math.min(
        (width - gap * (cols + 1)) / (cols * w),
        (height - gap * (rows + 1) - titleSpace * rows) / (rows * h),
      ),
    ),
  );
  const totalW = cols * w * size + (cols - 1) * gap,
    totalH = rows * (h * size + titleSpace) + (rows - 1) * gap;
  const left = (width - totalW) / 2,
    top = (height - totalH) / 2;
  return {
    size,
    at: (col: number, row: number) => ({
      x: left + col * (w * size + gap),
      y: top + row * (h * size + titleSpace + gap) + titleSpace,
    }),
  };
}

// ------------------------------------------------------- chroma subsampling
const KR = 0.2126,
  KB = 0.0722,
  KG = 1 - KR - KB;
const toYcc = ([r, g, b]: Vec3): Vec3 => {
  const y = KR * r + KG * g + KB * b;
  return [y, (b - y) / 1.8556, (r - y) / 1.5748];
};
const fromYcc = ([y, cb, cr]: Vec3): Vec3 => {
  const r = y + 1.5748 * cr,
    b = y + 1.8556 * cb;
  return [r, (y - KR * r - KB * b) / KG, b];
};
const decode = (v: number) =>
  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
/** Relative luminance of an sRGB-encoded pixel. */
const linearY = ([r, g, b]: Vec3) =>
  KR * decode(r) + KG * decode(g) + KB * decode(b);
const schemes = [
  { id: '444', name: '4:4:4', block: [1, 1], rate: 3 },
  { id: '422', name: '4:2:2', block: [2, 1], rate: 2 },
  { id: '420', name: '4:2:0', block: [2, 2], rate: 1.5 },
] as const;
function subsampling({ host, controls, readout, measure }: FigureContext) {
  const W = 24,
    H = 16;
  const source = testImage(W, H);
  const ycc = source.map((row) => row.map(toYcc));
  let scheme: (typeof schemes)[number] = schemes[2];
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const reconstruct = () => {
    const [bw, bh] = scheme.block;
    const chroma = ycc.map((row, y) =>
      row.map((_, x) => {
        const x0 = x - (x % bw),
          y0 = y - (y % bh);
        let cb = 0,
          cr = 0,
          n = 0;
        for (let j = y0; j < Math.min(y0 + bh, H); j++)
          for (let i = x0; i < Math.min(x0 + bw, W); i++) {
            cb += ycc[j][i][1];
            cr += ycc[j][i][2];
            n++;
          }
        return [cb / n, cr / n] as [number, number];
      }),
    );
    let clippedPixels = 0;
    const rebuilt = ycc.map((row, y) =>
      row.map(([l], x) => {
        const rgb = fromYcc([l, ...chroma[y][x]]);
        // Ignore matrix roundoff at the unit endpoints when counting clipped pixels.
        if (rgb.some((v) => v < -1e-10 || v > 1 + 1e-10)) clippedPixels++;
        return rgb.map(clip) as Vec3;
      }),
    );
    return { chroma, rebuilt, clippedPixels };
  };
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const [bw, bh] = scheme.block;
      const { chroma, rebuilt } = reconstruct();
      const luma = ycc.map((row) => row.map(([y]) => [y, y, y] as Vec3));
      const chromaOnly = chroma.map((row) =>
        row.map(([cb, cr]) => fromYcc([0.6, cb, cr]).map(clip) as Vec3),
      );
      const L = layout(width, height, W, H, 2, 2);
      const panels: [string, Image, number, number][] = [
        ['原图', source, 0, 0],
        [`重建（${scheme.name}）`, rebuilt, 1, 0],
        ['存储的 Y′ 平面（全分辨率）', luma, 0, 1],
        [`色度 Cb/Cr：每 ${bw}×${bh} 像素共用一个`, chromaOnly, 1, 1],
      ];
      for (const [title, image, col, row] of panels) {
        const { x, y } = L.at(col, row);
        label(ctx, title, x, y - 11, INK.bright, 'left', 11);
        drawImage(ctx, image, x, y, L.size);
        if (col === 1 && row === 1 && scheme.id !== '444') {
          ctx.strokeStyle = '#ffffffa0';
          ctx.lineWidth = 1.2;
          for (let j = 0; j < H; j += bh)
            for (let i = 0; i < W; i += bw) {
              ctx.strokeRect(
                x + i * L.size + 0.5,
                y + j * L.size + 0.5,
                bw * L.size - 1,
                bh * L.size - 1,
              );
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.arc(
                x + (i + bw / 2) * L.size,
                y + (j + bh / 2) * L.size,
                Math.max(1.5, L.size * 0.12),
                0,
                Math.PI * 2,
              );
              ctx.fill();
            }
        }
      }
      plot.canvas.dataset.scheme = scheme.id;
    },
    '色度抽样网格',
  );
  const update = () => {
    const { rebuilt, clippedPixels } = reconstruct();
    let maxLumaChange = 0;
    let worst = 0,
      total = 0,
      count = 0;
    source.forEach((row, y) =>
      row.forEach((rgb, x) => {
        const error = Math.abs(linearY(rebuilt[y][x]) - linearY(rgb));
        maxLumaChange = Math.max(
          maxLumaChange,
          Math.abs(toYcc(rebuilt[y][x])[0] - ycc[y][x][0]),
        );
        worst = Math.max(worst, error);
        total += error;
        if (error > 0.01) count++;
      }),
    );
    measure(
      ['色度抽样', scheme.name],
      ['最大 Y 误差', (worst * 100).toFixed(1) + '%'],
      ['平均 Y 误差', ((total / (W * H)) * 100).toFixed(2) + '%'],
      ['裁剪像素', clippedPixels + ' / ' + W * H],
    );
    info.replaceChildren(
      el('strong', {}, scheme.name),
      el(
        'span',
        {},
        `${scheme.rate} 样本/像素，数据量为 4:4:4 的 ${Math.round((scheme.rate / 3) * 100)}%`,
      ),
      readoutTable(
        ['裁剪后线性 Y 绝对误差（相对参考白）', ''],
        [
          ['最大', `${(worst * 100).toFixed(1)}%`],
          ['平均', `${((total / (W * H)) * 100).toFixed(2)}%`],
          ['> 1% 的像素', `${count} / ${W * H}`],
        ],
      ),
      el(
        'span',
        {},
        `重建 RGB 裁剪 ${clippedPixels} / ${W * H} 像素。由裁剪后的 RGB 重算 Y′，最大绝对变化 ${maxLumaChange.toFixed(5)}。`,
      ),
    );
    plot.redraw();
  };
  controls.append(
    step(
      '抽样方式',
      segmented(
        '抽样方式',
        schemes.map((s) => ({ id: s.id, name: s.name })),
        scheme.id,
        (v) => {
          scheme = schemes.find((s) => s.id === v)!;
          update();
        },
      ),
    ),
  );
  update();
  return () => plot.destroy();
}

// ---------------------------------------------------------------- bit depth
function bitDepth({ host, controls, readout, measure }: FigureContext) {
  let range: [number, number] = [0.2, 0.3];
  let stretch = true;
  let codeRange: CodeRange = 'full';
  const info = el('div', { class: 'readout-list' });
  const drawnLevels = el('span');
  readout.append(info);
  /** Quantize a normalized signal to n-bit codes in the chosen range and back. */
  const quantize = (v: number, bits: number) => {
    const [black, white] = codeLimits(bits, codeRange);
    return (Math.round(black + v * (white - black)) - black) / (white - black);
  };
  const codes = (v: number, bits: number) => {
    const [black, white] = codeLimits(bits, codeRange);
    return Math.round(black + v * (white - black));
  };
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const left = 70,
        right = 24,
        w = width - left - right;
      const rowH = Math.min(70, (height - 230) / 2);
      const rows: [string, number][] = [
        ['8-bit', 8],
        ['10-bit', 10],
      ];
      // putImageData writes exact backing pixels, so fractional device scale
      // cannot introduce antialiased gray levels between adjacent codes.
      const scale = ctx.getTransform().a;
      const x0 = Math.round(left * scale);
      const n = Math.max(1, Math.round((left + w) * scale) - x0);
      const counts = rows.map(([name, bits], r) => {
        const y = 30 + r * (rowH + 24);
        const y0 = Math.round(y * scale);
        const h = Math.max(1, Math.round((y + rowH) * scale) - y0);
        const image = ctx.createImageData(n, h, canvasSettings);
        const scanline = image.data.subarray(0, n * 4);
        const grayCodes = new Set<string>();
        for (let i = 0; i < n; i++) {
          const v = range[0] + ((range[1] - range[0]) * i) / Math.max(1, n - 1);
          let q = quantize(v, bits);
          if (stretch) q = (q - range[0]) / (range[1] - range[0]);
          const channels = displayChannels([q, q, q]);
          grayCodes.add(channels.join(','));
          scanline.set(channels, i * 4);
          scanline[i * 4 + 3] = 255;
        }
        for (let line = 1; line < h; line++)
          image.data.set(scanline, line * scanline.length);
        ctx.putImageData(image, x0, y0);
        label(ctx, name, left - 10, y + rowH / 2, INK.bright, 'right', 12);
        return `${name} 行 ${grayCodes.size} 级`;
      });
      drawnLevels.textContent = `当前色带的 8-bit 显示灰级数 · ${counts.join('，')}`;
      // Staircase of code values over a short stretch of the ramp.
      const top = 30 + 2 * (rowH + 24) + 10;
      const f = frame(width, height - top, [0, 1], [0, 1], {
        left,
        right,
        top: 10,
        bottom: 40,
      });
      ctx.save();
      ctx.translate(0, top);
      axes(ctx, f, {
        xTicks: ticks(0, 1, 0.25),
        yTicks: ticks(0, 1, 0.25),
        xLabel: '渐变位置（局部放大）',
        yLabel: '量化后信号（局部归一）',
        xFormat: (v) => `${Math.round(v * 100)}%`,
        yFormat: () => '',
      });
      const window: [number, number] = [
        range[0],
        range[0] + (range[1] - range[0]) * 0.08,
      ];
      const norm = (v: number) => (v - window[0]) / (window[1] - window[0]);
      [8, 10].forEach((bits, k) => {
        const points: [number, number][] = [];
        for (let i = 0; i <= 400; i++) {
          const v = window[0] + ((window[1] - window[0]) * i) / 400;
          points.push([i / 400, norm(quantize(v, bits))]);
        }
        polyline(ctx, f, points, k ? SERIES[1] : SERIES[3], 2);
      });
      polyline(
        ctx,
        f,
        [
          [0, 0],
          [1, 1],
        ],
        '#ffffff40',
        1,
        [3, 4],
      );
      label(ctx, '8-bit', f.left + 10, f.top + 12, SERIES[3], 'left', 11);
      label(ctx, '10-bit', f.left + 60, f.top + 12, SERIES[1], 'left', 11);
      ctx.restore();
      plot.canvas.dataset.stretch = String(stretch);
    },
    '8-bit 与 10-bit 渐变',
  );
  const update = () => {
    const row = (bits: number) => {
      const [lo, hi] = [codes(range[0], bits), codes(range[1], bits)];
      return [
        `${bits}-bit`,
        `${lo}–${hi}`,
        String(hi - lo + 1),
        `${(100 / codeSpan(bits, codeRange)).toFixed(3)}%`,
      ];
    };
    measure(
      ['码值范围', codeRange === 'full' ? 'Full' : 'Legal'],
      ['8-bit · 级数', row(8)[2]],
      ['10-bit · 级数', row(10)[2]],
    );
    info.replaceChildren(
      el(
        'strong',
        {},
        `信号 ${range[0].toFixed(2)}–${range[1].toFixed(2)} · ${codeRange === 'full' ? 'Full' : 'Legal'} range`,
      ),
      readoutTable(['', '原始码值', '原始级数', '每级'], [row(8), row(10)]),
      drawnLevels,
      el(
        'span',
        { class: 'muted' },
        stretch && range[0] !== 0
          ? '信号量化后先拉伸到全黑—全白，再绘入固定 8-bit 色带。'
          : '原样显示。两行均量化到固定 8-bit 显示通道。',
      ),
    );
    plot.redraw();
  };
  const display = segmented(
    '显示',
    [
      { id: 'stretch', name: '放大对比' },
      { id: 'plain', name: '原样显示' },
    ] as const,
    'stretch',
    (v) => {
      stretch = v === 'stretch';
      update();
    },
  );
  controls.append(
    step(
      '信号范围',
      segmented(
        '范围',
        [
          { id: 'narrow', name: '暗部窄范围 0.20–0.30' },
          { id: 'full', name: '全范围 0–1' },
        ] as const,
        'narrow',
        (v) => {
          range = v === 'narrow' ? [0.2, 0.3] : [0, 1];
          // Stretching 0–1 to 0–1 changes nothing.
          display
            .querySelectorAll('button')
            .forEach((item) => (item.disabled = v === 'full'));
          update();
        },
      ),
    ),
    step('显示', display),
    step(
      '码值范围',
      segmented('码值范围', codeRanges, codeRange, (v) => {
        codeRange = v;
        update();
      }),
    ),
  );
  update();
  return () => plot.destroy();
}

// -------------------------------------------------------------------- Bayer
const stages = [
  { id: 'source', name: '原图' },
  { id: 'mosaic', name: '拜耳马赛克' },
  { id: 'demosaic', name: '双线性去马赛克' },
  { id: 'error', name: '误差 ×4' },
] as const;
function bayer({ host, controls, readout, measure }: FigureContext) {
  const W = 28,
    H = 18;
  const source = testImage(W, H);
  const simulation = simulateBayer(source);
  let stage: (typeof stages)[number]['id'] = 'mosaic';
  const images = {
    source,
    mosaic: simulation.mosaic,
    demosaic: simulation.rebuilt,
    error: simulation.error,
  };
  readout.append(
    el(
      'div',
      { class: 'readout-list' },
      el('strong', {}, 'RGGB · 采样率 G 1/2，R、B 各 1/4'),
      el(
        'span',
        {},
        `去马赛克 PSNR（sRGB 编码域）${simulation.psnr.toFixed(1)} dB`,
      ),
    ),
  );
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      measure(
        ['阵列', 'RGGB'],
        ['采样率 · G', '1/2'],
        ['重建 PSNR', simulation.psnr.toFixed(1) + ' dB'],
      );
      const L = layout(width, height, W, H, 1, 1);
      const { x, y } = L.at(0, 0);
      label(
        ctx,
        stages.find((s) => s.id === stage)!.name,
        x,
        y - 11,
        INK.bright,
        'left',
        12,
      );
      drawImage(ctx, images[stage], x, y, L.size);
      if (stage === 'mosaic' && L.size >= 14) {
        ctx.font = `${Math.round(L.size * 0.38)}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffffa0';
        simulation.mosaic.forEach((row, j) =>
          row.forEach((_, i) => {
            if (i < 4 && j < 4)
              ctx.fillText(
                'RGB'[bayerChannel(i, j)],
                x + (i + 0.5) * L.size,
                y + (j + 0.5) * L.size,
              );
          }),
        );
      }
      plot.canvas.dataset.stage = stage;
    },
    '拜耳阵列与去马赛克',
  );
  controls.append(
    step(
      '阶段',
      segmented('阶段', stages, stage, (v) => {
        stage = v;
        plot.redraw();
      }),
    ),
  );
  return () => plot.destroy();
}

const figures: FigureDef[] = [
  {
    id: 'subsampling',
    conditions:
      'sRGB 编码测试图 · BT.709 色差矩阵 · 浮点全范围 · 块平均与最近邻重建',
    reading:
      '四格分别显示原图、裁剪到 sRGB 后的重建图、全分辨率存储的 Y′ 平面和色度平面。方框标出共用一个 Cb/Cr 对的像素。',
    grade: 'illustrative',
    highlight:
      '色度抽样保留了编码亮度 Y′，重建后的线性亮度 Y 仍可能改变。切换 4:4:4、4:2:2 与 4:2:0，比较细线和边缘的变化。字幕彩边、霓虹细线和绿幕边缘都容易显出色度分辨率的差异。',
    provenance: {
      method: '教学近似',
      verification:
        '对同一张测试图逐像素比较原图和重建图，分别统计 RGB 裁剪、重算 Y′ 的变化和线性 Y 误差。结果仅适用于这里的抽样与重建方法。',
      data: '程序生成的测试图',
      domain:
        'BT.709 系数直接作用于 sRGB 编码值。色度抽样保留存储的 Y′。重建 RGB 逐通道裁剪后重新计算 Y′，线性 Y 误差在 sRGB 解码后以参考白 Y = 1 为标尺。',
      approximation:
        '下采样为块平均，上采样为最近邻；实际编码器的滤波器使块感更轻，但亮度误差机制相同',
      reference:
        'ITU-R BT.709、BT.2020；Poynton, Digital Video and HD, 2nd ed.',
    },
    mount: subsampling,
  },
  {
    id: 'bit-depth',
    conditions:
      '信号均匀量化 8 / 10-bit · Full / Legal range · 色带输出固定 8-bit',
    reading:
      '两条灰阶是同一段信号分别按 8-bit 和 10-bit 量化的结果；下方阶梯图是这段信号最前面 8% 的码值，橙色为 8-bit，绿色为 10-bit，虚线为未量化的理想值。',
    grade: 'illustrative',
    highlight:
      '天空、烟雾和暗部渐变在后期拉开对比后，量化台阶更容易显露。切换 Full 和 Legal，比较同一段渐变的码值步长。8-bit 与 10-bit 的 Full 范围分别有 256 和 1024 级。Legal 范围从黑到白有 219 和 876 个间隔，含两端共 220 和 877 级。',
    provenance: {
      method: '数值抽查',
      verification:
        '按 BT.709 和 BT.2100 核对黑白端点、舍入与容器上限。灰带按 8-bit 输出，不能用于判断屏幕能否显示 10-bit 信号。',
      domain:
        '对归一化信号直接量化；Legal range 取 BT.709 / BT.2100 窄范围 16–235（8-bit）、64–940（10-bit）',
      approximation:
        '应用将色带颜色量化为 8-bit。局部对比模式在显示量化前拉伸信号，未加抖动。',
      reference: 'ITU-R BT.709、BT.2100',
    },
    mount: bitDepth,
  },
  {
    id: 'bayer',
    conditions: 'RGGB · 线性光采样 · 双线性插值 · PSNR 在 sRGB 编码域',
    reading:
      '一张 28×18 像素的测试图，在四个阶段间切换：原图、每个像素只保留 R、G、B 之一的马赛克、插值重建的结果、重建与原图的误差（放大 4 倍）。',
    grade: 'illustrative',
    highlight:
      '拍摄细纹服装或高对比布景时，伪色与边缘拉链纹可能来自采样和去马赛克。对照测试图、RGGB 马赛克、重建与误差，观察细条纹和斜边。R、B 的采样点数各为 G 的一半。',
    provenance: {
      method: '性质验证',
      verification:
        '检查黑白边缘在线性光下的插值、实采通道是否保留，以及均匀色在图像边界的重建。结果仅适用于双线性插值。',
      data: '程序生成的 sRGB 测试图',
      domain:
        '先解码为线性光，再做 RGGB 采样与插值，显示时编码回 sRGB；误差 ×4 与 PSNR 在 sRGB 编码域计算',
      approximation:
        '实际去马赛克算法因相机和 RAW 软件而异，光学低通滤镜的有无取决于机型。',
      reference: 'Bayer, US Patent 3,971,065, 1976',
    },
    mount: bayer,
  },
];
export const groups: FigureGroup[] = [{ figures }];
