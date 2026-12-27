import { bindCanvasPointer } from '../canvas-input';
import { el } from '../dom';
import { canvasSettings, displayChannels, displayName } from '../display';
import {
  bayerExperiment,
  bayerRows,
  chromaExperiment,
  chromaRows,
  grayRamp,
  rampRows,
  schemes,
  type BayerStage,
  type Image,
  type RampSettings,
} from './pixel-data';
import { bayerChannel } from '../science/bayer';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import {
  axes,
  chartFont,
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
} from './plot';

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
function subsampling({
  host,
  controls,
  readout,
  measure,
  provideCsv,
  describePlate,
}: FigureContext) {
  let data = chromaExperiment(schemes[2]);
  const W = data.source[0].length,
    H = data.source.length;
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  provideCsv('逐像素导出 BT.709 信号、共享色度、重建、亮度误差与画布预览', () =>
    chromaRows(data),
  );
  describePlate(() => ({
    notes: `参考显示黑位 0 cd/m²，白位 100 cd/m²。画布使用 ${displayName} 8-bit 预览，亮度误差在预览量化前计算。`,
  }));
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const scheme = data.scheme;
      const [bw, bh] = scheme.block;
      const L = layout(width, height, W, H, 2, 2);
      const panels: [string, Image, number, number][] = [
        ['BT.709 原图', data.source, 0, 0],
        [scheme.name + ' 重建', data.rebuilt, 1, 0],
        [`Y′ · ${W} × ${H}`, data.luma, 0, 1],
        [`Cb/Cr · ${W / bw} × ${H / bh}`, data.chroma, 1, 1],
      ];
      for (const [title, image, col, row] of panels) {
        const { x, y } = L.at(col, row);
        label(ctx, title, x, y - 11, INK.bright, 'left', chartFont(width, 11));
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
    const { scheme, stats } = data;
    measure(
      ['色度抽样', scheme.name],
      ['最大 |ΔY|', stats.worst.toFixed(2) + ' cd/m²'],
      ['平均 |ΔY|', stats.mean.toFixed(2) + ' cd/m²'],
      ['裁剪像素', stats.clipped + ' / ' + stats.total],
    );
    info.replaceChildren(
      el('strong', {}, scheme.name + ' · BT.709 / BT.1886'),
      el(
        'span',
        {},
        `${scheme.rate} 样本/像素，同位深下为 4:4:4 数据量的 ${Math.round((scheme.rate / 3) * 100)}%。`,
      ),
      readoutTable(
        ['参考显示的 |ΔY|', '裁剪后'],
        [
          ['最大', stats.worst.toFixed(2) + ' cd/m²'],
          ['平均', stats.mean.toFixed(2) + ' cd/m²'],
          ['超过参考白 1%', stats.aboveOneNit + ' / ' + stats.total],
        ],
      ),
      el(
        'span',
        {},
        `保留原始 Y′。重建 RGB 裁剪 ${stats.clipped} / ${stats.total} 像素，裁剪后重算 Y′ 的最大绝对变化为 ${stats.maxLumaChange.toFixed(5)}。`,
      ),
      el(
        'span',
        { class: 'muted' },
        `${displayName} 预览额外裁剪 ${stats.displayClipped} 像素。重建颜色量化到 8-bit 后，按同一参考白折算的最大附加 |ΔY| 为 ${stats.previewError.toFixed(2)} cd/m²。`,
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
        data.scheme.id,
        (v) => {
          data = chromaExperiment(schemes.find((s) => s.id === v)!);
          update();
        },
      ),
    ),
  );
  update();
  return () => plot.destroy();
}

// ---------------------------------------------------------------- bit depth
function bitDepth({
  host,
  controls,
  readout,
  measure,
  provideCsv,
  describePlate,
}: FigureContext) {
  const settings: RampSettings = {
    range: [0.2, 0.3],
    stretch: true,
    codeRange: 'full',
  };
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  let ramps: ReturnType<typeof grayRamp>[] = [];
  const csv = provideCsv(
    '按画布列导出原始信号、量化码值、BT.1886 亮度和实际 8-bit 灰阶',
    () => rampRows(ramps),
  );
  const updateReadings = () => {
    const [start, end] = settings.range;
    const range = settings.codeRange === 'full' ? 'Full' : 'Legal';
    const columns = ramps[0].samples.length;
    const stretch = ramps[0].stretch;
    describePlate(() => ({
      notes:
        `灰带按 ${columns} 列取样，使用 ${displayName} 8-bit 预览。` +
        (stretch ? '已在视频信号域拉伸对比。' : '保留原始信号对比。'),
    }));
    const sampled = ramps.map((r) => r.sampledLevels).join(' / ');
    const drawn = ramps
      .map((r) => r.bits + '-bit 行 ' + r.drawnLevels + ' 级')
      .join('，');
    measure(
      ['码值范围', range],
      ['8 / 10-bit 源级数', ramps.map((r) => r.signalLevels).join(' / ')],
      ['实际取样', sampled],
      ['8-bit 画布', ramps.map((r) => r.drawnLevels).join(' / ')],
    );
    info.replaceChildren(
      el(
        'strong',
        {},
        `信号 ${start.toFixed(2)}–${end.toFixed(2)} · ${range} range`,
      ),
      readoutTable(
        ['', '原始码值', '原始级数', '每级'],
        ramps.map((r) => [
          r.bits + '-bit',
          r.lo + '–' + r.hi,
          String(r.signalLevels),
          (100 / codeSpan(r.bits, r.codeRange)).toFixed(3) + '%',
        ]),
      ),
      el(
        'span',
        {},
        `每行取样 ${columns} 列，8 / 10-bit 分别覆盖 ${sampled} 个源级。`,
      ),
      el('span', {}, displayName + ' 8-bit 画布 · ' + drawn),
      el(
        'span',
        { class: 'muted' },
        (stretch
          ? '量化后把这段信号拉伸至 0–1，超出两端的值截断。'
          : '保留量化后的信号对比。') +
          '按 BT.1886 解码并转换至预览色域，再写入 8-bit 画布。相邻级可能合并。',
      ),
    );
  };
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const left = 70,
        right = 24;
      const rowH = Math.max(12, Math.min(70, (height - 230) / 2));
      // Exact backing pixels prevent fractional device scale from introducing
      // extra gray levels between adjacent codes.
      const scale = ctx.getTransform().a;
      const x0 = Math.round(left * scale);
      const n = Math.max(1, Math.round((width - right) * scale) - x0);
      ramps = ([8, 10] as const).map((bits) => grayRamp(settings, bits, n));
      ramps.forEach((r, index) => {
        const y = 30 + index * (rowH + 24);
        const y0 = Math.round(y * scale);
        const h = Math.max(1, Math.round((y + rowH) * scale) - y0);
        const image = ctx.createImageData(n, h, canvasSettings);
        const scanline = image.data.subarray(0, n * 4);
        r.samples.forEach((p, x) => {
          scanline.set(p.channels, x * 4);
          scanline[x * 4 + 3] = 255;
        });
        for (let line = 1; line < h; line++)
          image.data.set(scanline, line * scanline.length);
        ctx.putImageData(image, x0, y0);
        label(
          ctx,
          r.bits + '-bit',
          left - 10,
          y + rowH / 2,
          INK.bright,
          'right',
          chartFont(width),
        );
      });
      const top = 30 + 2 * (rowH + 24) + 10;
      const start = ramps[0].points[0][0],
        stop = ramps[0].points.at(-1)![0];
      const margin = (stop - start) * 0.06;
      const low = Math.min(start, ...ramps.map((r) => r.points[0][1])) - margin;
      const high =
        Math.max(stop, ...ramps.map((r) => r.points.at(-1)![1])) + margin;
      const f = frame(width, height - top, [start, stop], [low, high], {
        left,
        right: Math.max(right, 1.7 * chartFont(width)),
        top: 23,
        bottom: 46,
      });
      ctx.save();
      ctx.translate(0, top);
      const ticks = Array.from(
        { length: 5 },
        (_, i) => start + (i * (stop - start)) / 4,
      );
      const format = (v: number) => v.toFixed(3);
      axes(ctx, f, {
        xTicks: ticks,
        yTicks: ticks,
        xFormat: format,
        yFormat: (v) => format(v).replace(/^0\./, '.'),
        xLabel: '输入信号 V · 渐变前 8%',
        yLabel: '量化信号 Vq',
      });
      polyline(
        ctx,
        f,
        [
          [start, start],
          [stop, stop],
        ],
        '#ffffff69',
        1,
        [3, 4],
      );
      ramps.forEach((r, k) => {
        const color = k ? SERIES[1] : SERIES[3];
        polyline(ctx, f, r.points, color, 2);
        label(
          ctx,
          r.bits + '-bit',
          f.left + 52 * k,
          9,
          color,
          'left',
          chartFont(width, 11),
        );
      });
      label(
        ctx,
        '未量化',
        f.left + 110,
        9,
        INK.text,
        'left',
        chartFont(width, 11),
      );
      ctx.restore();
      plot.canvas.dataset.stretch = String(ramps[0].stretch);
      updateReadings();
      csv.disabled = false;
    },
    'BT.709 参考显示下的 8-bit 与 10-bit 渐变',
  );
  const update = () => {
    // An export must refer to the actual painted width after a mode change.
    csv.disabled = true;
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
      settings.stretch = v === 'stretch';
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
          settings.range = v === 'narrow' ? [0.2, 0.3] : [0, 1];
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
      segmented('码值范围', codeRanges, settings.codeRange, (v) => {
        settings.codeRange = v;
        update();
      }),
    ),
  );
  update();
  return () => plot.destroy();
}

// -------------------------------------------------------------------- Bayer
const stages = [
  { id: 'source', name: '原图', caption: 'Rec.709 原图' },
  { id: 'mosaic', name: '拜耳马赛克', caption: 'RGGB · 线性单通道采样' },
  { id: 'demosaic', name: '双线性去马赛克', caption: '双线性重建' },
  { id: 'error', name: '误差 ×4', caption: '线性绝对误差 ×4' },
] as const;
function bayer({
  host,
  controls,
  readout,
  measure,
  provideCsv,
  describePlate,
}: FigureContext) {
  const data = bayerExperiment();
  const sim = data.simulation;
  const W = sim.raw[0].length,
    H = sim.raw.length;
  const psnr = sim.psnr.toFixed(2) + ' dB';
  let stage: BayerStage = 'mosaic';
  // A sampled red site on the fine stripe pattern illustrates a large
  // residual in the other channels while the acquired value stays exact.
  let column = 18,
    row = 12;
  const info = el('div', { class: 'readout-list' });
  provideCsv('导出逐像素 CFA 采样、线性重建、绝对误差和当前预览码值', () =>
    bayerRows(data, stage, row * W + column),
  );
  describePlate(() => ({
    notes: `RGGB 每格采集一个线性分量。误差图在 ×4 后裁剪，PSNR 取放大前的全图误差。当前预览为 ${displayName} 8-bit。`,
  }));
  readout.append(
    el(
      'div',
      { class: 'readout-list' },
      el('strong', {}, 'RGGB · 线性 CFA · G 1/2，R、B 各 1/4'),
      el(
        'span',
        {},
        `全图 PSNR（线性 RGB）${psnr}，MSE ${sim.mse.toFixed(6)}。峰值取 1。`,
      ),
      info,
      el(
        'span',
        { class: 'muted' },
        `绝对误差放大 4 倍后，${data.amplifiedClips} / ${W * H * 3} 个分量超出 1。误差图裁剪与 ${displayName} 8-bit 预览均不参与 PSNR 计算。`,
      ),
    ),
  );
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const L = layout(width, height, W, H, 1, 1);
      const { x, y } = L.at(0, 0);
      const font = chartFont(width, 12);
      label(
        ctx,
        stages.find((s) => s.id === stage)!.caption,
        x,
        y - 11,
        INK.bright,
        'left',
        font,
      );
      const channel = 'RGB'[bayerChannel(column, row)];
      label(
        ctx,
        `(${column}, ${row})  ${channel}`,
        x + W * L.size,
        y - 11,
        INK.text,
        'right',
        font,
      );
      drawImage(ctx, data.images[stage], x, y, L.size);
      if (stage === 'mosaic' && L.size >= 14) {
        ctx.font = `${Math.round(L.size * 0.38)}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffffa0';
        sim.mosaic.forEach((row, j) =>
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
      const px = x + column * L.size,
        py = y + row * L.size;
      ctx.strokeStyle = '#000000cd';
      ctx.lineWidth = 3;
      ctx.strokeRect(px, py, L.size, L.size);
      ctx.strokeStyle = INK.bright;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(px, py, L.size, L.size);
      plot.canvas.dataset.stage = stage;
    },
    '拜耳阵列与去马赛克',
  );
  const update = () => {
    const channel = 'RGB'[bayerChannel(column, row)];
    const raw = sim.raw[row][column].toFixed(5);
    const residual = sim.linearError[row][column];
    const fmt = (v: number) => v.toFixed(4);
    const channels = displayChannels(data.images[stage][row][column]);
    measure(
      ['CFA 位置', `${channel} (${column}, ${row})`],
      ['线性实采', raw],
      ['最大通道误差', fmt(Math.max(...residual))],
      ['线性 PSNR', psnr],
    );
    info.replaceChildren(
      el('strong', {}, `(${column}, ${row}) · 实采 ${channel} = ${raw}`),
      readoutTable(
        ['线性值', 'R', 'G', 'B'],
        [
          ['原图', ...sim.sourceLinear[row][column].map(fmt)],
          ['重建', ...sim.rebuiltLinear[row][column].map(fmt)],
          ['|Δ|', ...residual.map(fmt)],
        ],
      ),
      el(
        'span',
        {},
        `转换至 ${displayName} 后的 8-bit 显示码值 · ${channels.join(' / ')}`,
      ),
    );
    plot.canvas.setAttribute(
      'aria-label',
      `拜耳阵列，列 ${column} 行 ${row}，实采 ${channel} ${raw}。方向键逐格移动。`,
    );
    plot.redraw();
  };
  const select = (x: number, y: number) => {
    if (x < 0 || x >= W || y < 0 || y >= H || (column === x && row === y))
      return;
    column = x;
    row = y;
    update();
  };
  const at = (event: PointerEvent) => {
    const canvas = plot.canvas;
    const rect = canvas.getBoundingClientRect();
    // createCanvas lays out integer CSS pixels. A fractional client rect can
    // otherwise cross a cell-size threshold and shift picks by a whole site.
    const panel = layout(canvas.clientWidth, canvas.clientHeight, W, H, 1, 1);
    const origin = panel.at(0, 0);
    const x = ((event.clientX - rect.left) * canvas.clientWidth) / rect.width;
    const y = ((event.clientY - rect.top) * canvas.clientHeight) / rect.height;
    select(
      Math.floor((x - origin.x) / panel.size),
      Math.floor((y - origin.y) / panel.size),
    );
  };
  plot.canvas.tabIndex = 0;
  plot.canvas.dataset.probe = '';
  const unbind = bindCanvasPointer(plot.canvas, { tap: at, drag: at });
  const key = (event: KeyboardEvent) => {
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = delta[event.key];
    if (!move) return;
    event.preventDefault();
    select(column + move[0], row + move[1]);
  };
  plot.canvas.addEventListener('keydown', key);
  controls.append(
    step(
      '阶段',
      segmented('阶段', stages, stage, (v) => {
        stage = v;
        update();
      }),
    ),
  );
  update();
  return () => {
    unbind();
    plot.canvas.removeEventListener('keydown', key);
    plot.destroy();
  };
}

const figures: FigureDef[] = [
  {
    id: 'subsampling',
    conditions: 'Rec.709 · D65 · BT.1886 · 0–100 cd/m² · 浮点 Y′CbCr',
    reading:
      '上排对比原图和重建图。下排显示全分辨率 Y′ 和色度示意，后者以 Y′ = 0.6 重建并裁剪。方框内的像素共用一对 Cb、Cr，圆点标出块中心。',
    grade: 'illustrative',
    highlight:
      '保留每个像素的 Y′，重建后的显示亮度 Y 仍可能改变。切换 4:4:4、4:2:2 与 4:2:0，观察黄色细线和红色圆边。相邻像素共享色度后，重建的 R′G′B′ 会变化，部分通道还会超出 0–1。',
    provenance: {
      method: '教学近似',
      verification:
        '逐像素比较原始信号和重建信号，分别统计 RGB 裁剪、重算 Y′ 的变化与显示亮度误差。单独核对浏览器预览的附加误差。',
      data: '24 × 16 像素的合成视频测试图',
      domain:
        'BT.709 矩阵作用于非线性 R′G′B′，Cb、Cr 以零为中心。重建后先逐通道裁剪到 0–1，再以 BT.1886 解码并用 Rec.709 D65 基色矩阵求 Y。预览转换和 8-bit 量化独立于这项测量。',
      approximation:
        '采用居中的块平均与最近邻重建，不包含整数码值量化、压缩或特定编码器的滤波和采样位置。',
      reference: 'ITU-R BT.709-6 §3、BT.1886 附件 1',
    },
    mount: subsampling,
  },
  {
    id: 'bit-depth',
    conditions:
      'Rec.709 · D65 · BT.1886 · 0–100 cd/m² · 8 / 10-bit 信号 · 8-bit 画布',
    reading:
      '上方灰带经过参考显示解码和浏览器预览转换。下方放大渐变的前 8%，橙线和绿线分别表示 8-bit 与 10-bit 的量化信号，虚线表示输入。对比拉伸只影响灰带。',
    grade: 'illustrative',
    highlight:
      '天空、烟雾和暗部渐变在后期拉开对比后，量化台阶更容易显露。切换 Full 和 Legal，比较同一段渐变的码值步长。8-bit 与 10-bit 的 Full 范围分别有 256 和 1024 级。Legal 范围从黑到白有 219 和 876 个间隔，含两端共 220 和 877 级。',
    provenance: {
      method: '数值抽查',
      verification:
        '按 BT.709 和 BT.2100 核对黑白码值及半码转换位置。分别统计源级数、实际取样级数和写入画布的灰级数。',
      domain:
        '对归一化视频信号 V 量化。Legal 黑白码值为 16–235（8-bit）与 64–940（10-bit）。用 BT.1886 计算参考显示亮度，另行转换至浏览器预览色域。',
      approximation:
        '每个画布像素列取一个样本。8-bit 预览未加抖动，不能用于判断设备的实际显示位深或实测亮度。',
      reference: 'ITU-R BT.709-6 §3、BT.1886 附件 1、BT.2100-3 表 9',
    },
    mount: bitDepth,
  },
  {
    id: 'bayer',
    conditions: 'Rec.709 · D65 · BT.1886 · 0–100 cd/m² · 线性 RGGB 采样与重建',
    reading:
      '左上角为 (0, 0)。点选像素或用方向键逐格移动。每个 CFA 位置只采一个线性通道，马赛克用对应颜色标记它。切换重建与误差图，观察另两个通道的插值结果。',
    grade: 'illustrative',
    highlight:
      '拍摄细纹服装或高对比布景时，伪色与边缘拉链纹可能来自采样和去马赛克。对照测试图、RGGB 马赛克、重建与误差，观察细条纹和斜边。R、B 的采样点数各为 G 的一半。',
    provenance: {
      method: '性质验证',
      verification:
        '检查黑白边缘在线性光下的插值、实采通道是否保留，以及均匀色在图像边界的重建。结果仅适用于双线性插值。',
      data: '28 × 18 像素的合成视频测试图',
      domain:
        '用 BT.1886 将测试信号解码到以参考白为 1 的线性 Rec.709。对全图三个通道求均方误差，PSNR = 10 log₁₀(1/MSE)。误差图单独放大线性绝对误差并截断到 0–1，再转换至浏览器预览色域。',
      approximation:
        '理想化 CFA 直接选取线性 R、G 或 B，未模拟相机光谱响应、噪声或光学低通滤镜。边界仅平均画面内相邻的同色样本。',
      reference: 'Bayer, US 3,971,065 (1976) · Malvar et al., ICASSP 2004 §2',
    },
    mount: bayer,
  },
];
export const groups: FigureGroup[] = [{ figures }];
