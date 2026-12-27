import {
  canvasSettings,
  displayChannels,
  displayGamut,
  displayName,
  toDisplay,
} from './display';
import type { PlateSurface } from './plate-source';
import { csvRecovery } from './csv-recovery';
import { csvFile, type CsvRow } from './csv';
import { button, el } from './dom';
import type { CubeLut } from './lut';
import { lutNodeReport, lutSampleReport } from './lut-diagnostics';
import { applyStage, clamp, MAX_ZOOM, type LabState, type Vec3 } from './model';
import type { Overlay } from './overlays';
import {
  sampleColorimetry,
  sampleDifference,
  sampleReferences,
  type SampleSnapshot,
} from './sample-analysis';
import { HDR_REFERENCE_WHITE_NITS } from './science/transfer';
import {
  convertColor,
  getTarget,
  sourceRange,
  type ColorTarget,
} from './targets';
import { VolumeView, type VolumeData } from './volume';

interface Experiment extends SampleSnapshot {
  sourcePositions: Vec3[];
  targetPositions: Vec3[];
  dotColors: Vec3[];
  state: LabState;
  lut: CubeLut | null;
  shareUrl: string;
}

interface ExportPlot {
  data: [VolumeData, VolumeData];
  selected: number | null;
  pinned: number | null;
  clipped: number;
  losses: number;
  clamped: number;
  count: number;
  sampleNote: string;
  selectionNote: string;
}

interface ExportControls {
  snapshot: () => Experiment;
  exportPlotData: () => ExportPlot;
  sourcePlotModel: () => ColorTarget;
  destinationPlotModel: () => ColorTarget | undefined;
  axisScale: (model: ColorTarget) => { english: string };
  visibleOverlays: (model?: ColorTarget) => Overlay[];
  sharedFitZoom: (
    panels: VolumeView[],
    data: VolumeData[],
    limit: number,
  ) => number;
  notify: (message: string) => void;
  stopRotation: () => void;
}

function comparisonModel(state: LabState) {
  // Looks always use a common plot, which suppresses any saved comparison.
  return state.plot === 'native' ? getTarget(state.compare) : undefined;
}

function sampleRows(
  experiment: Experiment,
  difference: ReturnType<typeof sampleDifference>,
) {
  const state = experiment.state;
  const target = getTarget(state.target);
  const compare = comparisonModel(state);
  const plot = state.plot !== 'native' ? getTarget(state.plot) : undefined;
  const lut = state.target === 'lut' ? experiment.lut : null;
  const rgb = ['R', 'G', 'B'];
  const axes = ['x', 'y', 'z'];
  const ref = sampleReferences(state);
  const [low, high] = sourceRange(state.source, state.hdrPeak);

  // Keep the original lattice IDs and values, including out-of-domain points.
  // Visibility and model validity are independent, machine-readable flags.
  return experiment.samples.map((sample, i) => {
    const row: CsvRow = {
      sample: i + 1,
      selected: i === experiment.selectedPoint,
      pinned: i + 1 === state.pinned,
      visible: experiment.visible?.[i] ?? true,
      source: state.source,
      source_min: low,
      source_max: high,
      source_peak_cd_m2:
        state.source === 'rec2100-pq'
          ? state.hdrPeak
          : state.source === 'rec2100-hlg'
            ? 1000
            : null,
      hdr_reference_white_cd_m2: ref.hdr ? HDR_REFERENCE_WHITE_NITS : null,
      source_reference_white_cd_m2: ref.source,
      output_reference_white_cd_m2: ref.output,
      target: state.target,
      plot: state.plot,
      [target ? 'morph' : 'strength']: state.strength,
      display: displayGamut,
      dot_color_source: !target && state.preserve ? 'input' : 'output',
      dot_shading: state.flatColors ? 'flat' : 'shaded',
      outside_display: experiment.outsideDisplay[i],
      outside_hdr_domain: experiment.outsideAppearanceDomain[i] ?? null,
      conversion_loss: experiment.conversionLoss[i] ?? null,
    };
    const add = (prefix: string, point: number[], channels = rgb) => {
      channels.forEach((name, channel) => {
        const value = point[channel];
        row[`${prefix}_${name}`] = Number.isFinite(value) ? value : null;
      });
    };
    add('source', sample);
    if (compare)
      add(
        `compare_${compare.id}`,
        convertColor(sample, compare, state.source),
        compare.channels,
      );
    if (lut) {
      row.interpolation = state.interpolation;
      for (const [name, encoding] of [
        ['lut_input', state.lutInput],
        ['lut_output', state.lutOutput],
      ] as const) {
        row[name + '_gamut'] = encoding.gamut;
        row[name + '_transfer'] = encoding.gamma;
        const hdrSignal = encoding.gamma === 'hlg' || encoding.gamma === 'pq';
        row[name + '_reference_white_cd_m2'] = hdrSignal
          ? HDR_REFERENCE_WHITE_NITS
          : null;
        row[name + '_peak_cd_m2'] = encoding.gamma === 'hlg' ? 1000 : null;
        row[name + '_black_cd_m2'] =
          encoding.gamma === 'bt1886' ? encoding.black : null;
        row[name + '_white_cd_m2'] =
          encoding.gamma === 'bt1886' ? encoding.white : null;
      }
      row.lut_sha256 = state.lutHash;
      row.domain_clamped = experiment.domainClipped[i];
      const input = experiment.lutInputs[i];
      add('lut_input', input);
      add(
        'lut_lookup',
        input.map((value, axis) => clamp(value, lut.min[axis], lut.max[axis])),
      );
      // The table returns encoded RGB. The rendered output includes the XYZ
      // mix, which can differ from the raw table result even in the same gamut.
      add('lut_output_raw', experiment.targetCoordinates[i]);
      add('lut_decode_input', experiment.lutDecodeInputs[i]);
      row.lut_output_limited =
        experiment.lutDecodeInputs[i] !== experiment.targetCoordinates[i];
    } else if (state.target === 'stages') {
      let current = experiment.stageInputs[i];
      row.stage_space = state.lookSpace;
      add('stage_input', current);
      if (state.lookSpace === 'srgb') add('stage_input_srgb', current);
      add('stage_mixed', experiment.stageMixed[i]);
      add('stage_output', experiment.targetCoordinates[i]);
      row.stage_limited =
        experiment.stageMixed[i] !== experiment.targetCoordinates[i];
      for (const stage of state.stages) {
        current = applyStage(current, stage);
        add(`stage_${stage.id}`, current);
      }
    } else {
      add('target', experiment.targetCoordinates[i], target!.channels);
    }
    if (plot) {
      add(
        'plot_input',
        convertColor(sample, plot, state.source),
        plot.channels,
      );
      // LUT mixing happens in XYZ. Match the drawing path exactly, including
      // for a nonzero black level and a partial-strength LUT.
      let endpoint: Vec3;
      if (target)
        endpoint = convertColor(
          experiment.targetCoordinates[i],
          plot,
          target.id,
        );
      else if (lut)
        endpoint = convertColor(experiment.outputXyz[i], plot, 'xyz-d65');
      else
        endpoint = convertColor(
          experiment.targetCoordinates[i],
          plot,
          state.lookSpace,
        );
      add('plot_endpoint', endpoint, plot.channels);
    }
    // These are actual pre-camera plotting positions, not tristimulus values.
    // A morph frame may have no scientific coordinate system of its own.
    add('left_position', experiment.sourcePositions[i], axes);
    add('right_position', experiment.targetPositions[i], axes);
    add('output_srgb', experiment.outputColors[i]);
    const measurement = sampleColorimetry(
      experiment.sourceXyz[i],
      experiment.outputXyz[i],
    );
    for (const [prefix, stimulus] of [
      ['source', measurement.input],
      ['output', measurement.output!],
    ] as const) {
      add(`${prefix}_xyz_d65`, stimulus.xyz, ['X', 'Y', 'Z']);
      const white = ref[prefix];
      row[prefix + '_y_cd_m2'] =
        white && stimulus.xyz[1] >= 0 ? stimulus.xyz[1] * white : null;
      row[`${prefix}_chromaticity`] = stimulus.status;
      row[`${prefix}_xy_d65_x`] = stimulus.xy?.[0] ?? null;
      row[`${prefix}_xy_d65_y`] = stimulus.xy?.[1] ?? null;
      row[`${prefix}_u_prime`] = stimulus.uv?.[0] ?? null;
      row[`${prefix}_v_prime`] = stimulus.uv?.[1] ?? null;
    }
    row.delta_uv_prime = measurement.deltaUv;
    if (difference) {
      const pair = i === experiment.selectedPoint ? difference : null;
      row.ab_input_delta_e_00 = pair?.input?.deltaE2000 ?? null;
      row.ab_input_delta_e_ok = pair?.input?.deltaEOK ?? null;
      row.ab_output_delta_e_00 = pair?.output?.deltaE2000 ?? null;
      row.ab_output_delta_e_ok = pair?.output?.deltaEOK ?? null;
      if (ref.hdr) {
        row.ab_input_delta_e_itp = pair?.inputITP ?? null;
        row.ab_output_delta_e_itp = pair?.outputITP ?? null;
      }
    }
    add('display_unclipped', toDisplay(experiment.outputColors[i]));
    add('display_8bit', displayChannels(experiment.outputColors[i]));
    add('right_dot_8bit', displayChannels(experiment.dotColors[i]));
    return row;
  });
}

function experimentFile(experiment: Experiment, format: 'csv' | 'json') {
  const difference = sampleDifference(
    experiment.state,
    experiment.selectedPoint,
    experiment,
  );
  const rows = sampleRows(experiment, difference);
  if (format === 'csv') {
    rows.forEach((row, i) => {
      row.replay_url = i === 0 ? experiment.shareUrl : '';
    });
    return csvFile(rows);
  }

  const lut = experiment.state.target === 'lut' ? experiment.lut : null;
  const data = {
    version: 1,
    replayUrl: experiment.shareUrl,
    selectedSample: experiment.selectedPoint + 1,
    display: displayGamut,
    settings: {
      ...experiment.state,
      lutHash: lut ? experiment.state.lutHash : '',
    },
    analysis: {
      visibleSamples: experiment.visible?.flatMap((show, i) =>
        show ? [i + 1] : [],
      ),
      domainClipped: experiment.domainClipped,
      difference,
    },
    lut: lut && {
      name: lut.name,
      size: lut.size,
      min: lut.min,
      max: lut.max,
      sha256: experiment.state.lutHash || null,
      nodes: lutNodeReport(lut),
      samples: lutSampleReport(experiment),
    },
    rows,
  };
  return new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
}

function comparisonImage(
  controls: ExportControls,
  experiment: Experiment,
  plot: ExportPlot,
  createSurface: PlateSurface = (width, height) =>
    el('canvas', { width, height }),
) {
  const state = experiment.state;
  const source = getTarget(state.source)!;
  const target = getTarget(state.target);
  const canvas = createSurface(1600, 900);
  const ctx = canvas.getContext('2d', canvasSettings)!;
  ctx.fillStyle = '#161616';
  ctx.fillRect(0, 0, 1600, 900);
  ctx.fillStyle = '#efefef';
  ctx.font = '24px sans-serif';
  const compared = comparisonModel(state);
  ctx.fillText(
    compared ? `COMPARE: ${compared.name}` : `SOURCE: ${source.name}`,
    40,
    55,
  );
  ctx.fillText(
    `TARGET: ${target?.name ?? (state.target === 'lut' ? experiment.lut!.name : 'Custom Look')}`,
    840,
    55,
  );
  const sourcePlot = controls.sourcePlotModel();
  const rightPlot = controls.destinationPlotModel();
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
  const camera = { ...state };
  const panels = plot.data.map(() => {
    const surface = createSurface(740, 640);
    return new VolumeView(surface, camera);
  });
  const omitted = experiment.samples.length - plot.count;
  // An all-points fit in the live view may be orders of magnitude too small
  // for the physical subset. Frame that subset afresh at export resolution.
  camera.zoom = controls.sharedFitZoom(
    panels,
    plot.data,
    omitted ? MAX_ZOOM : state.zoom,
  );
  panels.forEach((panel, i) => {
    panel.draw(plot.data[i], plot.selected, plot.pinned);
    const x = 40 + i * 800;
    ctx.drawImage(panel.canvas, x, 92);
    controls
      .visibleOverlays(i === 0 ? sourcePlot : rightPlot)
      .forEach((overlay, j) => {
        ctx.fillStyle = overlay.color;
        ctx.fillRect(x, 751 + 22 * j, 16, 2);
        ctx.fillStyle = '#efefef';
        ctx.fillText(overlay.name, x + 24, 756 + 22 * j, 695);
      });
  });
  if (state.target === 'lut') {
    const label = (encoding: LabState['lutInput']) => {
      const name = `${encoding.gamut} / ${encoding.gamma}`;
      if (encoding.gamma === 'bt1886')
        return `${name} / black ${encoding.black}, white ${encoding.white} cd/m²`;
      if (encoding.gamma === 'pq') return name + ' / reference white 203 cd/m²';
      if (encoding.gamma === 'hlg')
        return name + ' / reference white 203 cd/m², peak 1000 cd/m²';
      return name;
    };
    ctx.font = '13px sans-serif';
    ctx.fillText(`LUT IN: ${label(state.lutInput)}`, 40, 810);
    ctx.fillText(`LUT OUT: ${label(state.lutOutput)}`, 840, 810);
  }
  ctx.font = '13px sans-serif';
  const leftScale = controls.axisScale(sourcePlot).english;
  const rightScale = rightPlot
    ? controls.axisScale(rightPlot).english
    : 'Transition (no numeric axes)';
  const axisMode =
    leftScale === rightScale
      ? rightScale
      : `left ${leftScale}, right ${rightScale}`;
  const colorMode =
    !target && state.preserve ? 'Input tracking' : 'Actual output';
  const metadata = [
    `CANVAS: ${displayName}`,
    ...(state.source === 'rec2100-pq'
      ? [`PQ peak: ${state.hdrPeak} cd/m²`]
      : []),
    ...(state.target === 'stages'
      ? [`WORKING: ${getTarget(state.lookSpace)!.name}`]
      : []),
    `AXES: ${axisMode}`,
    `DOTS: ${state.flatColors ? 'Flat' : 'Shaded'}`,
    `COLORS: ${colorMode}`,
  ];
  if (state.target === 'lut')
    metadata.push(state.interpolation, `DOMAIN clamped: ${plot.clamped}`);
  if (state.target === 'lut' && state.lutHash)
    metadata.push(`SHA-256: ${state.lutHash}`);
  if (target) metadata.push(`Color loss: ${plot.losses}`);
  ctx.fillText(metadata.join(' | '), 40, 835, 1520);
  ctx.fillStyle = '#a3a3a3';
  ctx.font = '16px sans-serif';
  ctx.fillText(
    `${plot.count} ${source.name} samples | ${target ? 'Plot morph' : 'Look strength'}: ${Math.round(state.strength * 100)}% | ${target?.white ?? 'RGB response'}`,
    40,
    865,
  );
  ctx.font = '13px sans-serif';
  ctx.fillText(
    `${plot.sampleNote} · 两侧共用缩放 · ${plot.selectionNote} · 图中 ${plot.clipped} 个输出点超出 ${displayName} 显示范围`,
    40,
    887,
    1520,
  );
  return canvas;
}

type Format = 'png' | 'csv' | 'json';

export function analysisDownloads(controls: ExportControls) {
  const feedback = el('div', {
    class: 'export-feedback',
    role: 'status',
    hidden: true,
  });
  const dialog = el('dialog', {
    class: 'download-dialog',
    'aria-label': '导出实验',
  });
  let previousUrl = '';
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted && previousUrl) URL.revokeObjectURL(previousUrl);
  });

  // Sandboxed pages can silently block downloads. Keep the file and its
  // matching replay link available for a retry until the next export.
  function offerFile(file: Blob, format: Format, experiment: Experiment) {
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    previousUrl = URL.createObjectURL(file);
    const label = format.toUpperCase();
    const image = format === 'png';
    const download = el(
      'a',
      {
        href: previousUrl,
        class: 'button',
        download: `chromatic-volume.${format}`,
      },
      `下载 ${label}`,
    );
    feedback.hidden = false;
    feedback.replaceChildren(
      el(
        'p',
        {},
        image
          ? '对比图已生成。如果下载未开始，可重试下载或独立打开后导出。导入的 LUT 文件需要重新选择。'
          : `已生成全部 ${experiment.samples.length} 点的数据。visible 标记筛选结果，空值表示未定义或不适用。`,
        !image && experiment.state.target === 'lut'
          ? '复现时请重选原 LUT。'
          : '',
      ),
      download,
      ...(format === 'csv' ? [csvRecovery(file)] : []),
      el(
        'a',
        {
          href: experiment.shareUrl,
          class: 'button',
          target: '_blank',
          rel: 'noopener',
        },
        image ? '独立打开后导出' : '打开实验链接',
      ),
    );
    download.click();
    controls.notify(image ? '对比图已生成' : `${label} 数据已生成`);
  }

  function exportFile(format: Format) {
    if (dialog.open) dialog.close();
    const experiment = controls.snapshot();
    if (!experiment.outputColors.length) {
      controls.notify(
        format === 'png'
          ? '请先导入 LUT 并指定输入输出色域和 Gamma。'
          : '请先加载 LUT 并指定两端的色域和 Gamma。',
      );
      return;
    }
    if (format !== 'png') {
      offerFile(experimentFile(experiment, format), format, experiment);
      return;
    }

    const plot = controls.exportPlotData();
    if (!plot.count) {
      controls.notify(
        '没有符合当前筛选和 PNG 样本范围的点。请调整筛选或高级设置。',
      );
      return;
    }
    const canvas = comparisonImage(controls, experiment, plot);
    canvas.toBlob((blob) => {
      if (!blob) {
        controls.notify('图像导出失败，请重试。');
        return;
      }
      offerFile(blob, format, experiment);
    });
  }

  const exportImage = () => exportFile('png');
  const replay = el(
    'a',
    { class: 'button', target: '_blank', rel: 'noopener' },
    '打开实验链接',
  );
  const linkField = el('input', {
    type: 'text',
    readonly: true,
    'aria-label': '实验链接',
    hidden: true,
  });
  const copyStatus = el('p', { class: 'inspector-hint', role: 'status' });
  const copyLink = button('复制链接', async () => {
    try {
      await navigator.clipboard.writeText(replay.href);
      copyStatus.textContent = '已复制实验链接。';
    } catch {
      linkField.hidden = false;
      linkField.value = replay.href;
      linkField.select();
      copyStatus.textContent = '自动复制不可用，已选中链接，可手动复制。';
    }
  });
  const trigger = button(
    '导出',
    () => {
      controls.stopRotation();
      replay.href = controls.snapshot().shareUrl;
      linkField.hidden = true;
      copyStatus.textContent = '';
      dialog.showModal();
    },
    { class: 'button subtle export-trigger', icon: 'download' },
  );
  dialog.append(
    el(
      'div',
      { class: 'download-title' },
      el('h2', {}, '导出实验'),
      button('关闭', () => dialog.close(), { class: 'button subtle' }),
    ),
    el(
      'p',
      { class: 'inspector-hint' },
      'PNG 保留当前三维筛选和高级设置中的 HDR 样本范围。数据文件保留全部样本，visible 列标记三维筛选结果。',
    ),
    el(
      'div',
      { class: 'download-options' },
      button('PNG 对比图', exportImage),
      ...(['csv', 'json'] as const).map((format) =>
        button(`导出 ${format.toUpperCase()}`, () => exportFile(format), {
          class: 'button subtle',
        }),
      ),
    ),
    el(
      'p',
      { class: 'inspector-hint' },
      '实验链接记录当前取样、切片和处理参数。支持 SHA-256 时链接会保留 LUT 文件指纹，复现时需重新选择原文件。',
    ),
    el('div', { class: 'download-links' }, copyLink, replay),
    linkField,
    copyStatus,
  );
  function plateImage(surface: PlateSurface) {
    const experiment = controls.snapshot();
    if (!experiment.outputColors.length) {
      controls.notify('请先载入 LUT 并指定输入与输出。');
      return;
    }
    const plot = controls.exportPlotData();
    if (!plot.count) {
      controls.notify('没有符合当前筛选与导出范围的样本。');
      return;
    }
    return comparisonImage(controls, experiment, plot, surface);
  }
  return { trigger, dialog, feedback, exportImage, plateImage };
}
