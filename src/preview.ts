import { renderMonitorFromAP0 } from './science/monitor';
import { acescctEncode, davinciEncode } from './science/transfer';
import { el } from './dom';
import { defaultState } from './model';
import {
  createSourceSamples,
  convertColor,
  getTarget,
  sourcePosition,
  targetPosition,
  plotGuides,
} from './targets';
import { VolumeView, type VolumeData } from './volume';

// The card owns a small presentation surface, sharing the website's actual color math and renderer.
export function mountPreviewPage(root: HTMLElement) {
  document.title = '色体积自动预览 · Chromatic Volume';
  const state = defaultState();
  // Leave room for the cube's corners throughout a full turn, including shallow card viewports.
  state.zoom = 0.82;
  state.source = 'acescg';
  state.target = 'rec1886';
  const target = getTarget(state.target)!;
  const exchange = getTarget('aces2065-1')!;
  const samples = createSourceSamples(state.density, state.source);
  // The two positions describe the same sample before and after rendering.
  // Track it with the same ACES display preview on both sides.
  const rendered = samples.map((point) =>
    renderMonitorFromAP0(convertColor(point, exchange, state.source), 'rec709'),
  );
  const colors = rendered.map((sample) => sample.preview);
  const source: VolumeData = {
    guides: plotGuides(getTarget(state.source)!, state.equalAxes),
    positions: samples.map(sourcePosition),
    colors,
    axes: ['R', 'G', 'B'],
    cube: true,
  };
  const destination: VolumeData = {
    guides: plotGuides(target, state.equalAxes),
    positions: rendered.map((sample) =>
      targetPosition(sample.signal, target, state.equalAxes),
    ),
    colors,
    axes: target.axes,
    cube: true,
  };
  const canvases = [
    el('canvas', { role: 'img', 'aria-label': 'ACEScg 场景线性色体积' }),
    el('canvas', {
      role: 'img',
      'aria-label': 'ACES 2.0 输出的 Rec.709 BT.1886 色体积',
    }),
  ];
  const stage = el(
    'div',
    {
      class: 'preview-volumes',
      'aria-label': 'ACEScg 通过 ACES 2.0 输出到 Rec.709 自动演示',
    },
    ...canvases.map((canvas, index) =>
      el(
        'section',
        { class: 'preview-volume' },
        el(
          'h2',
          {},
          index === 0 ? 'ACEScg' : 'Rec.709',
          el('span', {}, index === 0 ? 'AP1 · 线性' : 'BT.1886 · 100 nit'),
        ),
        canvas,
        el('p', {}, index === 0 ? 'R / G / B · ACES 白' : 'R′ / G′ / B′ · D65'),
      ),
    ),
  );
  // A reference grey independent of the grid and its density.
  const reference = renderMonitorFromAP0([0.18, 0.18, 0.18], 'rec709');
  const lightness = el(
    'div',
    { class: 'preview-lightness' },
    el('span', {}, '18% 灰'),
    ...[
      ['DaVinci Intermediate', davinciEncode(0.18).toFixed(4)],
      ['ACEScct', acescctEncode(0.18).toFixed(4)],
      ['BT.1886', reference.signal[1].toFixed(4)],
      ['Y', reference.nits.toFixed(2) + ' cd/m²'],
    ].map(([name, value]) => el('span', {}, name, el('code', {}, value))),
  );
  const cover = el('img', {
    class: 'preview-cover',
    src: '/cover.png',
    width: 1600,
    height: 1000,
    alt: 'ACEScg 场景光与 ACES 2.0 Rec.709 监看信号对比',
  });
  const status = el('p', { class: 'preview-status', role: 'status' });
  const page = el(
    'main',
    { class: 'preview-page', 'data-ready': 'false' },
    cover,
    el(
      'div',
      { class: 'preview-presentation' },
      el(
        'div',
        { class: 'preview-title' },
        el(
          'h1',
          {},
          el('img', {
            src: '/volume-mark.svg',
            width: 32,
            height: 32,
            alt: '',
          }),
          'Chromatic Volume',
        ),
        el('p', {}, `ACES 2.0 · ${samples.length} 点 · 两侧同色跟踪`),
      ),
      stage,
      el('div', { class: 'preview-meta' }, lightness),
    ),
    status,
  );
  root.replaceChildren(page);

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const motionOff =
    new URLSearchParams(location.search).get('motion') === 'off';
  let views: VolumeView[] = [];
  let frame = 0;
  let lastPaint = 0;
  let inView = true;
  let running = false;

  function draw(time: number) {
    frame = 0;
    if (document.hidden || reducedMotion.matches || !inView) return;
    // Limit raster work to 24 fps; use elapsed time so rotation is independent of display refresh rate.
    if (!lastPaint || time - lastPaint >= 1000 / 24) {
      if (running && lastPaint)
        state.yaw =
          (state.yaw + Math.min(time - lastPaint, 100) * 0.00016) %
          (2 * Math.PI);
      lastPaint = time;
      views[0].draw(source, null);
      views[1].draw(destination, null);
      if (canvases.every((canvas) => canvas.dataset.points))
        page.dataset.ready = 'true';
    }
    if (running) frame = requestAnimationFrame(draw);
  }
  function requestDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function updatePlayback() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastPaint = 0;
    page.dataset.static = String(reducedMotion.matches);
    running =
      !motionOff && !reducedMotion.matches && !document.hidden && inView;
    page.dataset.motion = running ? 'running' : 'paused';
    status.textContent = reducedMotion.matches
      ? '已按减少动态效果设置显示静态封面'
      : '';
    if (reducedMotion.matches) return;
    if (!views.length) {
      views = canvases.map(
        (canvas) => new VolumeView(canvas, state, requestDraw, () => {}),
      );
    }
    requestDraw();
  }
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  });
  observer.observe(page);
  updatePlayback();
  reducedMotion.addEventListener('change', updatePlayback);
  document.addEventListener('visibilitychange', updatePlayback);
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) return;
    cancelAnimationFrame(frame);
    observer.disconnect();
    views.forEach((view) => view.destroy());
    reducedMotion.removeEventListener('change', updatePlayback);
    document.removeEventListener('visibilitychange', updatePlayback);
  });
}
