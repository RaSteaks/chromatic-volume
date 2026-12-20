import { encodingReady } from './color-management';
import { button, el } from './dom';
import { readoutTable } from './figures/plot';
import type { CubeLut } from './lut';
import type { LabState } from './model';
import { oklabSamples, type ColorSamples } from './sample-analysis';

const nodeReports = new WeakMap<CubeLut, ReturnType<typeof scanNodes>>();

// .cube advances R first. Never compare the end of one row with the start
// of another. Each slope follows just its own axis with the other inputs fixed.
function scanNodes(lut: CubeLut) {
  const belowZero = [0, 0, 0];
  const aboveOne = [0, 0, 0];
  const reversed = [0, 0, 0];
  const endpointPlateaus = [0, 0, 0];
  const strides = [1, lut.size, lut.size ** 2];
  const tolerance = 1e-7;
  for (let i = 0; i < lut.data.length; i++) {
    for (let axis = 0; axis < 3; axis++) {
      const value = lut.data[i][axis];
      if (value < -tolerance) belowZero[axis]++;
      if (value > 1 + tolerance) aboveOne[axis]++;
      const stride = strides[axis];
      if (Math.floor(i / stride) % lut.size === 0) continue;
      const previous = lut.data[i - stride][axis];
      if (previous - value > tolerance) reversed[axis]++;
      if (
        (Math.abs(value) <= tolerance && Math.abs(previous) <= tolerance) ||
        (Math.abs(value - 1) <= tolerance &&
          Math.abs(previous - 1) <= tolerance)
      )
        endpointPlateaus[axis]++;
    }
  }
  return {
    belowZero,
    aboveOne,
    reversed,
    endpointPlateaus,
    edgesPerAxis: lut.size ** 2 * (lut.size - 1),
    tolerance,
  };
}

export function lutNodeReport(lut: CubeLut) {
  // Source density, interpolation and the blend slider never change the file.
  const cached = nodeReports.get(lut);
  if (cached) return cached;
  const report = scanNodes(lut);
  nodeReports.set(lut, report);
  return report;
}

export function lutSampleReport(colors: ColorSamples) {
  const source = oklabSamples(colors.sourceColors);
  const output = oklabSamples(colors.outputColors);
  let maxGrayChroma: { value: number; sample: number } | null = null;
  let maxHueDegrees: { value: number; sample: number } | null = null;
  let grayCount = 0;
  let hueCount = 0;
  const minChroma = 0.01;
  for (const [i, input] of colors.samples.entries()) {
    const after = output[i];
    if (!after.every(Number.isFinite)) continue;
    const chroma = Math.hypot(after[1], after[2]);
    if (input[0] === input[1] && input[1] === input[2]) {
      grayCount++;
      if (!maxGrayChroma || chroma > maxGrayChroma.value)
        maxGrayChroma = { value: chroma, sample: i + 1 };
      continue;
    }
    // Compare the shortest angular distance after decoding and blending,
    // before screen clipping. Hue is unstable near the neutral axis.
    if (chroma < minChroma) continue;
    const before = source[i];
    if (
      !before.every(Number.isFinite) ||
      Math.hypot(before[1], before[2]) < minChroma
    )
      continue;
    const angle =
      Math.atan2(after[2], after[1]) - Math.atan2(before[2], before[1]);
    const degrees =
      (Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) * 180) / Math.PI;
    hueCount++;
    if (!maxHueDegrees || degrees > maxHueDegrees.value)
      maxHueDegrees = { value: degrees, sample: i + 1 };
  }
  return { maxGrayChroma, grayCount, maxHueDegrees, hueCount, minChroma };
}

export function lutDiagnostics(
  state: LabState,
  lut: CubeLut | null,
  colors: () => ColorSamples,
  pick: (index: number) => void,
) {
  const fingerprint = el(
    'p',
    { class: 'inspector-hint' },
    state.lutHash
      ? el(
          'code',
          { style: 'overflow-wrap:anywhere' },
          `SHA-256 ${state.lutHash}`,
        )
      : '当前页面无法生成 SHA-256。用 HTTPS 或 localhost 打开可核验文件。',
  );
  if (!lut) return state.lutHash ? fingerprint : null;

  const nodeSummary = el('p', { class: 'inspector-hint' });
  const current = el('div');
  const panel = el(
    'details',
    { id: 'lut-diagnostics', class: 'source-details' },
    el('summary', {}, 'LUT 诊断与文件指纹'),
    current,
    nodeSummary,
    el(
      'p',
      { class: 'inspector-hint' },
      '沿同名输入轴逐步增加，输出下降记为反转。相邻输出同为 0 或同为 1 记为边界平台，提示可能裁剪。扩展范围和创意处理也可能产生这些读数。',
    ),
    el(
      'dl',
      { class: 'figure-provenance' },
      el('dt', {}, '独立对照'),
      el('dd', {}, 'Colour Science 0.4.4 · 以下为参考样本的历史最大绝对误差。'),
      el('dt', {}, '插值'),
      el('dd', {}, '三线性与四面体共 804 例 · 3.34×10⁻¹⁶'),
      el('dt', {}, '处理链'),
      el(
        'dd',
        {},
        '相机编码 → 非线性 LUT → BT.1886 → XYZ 混合，360 例 · 1.43×10⁻¹¹',
      ),
      el('dt', {}, '范围'),
      el(
        'dd',
        {},
        '仅覆盖参考表及对应编码。当前文件与调色软件的输出一致性需另行核对。',
      ),
    ),
    fingerprint,
  );

  function locate(label: string, sample: number) {
    const jump = button(`#${sample}`, () => pick(sample - 1));
    jump.setAttribute('aria-label', `定位${label}采样点 #${sample}`);
    return jump;
  }
  const refresh = () => {
    if (!panel.open || !panel.isConnected) return;
    // Scanning all 65³ nodes can wait until the report is actually visible.
    if (!nodeSummary.hasChildNodes()) {
      const nodes = lutNodeReport(lut);
      nodeSummary.textContent = `原表每通道 ${lut.data.length} 个节点、${nodes.edgesPerAxis} 段同轴边。容差 10⁻⁷。`;
      nodeSummary.after(
        readoutTable(
          ['输出', 'R', 'G', 'B'],
          [
            ['低于 0', ...nodes.belowZero.map(String)],
            ['高于 1', ...nodes.aboveOne.map(String)],
            ['局部反转', ...nodes.reversed.map(String)],
            ['边界平台', ...nodes.endpointPlateaus.map(String)],
          ],
        ),
      );
    }
    if (!encodingReady(state.lutInput) || !encodingReady(state.lutOutput)) {
      current.replaceChildren(
        el(
          'p',
          { class: 'inspector-hint' },
          '指定输入和输出编码后可分析灰轴与色相。',
        ),
      );
      return;
    }
    const report = lutSampleReport(colors());
    const gray = report.maxGrayChroma;
    const hue = report.maxHueDegrees;
    current.replaceChildren(
      readoutTable(
        ['当前强度', '最大值', '定位'],
        [
          [
            '灰轴 C',
            gray ? gray.value.toFixed(5) : '—',
            gray ? locate('灰轴最大色度', gray.sample) : '—',
          ],
          [
            '|Δh|',
            hue ? `${hue.value.toFixed(2)}°` : '—',
            hue ? locate('最大色相偏移', hue.sample) : '—',
          ],
        ],
      ),
      el(
        'p',
        { class: 'inspector-hint' },
        `当前强度 · Oklab，显示裁剪前。灰轴取 ${report.grayCount} 个源等码值样本的输出色度。色相比较两端 C ≥ ${report.minChroma} 的 ${report.hueCount} 个彩色样本，取最短角距。含扩展坐标，仅反映当前采样。`,
      ),
    );
  };
  panel.addEventListener('toggle', refresh);
  panel.addEventListener('lutchange', refresh);
  return panel;
}

// Only the mounted, open inspector needs a live Oklab scan during scrubbing.
export function updateLutDiagnostics() {
  document
    .querySelector('#lut-diagnostics[open]')
    ?.dispatchEvent(new Event('lutchange'));
}
