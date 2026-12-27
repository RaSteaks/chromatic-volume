import { displayName, toDisplay } from './display';
import { el } from './dom';
import type { LabState } from './model';
import type { SampleSnapshot } from './sample-analysis';
import { getTarget } from './targets';

type Isolation = LabState['isolation'];
export function createSampleFilter(
  state: LabState,
  read: () => SampleSnapshot,
) {
  const select = el('select', { id: 'isolation', 'aria-label': '三维点筛选' });
  const status = el('span', { class: 'isolation-status mono', role: 'status' });
  const labels: Record<Isolation, string> = {
    all: '全部样本',
    negative: `${displayName} 负通道`,
    'target-negative': '目标 RGB 负通道',
    display: `超出 ${displayName}`,
    loss: '目标转换损失',
    domain: 'LUT 输入钳制',
    hdr: '色貌与 HDR 模型域外',
  };
  for (const [value, label] of Object.entries(labels))
    select.append(el('option', { value }, label));

  function update() {
    const data = read();
    const target = getTarget(state.target);
    // A negative log code may represent positive light. Opponent coordinates
    // have signed axes by definition and do not belong in this filter.
    let targetLabel = '目标 RGB 负通道';
    if (target?.kind === 'log') targetLabel = `${target.name} 负码值`;
    if (state.target === 'stages') targetLabel = '工作空间负通道';
    if (state.target === 'lut') targetLabel = 'LUT 原始输出负通道';
    labels['target-negative'] = targetLabel;
    const available: Record<Isolation, boolean> = {
      all: true,
      negative: true,
      'target-negative':
        !target || target.kind === 'rgb' || target.kind === 'log',
      display: true,
      loss: !!target,
      domain: state.target === 'lut',
      hdr: !!data.appearanceModels,
    };
    for (const option of select.options) {
      const key = option.value as Isolation;
      if (option.textContent !== labels[key]) option.textContent = labels[key];
      option.hidden = !available[key];
      option.disabled = !available[key];
    }
    if (!available[state.isolation]) state.isolation = 'all';
    select.value = state.isolation;
    select.disabled = !data.outputColors.length;
    // A shared LUT may not be reattached yet. Its filter remains selected.
    const mask = select.disabled
      ? undefined
      : visibleSamples(state.isolation, data);
    status.textContent = mask
      ? `${mask.filter(Boolean).length} / ${mask.length}`
      : '';
    return mask;
  }

  function forPng() {
    const data = read();
    const { visible, selectedPoint } = data;
    const pinned = state.pinned === null ? null : state.pinned - 1;
    const domainOnly = state.exportSamples === 'in-domain';
    let count = 0,
      clipped = 0,
      losses = 0,
      clamped = 0;
    let filtered = 0,
      outside = 0,
      omitted = 0;
    // Keep original IDs across both canvases. Count overlapping exclusions
    // once in the totals, but report both reasons for an individual sample.
    const mask = data.outsideDisplay.map((out, i) => {
      if (data.outsideAppearanceDomain[i]) outside++;
      if (visible?.[i] === false) {
        filtered++;
        return false;
      }
      if (domainOnly && data.outsideAppearanceDomain[i]) {
        omitted++;
        return false;
      }
      count++;
      if (out) clipped++;
      if (data.conversionLoss[i]) losses++;
      if (data.domainClipped[i]) clamped++;
      return true;
    });
    const sampleLabel = (i: number) => {
      const reasons = [];
      if (visible?.[i] === false) reasons.push('筛选隐藏');
      if (domainOnly && data.outsideAppearanceDomain[i]) reasons.push('域外');
      return (
        `#${i + 1}` +
        (reasons.length ? `（${reasons.join('、')}，未绘制）` : '')
      );
    };
    const selectionNote =
      pinned === null
        ? `选中 ${sampleLabel(selectedPoint)}`
        : `A ${sampleLabel(pinned)} · B ${sampleLabel(selectedPoint)}`;
    const domainNote = outside
      ? ` · ${outside} 点超出 ${data.appearanceModels} 输入域`
      : '';
    let sampleNote = `完整点阵${domainNote}`;
    if (visible) {
      sampleNote = `筛选 · ${labels[state.isolation]} · ${count}/${mask.length} · 筛选隐藏 ${filtered} 点`;
      if (omitted) sampleNote += ` · 另省略 ${omitted} 个域外样本`;
      if (outside) sampleNote += ` · 完整点阵${domainNote}`;
    } else if (omitted) {
      sampleNote = `${data.appearanceModels} 域内 ${count}/${mask.length} · 已省略 ${omitted} 个域外样本`;
    }
    return {
      mask,
      selected: mask[selectedPoint] ? selectedPoint : null,
      pinned,
      clipped,
      losses,
      clamped,
      count,
      sampleNote,
      selectionNote,
    };
  }
  return { select, status, update, forPng };
}

function visibleSamples(isolation: Isolation, data: SampleSnapshot) {
  switch (isolation) {
    case 'all':
      return undefined;
    case 'negative':
      return data.outputColors.map((rgb) =>
        toDisplay(rgb).some((c) => c < -1e-7),
      );
    case 'target-negative':
      return data.targetCoordinates.map((rgb) => rgb.some((c) => c < -1e-7));
    case 'display':
      return data.outsideDisplay;
    case 'loss':
      return data.conversionLoss;
    case 'domain':
      return data.domainClipped;
    case 'hdr':
      return data.outsideAppearanceDomain;
  }
}
