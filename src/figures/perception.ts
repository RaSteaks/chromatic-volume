import { decodeTransfer, encodeTransfer } from '../color-management';
import { channelsCss } from '../display';
import { button, el, slider } from '../dom';
import type { Vec3 } from '../model';
import { pqDecode, pqEncode } from '../science/transfer';
import type { FigureContext, FigureGroup } from './page';
import {
  codeSpan,
  codeValue,
  createCanvas,
  css,
  INK,
  label,
  readoutTable,
  segmented,
  select,
  step,
} from './plot';

// Neutral codes have the same transfer and white point in sRGB and Display P3.
const gray = (code: number) => channelsCss([code, code, code]);

function chromaticAdaptation({
  host,
  controls,
  readout,
  measure,
}: FigureContext) {
  const duration = 20;
  const fieldCode = 150;
  // The two coloured adapters have almost the same relative Y as the gray field (~0.305).
  const adapters = [
    { id: 'orange', name: '暖橙', rgb: [224, 123, 67] },
    { id: 'cyan', name: '青蓝', rgb: [51, 161, 203] },
    { id: 'gray', name: '中性灰对照', rgb: [fieldCode, fieldCode, fieldCode] },
  ];
  let adapter = adapters[0];
  let phase: 'ready' | 'adapting' | 'observing' = 'ready';
  let timer = 0;
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const w = Math.min(width - 32, (height - 46) * 1.55, 780);
      const h = w / 1.55;
      const x = width / 2,
        y = height / 2;
      ctx.fillStyle = gray(fieldCode);
      ctx.fillRect(x - w / 2, y - h / 2, w, h);
      ctx.beginPath();
      ctx.arc(x, y, h * 0.29, 0, Math.PI * 2);
      if (phase === 'ready') {
        ctx.strokeStyle = gray(124);
        ctx.setLineDash([3, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (phase === 'adapting') {
        ctx.fillStyle = css(adapter.rgb.map((v) => v / 255) as Vec3);
        ctx.fill();
      }
      // Keep the fixation mark in precisely the same place when the disk disappears.
      ctx.fillStyle = gray(36);
      ctx.fillRect(x - 6, y - 1, 12, 2);
      ctx.fillRect(x - 1, y - 6, 2, 12);
    },
    '适应色盘与中性灰场，中央十字为注视点',
  );
  // Track the painted cross through clipping ancestors and embedded viewports.
  const fixation = el('span', {
    class: 'fixation-point',
    'aria-hidden': 'true',
  });
  host.append(fixation);
  let inView = true;
  const observer = new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1].isIntersecting;
    if (!inView && phase === 'adapting') setPhase('ready', true);
  });
  observer.observe(fixation);
  function fixationVisible() {
    const point = fixation.getBoundingClientRect();
    // A sticky stage bar can cover the cross while it still intersects the viewport.
    return (
      inView && document.elementFromPoint(point.left, point.top) === plot.canvas
    );
  }
  const status = el('span', { class: 'step-note', role: 'status' });
  const countdown = el('span', { class: 'step-note' });
  const action = button('开始适应', () =>
    setPhase(phase === 'adapting' ? 'observing' : 'adapting'),
  );
  function setPhase(next: typeof phase, interrupted = false) {
    window.clearInterval(timer);
    phase = next;
    countdown.textContent = '';
    if (next === 'adapting') {
      if (!fixationVisible())
        fixation.scrollIntoView({
          block: 'center',
          inline: 'nearest',
          behavior: 'instant',
        });
      action.textContent = '提前切到灰场';
      status.textContent = '保持注视十字';
      const deadline = performance.now() + duration * 1000;
      countdown.textContent = `剩余 ${duration} 秒`;
      timer = window.setInterval(() => {
        if (!fixationVisible()) {
          setPhase('ready', true);
          return;
        }
        const seconds = Math.ceil((deadline - performance.now()) / 1000);
        if (seconds <= 0) setPhase('observing');
        else countdown.textContent = `剩余 ${seconds} 秒`;
      }, 250);
    } else if (next === 'observing') {
      action.textContent = '再次适应';
      status.textContent = '灰场观察中，继续注视十字';
    } else {
      action.textContent = '开始适应';
      status.textContent = interrupted ? '注视已中断，可重新开始' : '准备就绪';
    }
    measure(
      ['适应刺激', adapter.name],
      ['观察灰码', String(fieldCode)],
      ['适应时长', duration + ' s'],
    );
    readout.replaceChildren(
      readoutTable(
        ['刺激', 'sRGB 8-bit'],
        [
          [adapter.name, adapter.rgb.join(' / ')],
          ['观察灰场', [fieldCode, fieldCode, fieldCode].join(' / ')],
        ],
      ),
    );
    plot.redraw();
  }
  const onVisibility = () => {
    // Time spent looking at another tab cannot count as exposure to the adapter.
    if (document.hidden && phase === 'adapting') setPhase('ready', true);
  };
  document.addEventListener('visibilitychange', onVisibility);
  controls.append(
    step(
      '适应色',
      segmented('适应色', adapters, adapter.id, (id) => {
        if (id === adapter.id) return;
        adapter = adapters.find((item) => item.id === id)!;
        setPhase('ready');
      }),
    ),
    step(
      '注视',
      action,
      el('div', { class: 'fixation-feedback' }, status, countdown),
    ),
  );
  setPhase('ready');
  return () => {
    window.clearInterval(timer);
    observer.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    plot.destroy();
  };
}

/** Same patch size and position on both sides; labels stay outside the surrounds. */
function drawPatchPair(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  patches: [number, number],
  surrounds: [number, number],
  names: [string, string],
) {
  const w = Math.min(width - 32, (height - 62) * 2.2, 800);
  const h = w / 2.2,
    side = h * 0.46;
  const left = (width - w) / 2,
    top = (height - h - 24) / 2;
  patches.forEach((code, i) => {
    const x = left + (i * w) / 2,
      cx = x + w / 4;
    ctx.fillStyle = gray(surrounds[i]);
    ctx.fillRect(x, top, w / 2, h);
    ctx.fillStyle = gray(code);
    ctx.fillRect(cx - side / 2, top + (h - side) / 2, side, side);
    label(ctx, names[i], cx, top + h + 18, INK.text, 'center', 12);
  });
}

function simultaneousContrast({
  host,
  controls,
  readout,
  measure,
}: FigureContext) {
  const reference = 128;
  let match = reference;
  let uniform = false;
  const plot = createCanvas(
    host,
    (ctx, w, h) => {
      drawPatchPair(
        ctx,
        w,
        h,
        [reference, match],
        uniform ? [96, 96] : [46, 206],
        ['左 · 参照', '右 · 匹配'],
      );
    },
    '深浅背景上的两块灰色方块',
  );
  const update = () => {
    measure(
      ['左块 · 灰码', String(reference)],
      ['右块 · 灰码', String(match)],
      ['左块 · Y', decodeTransfer(reference / 255, 'srgb').toFixed(4)],
      ['右块 · Y', decodeTransfer(match / 255, 'srgb').toFixed(4)],
    );
    readout.replaceChildren(
      readoutTable(
        ['中心灰块', '8-bit 灰码', '相对 Y'],
        [
          [
            '左 · 参照',
            String(reference),
            decodeTransfer(reference / 255, 'srgb').toFixed(4),
          ],
          [
            '右 · 匹配',
            String(match),
            decodeTransfer(match / 255, 'srgb').toFixed(4),
          ],
        ],
      ),
    );
    plot.redraw();
  };
  const control = slider(
    'match-gray',
    '右块灰码',
    match,
    0,
    255,
    1,
    (v) => {
      match = v;
      update();
    },
    String,
  );
  controls.append(
    step(
      '背景',
      segmented(
        '背景',
        [
          { id: 'split', name: '深浅背景' },
          { id: 'uniform', name: '统一背景' },
        ],
        'split',
        (v) => {
          uniform = v === 'uniform';
          update();
        },
      ),
    ),
    step('', control.element),
    step(
      '',
      button('恢复相同灰码', () => {
        match = reference;
        control.set(reference);
        update();
      }),
    ),
  );
  update();
  return () => plot.destroy();
}

function pqPatchPair(peak: number, gap: number) {
  const span = codeSpan(10, 'full');
  const highCode = codeValue(pqEncode(peak), 10, 'full');
  const highNits = pqDecode(highCode / span);
  // Step down from the quantized bright end so even a 10,000-nit trial has two distinct codes.
  // Both patches use one exposure. Only the ratio of their model luminances survives SDR preview.
  const patch = (code: number) => {
    const nits = pqDecode(code / span);
    const preview = Math.round(
      255 * encodeTransfer((0.8 * nits) / highNits, 'srgb'),
    );
    return { code, nits, preview };
  };
  return { low: patch(highCode - gap), high: patch(highCode) };
}

function luminanceDiscrimination({
  host,
  controls,
  readout,
  measure,
}: FigureContext) {
  const trials = 6;
  const formatNits = (nits: number) => nits.toFixed(nits < 1 ? 4 : 2);
  let peak = 10000,
    gap = 16;
  let pair = pqPatchPair(peak, gap);
  let round = 1,
    score = 0;
  type Side = '左' | '右';
  let brighter: Side;
  let choice: Side | null = null;
  const plot = createCanvas(
    host,
    (ctx, w, h) => {
      const { low, high } = pair;
      const patches: [number, number] =
        brighter === '左'
          ? [high.preview, low.preview]
          : [low.preview, high.preview];
      drawPatchPair(ctx, w, h, patches, [64, 64], ['左', '右']);
    },
    '同一灰背景上的左右两个 SDR 预览灰块',
  );
  const status = el('span', { class: 'figure-stage-label', role: 'status' });
  const left = button('左侧较亮', () => answer('左'));
  const right = button('右侧较亮', () => answer('右'));
  const next = button('下一轮', () => {
    if (choice === null) return;
    if (round === trials) startSet();
    else {
      round++;
      startTrial();
    }
    left.focus({ preventScroll: true });
  });
  function update() {
    const answered = choice !== null;
    const completed = answered ? round : round - 1;
    left.disabled = right.disabled = answered;
    next.disabled = !answered;
    next.textContent = answered && round === trials ? '再做一组' : '下一轮';
    const verdict = choice === brighter ? '答对了' : '答错了';
    status.textContent = answered
      ? `${verdict}，${brighter}侧较亮。${round === trials ? '本组完成。' : ''}`
      : `第 ${round} / ${trials} 轮，请选择较亮的一侧`;
    // Keep the left/right assignment blind until this trial has a recorded response.
    const darker = brighter === '左' ? '右' : '左';
    const rows = [
      { name: answered ? brighter + '侧' : '亮端', patch: pair.high },
      { name: answered ? darker + '侧' : '暗端', patch: pair.low },
    ];
    const difference = pair.high.nits - pair.low.nits;
    measure(
      ['亮端 · 模型 nit', formatNits(pair.high.nits)],
      ['暗端 · 模型 nit', formatNits(pair.low.nits)],
      ['PQ 码差', String(gap)],
      ['SDR 灰码 · 亮 / 暗', pair.high.preview + ' / ' + pair.low.preview],
    );
    readout.replaceChildren(
      el(
        'p',
        { class: 'figure-stage-label' },
        completed ? `本组答对 ${score} / ${completed} 轮` : '本组尚未作答',
      ),
      readoutTable(
        ['刺激', 'PQ 码', '模型 nit', 'SDR 灰码'],
        rows.map(({ name, patch }) => [
          name,
          String(patch.code),
          formatNits(patch.nits),
          String(patch.preview),
        ]),
      ),
      el(
        'div',
        { class: 'readout-list' },
        el('span', {}, `模型 ΔL = ${formatNits(difference)} nit`),
        el(
          'span',
          {},
          `相对暗端 ΔL/L = ${((100 * difference) / pair.low.nits).toFixed(2)}%`,
        ),
      ),
    );
  }
  function answer(side: Side) {
    if (choice !== null) return;
    choice = side;
    if (side === brighter) score++;
    update();
    next.focus({ preventScroll: true });
  }
  function startTrial() {
    choice = null;
    brighter = Math.random() < 0.5 ? '左' : '右';
    update();
    plot.redraw();
  }
  function startSet() {
    round = 1;
    score = 0;
    pair = pqPatchPair(peak, gap);
    startTrial();
  }
  controls.append(
    step(
      '',
      select(
        '目标亮端',
        [0.1, 10, 100, 1000, 4000, 10000].map((n) => ({
          id: String(n),
          name: `${n.toLocaleString('en-US')} nit`,
        })),
        String(peak),
        (v) => {
          peak = Number(v);
          startSet();
        },
      ),
    ),
    step(
      'PQ 码差',
      segmented(
        'PQ 码差',
        [1, 4, 16, 32].map((n) => ({ id: String(n), name: String(n) })),
        String(gap),
        (v) => {
          if (gap === Number(v)) return;
          gap = Number(v);
          startSet();
        },
      ),
    ),
    step('判断', left, right, next, status),
  );
  startTrial();
  return () => plot.destroy();
}

export const groups: FigureGroup[] = [
  {
    figures: [
      {
        id: 'chromatic-adaptation',
        conditions: 'sRGB · D65 中性灰场 · 定点注视 20 秒',
        reading:
          '开始后注视圆盘中央的十字。色盘消失时保持视线，观察灰场上原来圆盘的位置。',
        grade: 'illustrative',
        highlight:
          '长时间看暖色画面后，切到中性灰时原位置可能短暂偏冷。换用青蓝色盘再观察色偏方向，用中性灰做一次对照。',
        provenance: {
          method: '视觉示意',
          verification:
            '核对切换后的灰场码值，以及注视中断时的计时重置。中性灰盘可作个人对照，实验不测量后像强度。',
          data: '两种近似等相对亮度的 sRGB 色盘及同码值灰场对照。',
          domain: '观察阶段只绘制均匀中性灰和原位十字，后像由观察者产生。',
          approximation: '刺激的视角、屏幕光谱和环境照明随观看设备变化。',
          reference:
            'Alzeer 等，After-image formation by adaptation to dynamic color gradients，2023。',
        },
        mount: chromaticAdaptation,
      },
      {
        id: 'simultaneous-contrast',
        conditions: 'sRGB 中性灰 · 左块固定 · 相对亮度以显示白 Y = 1 计',
        reading:
          '调节右块，直到两块看起来一样亮。切到统一背景，比较刚才匹配出的灰块。',
        grade: 'illustrative',
        highlight:
          '放在深背景上的灰块通常显得更亮。调色时，同一码值的灰可能因相邻画面而显得不连贯。统一背景可以检验刚做的视觉匹配。',
        provenance: {
          method: '视觉示意',
          verification:
            '统一背景时保留两块中心灰码。比较切换前后的读数，可分清背景造成的外观差异和实际调节的码值差。',
          data: '两个独立背景上的中性灰方块。初始中心灰码相同。',
          domain: '相对 Y 由中心灰块的 8-bit sRGB 码值解码得到。',
          approximation: '读数描述送显信号，外观还受环境光和显示设备影响。',
          reference:
            'Sinha 等，Mechanisms underlying simultaneous brightness contrast，Vision Research，2020。',
        },
        mount: simultaneousContrast,
      },
      {
        id: 'luminance-discrimination',
        conditions:
          'ST 2084 PQ · 10-bit Full · 模型上限 10,000 nit · SDR 相对预览',
        reading:
          '两块灰的亮暗位置逐轮随机。选出较亮的一侧，再查看两侧的模型亮度和预览灰码。每组六轮，更改亮端或码差会重新计分。',
        grade: 'illustrative',
        highlight:
          '缩小 PQ 码差，观察 SDR 预览中还能辨别的高光层次。10,000 nit 是 PQ 模型亮端。两块灰按相同比例缩放，成绩只描述本次屏幕和观看条件下的表现。',
        provenance: {
          method: '视觉示意',
          verification:
            '用画布中的两块灰码核对亮暗次序和六轮计分。模型亮度按 ST 2084 计算，实验无法测得个人的绝对亮度辨别阈值。',
          data: '杜比研究中，约 2,500 nit 的高光峰值满足半数受试者的观看偏好。本页用双选练习观察两个亮度级之间的差别。',
          domain:
            '目标亮端取最近的 10-bit Full 码，暗端向下取指定码差。两者经 PQ EOTF 解码为 cd/m²（nit）。',
          approximation:
            '每组将亮端映射到 SDR 相对 Y = 0.8，再按同一比例映射暗端并量化为 8-bit 灰码。实际屏幕亮度未经测量。',
          reference:
            'ITU-R BT.2100 表 4。Daly 等，Viewer Preferences for Shadow, Diffuse, Specular, and Emissive Luminance Limits of High Dynamic Range Displays，2013。',
        },
        mount: luminanceDiscrimination,
      },
    ],
  },
];
