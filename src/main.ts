import {
  canvasSettings,
  cssColor,
  displayChannels,
  displayGamut,
  displayName,
  displayOverride,
  inDisplay,
  toDisplay,
} from './display';
import { cameraPresets } from './camera-transfers';
import {
  encodingReady,
  gamuts,
  transfers,
  managedLut,
  type LutEncoding,
} from './color-management';
import { button, el, icon, slider, stepNote, toggle } from './dom';
import {
  applyStage,
  clamp,
  createStages,
  defaultState,
  MAX_ZOOM,
  MIN_ZOOM,
  moveStage,
  stageDefinition,
  transform,
  type Vec3,
} from './model';
import { decodeState, stateUrl } from './state';
import {
  colorTargets,
  colorSources,
  createSourceSamples,
  convertColor,
  getTarget,
  targetPosition,
  plotGuides,
  type ColorTarget,
} from './targets';
import { parseCube, type CubeLut } from './lut';
import { VolumeView, type VolumeData, type VolumeViewChange } from './volume';
import { optimalOverlay, pointerOverlay, type Overlay } from './overlays';
import {
  VECTORSCOPE,
  volumeFigures,
  type VolumeFigure,
} from './volume-figures';
import { outsideVisibleStimulus } from './science/chromaticity';
import { hasNegativeHdrCone } from './science/zcam';
import {
  figureNav,
  figureTitle,
  findFigure,
  linkReferences,
  stageNav,
  stageOf,
  type StageId as PipelineStage,
} from './shell';

const root = document.querySelector<HTMLDivElement>('#app')!;
const search = new URLSearchParams(location.search);
const shared = search.get('state');
const restored = shared ? decodeState(shared) : null;
const state = restored ?? defaultState();
function plotPosition(coords: Vec3, target: ColorTarget) {
  return targetPosition(coords, target, state.equalAxes);
}
let samples = createSourceSamples(state.density, state.source);
let sourcePositions = samples.map((point) =>
  plotPosition(point, getTarget(state.source)!),
);
let sourceColors = samples.map((point) =>
  convertColor(point, getTarget('srgb')!, state.source),
);
// Source samples in the source (or common plot) model: the start of the
// source → target morph, independent of any comparison model on the left.
let originPositions = sourcePositions;
let targetCoordinates: Vec3[] = [];
let targetPositions: Vec3[] = [];
let outputColors: Vec3[] = [];
let conversionLoss: boolean[] = [];
let outsideAppearanceDomain: boolean[] = [];
let appearanceModels = '';
let outsideDisplay = 0;
const sharedSample = Number(search.get('sample'));
let selectedPoint =
  restored &&
  Number.isInteger(sharedSample) &&
  sharedSample >= 1 &&
  sharedSample <= samples.length
    ? sharedSample - 1
    : (state.density - 1) * state.density ** 2;
let activeFigure: VolumeFigure | null = null;
/** The curated figure 恢复默认 returns to. */
let lastFigure: VolumeFigure = volumeFigures[0];
const overlayCache = new Map<string, NonNullable<VolumeData['lines']>>();
let lut: CubeLut | null = null;
let lutInputs: Vec3[] = [];
let clippedInputs = 0;
let lutError = '';
let views: VolumeView[] = [];
let zoomMode: 'fixed' | 'fitted' | 'fit-pending' = 'fixed';
let animationFrame = 0;
let autoRotate = false;
let lastTime = 0;
let toastTimer = 0;
let exportUrl = '';
const exportFeedback = el('div', {
  class: 'export-feedback',
  role: 'status',
  hidden: true,
});
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const toast = el('div', {
  class: 'toast',
  role: 'status',
  'aria-live': 'polite',
});
const inspector = el('aside', {
  class: 'inspector figure-inspector',
  'aria-label': '看点',
});
const modelStatus = el('p', { class: 'inspector-hint model-status' });
const modelHighlight = el('p', { class: 'figure-highlight' });
const leftCaption = el('span');
const rightTitle = el('strong');
const rightCaption = el('span');
const rightMode = el('span', { class: 'volume-caption' });
const sourceTitle = el('strong', {}, '源：sRGB');
const viewStatus = el('span', { class: 'volume-caption' }, 'D65 · 编码 RGB');
const heading = el('h1', {});
const conditions = el('p', { class: 'figure-conditions' });
const reading = el('p', { class: 'figure-reading' });
const displayControls = el('div', { class: 'display-controls' });
const overlayControls = el('div', { class: 'overlay-controls' });
const legend = el('div', { class: 'overlay-legend', hidden: true });
const endpointLegendNote = el('span', { hidden: true }, '映射至 100% 时显示');
let legendOverlays: Overlay[] = [];
/** Every setting beyond the curated figure: models, sampling, LUTs, display, export. */
const advanced = el('details', { class: 'advanced' });
/** The pipeline stage shown in the navigation; kept when settings diverge from a figure. */
let stage: PipelineStage = 'grade';
let nav: ReturnType<typeof figureNav> | null = null;
const leftCanvas = el(
  'canvas',
  {
    tabindex: 0,
    role: 'img',
    'aria-label': '源 sRGB 三维色体积；方向键旋转，加减号缩放，Home 重置',
  },
  'sRGB 颜色采样的三维点阵。',
);
const rightCanvas = el(
  'canvas',
  {
    tabindex: 0,
    role: 'img',
    'aria-label': '目标模型三维色体积；方向键旋转，加减号缩放，Home 重置',
  },
  '所选目标模型中的三维点阵。',
);
const emptyTarget = el(
  'div',
  { class: 'empty-target' },
  icon('code'),
  el('strong', {}, '导入一个明确的 Look'),
  el('p', {}, '选择三维 .cube LUT，查看每个 RGB 采样的目标颜色。'),
);
const strength = slider(
  'strength',
  '映射进度',
  state.strength,
  0,
  1,
  0.01,
  (value) => {
    state.strength = value;
    if (isLook()) updateModel();
    else {
      // A coordinate morph moves the target points. Sample values and colours
      // already describe the endpoint, so keep the inspector in place.
      updateMappingFrame();
      draw();
    }
  },
  (n) => `${Math.round(n * 100)}%`,
);
const zoom = slider(
  'zoom',
  '缩放',
  state.zoom,
  Math.min(MIN_ZOOM, state.zoom),
  MAX_ZOOM,
  'any',
  (value) => {
    state.zoom = value;
    draw('zoom');
  },
  (n) =>
    n < MIN_ZOOM ? `${(n * 100).toPrecision(2)}%` : `${Math.round(n * 100)}%`,
);
const rotationButton = button(
  '自动旋转',
  () => {
    autoRotate = !autoRotate;
    rotationButton.setAttribute('aria-pressed', String(autoRotate));
    rotationButton.replaceChildren(
      icon(autoRotate ? 'pause' : 'play'),
      autoRotate ? '暂停旋转' : '自动旋转',
    );
    lastTime = 0;
    draw();
  },
  { icon: 'play', class: 'button subtle' },
);
rotationButton.setAttribute('aria-pressed', 'false');
function notify(message: string) {
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 3500);
}
function lutReady() {
  return (
    lut !== null &&
    encodingReady(state.lutInput) &&
    encodingReady(state.lutOutput)
  );
}
function isLook() {
  return state.target === 'stages' || state.target === 'lut';
}
/** A comparison model applies only to native plots of standard conversions. */
function compareModel() {
  return state.compare && !isLook() && state.plot === 'native'
    ? getTarget(state.compare)
    : undefined;
}
/** Shared by drawing and export so the left plot's label matches its coordinates. */
function sourcePlotModel() {
  return state.plot === 'native'
    ? (compareModel() ?? getTarget(state.source)!)
    : getTarget(state.plot)!;
}
function endpointPlotModel() {
  // Looks always use a common plot space, so the endpoint has a named model.
  return getTarget(state.plot === 'native' ? state.target : state.plot)!;
}
/** A morph always starts at the source, even when the left panel shows a comparison. */
function destinationPlotModel(): ColorTarget | undefined {
  if (
    state.plot !== 'native' ||
    state.strength === 1 ||
    state.target === state.source
  )
    return endpointPlotModel();
  if (state.strength === 0) return getTarget(state.source);
  return undefined;
}
/** Both panels can use different axis conventions in a native comparison. */
function axisScale(model: ColorTarget) {
  if (model.kind === 'hsl' || model.kind === 'hsv')
    return {
      label: '圆柱参数比例',
      english: `Cylindrical (radius S%/200, height ${model.channels[2]}/100)`,
    };
  if (model.kind === 'hexcone')
    return {
      label: '六棱锥参数比例',
      english: `Hexagonal (vertex radius C/2, height ${model.channels[2]})`,
    };
  return state.equalAxes
    ? { label: '等单位轴', english: 'Equal-unit axes' }
    : { label: '示意轴比例', english: 'Illustrative axes' };
}
function visibleOverlays(model?: ColorTarget): Overlay[] {
  // Surface-colour rings belong to a named non-RGB plot, including in the PNG legend.
  if (!model || model.kind === 'rgb' || model.kind === 'log') return [];
  return [
    ...(state.overlayOptimal ? [optimalOverlay()] : []),
    ...(state.overlayPointer ? [pointerOverlay()] : []),
  ];
}
function overlayLines(model: ColorTarget): NonNullable<VolumeData['lines']> {
  if (!state.overlayOptimal && !state.overlayPointer) return [];
  // Draw runs every animation frame: look up the cache before building anything.
  const key = `${model.id}|${state.equalAxes}|${state.overlayOptimal}|${state.overlayPointer}`;
  let lines = overlayCache.get(key);
  if (!lines) {
    lines = visibleOverlays(model).flatMap((overlay) =>
      overlay.lines.map((points, i) => ({
        points: points.map((xyz) =>
          plotPosition(convertColor(xyz, model, 'xyz-d65'), model),
        ),
        color: overlay.color + (overlay.dots ? '' : 'a6'),
        width: overlay.width,
        closed: overlay.closed,
        dots: overlay.dots?.[i],
      })),
    );
    if (overlayCache.size > 40) overlayCache.clear();
    overlayCache.set(key, lines);
  }
  return lines;
}
function stopRotation() {
  autoRotate = false;
  rotationButton.setAttribute('aria-pressed', 'false');
  rotationButton.replaceChildren(icon('play'), '自动旋转');
}
function volumeData(): [VolumeData, VolumeData] {
  const sourceModel = sourcePlotModel();
  const source: VolumeData = {
    guides: plotGuides(sourceModel, state.equalAxes),
    positions: sourcePositions,
    colors: sourceColors,
    axes: sourceModel.axes,
    cube: ['rgb', 'log', 'xyz', 'lms'].includes(sourceModel.kind),
    lines: overlayLines(sourceModel),
  };
  const destinationModel = destinationPlotModel();
  const positions = isLook()
    ? targetPositions
    : targetPositions.map(
        (point, index) =>
          point.map(
            (channel, axis) =>
              originPositions[index][axis] +
              (channel - originPositions[index][axis]) * state.strength,
          ) as Vec3,
      );
  // Morphing interpolates plotting positions only. Numeric readouts always show the actual target coordinates.
  const destination: VolumeData = {
    guides: destinationModel && plotGuides(destinationModel, state.equalAxes),
    positions,
    colors: isLook() && state.preserve ? sourceColors : outputColors,
    axes: destinationModel?.axes,
    cube:
      !!destinationModel &&
      ['rgb', 'log', 'xyz', 'lms'].includes(destinationModel.kind),
    origins: originPositions,
    lines: destinationModel && overlayLines(destinationModel),
  };
  return [source, destination];
}
function sharedFitZoom(
  panels: VolumeView[],
  data: VolumeData[],
  limit = MAX_ZOOM,
) {
  return Math.min(limit, ...panels.map((panel, i) => panel.fitZoom(data[i])));
}
function draw(change?: VolumeViewChange) {
  if (change === 'zoom') zoomMode = 'fixed';
  if (change === 'resize' && zoomMode === 'fitted') zoomMode = 'fit-pending';
  if (animationFrame) return;
  animationFrame = requestAnimationFrame((time) => {
    animationFrame = 0;
    if (document.hidden) return;
    if (autoRotate) {
      if (lastTime)
        state.yaw =
          (state.yaw + Math.min(time - lastTime, 50) * 0.0002) % (Math.PI * 2);
      lastTime = time;
    }
    const data = volumeData();
    // Coalesce panel resize notifications into one shared fit before drawing either canvas.
    if (zoomMode === 'fit-pending') {
      state.zoom = sharedFitZoom(views, data);
      zoomMode = 'fitted';
    }
    views[0]?.draw(data[0], selectedPoint);
    if (state.target !== 'lut' || lutReady()) {
      views[1]?.draw(data[1], selectedPoint);
      rightCanvas.dataset.model = state.target;
      rightCanvas.setAttribute(
        'aria-label',
        `目标 ${getTarget(state.target)?.name ?? (state.target === 'lut' ? '3D LUT' : '自定义 Look')} 三维色体积；方向键旋转，加减号缩放，Home 重置`,
      );
    }
    leftCanvas.dataset.plot = state.plot;
    rightCanvas.dataset.plot = state.plot;
    zoom.input.min = String(Math.min(MIN_ZOOM, state.zoom));
    zoom.set(state.zoom);
    if (autoRotate) draw();
  });
}
function updateModel() {
  const target = getTarget(state.target);
  conversionLoss = [];
  outsideAppearanceDomain = [];
  appearanceModels = '';
  if (target) {
    targetCoordinates = samples.map((point) =>
      convertColor(point, target, state.source),
    );
    targetPositions = targetCoordinates.map((point) =>
      plotPosition(point, target),
    );
    // A valid target encoding need not preserve the input color (e.g. negative
    // channels in BT.1886 or ACEScc). Decode the result rather than assuming identity.
    outputColors = targetCoordinates.map((point) =>
      convertColor(point, getTarget('srgb')!, target.id),
    );
    const hdrPlots = [target, compareModel()].flatMap((model) =>
      model && (model.kind === 'zcam' || model.kind === 'jzazbz')
        ? [model.name]
        : [],
    );
    appearanceModels = [...new Set(hdrPlots)].join(' / ');
    conversionLoss = targetCoordinates.map((point, index) => {
      const before = convertColor(
        samples[index],
        getTarget('xyz-d65')!,
        state.source,
      );
      const after = convertColor(point, getTarget('xyz-d65')!, target.id);
      if (appearanceModels)
        outsideAppearanceDomain.push(
          outsideVisibleStimulus(before) || hasNegativeHdrCone(before),
        );
      // Require every XYZ difference to be within tolerance. A non-finite
      // result on either side also fails this comparison.
      return !before.every(
        (value, axis) => Math.abs(value - after[axis]) <= 1e-7,
      );
    });
  } else if (state.target === 'stages') {
    targetCoordinates = sourceColors.map((point) =>
      transform(point, state.stages, state.strength),
    );
    outputColors = targetCoordinates;
    // Like LUTs, teaching stages always use a common plot space on both sides.
    targetPositions = [];
  } else if (lutReady()) {
    clippedInputs = 0;
    const results = samples.map((point) =>
      managedLut(
        convertColor(point, getTarget('xyz-d65')!, state.source),
        lut!,
        state.lutInput,
        state.lutOutput,
        state.strength,
        state.interpolation,
      ),
    );
    lutInputs = results.map((result) => result.input);
    targetCoordinates = results.map((result) => result.output);
    outputColors = results.map((result) =>
      convertColor(result.xyz, getTarget('srgb')!, 'xyz-d65'),
    );
    targetPositions = results.map((result) =>
      plotPosition(
        convertColor(result.xyz, getTarget(state.plot)!, 'xyz-d65'),
        getTarget(state.plot)!,
      ),
    );
    clippedInputs = results.filter((result) => result.clipped).length;
  } else {
    targetCoordinates = [];
    targetPositions = [];
    outputColors = [];
  }
  outsideDisplay = outputColors.filter(
    (point) => !inDisplay(point, displayGamut, 1e-7),
  ).length;
  const plotTarget =
    state.plot === 'native' ? undefined : getTarget(state.plot);
  const position = (model: ColorTarget | undefined) =>
    samples.map((point) =>
      model
        ? plotPosition(convertColor(point, model, state.source), model)
        : plotPosition(point, getTarget(state.source)!),
    );
  originPositions = position(plotTarget);
  const compared = compareModel();
  sourcePositions = compared ? position(compared) : originPositions;
  if (plotTarget && state.target !== 'lut') {
    targetPositions = targetCoordinates.map((point) =>
      plotPosition(
        convertColor(point, plotTarget, target?.id ?? 'srgb'),
        plotTarget,
      ),
    );
  }
  emptyTarget.hidden = state.target !== 'lut' || lutReady();
  emptyTarget.querySelector('strong')!.textContent = lut
    ? '指定 LUT 的输入与输出解释'
    : '导入一个明确的 Look';
  emptyTarget.querySelector('p')!.textContent = lut
    ? '请选择两端的色域和 Gamma；不会根据文件名猜测。'
    : '选择三维 .cube LUT，并指定输入输出编码。';
  rightCanvas.style.visibility = emptyTarget.hidden ? 'visible' : 'hidden';
  updateLabels();
  updateSample();
  draw();
}
function appearanceDomainNote() {
  const count = outsideAppearanceDomain.filter(Boolean).length;
  return count ? ` · ${count} 点超出 ${appearanceModels} 输入域` : '';
}
/** Update the current target caption and applicable view preset while scrubbing. */
function updateMappingFrame() {
  const current = destinationPlotModel();
  if (state.plot === 'native') {
    const atSource = state.strength === 0 && state.source !== state.target;
    if (!current || atSource) {
      rightMode.textContent = atSource ? '源坐标起点' : '坐标过渡示意';
      rightCaption.textContent = `${current?.name ?? '坐标过渡示意'} · 图形插值 ${Math.round(state.strength * 100)}%`;
    } else {
      rightMode.textContent = '标准坐标转换';
      rightCaption.textContent = current.channels.join(' / ');
    }
  }
  const left = sourcePlotModel();
  chromaView.disabled = current?.kind !== 'ycbcr' && left.kind !== 'ycbcr';
}
function updateLabels() {
  const source = getTarget(state.source)!;
  const compared = compareModel();
  sourceTitle.textContent = compared
    ? `对照：${compared.name}`
    : `源：${source.name}`;
  viewStatus.textContent = compared
    ? `同一组 ${source.name} 采样`
    : source.white;
  leftCanvas.setAttribute(
    'aria-label',
    `${compared ? `对照 ${compared.name}` : `源 ${source.name}`} 三维色体积；方向键旋转，加减号缩放，Home 重置`,
  );
  leftCanvas.dataset.source = state.source;
  const target = getTarget(state.target);
  const endpoint = endpointPlotModel();
  const targetName =
    target?.name ?? (state.target === 'lut' ? '3D LUT' : '自定义 Look');
  rightTitle.textContent = `目标：${targetName}`;
  leftCaption.textContent =
    compared?.channels.join(' / ') ??
    `R / G / B · ${state.density} × ${state.density} × ${state.density}`;
  const marked = '点选任一样本，可在两图中同步查看。';
  let explanation: string;
  if (state.plot !== 'native') {
    rightMode.textContent = `统一 ${endpoint.name}`;
    viewStatus.textContent = rightMode.textContent;
    leftCaption.textContent = `绘图：${endpoint.name} · ${axisScale(endpoint).label}`;
    rightCaption.textContent = leftCaption.textContent;
    if (!target) {
      explanation = `两图在同一空间中显示这批 ${source.name} 采样点。目标图显示当前强度下的处理结果，${state.preserve ? '点色保留输入色，便于跟踪同一个样本' : '点色显示当前强度下的输出色'}。`;
    } else {
      explanation = `两图共用 ${endpoint.name} 坐标轴。目标图从输入位置移向 ${targetName} 解码后的终点，点色和读数对应终点。无损转换时，两图点位重合。`;
    }
  } else {
    explanation = compared
      ? `两图显示同一批 ${source.name} 样本，对照图使用 ${compared.name} 坐标。`
      : `源画布是 ${source.name} 的 ${state.density}×${state.density}×${state.density} 均匀采样点阵。`;
    if (source.id === endpoint.id) {
      explanation += `目标图也使用 ${endpoint.name} 坐标。`;
    } else {
      explanation += `目标图从源坐标移向 ${endpoint.name}，过渡帧隐藏数值轴与叠加边界。点色、目标读数和看点对应终点。`;
    }
  }
  reading.textContent = explanation + marked;
  renderLegend();
  updateMappingFrame();
  exportSampleControl.hidden = !outsideAppearanceDomain.some(Boolean);
  exportSampleSelect.value = state.exportSamples;
  chromaView.hidden = endpoint.kind !== 'ycbcr' && compared?.kind !== 'ycbcr';
  strength.input.setAttribute('aria-label', isLook() ? '处理强度' : '映射进度');
  strength.element.querySelector('label')!.textContent = isLook()
    ? '处理强度'
    : '映射进度';
  heading.textContent = activeFigure
    ? figureTitle(activeFigure.id)
    : `${source.name} → ${targetName}`;
  const leftScale = axisScale(sourcePlotModel()).label;
  const rightScale = axisScale(endpoint).label;
  conditions.textContent = [
    `${source.name} ${state.density}³ 均匀采样`,
    target
      ? `${target.name} · 参考白 ${target.white}`
      : state.target === 'lut'
        ? `3D LUT · ${state.interpolation === 'tetrahedral' ? '四面体' : '三线性'}插值`
        : '教学近似处理阶段',
    state.plot === 'native' ? '端点原生坐标' : `统一 ${endpoint.name}`,
    leftScale === rightScale
      ? rightScale
      : `${compared ? '对照图' : '源图'}${leftScale} · 目标图${rightScale}`,
  ].join(' · ');
  document.title = `${heading.textContent} · ${stageOf(stage).name} · Chromatic Volume`;
  const displayCount = `${outsideDisplay} 个目标点超出 ${displayName} 显示范围`;
  if (target) {
    let highlight = activeFigure?.highlight;
    if (state.plot !== 'native')
      highlight = `两侧使用同一组 ${endpoint.name} 坐标轴。映射进度到 100% 时，可通过点位和 XYZ 往返读数检查目标转换。`;
    else if (!highlight) {
      if (source.id === target.id)
        highlight = `${source.name} → ${target.name} 为恒等映射，输入与目标的通道值相同。`;
      else if (state.source === 'srgb' && !compared)
        highlight = target.highlight;
      else
        highlight = `同一批 ${source.name} 采样转换为 ${target.name} 坐标。显示域外的样本保留其计算坐标。`;
    }
    if (modelHighlight.textContent !== highlight) {
      modelHighlight.textContent = highlight ?? target.description;
      linkReferences(modelHighlight);
    }
  }
  modelStatus.textContent = target
    ? `${samples.length.toLocaleString('zh-CN')} 个采样点 · ${displayCount} · ${conversionLoss.filter(Boolean).length} 点在目标转换中损失颜色（相对 XYZ 往返容差 10⁻⁷）${appearanceDomainNote()}`
    : state.target === 'lut'
      ? lut
        ? lutReady()
          ? `${clippedInputs} 点进入 LUT 前被 DOMAIN 钳制 · ${displayCount}（当前强度） · 统一 ${getTarget(state.plot)!.name}`
          : '等待指定 LUT 输入 / 输出色域与 Gamma'
        : '尚未加载 LUT'
      : `教学近似 · 非 Chromogen 原生算法 · ${displayCount}（当前强度）`;
}
function format(value: number) {
  return Number.isFinite(value)
    ? (Math.abs(value) < 0.00005 ? 0 : value).toFixed(4)
    : '未定义';
}
function updateSample() {
  const note = document.querySelector('#plot-scale-note');
  if (note) {
    const plotModel = endpointPlotModel();
    const scale = ['hsl', 'hsv', 'hexcone'].includes(plotModel.kind)
      ? `${plotModel.layout} 图中距离不表示感知色差。`
      : state.equalAxes
        ? `等单位轴比例 · ${['lab', 'lch', 'luv', 'lchuv'].includes(plotModel.kind) ? '明度与两个笛卡尔色度分量均除以 200' : plotModel.kind === 'oklab' || plotModel.kind === 'oklch' ? 'L、a、b 均使用原始单位' : '笛卡尔坐标统一缩放'}。屏幕投影距离随视角改变。`
        : plotModel.layout;
    note.textContent = `终点标尺：${scale}`;
  }

  const input = samples[selectedPoint];
  const output = targetCoordinates[selectedPoint];
  const target = getTarget(state.target);
  const warning = document.querySelector<HTMLElement>('#conversion-warning');
  if (warning) {
    const messages = [];
    if (outsideAppearanceDomain[selectedPoint])
      messages.push(
        `${appearanceModels} 输入域外。此刺激超出 CIE 1931 2° 物理可实现范围，或产生负锥体响应。所列模型坐标仅供追踪数值外推。`,
      );
    if (conversionLoss[selectedPoint])
      messages.push(
        '目标转换存在颜色损失，输入与终点解码的相对 XYZ 超出往返容差。',
      );
    warning.hidden = messages.length === 0;
    warning.textContent = messages.join(' ');
  }
  const labels = target?.channels ?? ['R', 'G', 'B'];
  document
    .querySelector<HTMLOutputElement>('#sample-number')
    ?.replaceChildren(`#${selectedPoint + 1}`);
  const index = document.querySelector<HTMLInputElement>('#sample-index');
  if (index) index.value = String(selectedPoint + 1);
  const inputValues = document.querySelector('#input-values');
  if (inputValues) inputValues.textContent = input.map(format).join(' / ');
  const stageValues = document.querySelector('#stage-values');
  if (stageValues) {
    let rgb = sourceColors[selectedPoint];
    for (const stage of state.stages) {
      const next = applyStage(rgb, stage);
      if (stage.id === state.selectedStage) {
        stageValues.textContent = `${rgb.map(format).join(' / ')} → ${next.map(format).join(' / ')}`;
        break;
      }
      rgb = next;
    }
  }
  const lutReadout = document.querySelector('#lut-input-values');
  if (lutReadout)
    lutReadout.textContent = lutReady()
      ? (lutInputs[selectedPoint]?.map(format).join(' / ') ?? '—')
      : '待配置';
  const swatches = document.querySelector('#sample-swatches');
  if (swatches)
    swatches.replaceChildren(
      ...[
        { label: '输入色样', rgb: sourceColors[selectedPoint] },
        {
          label: target ? '目标解码色样' : '输出色样（当前强度）',
          rgb: outputColors[selectedPoint],
        },
      ].map(({ label, rgb }) =>
        el(
          'div',
          {},
          el('span', {}, label),
          el('div', {
            class: 'flat-swatch',
            style: rgb ? `background:${cssColor(rgb)}` : '',
          }),
          el(
            'small',
            {},
            !rgb
              ? '待配置'
              : inDisplay(rgb, displayGamut, 1e-7)
                ? `${displayName} 显示范围内`
                : `超出 ${displayName} 显示范围 · 已裁剪`,
          ),
        ),
      ),
    );
  const displayReadout =
    document.querySelector<HTMLElement>('#display-encoding');
  if (displayReadout) {
    const rgb = outputColors[selectedPoint];
    displayReadout.hidden =
      !rgb || !rgb.every(Number.isFinite) || inDisplay(rgb, displayGamut, 1e-7);
    displayReadout.textContent = displayReadout.hidden
      ? ''
      : `输出色样 · ${displayName} 裁剪前 ${toDisplay(rgb).map(format).join(' / ')} → 8-bit ${displayChannels(rgb).join(' / ')}`;
  }
  const coordinateGrid = document.querySelector('#coordinate-values');
  if (coordinateGrid)
    coordinateGrid.replaceChildren(
      ...labels.map((label, index) =>
        el(
          'div',
          {},
          el('dt', {}, label),
          el('dd', {}, output ? format(output[index]) : '—'),
        ),
      ),
    );
}
function pick(index: number) {
  selectedPoint = index;
  updateSample();
  draw();
}
function chooseTarget(id: string, figure: VolumeFigure | null = null) {
  activeFigure = figure;
  state.target = id;
  if (isLook() && state.plot === 'native') state.plot = 'oklab';
  plotSelect.value = state.plot;
  plotSelect.options[0].disabled = isLook();
  targetSelect.value = id;
  state.strength = 1;
  strength.set(1);
  syncCompareSelect();
  renderFigures();
  renderInspector();
  renderDisplayControls();
  renderOverlayControls();
  updateModel();
}
/** The comparison model only applies to native plots of standard targets. */
function syncCompareSelect() {
  compareSelect.value = state.compare;
  compareSelect.disabled = isLook() || state.plot !== 'native';
}
/** Resample the source gamut; positions are recomputed by updateModel(). */
function resample() {
  samples = createSourceSamples(state.density, state.source);
  sourceColors = samples.map((point) =>
    convertColor(point, getTarget('srgb')!, state.source),
  );
  selectedPoint = clamp(selectedPoint, 0, samples.length - 1);
}
function applyFigure(figure: VolumeFigure, push = false) {
  lastFigure = figure;
  zoomMode = 'fixed';
  stopRotation();
  Object.assign(state, {
    compare: '',
    overlayOptimal: false,
    overlayPointer: false,
    plot: 'native',
    source: 'srgb',
    pointSize: 1,
    ...figure.state,
    ...figure.view,
  });
  resample();
  sourceSelect.value = state.source;
  densitySelect.value = String(state.density);
  chooseTarget(figure.state.target, figure);
  if (push) {
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set('fig', figure.id);
    if (url.href !== location.href) history.pushState(null, '', url);
  }
}
/** Mark the curated figure in the list; a custom setup marks none. */
function renderFigures() {
  nav?.mark(activeFigure?.id ?? null);
}
function clearFigure() {
  activeFigure = null;
  renderFigures();
}
function renderLegend() {
  const left = visibleOverlays(sourcePlotModel());
  const overlays = [
    ...new Set([...left, ...visibleOverlays(endpointPlotModel())]),
  ];
  // Name an endpoint-only boundary throughout the drag; its geometry is
  // still drawn only in a defined coordinate system.
  endpointLegendNote.hidden = left.length > 0 || overlays.length === 0;
  // Look strength and stage parameters also update the model. Their input
  // events should keep the existing legend entries when the overlays match.
  if (
    legendOverlays.length === overlays.length &&
    overlays.every((overlay, i) => overlay === legendOverlays[i])
  )
    return;
  legendOverlays = overlays;
  legend.hidden = overlays.length === 0;
  legend.replaceChildren(
    ...overlays.map((overlay) =>
      el(
        'span',
        {},
        el('i', { style: `background:${overlay.color}` }),
        overlay.name,
      ),
    ),
    endpointLegendNote,
  );
}
function renderOverlayControls() {
  overlayControls.replaceChildren(
    el('span', { class: 'overlay-title' }, '叠加'),
    toggle('overlay-optimal', '最优色边界', state.overlayOptimal, (value) => {
      state.overlayOptimal = value;
      if (activeFigure?.state.overlayOptimal && !value) {
        clearFigure();
        renderInspector();
      }
      updateLabels();
      draw();
    }),
    toggle('overlay-pointer', 'Pointer 色域', state.overlayPointer, (value) => {
      state.overlayPointer = value;
      if (activeFigure?.state.overlayPointer && !value) {
        clearFigure();
        renderInspector();
      }
      updateLabels();
      draw();
    }),
  );
}
function sampleInspector() {
  const input = el('input', {
    type: 'number',
    id: 'sample-index',
    min: 1,
    max: samples.length,
    step: 1,
    value: selectedPoint + 1,
  });
  input.addEventListener('change', () => {
    const value = Number(input.value);
    pick(
      clamp(
        Number.isFinite(value) ? Math.round(value) - 1 : 0,
        0,
        samples.length - 1,
      ),
    );
  });
  return el(
    'section',
    { class: 'coordinate-inspector' },
    el(
      'div',
      { class: 'sample-selector' },
      el('label', { for: 'sample-index' }, '采样点'),
      input,
      el(
        'output',
        { id: 'sample-number', for: 'sample-index', class: 'mono' },
        `#${selectedPoint + 1}`,
      ),
    ),
    el('span', { class: 'eyebrow' }, `源 · ${getTarget(state.source)!.name}`),
    el('code', { id: 'input-values' }),
    state.target === 'lut'
      ? el(
          'div',
          {},
          el('span', { class: 'eyebrow' }, 'LUT 输入（DOMAIN 钳制前）'),
          el('code', { id: 'lut-input-values' }),
        )
      : null,
    el(
      'span',
      { class: 'eyebrow', id: 'coordinate-label' },
      state.target === 'lut'
        ? 'LUT 原始输出（100%）'
        : state.target === 'stages'
          ? '输出坐标 · 编码 sRGB（当前强度）'
          : `终点坐标 · ${getTarget(state.target)!.name}`,
    ),
    el('dl', { id: 'coordinate-values' }),
    state.target === 'stages'
      ? el(
          'div',
          {},
          el(
            'span',
            { class: 'eyebrow' },
            `${stageDefinition(state.selectedStage).name} · 编码 sRGB 输入 → 输出（总强度混合前）`,
          ),
          el('code', { id: 'stage-values' }),
        )
      : null,
    getTarget(state.target)
      ? el('p', {
          id: 'conversion-warning',
          class: 'inspector-hint',
          role: 'status',
          hidden: true,
        })
      : null,
    el('div', { id: 'sample-swatches', class: 'sample-swatches' }),
    el('p', { id: 'display-encoding', class: 'inspector-hint', hidden: true }),
  );
}
function interpolationControls() {
  const input = el(
    'select',
    { 'aria-label': 'LUT 插值方式' },
    el('option', { value: 'tetrahedral' }, '四面体插值'),
    el('option', { value: 'trilinear' }, '三线性插值'),
  );
  input.value = state.interpolation;
  input.addEventListener('change', () => {
    state.interpolation = input.value as typeof state.interpolation;
    updateModel();
  });
  return el('label', { class: 'interpolation-control' }, 'LUT 插值方式', input);
}
function encodingControls(key: 'lutInput' | 'lutOutput', label: string) {
  const encoding = state[key];
  const camera = el(
    'select',
    { 'aria-label': `${label}摄影机预设` },
    el('option', { value: '' }, '自定义 / 选择摄影机预设'),
    ...cameraPresets.map((preset, index) =>
      el('option', { value: index }, preset.name),
    ),
  );
  /** Show the preset that matches the current gamut and gamma, if any. */
  const syncPreset = () => {
    const matched = cameraPresets.findIndex(
      (preset) =>
        preset.gamut === encoding.gamut && preset.gamma === encoding.gamma,
    );
    camera.value = matched < 0 ? '' : String(matched);
  };
  syncPreset();
  camera.addEventListener('change', () => {
    if (camera.value === '') return;
    const preset = cameraPresets[Number(camera.value)];
    encoding.gamut = preset.gamut;
    encoding.gamma = preset.gamma;
    renderInspector();
    updateModel();
  });

  const gamut = el(
    'select',
    { 'aria-label': `${label}色域` },
    el('option', { value: '' }, '选择色域…'),
    ...gamuts.map((item) => el('option', { value: item.id }, item.name)),
  );
  const gamma = el(
    'select',
    { 'aria-label': `${label} Gamma` },
    el('option', { value: '' }, '选择 Gamma…'),
    ...transfers.map((item) => el('option', { value: item.id }, item.name)),
  );
  gamut.value = encoding.gamut;
  gamma.value = encoding.gamma;
  gamut.addEventListener('change', () => {
    encoding.gamut = gamut.value;
    syncPreset();
    updateModel();
  });
  gamma.addEventListener('change', () => {
    encoding.gamma = gamma.value as LutEncoding['gamma'];
    renderInspector();
    updateModel();
    inspector
      .querySelector<HTMLSelectElement>(`[aria-label="${label} Gamma"]`)
      ?.focus();
  });
  const black = slider(
    `${key}-black`,
    `${label}黑位 cd/m²`,
    encoding.black,
    0,
    10,
    0.01,
    (value) => {
      encoding.black = value;
      updateModel();
    },
  );
  const white = slider(
    `${key}-white`,
    `${label}白位 cd/m²`,
    encoding.white,
    20,
    1000,
    1,
    (value) => {
      encoding.white = value;
      updateModel();
    },
    (n) => String(n),
  );
  return el(
    'fieldset',
    { class: 'encoding-controls' },
    el('legend', {}, label),
    camera,
    gamut,
    gamma,
    encoding.gamma === 'bt1886'
      ? el(
          'div',
          {},
          black.element,
          white.element,
          el(
            'p',
            { class: 'inspector-hint' },
            '黑位为 0 时，BT.1886 对非负通道等价于 Gamma 2.4，对负通道取零。本工具的纯 Gamma 保留符号。',
          ),
        )
      : null,
  );
}
function renderInspector() {
  const target = getTarget(state.target);
  const content = el('div', { class: 'inspector-content model-inspector' });
  inspector.replaceChildren(content);
  if (target) {
    const source = getTarget(state.source)!;
    let route = `${source.name} → 线性光 / 必要白点适配 → ${target.name}`;
    if (source.id === target.id) route = `${source.name} → 相同通道编码`;
    else if (source.id === 'rec709' && target.id === 'ycbcr709')
      route = 'BT.709 OETF R′G′B′ → BT.709 矩阵 → 浮点全范围 Y′、Cb、Cr';
    else if (source.id === 'srgb') route = target.route;
    else if (target.id === 'ycbcr-srgb')
      route = `${source.name} → ${target.route}`;
    content.append(
      modelHighlight,
      sampleInspector(),
      modelStatus,
      el(
        'details',
        { class: 'source-details conversion-details' },
        el('summary', {}, '转换细节'),
        el('p', { class: 'english-title' }, `参考白：${target.white}`),
        el(
          'p',
          { class: 'stage-description' },
          state.source === 'srgb'
            ? target.description
            : `将 ${getTarget(state.source)!.name} 色域采样转换为 ${target.name} 的 ${target.channels.join('、')} 坐标。目标解码后的实际颜色统一转为 ${displayName} 显示；无法还原输入色的样本会标记。`,
        ),
        el(
          'div',
          { class: 'route-note' },
          el('span', { class: 'eyebrow' }, '转换路径'),
          el('p', {}, route),
        ),
        el('p', { class: 'inspector-hint', id: 'plot-scale-note' }),
        el(
          'p',
          { class: 'inspector-hint' },
          `源 ${getTarget(state.source)!.name}，参考白 ${getTarget(state.source)!.white}。${state.source === 'acescc' ? '采样 ACEScc 中对应线性 0–1 的编码范围。' : '各通道在 0–1 范围重新等距采样。'} 保留目标坐标。编码限制可能造成往返损失，最终着色在 ${displayName} 中裁剪。`,
        ),
      ),
    );
  } else if (state.target === 'lut') {
    const file = el('input', { type: 'file', accept: '.cube', id: 'lut-file' });
    const feedback = el(
      'p',
      { class: 'lut-feedback', role: 'status' },
      lutError,
    );
    file.addEventListener('change', async () => {
      const selected = file.files?.[0];
      if (!selected) return;
      file.disabled = true;
      feedback.textContent = '正在读取 LUT…';
      try {
        if (selected.size > 32 * 1024 * 1024)
          throw new Error('LUT 文件不能超过 32 MB。');
        const parsed = parseCube(await selected.text(), selected.name);
        // Reattaching a shared file preserves the experiment's existing mix.
        lut = parsed;
        lutError = '';
        if (state.target === 'lut') {
          renderInspector();
          updateModel();
        }
        notify(`已加载 ${selected.name} · ${parsed.size}³ LUT`);
      } catch (error) {
        lutError =
          error instanceof Error ? error.message : 'LUT 读取失败，请重试。';
        feedback.textContent = lutError;
      } finally {
        file.disabled = false;
        file.value = '';
      }
    });
    content.append(
      el('h3', {}, '三维 LUT'),
      el(
        'p',
        { class: 'stage-description' },
        '导入已定义的 RGB → RGB 颜色响应。文件只在本机读取，不会上传。',
      ),
      encodingControls('lutInput', 'LUT 输入'),
      el(
        'p',
        { class: 'inspector-hint' },
        '摄影机预设采用场景曝光 / 反射率约定和厂商归一化码值；LogC3 固定 EI 800。DJI D-Log 不等于 D-Log M。源采样默认仍为有限范围，不代表摄影机完整动态范围。',
      ),
      encodingControls('lutOutput', 'LUT 输出'),
      interpolationControls(),
      el(
        'label',
        { class: 'file-label', for: 'lut-file' },
        '选择 .cube 文件',
        file,
      ),
      feedback,
      lut
        ? el(
            'div',
            { class: 'geometry-note' },
            el('span', { class: 'eyebrow' }, '当前目标'),
            el('p', {}, lut.name),
            el(
              'code',
              {},
              `${lut.size}³ · ${lut.data.length.toLocaleString()} LUT 节点`,
            ),
          )
        : el('span', { hidden: true }),
      sampleInspector(),
      el(
        'p',
        { class: 'inspector-hint' },
        '支持 33 点（33³）和 65 点（65³）LUT，也兼容其他 2–65³ 尺寸；完整保留查找表节点。画面采样密度不改变 LUT 精度。支持 DOMAIN_MIN / MAX 与 Resolve 的 LUT_3D_INPUT_RANGE，三线性和四面体插值可切换。仅支持三维 LUT，不支持一维 shaper。输入按 DOMAIN 边界钳制，输出坐标不裁剪。',
      ),
      el(
        'p',
        { class: 'inspector-hint' },
        '处理链：源 → 指定输入编码 → DOMAIN 钳制 → LUT → 指定输出解码 → 共同绘图空间。归一化全范围 RGB；不自动缩放视频合法范围，不推断文件的色彩空间。BT.1886 按各端白位归一化 Y=1。',
      ),
    );
  } else {
    const stage = state.stages.find((item) => item.id === state.selectedStage)!;
    const definition = stageDefinition(stage.id);
    const index = state.stages.indexOf(stage);
    const stages = el(
      'ol',
      { class: 'compact-stage-list', 'aria-label': '处理阶段顺序' },
      ...state.stages.map((item, i) => {
        const definition = stageDefinition(item.id);
        const choice = button(
          `${String(i + 1).padStart(2, '0')} ${definition.name}`,
          () => {
            state.selectedStage = item.id;
            renderInspector();
            updateSample();
          },
          { class: 'compact-stage' },
        );
        choice.setAttribute(
          'aria-pressed',
          String(state.selectedStage === item.id),
        );
        const enabled = el('input', {
          type: 'checkbox',
          checked: item.enabled,
          'aria-label': `启用${definition.name}`,
        });
        enabled.addEventListener('change', () => {
          item.enabled = enabled.checked;
          renderInspector();
          updateModel();
        });
        return el(
          'li',
          { 'data-stage': item.id },
          choice,
          el('label', { class: 'stage-enable' }, enabled),
        );
      }),
    );
    const parameters = definition.parameters.map(
      (parameter) =>
        slider(
          `param-${parameter.key}`,
          parameter.label,
          stage.values[parameter.key],
          parameter.min,
          parameter.max,
          parameter.step,
          (value) => {
            stage.values[parameter.key] = value;
            updateModel();
          },
          (value) =>
            parameter.unit
              ? `${value.toFixed(0)}${parameter.unit}`
              : value.toFixed(parameter.step < 0.01 ? 3 : 2),
        ).element,
    );
    const order = (direction: -1 | 1) => {
      const control = button(
        direction === -1 ? '提前' : '后移',
        () => {
          state.stages = moveStage(state.stages, index, direction);
          renderInspector();
          updateModel();
          inspector
            .querySelector<HTMLButtonElement>(`[data-order="${direction}"]`)
            ?.focus();
        },
        { icon: direction === -1 ? 'up' : 'down', class: 'button subtle' },
      );
      control.dataset.order = String(direction);
      control.disabled =
        direction === -1 ? index === 0 : index === state.stages.length - 1;
      return control;
    };
    content.append(
      stages,
      sampleInspector(),
      el('h3', {}, definition.name),
      el('p', { class: 'stage-description' }, definition.description),
      el(
        'fieldset',
        { disabled: !stage.enabled, class: 'parameter-fields' },
        ...parameters,
      ),
      el(
        'div',
        { class: 'order-controls' },
        order(-1),
        order(1),
        button(
          '重置阶段',
          () => {
            stage.values = {
              ...createStages().find((item) => item.id === stage.id)!.values,
            };
            renderInspector();
            updateModel();
          },
          { icon: 'reset', iconOnly: true, class: 'icon-button' },
        ),
      ),
      el(
        'p',
        { class: 'inspector-hint' },
        '源采样先转换为编码 sRGB 后处理。教学近似变换，使用线性对立色坐标；不是 FilmLight Eab，也不是生产级胶片拟合。',
      ),
    );
  }
  if (!target) content.append(modelStatus);
  updateSample();
}
function renderDisplayControls() {
  displayControls.replaceChildren(
    el('span', { class: 'overlay-title' }, '显示'),
    ...(isLook()
      ? [
          toggle('preserve', '保留输入色', state.preserve, (value) => {
            state.preserve = value;
            updateLabels();
            draw();
          }),
        ]
      : []),
    toggle('equal-axes', '严格等比例', state.equalAxes, (value) => {
      state.equalAxes = value;
      updateModel();
    }),
    toggle('flat-colors', '无光照点色', state.flatColors, (value) => {
      state.flatColors = value;
      draw();
    }),
    toggle(
      'vectors',
      isLook() ? '位移连线' : '映射轨迹',
      state.vectors,
      (value) => {
        state.vectors = value;
        draw();
      },
    ),
    toggle('axes', '坐标参考', state.axes, (value) => {
      state.axes = value;
      draw();
    }),
    el(
      'div',
      { class: 'point-size' },
      slider(
        'point-size',
        '点大小',
        state.pointSize,
        0.5,
        1.6,
        0.05,
        (value) => {
          state.pointSize = value;
          draw();
        },
        (n) => `${n.toFixed(2)}×`,
      ).element,
    ),
  );
}
const densitySelect = el(
  'select',
  { id: 'density', 'aria-label': '采样密度' },
  ...[5, 9, 13].map((n) =>
    el('option', { value: n }, `${n}³ · ${(n ** 3).toLocaleString()} 点`),
  ),
);
densitySelect.value = String(state.density);
densitySelect.addEventListener('change', () => {
  state.density = Number(densitySelect.value);
  // Figure captions can quote counts for a specific sampling density.
  clearFigure();
  resample();
  updateModel();
  renderInspector();
});
const reset = button(
  '恢复默认',
  () => {
    Object.assign(state, defaultState());
    selectedPoint = (state.density - 1) * state.density ** 2;
    applyFigure(lastFigure);
    notify(`已恢复「${figureTitle(lastFigure.id)}」的默认设置`);
  },
  { icon: 'reset', class: 'button subtle' },
);
const targetGroups = [...new Set(colorTargets.map((target) => target.group))];
const targetSelect = el(
  'select',
  { id: 'target', 'aria-label': '目标模型' },
  ...targetGroups.map((group) =>
    el(
      'optgroup',
      { label: group },
      ...colorTargets
        .filter((target) => target.group === group)
        .map((target) => el('option', { value: target.id }, target.name)),
    ),
  ),
  el(
    'optgroup',
    { label: '改变颜色响应' },
    el('option', { value: 'lut' }, '导入 .cube LUT'),
    el('option', { value: 'stages' }, '自定义处理阶段'),
  ),
);
targetSelect.value = state.target;
targetSelect.addEventListener('change', () => chooseTarget(targetSelect.value));
const sourceSelect = el(
  'select',
  { id: 'source', 'aria-label': '源色彩空间' },
  ...colorSources.map((source) =>
    el('option', { value: source.id }, source.name),
  ),
);
sourceSelect.value = state.source;
sourceSelect.addEventListener('change', () => {
  clearFigure();
  state.source = sourceSelect.value;
  resample();
  updateModel();
  renderInspector();
});
const compareSelect = el(
  'select',
  { id: 'compare', 'aria-label': '对照模型' },
  el('option', { value: '' }, '源色域'),
  ...colorTargets
    .filter((target) => !['rgb', 'log'].includes(target.kind))
    .map((target) => el('option', { value: target.id }, target.name)),
);
compareSelect.addEventListener('change', () => {
  state.compare = compareSelect.value;
  clearFigure();
  renderInspector();
  updateModel();
});
const plotSelect = el(
  'select',
  { id: 'plot', 'aria-label': '绘图空间' },
  el('option', { value: 'native' }, '原生坐标（分别绘图）'),
  ...['oklab', 'xyz-d65', 'lab', 'srgb-linear'].map((id) =>
    el('option', { value: id }, `统一 ${getTarget(id)!.name}`),
  ),
);
plotSelect.value = state.plot;
plotSelect.options[0].disabled = isLook();
plotSelect.addEventListener('change', () => {
  state.plot = plotSelect.value;
  syncCompareSelect();
  if (!isLook()) {
    clearFigure();
    renderInspector();
  }
  updateModel();
});
const field = (label: string, control: HTMLSelectElement) =>
  el(
    'label',
    { class: 'figure-select', for: control.id },
    el('span', {}, label),
    control,
  );
const viewPresets = [
  { name: '等轴', yaw: Math.PI / 4, pitch: 0.57 },
  { name: '正视', yaw: 0, pitch: 0 },
  { name: '俯视', yaw: 0, pitch: Math.PI / 2 },
];
const chromaView = button(
  '色度平面',
  () => {
    stopRotation();
    Object.assign(state, VECTORSCOPE);
    draw();
  },
  { class: 'segment' },
);
const exportSampleSelect = el(
  'select',
  { id: 'export-samples', 'aria-label': 'PNG 导出样本' },
  el('option', { value: 'in-domain' }, '仅模型域内样本'),
  el('option', { value: 'all' }, '全部样本（含域外外推）'),
);
const exportSampleControl = field('PNG 导出样本', exportSampleSelect);
exportSampleSelect.addEventListener('change', () => {
  state.exportSamples =
    exportSampleSelect.value === 'all' ? 'all' : 'in-domain';
});
const cameraControls = el(
  'div',
  { class: 'figure-controls volume-controls' },
  strength.element,
  el(
    'div',
    { class: 'segmented', role: 'group', 'aria-label': '视角' },
    ...viewPresets.map((item) =>
      button(
        item.name,
        () => {
          stopRotation();
          state.yaw = item.yaw;
          state.pitch = item.pitch;
          draw();
        },
        { class: 'segment' },
      ),
    ),
    chromaView,
  ),
  rotationButton,
  stepNote('拖动旋转 · 滚轮缩放', '横拖旋转 · 轻点选样 · 上下滑动翻页'),
);
advanced.append(
  el('summary', {}, icon('sliders'), '高级'),
  el(
    'div',
    { class: 'advanced-body' },
    el(
      'div',
      { class: 'advanced-row' },
      field('源', sourceSelect),
      field('目标', targetSelect),
      field('对照', compareSelect),
      field('绘图', plotSelect),
      field('采样', densitySelect),
    ),
    displayControls,
    el('div', { class: 'advanced-row' }, overlayControls, zoom.element),
    el(
      'div',
      { class: 'advanced-actions' },
      exportSampleControl,
      button(
        '适合全部点',
        () => {
          zoomMode = 'fitted';
          state.zoom = sharedFitZoom(views, volumeData());
          draw();
        },
        { class: 'button subtle' },
      ),
      button('导出对比图', exportImage, {
        icon: 'download',
        class: 'button subtle',
      }),
      reset,
    ),
  ),
);
const canvasPair = el(
  'div',
  { class: 'volume-pair' },
  el(
    'section',
    { class: 'volume-panel', 'aria-label': '源色体积' },
    el('div', { class: 'volume-heading' }, sourceTitle, viewStatus),
    leftCanvas,
    el('div', { class: 'canvas-caption' }, leftCaption),
  ),
  el(
    'section',
    { class: 'volume-panel', 'aria-label': '目标色体积' },
    el('div', { class: 'volume-heading' }, rightTitle, rightMode),
    rightCanvas,
    emptyTarget,
    el('div', { class: 'canvas-caption' }, rightCaption),
  ),
);
const lab = el('section', {
  id: 'lab',
  class: 'lab figure-lab volume-lab',
  'aria-label': '色体积',
});
function exportPlotData() {
  const data = volumeData();
  let selection = selectedPoint;
  let clipped = outsideDisplay;
  let losses = conversionLoss.filter(Boolean).length;
  if (
    state.exportSamples === 'in-domain' &&
    outsideAppearanceDomain.some(Boolean)
  ) {
    // The two panels and vector origins must retain the same original samples
    // in the same order. The share link keeps the original one-based identifier.
    const indices = outsideAppearanceDomain.flatMap((outside, i) =>
      outside ? [] : [i],
    );
    for (const panel of data) {
      panel.positions = indices.map((i) => panel.positions[i]);
      panel.colors = indices.map((i) => panel.colors[i]);
      const origins = panel.origins;
      if (origins) panel.origins = indices.map((i) => origins[i]);
    }
    selection = indices.indexOf(selectedPoint);
    clipped = indices.filter(
      (i) => !inDisplay(outputColors[i], displayGamut, 1e-7),
    ).length;
    losses = indices.filter((i) => conversionLoss[i]).length;
  }
  return {
    data,
    selected: selection < 0 ? null : selection,
    clipped,
    losses,
    count: data[0].positions.length,
  };
}
function exportImage() {
  if (state.target === 'lut' && !lutReady()) {
    notify('请先导入 LUT 并指定输入输出色域和 Gamma。');
    return;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 900;
  const ctx = canvas.getContext('2d', canvasSettings)!;
  ctx.fillStyle = '#161616';
  ctx.fillRect(0, 0, 1600, 900);
  ctx.fillStyle = '#efefef';
  ctx.font = '24px sans-serif';
  const compared = compareModel();
  ctx.fillText(
    compared
      ? `COMPARE: ${compared.name}`
      : `SOURCE: ${getTarget(state.source)!.name}`,
    40,
    55,
  );
  ctx.fillText(
    `TARGET: ${getTarget(state.target)?.name ?? (state.target === 'lut' ? lut!.name : 'Custom Look')}`,
    840,
    55,
  );
  const sourcePlot = sourcePlotModel();
  const rightPlot = destinationPlotModel();
  ctx.font = '13px sans-serif';
  ctx.fillText(`PLOT: ${sourcePlot.name}`, 40, 82, 760);
  ctx.fillText(
    `PLOT: ${rightPlot?.name ?? '坐标过渡示意（无数值轴）'}`,
    840,
    82,
    720,
  );
  // Repaint both panels at the export resolution. The advanced drawer changes
  // the live canvas height, so copying its bitmap would also copy its crop.
  const plot = exportPlotData();
  const camera = { ...state };
  const panels = plot.data.map(() => {
    const surface = document.createElement('canvas');
    surface.width = 740;
    surface.height = 640;
    return new VolumeView(surface, camera);
  });
  const omitted = samples.length - plot.count;
  // An all-points fit in the live view may be orders of magnitude too small
  // for the physical subset. Frame that subset afresh at export resolution.
  camera.zoom = sharedFitZoom(
    panels,
    plot.data,
    omitted ? MAX_ZOOM : state.zoom,
  );
  panels.forEach((panel, i) => {
    panel.draw(plot.data[i], plot.selected);
    const x = 40 + i * 800;
    ctx.drawImage(panel.canvas, x, 92);
    visibleOverlays(i === 0 ? sourcePlot : rightPlot).forEach((overlay, j) => {
      ctx.fillStyle = overlay.color;
      ctx.fillRect(x, 751 + 22 * j, 16, 2);
      ctx.fillStyle = '#efefef';
      ctx.fillText(overlay.name, x + 24, 756 + 22 * j, 695);
    });
  });
  if (state.target === 'lut') {
    ctx.font = '13px sans-serif';
    ctx.fillText(
      `LUT IN: ${state.lutInput.gamut} / ${state.lutInput.gamma} / black ${state.lutInput.black}, white ${state.lutInput.white}`,
      40,
      810,
    );
    ctx.fillText(
      `LUT OUT: ${state.lutOutput.gamut} / ${state.lutOutput.gamma} / black ${state.lutOutput.black}, white ${state.lutOutput.white}`,
      840,
      810,
    );
  }
  ctx.font = '13px sans-serif';
  const leftScale = axisScale(sourcePlot).english;
  const rightScale = rightPlot
    ? axisScale(rightPlot).english
    : 'Transition (no numeric axes)';
  const axisMode =
    leftScale === rightScale
      ? rightScale
      : `left ${leftScale}, right ${rightScale}`;
  const colorMode =
    isLook() && state.preserve ? 'Input tracking' : 'Actual output';
  const metadata = [
    `DISPLAY: ${displayName}`,
    `AXES: ${axisMode}`,
    `DOTS: ${state.flatColors ? 'Flat' : 'Shaded'}`,
    `COLORS: ${colorMode}`,
  ];
  if (state.target === 'lut')
    metadata.push(state.interpolation, `DOMAIN clamped: ${clippedInputs}`);
  else if (!isLook()) metadata.push(`Color loss: ${plot.losses}`);
  ctx.fillText(metadata.join(' | '), 40, 835, 1520);
  ctx.fillStyle = '#a3a3a3';
  ctx.font = '16px sans-serif';
  ctx.fillText(
    `${plot.count} ${getTarget(state.source)!.name} samples | ${isLook() ? 'Look strength' : 'Plot morph'}: ${Math.round(state.strength * 100)}% | ${getTarget(state.target)?.white ?? 'RGB response'}`,
    40,
    865,
  );
  ctx.font = '13px sans-serif';
  const sampleNote = omitted
    ? `${appearanceModels} 域内 ${plot.count}/${samples.length} · 已省略 ${omitted} 个域外样本`
    : `完整点阵${appearanceDomainNote()}`;
  ctx.fillText(
    `${sampleNote} · 两侧共用缩放 · 选中 #${selectedPoint + 1}${plot.selected === null ? '（域外，未绘制）' : ''} · 图中 ${plot.clipped} 个输出点超出 ${displayName} 显示范围`,
    40,
    887,
    1520,
  );
  const shareUrl = stateUrl(
    state,
    location.origin,
    selectedPoint + 1,
    displayOverride,
  );
  canvas.toBlob((blob) => {
    if (!blob) {
      notify('图像导出失败，请重试。');
      return;
    }
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    exportUrl = URL.createObjectURL(blob);
    const download = el(
      'a',
      {
        href: exportUrl,
        download: 'chromatic-volume.png',
        class: 'button',
      },
      '下载 PNG',
    );
    const standalone = el(
      'a',
      {
        href: shareUrl,
        target: '_blank',
        rel: 'noopener',
        class: 'button',
      },
      '独立打开后导出',
    );
    exportFeedback.hidden = false;
    exportFeedback.replaceChildren(
      el(
        'p',
        {},
        '对比图已生成。如果下载未开始，可重试下载或独立打开后导出。导入的 LUT 文件需要重新选择。',
      ),
      download,
      standalone,
    );
    // A sandbox can silently block downloads. Keep recovery actions and the blob alive until the next export.
    download.click();
    notify('对比图已生成');
  });
}
export function mountLab(figureId: string | null) {
  const figureOf = (id: string | null) =>
    volumeFigures.find((figure) => figure.id === id);
  const initialFigure = restored ? null : (figureOf(figureId) ?? null);
  // A shared state has no figure; it opens in the stage of the perceptual spaces.
  stage = figureId ? (findFigure(figureId)?.stage ?? 'grade') : 'grade';
  nav = figureNav(
    stage,
    (entry) => entry.module === 'volume',
    (id) => applyFigure(figureOf(id)!, true),
  );
  lab.append(
    stageNav(stage, nav.mobile),
    el(
      'div',
      { class: 'figure-workspace' },
      el(
        'aside',
        { class: 'target-sidebar', 'aria-label': '图例列表' },
        nav.list,
      ),
      el(
        'section',
        { class: 'figure-stage visualization' },
        el(
          'div',
          { class: 'figure-heading' },
          el('div', { class: 'figure-title-row' }, heading),
          conditions,
          reading,
        ),
        canvasPair,
        legend,
        cameraControls,
        advanced,
      ),
      inspector,
    ),
    exportFeedback,
  );
  root.replaceChildren(el('main', { class: 'workbench-page' }, lab), toast);
  activeFigure = initialFigure;
  if (initialFigure) lastFigure = initialFigure;
  syncCompareSelect();
  renderFigures();
  renderOverlayControls();
  renderInspector();
  renderDisplayControls();
  updateModel();
  if (initialFigure) applyFigure(initialFigure);
  window.addEventListener('popstate', () => {
    const figure = figureOf(new URLSearchParams(location.search).get('fig'));
    // A figure drawn by another page needs a full load.
    if (!figure) location.reload();
    else if (figure !== activeFigure) applyFigure(figure);
  });
  try {
    views = [leftCanvas, rightCanvas].map(
      (canvas) => new VolumeView(canvas, state, draw, pick),
    );
  } catch (error) {
    lab.prepend(
      el(
        'p',
        { class: 'error-banner', role: 'alert' },
        error instanceof Error ? error.message : '画布初始化失败，请刷新重试。',
      ),
    );
  }
  draw();
  if (shared && !restored) notify('分享参数无效，已恢复默认目标 Oklab。');
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) stopRotation();
  });
  document.addEventListener('visibilitychange', () => {
    lastTime = 0;
    if (!document.hidden) draw();
  });
  window.addEventListener('pagehide', (event) => {
    // Back/forward restores the same canvases, input handlers and export URL.
    if (event.persisted) return;
    views.forEach((view) => view.destroy());
    cancelAnimationFrame(animationFrame);
    if (exportUrl) URL.revokeObjectURL(exportUrl);
  });
}
