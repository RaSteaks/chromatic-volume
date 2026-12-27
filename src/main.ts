import {
  displayGamut,
  displayName,
  displayOverride,
  inDisplay,
} from './display';
import { cameraPresets } from './camera-transfers';
import {
  decodeRgb,
  encodingReady,
  filmEncodings,
  gamuts,
  transfers,
  managedLut,
  lutDecodeInput,
  type LutEncoding,
} from './color-management';
import { button, el, icon, slider, stepNote, toggle } from './dom';
import {
  commonPlots,
  createStages,
  lookSpaces,
  defaultState,
  MAX_ZOOM,
  MIN_ZOOM,
  mixChannels,
  moveStage,
  stageDefinition,
  transform,
  type LabState,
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
  sourceRange,
  type ColorTarget,
} from './targets';
import { readCubeFile, type CubeLut } from './lut';
import { lutDiagnostics, updateLutDiagnostics } from './lut-diagnostics';
import { plateButton } from './plate-source';
import { presenting, readingStrip } from './presentation';
import { analysisDownloads } from './analysis-export';
import { insight, readings, renderHighlight } from './figures/highlight';
import { createSampleFilter } from './sample-filter';
import {
  absoluteBT2020,
  createSampleInspector,
  conversionEvidence,
  type SampleSnapshot,
} from './sample-analysis';
import { volumeSection } from './volume-section';
import { VolumeView, type VolumeData, type VolumeViewChange } from './volume';
import { optimalOverlay, pointerOverlay, type Overlay } from './overlays';
import {
  VECTORSCOPE,
  volumeFigures,
  type VolumeFigure,
} from './volume-figures';
import { outsideVisibleStimulus } from './science/chromaticity';
import { gradingSignal } from './science/grading';
import { inICtCpDomain } from './science/ictcp';
import { hasNegativeHdrCone } from './science/zcam';
import {
  figureNav,
  figureTitle,
  findFigure,
  pushFigureHistory,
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
const srgb = getTarget('srgb')!;
const xyz = getTarget('xyz-d65')!;
let sampledSource = '';
let samples: Vec3[] = [];
let sourcePositions: Vec3[] = [];
let sourceColors: Vec3[] = [];
let sourceXyz: Vec3[] = [];
// Source samples in the source (or common plot) model: the start of the
// source → target morph, independent of any comparison model on the left.
let originPositions = sourcePositions;
let targetCoordinates: Vec3[] = [];
let endpointPositions: Vec3[] = [];
let targetPositions: Vec3[] = [];
// The display adapter never feeds a working grade. Stage inputs and raw
// mixtures stay in the selected encoding, while LUTs mix in linear XYZ.
let stageInputs: Vec3[] = [];
let stageMixed: Vec3[] = [];
let lookEndpoint: Vec3[] = [];
let outputColors: Vec3[] = [];
// The decoded endpoint stays independent of screen encoding and point
// tracking. Readouts, round-trip checks and exported measurements share it.
let outputXyz: Vec3[] = [];
let conversionLoss: boolean[] = [];
let outsideAppearanceDomain: boolean[] = [];
let appearanceModels = '';
let outsideDisplay: boolean[] = [];
let visible: boolean[] | undefined;
let domainClipped: boolean[] = [];
const sharedSample = Number(search.get('sample'));
let selectedPoint =
  restored &&
  Number.isInteger(sharedSample) &&
  sharedSample >= 1 &&
  sharedSample <= state.density ** 3
    ? sharedSample - 1
    : (state.density - 1) * state.density ** 2;
let activeFigure: VolumeFigure | null = null;
/** The curated figure 恢复默认 returns to. */
let lastFigure: VolumeFigure = volumeFigures[0];
const overlayCache = new Map<string, NonNullable<VolumeData['lines']>>();
let lut: CubeLut | null = null;
// The replay constraint is session-local. A local replacement updates the
// fingerprint for future links without changing which file this replay expects.
let expectedLutHash = state.target === 'lut' ? state.lutHash : '';
let lutInputs: Vec3[] = [];
let lutDecodeInputs: Vec3[] = [];
let clippedInputs = 0;
// File reads can span several frames. Encoding changes remount the inspector,
// so the current request and its status must outlive any one file input.
let lutRequest = 0;
const lutFeedback = el('p', { class: 'lut-feedback', role: 'status' });
let views: VolumeView[] = [];
let zoomMode: 'fixed' | 'fitted' | 'fit-pending' = 'fixed';
let animationFrame = 0;
let redrawSource = false;
let autoRotate = false;
let lastTime = 0;
let toastTimer = 0;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const toast = el('div', {
  class: 'toast',
  role: 'status',
  'aria-live': 'polite',
});
const inspector = el('aside', {
  class: 'inspector figure-inspector',
  'aria-label': '样本读数与看点',
});
const strip = readingStrip();
const modelStatus = el('p', { class: 'inspector-hint model-status' });
const modelHighlight = el('div', { class: 'figure-highlight' });
const leftCaption = el('span');
const rightTitle = el('strong');
const rightCaption = el('span');
const rightMode = el('span', { class: 'volume-caption' });
const sourceTitle = el('strong');
const viewStatus = el('span', { class: 'volume-caption' }, 'D65 · 编码 RGB');
const heading = el('h1', {});
const conditions = el('p', { class: 'figure-conditions' });
const caption = el('span');
const reading = el(
  'p',
  { class: 'figure-reading' },
  caption,
  '点选任一样本，可在两图中同步查看。',
);
const displayControls = el('div', { class: 'display-controls' });
const overlayControls = el('div', { class: 'overlay-controls' });
const legend = el('div', { class: 'overlay-legend', hidden: true });
const endpointLegendNote = el('span', { hidden: true }, '映射至 100% 时显示');
let legendOverlays: Overlay[] = [];
/** Model, sampling and display settings shared by the curated figures. */
const advanced = el('details', { class: 'advanced' });
/** The pipeline stage shown in the navigation; kept when settings diverge from a figure. */
let stage: PipelineStage = 'grade';
let nav: ReturnType<typeof figureNav> | null = null;
const leftCanvas = el(
  'canvas',
  {
    tabindex: 0,
    role: 'img',
    'aria-label': '源三维色体积；方向键旋转，加减号缩放，Home 重置',
  },
  '源色彩空间的三维点阵。',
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
    if (isLook()) updateOutput('strength');
    else {
      // A coordinate morph moves the target points. Sample values and colours
      // already describe the endpoint, so keep the inspector in place.
      updateMappingFrame();
      draw('target');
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
function targetDotColors() {
  return isLook() && state.preserve ? sourceColors : outputColors;
}
function volumeData(): [VolumeData, VolumeData] {
  const sourceModel = sourcePlotModel();
  const source: VolumeData = {
    visible,
    guides: plotGuides(sourceModel, state.equalAxes),
    positions: sourcePositions,
    colors: sourceColors,
    axes: sourceModel.axes,
    cube: ['rgb', 'log', 'xyz', 'lms'].includes(sourceModel.kind),
    lines: overlayLines(sourceModel),
  };
  const destinationModel = destinationPlotModel();
  const destination: VolumeData = {
    visible,
    guides: destinationModel && plotGuides(destinationModel, state.equalAxes),
    positions: targetPositions,
    colors: targetDotColors(),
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
function draw(change?: VolumeViewChange | 'target') {
  if (change === 'zoom') zoomMode = 'fixed';
  if (change === 'resize' && zoomMode === 'fitted') zoomMode = 'fit-pending';
  // A camera or selection change queued in the same frame still needs both panels.
  redrawSource ||= change !== 'target';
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
    const pinned = state.pinned === null ? null : state.pinned - 1;
    if (redrawSource || autoRotate)
      views[0]?.draw(data[0], selectedPoint, pinned);
    redrawSource = false;
    if (state.target !== 'lut' || lutReady()) {
      views[1]?.draw(data[1], selectedPoint, pinned);
      if (rightCanvas.dataset.model !== state.target) {
        rightCanvas.dataset.model = state.target;
        rightCanvas.setAttribute(
          'aria-label',
          `目标 ${getTarget(state.target)?.name ?? (state.target === 'lut' ? '3D LUT' : '自定义 Look')} 三维色体积；方向键旋转，加减号缩放，Home 重置`,
        );
      }
    }
    if (leftCanvas.dataset.plot !== state.plot) {
      leftCanvas.dataset.plot = state.plot;
      rightCanvas.dataset.plot = state.plot;
    }
    const minimum = String(Math.min(MIN_ZOOM, state.zoom));
    if (zoom.input.min !== minimum || zoom.input.valueAsNumber !== state.zoom) {
      zoom.input.min = minimum;
      zoom.set(state.zoom);
    }
    if (autoRotate) draw();
  });
}
function updateModel() {
  const target = getTarget(state.target);
  const plotTarget =
    state.plot === 'native' ? undefined : getTarget(state.plot);
  const compared = compareModel();
  const source = getTarget(state.source)!;
  const position = (model: ColorTarget) =>
    samples.map((point) =>
      plotPosition(convertColor(point, model, state.source), model),
    );
  originPositions = plotTarget
    ? position(plotTarget)
    : samples.map((point) => plotPosition(point, source));
  sourcePositions = compared ? position(compared) : originPositions;

  domainClipped = [];
  lutInputs = [];
  lutDecodeInputs = [];
  lookEndpoint = [];
  stageInputs = [];
  stageMixed = [];
  endpointPositions = [];
  conversionLoss = [];
  outsideAppearanceDomain = [];
  appearanceModels = '';
  if (target) {
    targetCoordinates = samples.map((point) =>
      convertColor(point, target, state.source),
    );
    endpointPositions = targetCoordinates.map((point) =>
      plotTarget
        ? plotPosition(convertColor(point, plotTarget, target.id), plotTarget)
        : plotPosition(point, target),
    );
    // A valid target encoding need not preserve the input color (e.g. negative
    // channels in BT.1886 or ACEScc). Decode the result rather than assuming identity.
    outputColors = targetCoordinates.map((point) =>
      convertColor(point, srgb, target.id),
    );
    const appearances = [target, compared].filter(
      (model): model is ColorTarget =>
        !!model &&
        ['zcam', 'jzazbz', 'cam16-ucs', 'ictcp-pq'].includes(model.kind),
    );
    appearanceModels = [...new Set(appearances.map((m) => m.name))].join(' / ');
    const checkCones = appearances.some(
      (m) => m.kind === 'zcam' || m.kind === 'jzazbz',
    );
    const checkICtCp = appearances.some((m) => m.kind === 'ictcp-pq');
    outputXyz = targetCoordinates.map((point) =>
      convertColor(point, xyz, target.id),
    );
    conversionLoss = outputXyz.map((after, index) => {
      const before = sourceXyz[index];
      if (appearanceModels)
        outsideAppearanceDomain.push(
          outsideVisibleStimulus(before) ||
            (checkCones && hasNegativeHdrCone(before)) ||
            (checkICtCp && !inICtCpDomain(absoluteBT2020(before))),
        );
      // Require every XYZ difference to be within tolerance. A non-finite
      // result on either side also fails this comparison.
      return !before.every(
        (value, axis) => Math.abs(value - after[axis]) <= 1e-7,
      );
    });
  } else if (state.target === 'stages') {
    const working = getTarget(state.lookSpace)!;
    stageInputs =
      state.source === working.id
        ? samples
        : samples.map((point) => convertColor(point, working, state.source));
  } else if (state.target === 'lut' && lutReady()) {
    const results = sourceXyz.map((point) =>
      managedLut(
        point,
        lut!,
        state.lutInput,
        state.lutOutput,
        1,
        state.interpolation,
      ),
    );
    lutInputs = results.map((result) => result.input);
    lutDecodeInputs = results.map((result) => result.decodeInput);
    targetCoordinates = results.map((result) => result.output);
    lookEndpoint = results.map((result) => result.xyz);
    domainClipped = results.map((result) => result.clipped);
    clippedInputs = domainClipped.filter(Boolean).length;
  } else {
    targetCoordinates = [];
  }
  emptyTarget.hidden = state.target !== 'lut' || lutReady();
  emptyTarget.querySelector('strong')!.textContent = lut
    ? '指定 LUT 的输入与输出解释'
    : '导入一个明确的 Look';
  emptyTarget.querySelector('p')!.textContent = lut
    ? '请选择两端的色域和 Gamma；不会根据文件名猜测。'
    : '选择三维 .cube LUT，并指定输入输出编码。';
  rightCanvas.style.visibility = emptyTarget.hidden ? 'visible' : 'hidden';
  updateOutput();
}
function mixGrid(input: Vec3[], endpoint: Vec3[]) {
  // An unattached LUT has no output even when the slider is at zero.
  if (!endpoint.length || state.strength === 1) return endpoint;
  if (state.strength === 0) return input;
  return endpoint.map((point, index) =>
    mixChannels(input[index], point, state.strength),
  );
}
function updateOutput(
  change: 'model' | 'strength' | 'stage' | 'lutOutput' = 'model',
) {
  if (isLook()) {
    const isLut = state.target === 'lut';
    // Keep raw LUT coordinates for readouts even at zero strength.
    if (isLut) {
      outputXyz = mixGrid(sourceXyz, lookEndpoint);
      outputColors = outputXyz.map((point) =>
        convertColor(point, srgb, xyz.id),
      );
    } else {
      if (change !== 'strength')
        lookEndpoint = stageInputs.map((point) =>
          transform(point, state.stages, 1),
        );
      stageMixed = mixGrid(stageInputs, lookEndpoint);
      targetCoordinates = stageMixed.map((point) =>
        gradingSignal(point, state.lookSpace),
      );
      const unchanged = (value: Vec3, i: number) =>
        value.every((v, axis) => v === stageInputs[i][axis]);
      outputXyz = targetCoordinates.map((point, i) =>
        unchanged(point, i)
          ? sourceXyz[i]
          : convertColor(point, xyz, state.lookSpace),
      );
      outputColors = targetCoordinates.map((point, i) =>
        unchanged(point, i)
          ? sourceColors[i]
          : convertColor(point, srgb, state.lookSpace),
      );
    }
    const plot = endpointPlotModel();
    const mixed = isLut ? outputXyz : targetCoordinates;
    targetPositions = mixed.map((point) =>
      plotPosition(
        convertColor(point, plot, isLut ? xyz.id : state.lookSpace),
        plot,
      ),
    );
  }
  outsideDisplay = outputColors.map(
    (point) => !inDisplay(point, displayGamut, 1e-7),
  );
  if (change === 'model' || state.isolation !== 'all') updateIsolation();
  if (change === 'model' || state.slice !== 'off')
    section.update(sourceXyz, outputXyz);
  if (state.target === 'lut') updateLutDiagnostics();
  if (change === 'model') updateLabels();
  else updateModelStatus();
  updateSample();
  // Filtering the changed output can hide points in both panels.
  draw(change !== 'model' && !visible ? 'target' : undefined);
}
function appearanceDomainNote() {
  const count = outsideAppearanceDomain.filter(Boolean).length;
  return count ? ` · ${count} 点超出 ${appearanceModels} 输入域` : '';
}
/** Update the current target caption and applicable view preset while scrubbing. */
function updateMappingFrame() {
  // A camera move reuses this geometry. The inspector always reads the
  // unmodified endpoint coordinates, even in the middle of a morph.
  if (!isLook()) targetPositions = mixGrid(originPositions, endpointPositions);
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
  chromaView.disabled = ![current, left].some(
    (model) => model?.kind === 'ycbcr' || model?.kind === 'ictcp-pq',
  );
}
function samplingNote() {
  const [low, high] = sourceRange(state.source, state.hdrPeak);
  if (state.source === 'rec2100-pq')
    return `PQ 0–${high.toFixed(4)} · 峰值 ${state.hdrPeak} cd/m²`;
  if (state.source === 'rec2100-hlg') return 'HLG 0–1 · 峰值 1000 cd/m²';
  if (getTarget(state.source)?.kind === 'log')
    return `线性 0–1 · 编码 ${low.toFixed(4)} 至 ${high.toFixed(4)}`;
  return '各通道在 0–1 范围等距采样';
}
function updateLabels() {
  const source = getTarget(state.source)!;
  const compared = compareModel();
  peakControl.hidden = state.source !== 'rec2100-pq';
  peakSelect.value = String(state.hdrPeak);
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
    `${source.channels.join(' / ')} · ${state.density} × ${state.density} × ${state.density}`;
  let explanation: string;
  if (state.plot !== 'native') {
    rightMode.textContent = `统一 ${endpoint.name}`;
    viewStatus.textContent =
      source.id === endpoint.id ? source.white : rightMode.textContent;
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
  caption.textContent = explanation;
  renderLegend();
  updateMappingFrame();
  exportSampleControl.hidden = !outsideAppearanceDomain.some(Boolean);
  exportSampleSelect.value = state.exportSamples;
  chromaView.hidden = ![endpoint, compared].some(
    (model) => model?.kind === 'ycbcr' || model?.kind === 'ictcp-pq',
  );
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
    ...(source.kind === 'log' || source.id.startsWith('rec2100-')
      ? [samplingNote()]
      : []),
    target
      ? `${target.name} · 参考白 ${target.white}`
      : state.target === 'lut'
        ? `3D LUT · ${state.interpolation === 'tetrahedral' ? '四面体' : '三线性'}插值`
        : `Look · ${state.lookSpace === 'dwg-intermediate' ? 'DWG / Intermediate' : getTarget(state.lookSpace)!.name}`,
    state.plot === 'native'
      ? '端点原生坐标'
      : `统一 ${endpoint.id === 'dwg-intermediate' ? 'DWG / Intermediate' : endpoint.name}`,
    leftScale === rightScale
      ? rightScale
      : `${compared ? '对照图' : '源图'}${leftScale} · 目标图${rightScale}`,
  ].join(' · ');
  document.title = `${heading.textContent} · ${stageOf(stage).name} · Chromatic Volume`;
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
    renderHighlight(modelHighlight, highlight ?? target.description);
  } else if (state.target === 'stages') {
    renderHighlight(
      modelHighlight,
      activeFigure?.highlight ??
        '选择处理空间计算调色阶段。绘图空间只决定观察坐标，两侧始终采用同一标尺。',
    );
  } else {
    // Topic links may change while the LUT inspector detaches the highlight.
    modelHighlight.replaceChildren();
  }
  updateModelStatus();
}
function updateModelStatus() {
  const displayCount = `${outsideDisplay.filter(Boolean).length} 个目标点超出 ${displayName} 显示范围`;
  const limited = lutDecodeInputs.filter(
    (p, i) => p !== targetCoordinates[i],
  ).length;
  modelStatus.textContent = !isLook()
    ? `${samples.length.toLocaleString('zh-CN')} 个采样点 · ${displayCount} · ${conversionLoss.filter(Boolean).length} 点在目标转换中损失颜色（相对 XYZ 往返容差 10⁻⁷）${appearanceDomainNote()}`
    : state.target === 'lut'
      ? lut
        ? lutReady()
          ? `${clippedInputs} 点进入 LUT 前被 DOMAIN 钳制${limited ? ` · ${limited} 点在输出解码前限幅` : ''} · ${displayCount}（当前强度） · 统一 ${getTarget(state.plot)!.name}`
          : '等待指定 LUT 输入 / 输出色域与 Gamma'
        : '尚未加载 LUT'
      : `教学近似 · ${getTarget(state.lookSpace)!.name} 处理 · ${displayCount}（当前强度） · ${stageMixed.filter((p, i) => p !== targetCoordinates[i]).length} 点达到线性 ±65504 限幅`;
}
// Read the latest array references after a density, model or LUT change.
function sampleSnapshot(): SampleSnapshot {
  return {
    samples,
    sourceXyz,
    outputXyz,
    sourceColors,
    outputColors,
    targetCoordinates,
    stageInputs,
    stageMixed,
    lutInputs,
    lutDecodeInputs,
    selectedPoint,
    visible,
    conversionLoss,
    domainClipped,
    outsideDisplay,
    outsideAppearanceDomain,
    appearanceModels,
    plot: endpointPlotModel(),
  };
}
const { sampleInspector, updateSample } = createSampleInspector(
  state,
  inspector,
  sampleSnapshot,
  pick,
  strip.update,
);
function pick(index: number) {
  selectedPoint = index;
  updateSample();
  draw();
}
function chooseTarget(id: string, figure: VolumeFigure | null = null) {
  activeFigure = figure;
  state.target = id;
  if (isLook() && state.plot === 'native') {
    // Reflectance overlays need a non-RGB plot. Keep the analysis visible
    // when opening a stage from a boundary experiment.
    const workingPlot =
      state.target === 'stages' &&
      state.lookSpace !== 'srgb' &&
      !state.overlayOptimal &&
      !state.overlayPointer;
    state.plot = workingPlot ? state.lookSpace : 'oklab';
  }
  plotSelect.value = state.plot;
  plotSelect.options[0].disabled = isLook();
  targetSelect.value = id;
  state.strength = 1;
  strength.set(1);
  syncCompareSelect();
  renderFigures();
  updateModel();
  renderInspector();
  renderDisplayControls();
  renderOverlayControls();
}
/** The comparison model only applies to native plots of standard targets. */
function syncCompareSelect() {
  compareSelect.value = state.compare;
  compareSelect.disabled = isLook() || state.plot !== 'native';
}
/** Resample the source gamut; positions are recomputed by updateModel(). */
function resample() {
  const oldDensity = Math.round(Math.cbrt(samples.length));
  const key =
    state.source === 'rec2100-pq' ? state.source + state.hdrPeak : state.source;
  if (oldDensity === state.density && sampledSource === key) return;
  // Reproject lattice indices by normalized channel position when density changes.
  // Clamping a flat index would move a pinned primary to an unrelated colour.
  const remap = (index: number) =>
    [oldDensity ** 2, oldDensity, 1].reduce(
      (result, stride) =>
        result * state.density +
        Math.round(
          ((Math.floor(index / stride) % oldDensity) * (state.density - 1)) /
            (oldDensity - 1),
        ),
      0,
    );
  if (oldDensity && oldDensity !== state.density) {
    selectedPoint = remap(selectedPoint);
    if (state.pinned !== null) state.pinned = remap(state.pinned - 1) + 1;
  }
  sampledSource = key;
  samples = createSourceSamples(state.density, state.source, state.hdrPeak);
  sourceColors =
    state.source === srgb.id
      ? samples
      : samples.map((point) => convertColor(point, srgb, state.source));
  sourceXyz = samples.map((point) => convertColor(point, xyz, state.source));
}
function applyFigure(figure: VolumeFigure, push = false) {
  lastFigure = figure;
  inspector.scrollTop = 0;
  visualization.scrollTop = 0;
  zoomMode = ['dwg-aces', 'slog3-aces', 'jzazbz', 'zcam'].includes(figure.id)
    ? 'fit-pending'
    : 'fixed';
  stopRotation();
  Object.assign(state, {
    pinned: null,
    isolation: 'all',
    slice: 'off',
    compare: '',
    overlayOptimal: false,
    overlayPointer: false,
    plot: 'native',
    hdrPeak: 1000,
    pointSize: 1,
    ...figure.state,
    ...figure.view,
  });
  resample();
  const n = state.density;
  // Follow the example discussed in the figure. The Oklab reference starts at
  // red, with yellow and blue ready to compare from the same inspector.
  if (figure.state.source === 'rec2100-pq') selectedPoint = samples.length - 1;
  else if (
    ['lms', 'ipt', 'ap1', 'sgamut3', 'hsl-bicone', 'hsv-hexcone'].includes(
      figure.id,
    )
  )
    selectedPoint = n - 1;
  else selectedPoint = (n - 1) * n ** 2;
  sourceSelect.value = state.source;
  densitySelect.value = String(state.density);
  chooseTarget(figure.state.target, figure);
  if (push) pushFigureHistory(figure.id);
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
      if (activeFigure?.state.overlayOptimal && !value) clearFigure();
      if (!isLook()) renderInspector();
      updateLabels();
      draw();
    }),
    toggle('overlay-pointer', 'Pointer 色域', state.overlayPointer, (value) => {
      state.overlayPointer = value;
      if (activeFigure?.state.overlayPointer && !value) clearFigure();
      if (!isLook()) renderInspector();
      updateLabels();
      draw();
    }),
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
const encodingPresets = [
  ...cameraPresets,
  filmEncodings['dwg-intermediate'],
  filmEncodings.acescct,
  { name: 'ACEScg · AP1 线性', gamut: 'acescg', gamma: 'linear' },
  filmEncodings['aces2065-1'],
  { name: 'Rec.709 · BT.1886', gamut: 'srgb-linear', gamma: 'bt1886' },
  filmEncodings['rec2100-pq'],
  filmEncodings['rec2100-hlg'],
] as const;
function encodingControls(key: 'lutInput' | 'lutOutput', label: string) {
  const encoding = state[key];
  function updateEncoding() {
    // The output contract only decodes the existing raw lookup values.
    // Entering or leaving the ready state also changes the panel and mask.
    if (key !== 'lutOutput' || !targetCoordinates.length || !lutReady()) {
      updateModel();
      return;
    }
    lutDecodeInputs = targetCoordinates.map((rgb) =>
      lutDecodeInput(rgb, encoding.gamma),
    );
    lookEndpoint = lutDecodeInputs.map((rgb) => decodeRgb(rgb, encoding));
    updateOutput('lutOutput');
  }
  const camera = el(
    'select',
    { 'aria-label': `${label}编码预设` },
    el('option', { value: '' }, '自定义 / 选择编码预设'),
    ...encodingPresets.map((preset, index) =>
      el('option', { value: index }, preset.name),
    ),
  );
  /** Show the preset that matches the current gamut and gamma, if any. */
  const syncPreset = () => {
    const matched = encodingPresets.findIndex(
      (preset) =>
        preset.gamut === encoding.gamut && preset.gamma === encoding.gamma,
    );
    camera.value = matched < 0 ? '' : String(matched);
  };
  syncPreset();
  camera.addEventListener('change', () => {
    if (camera.value === '') return;
    const preset = encodingPresets[Number(camera.value)];
    encoding.gamut = preset.gamut;
    encoding.gamma = preset.gamma;
    renderInspector();
    updateEncoding();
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
  // The reference HLG OOTF includes BT.2020 luminance weighting.
  gamut.disabled = encoding.gamma === 'hlg';
  gamut.value = encoding.gamut;
  gamma.value = encoding.gamma;
  gamut.addEventListener('change', () => {
    encoding.gamut = gamut.value;
    syncPreset();
    updateEncoding();
  });
  gamma.addEventListener('change', () => {
    encoding.gamma = gamma.value as LutEncoding['gamma'];
    if (encoding.gamma === 'hlg') encoding.gamut = 'rec2020-linear';
    renderInspector();
    updateEncoding();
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
      updateEncoding();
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
      updateEncoding();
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
  const diagnosticsOpen = !!inspector.querySelector('#lut-diagnostics[open]');
  const content = el('div', { class: 'inspector-content model-inspector' });
  inspector.replaceChildren(content);
  if (target) {
    const source = getTarget(state.source)!;
    let route = `${source.name} → 线性光 / 必要白点适配 → ${target.name}`;
    if (source.id === target.id) route = `${source.name} → 相同通道编码`;
    else if (source.id === 'rec709' && target.id === 'ycbcr709')
      route = 'BT.709 OETF R′G′B′ → BT.709 矩阵 → 浮点全范围 Y′、Cb、Cr';
    else if (target.route.startsWith('源 → '))
      route = source.name + target.route.slice(1);
    else if (source.id === 'srgb') route = target.route;
    else if (target.id === 'ycbcr-srgb')
      route = `${source.name} → ${target.route}`;
    content.append(
      readings('样本读数', sampleInspector(), modelStatus),
      insight(modelHighlight),
      el(
        'details',
        { class: 'source-details conversion-details' },
        el('summary', {}, '转换细节 · XYZ 往返检查'),
        el('p', { class: 'english-title' }, `参考白：${target.white}`),
        el('p', { class: 'stage-description' }, target.description),
        el(
          'div',
          { class: 'route-note' },
          el('span', { class: 'eyebrow' }, '转换路径'),
          el('p', {}, route),
        ),
        el('p', { class: 'inspector-hint', id: 'plot-scale-note' }),
        conversionEvidence(state),
        el(
          'p',
          { class: 'inspector-hint' },
          `源 ${getTarget(state.source)!.name}，参考白 ${getTarget(state.source)!.white}。${samplingNote()}。保留目标坐标。编码限制可能造成往返损失，最终着色在 ${displayName} 中裁剪。`,
        ),
      ),
    );
  } else if (state.target === 'lut') {
    const file = el('input', { type: 'file', accept: '.cube', id: 'lut-file' });
    file.addEventListener('change', async () => {
      const selected = file.files?.[0];
      if (!selected) return;
      const request = ++lutRequest;
      file.value = '';
      lutFeedback.textContent = '正在读取 LUT…';
      try {
        const parsed = await readCubeFile(selected);
        if (request !== lutRequest) return;
        if (expectedLutHash && !parsed.sha256)
          throw new Error(
            '当前页面无法核验 SHA-256，请用 HTTPS 或 localhost 打开分享链接。',
          );
        if (expectedLutHash && expectedLutHash !== parsed.sha256)
          throw new Error(
            'SHA-256 与分享记录不符，未载入。请重选原文件，或解除指纹关联后导入其他版本。',
          );
        // Reattaching a shared file preserves the experiment's existing mix.
        lut = parsed;
        state.lutHash = parsed.sha256;
        lutFeedback.textContent = '';
        if (state.target === 'lut') {
          renderInspector();
          updateModel();
        }
        notify(
          `${expectedLutHash ? '指纹一致 · ' : ''}已加载 ${selected.name} · ${parsed.size}³ LUT`,
        );
      } catch (error) {
        if (request !== lutRequest) return;
        lutFeedback.textContent =
          error instanceof Error ? error.message : 'LUT 读取失败，请重试。';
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
      lutFeedback,
      expectedLutHash
        ? el(
            'div',
            { class: 'lut-binding' },
            el('span', {}, lut ? '已核对分享指纹' : '等待核对分享指纹'),
            button('解除指纹关联', () => {
              expectedLutHash = '';
              // A loaded file keeps its own fingerprint for export.
              if (!lut) state.lutHash = '';
              lutRequest++;
              lutFeedback.textContent = '';
              renderInspector();
            }),
          )
        : '',
      lutDiagnostics(state, lut, sampleSnapshot, pick) ?? '',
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
        '处理链：源 → 指定输入编码 → DOMAIN 钳制 → LUT → 指定输出解码 → 共同绘图空间。归一化全范围 RGB；不自动缩放视频合法范围，不推断文件的色彩空间。BT.1886 的 Y=1 对应各端白位。PQ 与 HLG 的 Y=1 对应 203 cd/m²，HLG 使用 BT.2020 基色与 1000 cd/m² 显示条件。',
      ),
    );
    const diagnostics =
      content.querySelector<HTMLDetailsElement>('#lut-diagnostics');
    if (diagnostics && diagnosticsOpen) diagnostics.open = true;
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
            updateOutput('stage');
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
    const working = el(
      'select',
      { id: 'look-space', 'aria-label': 'Look 处理空间' },
      ...lookSpaces.map((id) =>
        el('option', { value: id }, getTarget(id)!.name),
      ),
    );
    working.value = state.lookSpace;
    working.addEventListener('change', () => {
      state.lookSpace = lookSpaces[working.selectedIndex];
      // The common plot is an independent measuring instrument. A change
      // of processing coordinates should not move its reference axes.
      clearFigure();
      updateModel();
      renderInspector();
      inspector.querySelector<HTMLSelectElement>('#look-space')?.focus();
    });
    content.append(
      field('Look 处理空间', working),
      stages,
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
      sampleInspector(),
      insight(modelHighlight),
      el(
        'p',
        { class: 'inspector-hint' },
        `输入转换为 ${getTarget(state.lookSpace)!.name} 后处理并混合强度。教学算子使用线性对立轴，不模拟商业调色器的专有算法。`,
      ),
      el(
        'details',
        { class: 'source-details' },
        el('summary', {}, '阶段公式与范围'),
        el('p', { class: 'stage-description' }, definition.formula),
        el(
          'p',
          { class: 'inspector-hint' },
          `阶段按列表顺序执行。E 为工作空间的三通道算术平均值。${state.lookSpace === 'srgb' ? '沿用扩展 sRGB 处理。' : '混合后按场景线性 ±65504 限幅，导出保留原始值。'}`,
        ),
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
    lut = null;
    expectedLutHash = '';
    lutRequest++;
    lutFeedback.textContent = '';
    applyFigure(lastFigure);
    notify(`已恢复「${figureTitle(lastFigure.id)}」的默认设置`);
  },
  { icon: 'reset', class: 'button subtle' },
);
function colorOptions(models: ColorTarget[]) {
  const order = [
    '影视工作空间',
    '摄影机 Log',
    '摄影机线性',
    '视频信号',
    'HDR 显示编码',
  ];
  const groups = new Set([...order, ...models.map((m) => m.group)]);
  return [...groups].flatMap((group) => {
    const items = models.filter((m) => m.group === group);
    return items.length
      ? [
          el(
            'optgroup',
            { label: group },
            ...items.map((m) => el('option', { value: m.id }, m.name)),
          ),
        ]
      : [];
  });
}
const targetSelect = el(
  'select',
  { id: 'target', 'aria-label': '目标模型' },
  ...colorOptions(colorTargets),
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
  ...colorOptions(colorSources),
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
  ...commonPlots.map((id) =>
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
const peakSelect = el(
  'select',
  { id: 'hdr-peak', 'aria-label': 'PQ 采样峰值' },
  ...[1000, 4000, 10000].map((v) => el('option', { value: v }, v + ' cd/m²')),
);
const peakControl = field('PQ 采样峰值', peakSelect);
peakSelect.addEventListener('change', () => {
  state.hdrPeak = Number(peakSelect.value) as typeof state.hdrPeak;
  clearFigure();
  resample();
  if (['jzazbz', 'zcam', 'ictcp-pq'].includes(state.target))
    zoomMode = 'fit-pending';
  updateModel();
  renderInspector();
});
const section = volumeSection(state, () => sourceXyz[selectedPoint]);
section.mode.id = 'slice-mode';
section.mode.addEventListener('change', () => {
  const value = section.mode.value;
  state.slice = value === 'lightness' || value === 'hue' ? value : 'off';
  section.update(sourceXyz, outputXyz);
  if (!section.panel.hidden) section.panel.scrollIntoView({ block: 'nearest' });
});

const filter = createSampleFilter(state, sampleSnapshot);
function updateIsolation() {
  const previous = visible;
  visible = filter.update();
  // Re-fit only when the user enabled automatic framing. A manual zoom
  // remains fixed even if the selection becomes empty or changes on replay.
  if (zoomMode === 'fitted' && (previous || visible)) zoomMode = 'fit-pending';
}
filter.select.addEventListener('change', () => {
  state.isolation = filter.select.value as typeof state.isolation;
  updateIsolation();
  const first = visible?.indexOf(true) ?? -1;
  if (first >= 0 && !visible?.[selectedPoint]) selectedPoint = first;
  updateSample();
  draw();
});

const downloads = analysisDownloads({
  snapshot: () => ({
    ...sampleSnapshot(),
    sourcePositions,
    targetPositions,
    dotColors: targetDotColors(),
    state,
    lut,
    shareUrl: stateUrl(
      state,
      location.origin,
      selectedPoint + 1,
      displayOverride,
      presenting(),
    ),
  }),
  exportPlotData,
  sourcePlotModel,
  destinationPlotModel,
  axisScale,
  visibleOverlays,
  sharedFitZoom,
  notify,
  stopRotation,
});
const quickActions = el(
  'div',
  { class: 'volume-actions' },
  button(
    'LUT',
    () => {
      nav?.presentation.reveal();
      if (state.target !== 'lut') chooseTarget('lut');
      const file = inspector.querySelector<HTMLInputElement>('#lut-file')!;
      file.focus({ preventScroll: true });
      file.scrollIntoView({ block: 'nearest' });
    },
    { class: 'button subtle lut-trigger', icon: 'code' },
  ),
  plateButton(stopRotation, (surface) => {
    const graphic = downloads.plateImage(surface);
    if (!graphic) return;
    return {
      id: activeFigure?.id ?? 'volume',
      title: heading.textContent!,
      conditions: conditions.textContent!,
      readings: strip.values(),
      graphic,
      caption: caption.textContent!,
      credit: `Chromatic Volume · Color.js · ${getTarget(state.source)!.name} → ${getTarget(state.target)?.name ?? (state.target === 'lut' ? '3D LUT' : '自定义 Look')}`,
      notes:
        '图中距离受正交投影视角影响。被遮挡样本用虚线引出，编号色样为未加光照的点色。色差使用显示裁剪前的数值。',
    };
  }),
  downloads.trigger,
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
      peakControl,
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
      button('导出对比图', downloads.exportImage, {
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
const visualization = el(
  'section',
  { class: 'figure-stage visualization' },
  el(
    'div',
    { class: 'figure-heading' },
    el('div', { class: 'figure-title-row' }, heading, quickActions),
    conditions,
    reading,
  ),
  strip.element,
  canvasPair,
  legend,
  cameraControls,
  el(
    'div',
    { class: 'volume-tools' },
    advanced,
    el(
      'div',
      { class: 'analysis-strip' },
      field('筛选', filter.select),
      filter.status,
      field('切片', section.mode),
    ),
  ),
  section.panel,
);
const lab = el('section', {
  id: 'lab',
  class: 'lab figure-lab volume-lab',
  'aria-label': '色体积',
});
function exportPlotData() {
  const data = volumeData();
  const selection = filter.forPng();
  for (const panel of data) panel.visible = selection.mask;
  return { data, ...selection };
}
export function mountLab(
  figureId: string | null,
  defaults: Pick<LabState, 'lookSpace' | 'hdrPeak'> | null = null,
) {
  // The preset list is module-global and stays immutable across experiments.
  const figures = defaults
    ? volumeFigures.map((figure): VolumeFigure => {
        const preset = { ...figure.state, ...defaults };
        if (figure.id === 'look') {
          preset.source = defaults.lookSpace;
          preset.plot = defaults.lookSpace;
        }
        return { ...figure, state: preset };
      })
    : volumeFigures;
  const figureOf = (id: string | null) =>
    figures.find((figure) => figure.id === id);
  const initialFigure = restored
    ? null
    : (figureOf(figureId) ?? volumeFigures[0]);
  // A shared state has no figure; it opens in the stage of the perceptual spaces.
  stage = figureId ? (findFigure(figureId)?.stage ?? 'grade') : 'grade';
  nav = figureNav(
    stage,
    (entry) => entry.module === 'volume',
    (id) => applyFigure(figureOf(id)!, true),
  );
  quickActions.prepend(nav.presentation.options);
  lab.append(
    nav.header,
    el(
      'div',
      { class: 'figure-workspace' },
      el(
        'aside',
        { class: 'target-sidebar', 'aria-label': '图例列表' },
        nav.list,
      ),
      visualization,
      inspector,
    ),
    downloads.feedback,
    downloads.dialog,
  );
  root.replaceChildren(el('main', { class: 'workbench-page' }, lab), toast);
  if (initialFigure) applyFigure(initialFigure);
  else {
    resample();
    syncCompareSelect();
    renderFigures();
    renderOverlayControls();
    updateModel();
    renderInspector();
    renderDisplayControls();
  }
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
  if (shared && !restored)
    notify('分享参数无效，已恢复 DWG / Intermediate → ACEScct。');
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
    section.destroy();
    cancelAnimationFrame(animationFrame);
  });
}
