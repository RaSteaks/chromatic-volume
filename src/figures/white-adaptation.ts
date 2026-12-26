import Color from 'colorjs.io';
import { displayName, inDisplay } from '../display';
import { el } from '../dom';
import type { Vec3 } from '../model';
import type { FigureDef } from './page';
import {
  axes,
  createCanvas,
  css,
  formatReadout,
  frame,
  INK,
  label,
  readoutTable,
  segmented,
  step,
  ticks,
} from './plot';

export const whiteAdaptation: FigureDef = {
  id: 'white-adaptation',
  grade: 'reference',
  conditions: '线性 Rec.709 · D65 → D50 · Bradford 完全适应 · 参考白 Y = 1',
  reading:
    '方块和圆圈是同一输入的两种 D50 解读。图上每格 5 个 a* 或 b* 单位，视窗跟随样本平移。下方三块色样送到同一显示空间。',
  highlight:
    '对 18% 中性灰做 Bradford 适配，灰块在 D50 下仍落在中性轴。直接用 D50 白点解读原来的 XYZ 数值，灰块会偏色。换为 Rec.709 红，观察彩色样本的位移。',
  provenance: {
    method: '数值抽查',
    verification:
      '两种 D50 解读按 CIEDE2000 计算，18% 中性灰相差 8.903，Rec.709 红相差 2.603。另核对灰块适配前后的显示码值。',
    data: '中性灰取三个线性 RGB 通道均为 0.18，白色为 1，红色取 Rec.709 红基色。',
    domain:
      'D65 xy (0.3127, 0.3290)，D50 xy (0.3457, 0.3585)。两种结果均在 D50 CIELAB 计算，ΔE₀₀ 使用完整 L*、a*、b* 三个分量。',
    approximation:
      'Bradford 在完全色适应假设下预测对应色。实际物体换灯后的颜色还取决于光谱反射率，见「同色异谱」。色样按当前显示色域逐通道裁剪。',
    reference:
      'W3C CSS Color 4，Sample code for Color Conversions，D65 to D50。',
    links: [
      {
        label: 'W3C · D65 与 D50 转换公式',
        href: 'https://www.w3.org/TR/css-color-4/#color-conversion-code',
      },
    ],
  },
  mount({ host, controls, readout, measure }) {
    const examples = [
      { id: 'grey', name: '18% 中性灰', linear: [0.18, 0.18, 0.18] },
      { id: 'white', name: '参考白', linear: [1, 1, 1] },
      { id: 'red', name: 'Rec.709 红', linear: [1, 0, 0] },
    ].map((sample) => {
      const source = new Color('srgb-linear', sample.linear as Vec3).to(
        'xyz-d65',
      );
      // The control deliberately reinterprets the same numbers with a new
      // reference white. The comparison uses the normal Color.js CAT path.
      const direct = new Color('xyz-d50', source.coords);
      const adapted = source.to('xyz-d50');
      const values = [direct, adapted].map((color) => ({
        xyz: color.coords as Vec3,
        lab: color.to('lab').coords as Vec3,
      }));
      const patches = [source, direct, adapted].map((color, i) => ({
        label: ['D65 输入', 'D50 直接解读', 'D50 Bradford'][i],
        rgb: color.to('srgb').coords as Vec3,
      }));
      return {
        ...sample,
        values,
        patches,
        difference: direct.deltaE2000(adapted),
      };
    });
    let sample = examples[0];
    const plot = createCanvas(
      host,
      (ctx, width, height) => {
        const [direct, adapted] = sample.values.map((v) => v.lab);
        const a = (direct[1] + adapted[1]) / 2;
        const b = (direct[2] + adapted[2]) / 2;
        const f = frame(
          width,
          height - 78,
          [a - 16, a + 16],
          [b - 16, b + 16],
          undefined,
          true,
        );
        axes(ctx, f, {
          xTicks: ticks(f.x[0], f.x[1], 5),
          yTicks: ticks(f.y[0], f.y[1], 5),
          xLabel: 'a*',
          yLabel: 'b*',
        });
        const x1 = f.sx(direct[1]),
          y1 = f.sy(direct[2]);
        const x2 = f.sx(adapted[1]),
          y2 = f.sy(adapted[2]);
        ctx.strokeStyle = INK.bright;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.fillStyle = INK.canvas;
        ctx.fillRect(x1 - 4, y1 - 4, 8, 8);
        ctx.strokeRect(x1 - 4, y1 - 4, 8, 8);
        ctx.beginPath();
        ctx.arc(x2, y2, 5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
        label(ctx, '□ 直接解读    ○ Bradford', f.left + 4, f.top + 10);
        const band = Math.min(width - 32, 570) / 3;
        sample.patches.forEach((p, i) => {
          const x = (width - 3 * band) / 2 + i * band;
          ctx.fillStyle = css(p.rgb);
          ctx.fillRect(x + 1, height - 56, band - 2, 40);
          label(ctx, p.label, x + band / 2, height - 66, INK.text, 'center');
        });
      },
      'D50 CIELAB 色度平面与同屏色样，方块为直接解读，圆圈为 Bradford 适配',
    );
    const info = el('div', { class: 'readout-list' });
    readout.append(info);
    const update = () => {
      const xyzLabels = ['X', 'Y', 'Z'],
        labLabels = ['L*', 'a*', 'b*'];
      measure(
        ['输入', sample.name],
        ['D50 直接 · L*', sample.values[0].lab[0].toFixed(3)],
        ['Bradford · L*', sample.values[1].lab[0].toFixed(3)],
        ['ΔE₀₀', sample.difference.toFixed(3)],
      );
      const clipped = sample.patches.filter((p) => !inDisplay(p.rgb));
      info.replaceChildren(
        el('strong', {}, sample.name),
        readoutTable(
          ['D50 坐标', '直接解读', 'Bradford'],
          [
            ...xyzLabels.map((name, i) => [
              name,
              ...sample.values.map((v) => v.xyz[i].toFixed(5)),
            ]),
            ...labLabels.map((name, i) => [
              name,
              ...sample.values.map((v) => formatReadout(v.lab[i], 3)),
            ]),
          ],
        ),
        el(
          'span',
          {},
          `两种 D50 解读的 ΔE₀₀ = ${sample.difference.toFixed(3)}`,
        ),
        el(
          'span',
          { class: 'muted' },
          clipped.length
            ? `${displayName} 裁剪色样 · ${clipped.map((p) => p.label).join('、')}`
            : `三个色样均在 ${displayName} 显示范围内。`,
        ),
      );
      plot.redraw();
    };
    controls.append(
      step(
        '样本',
        segmented('白点适配样本', examples, sample.id, (id) => {
          sample = examples.find((s) => s.id === id)!;
          update();
        }),
      ),
    );
    update();
    return () => plot.destroy();
  },
};
