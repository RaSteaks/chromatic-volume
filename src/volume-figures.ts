import type { LabState } from './model';

// Curated colour-volume figures. Each one is a workbench configuration plus
// what to look at; every other model is reachable from the 高级 drawer.
export interface VolumeFigure {
  /** Key into the stage catalogue in `src/shell.ts`, which holds the title. */
  id: string;
  highlight: string;
  state: Partial<LabState> & { target: string };
  view: Pick<LabState, 'yaw' | 'pitch' | 'zoom'>;
}
// Seen from below the Y′ axis, Cb points right and Cr points up, as on a vectorscope.
export const VECTORSCOPE = { yaw: 0, pitch: -Math.PI / 2 };
const ISO = { yaw: Math.PI / 4, pitch: 0.57, zoom: 1 };
const WIDE = { yaw: Math.PI / 4, pitch: 0.57, zoom: 0.72 };

export const volumeFigures: VolumeFigure[] = [
  {
    id: 'oklab',
    highlight:
      '同为 sRGB 满幅色，黄、红、蓝的 Oklab 明度依次降低。选下方的对照黄与蓝，查看两端的 L 和色差，再点红色比较。调节霓虹或服装的饱和度时，也要留意明度变化。',
    state: { target: 'oklab' },
    view: ISO,
  },
  {
    id: 'ycbcr',
    highlight:
      '从 Y′ 轴俯视，灰阶落在色度平面中心，彩色样本沿不同方向展开。依次选灰、红、青，读出 Cb 与 Cr。这里没有镜头像素的横向位置，侧视图无法代替实拍画面的波形图。',
    state: { source: 'rec709', target: 'ycbcr709' },
    view: { ...VECTORSCOPE, zoom: 1 },
  },
  {
    id: 'hsv-hexcone',
    highlight:
      '黄和蓝都在 V = 1 的顶面，两者的感知明度却相差很大。选下方的黄蓝对照，比较 V 与 Oklab 明度。HSV 的 V 取 RGB 最大通道，不能用来判断镜头曝光。',
    state: { target: 'hsv-hexcone' },
    view: ISO,
  },
  {
    id: 'hsl-bicone',
    highlight:
      '黄和蓝位于同一条 L = 0.5 的腰线，感知明度仍有差异。对照两种颜色的 Oklab 明度，再选黑白两端。局部调色时，即使保持 HSL 的 L 不变，画面看起来也可能变亮或变暗。',
    state: { target: 'hsl-bicone' },
    view: { ...ISO, pitch: 0.25 },
  },
  {
    id: 'luv-lab',
    highlight:
      '共用 D65 参考白和 L* 标尺时，CIELUV 的红色角更外凸、蓝色角向内收。固定红色再点蓝色，比较两个模型里颜色分布的方向。做镜头匹配时，先统一分析空间与参考白。',
    state: { target: 'luv', compare: 'lab-d65' },
    view: ISO,
  },
  {
    id: 'lms',
    highlight:
      '蓝色方向对 S 分量的影响更明显，L、M 的响应高度重叠。选蓝色再切换绿、红，对照三个响应值。本图采用 HPE 近似，未模拟具体摄影机的白平衡处理。',
    state: { target: 'lms-hpe' },
    view: ISO,
  },
  {
    id: 'ipt',
    highlight:
      '同一蓝色在 Oklab 与 IPT 中沿不同方向伸展。选蓝色并旋转两图，观察它相对中性轴的偏转。两个模型都使用非线性压缩和对立色坐标，轮廓长度只在各自的标尺内比较。',
    state: { target: 'ipt', compare: 'oklab' },
    view: ISO,
  },
  {
    id: 'jzazbz',
    highlight:
      '在白点为 203 cd/m² 的条件下，sRGB 白的 Jz 约为 0.222。选白色核对读数，再换成中灰。竖轴标到 0.25，白点位于这段标尺约 89% 处。分析 HDR 高光前需先指定绝对亮度。',
    state: { target: 'jzazbz' },
    view: { ...ISO, pitch: 0.3 },
  },
  {
    id: 'zcam',
    highlight:
      '观看条件参与 ZCAM 色貌计算，直接比较它与 Lab 的同名分量容易误判。依次选白色和中灰查看 J 的变化。这里固定白为 203 cd/m²，适应亮度为其 20%。',
    state: { target: 'zcam' },
    view: ISO,
  },
  {
    id: 'ap1',
    highlight:
      '线性 AP1 的 9³ 样本中，254 / 729 超出最优反射色边界。点选蓝色观察它与白色线圈的位置。边界采用等能白 E，完美漫反射体 Y = 1，经 Bradford 适配到 D65。VFX 中的发光色与更高曝光另有范围，不能根据这一比例推断虚色或镜头裁剪。',
    state: {
      source: 'acescg',
      target: 'oklab',
      overlayOptimal: true,
      pointSize: 0.7,
      density: 9,
    },
    view: WIDE,
  },
  {
    id: 'dwg',
    highlight:
      'DaVinci Wide Gamut 的 9³ 样本中，428 / 729 超出最优反射色范围。筛选显示域外点，比较两种范围。白色线圈采用等能白 E、Y = 1 并经 Bradford 适配到 D65。真实发光色也可能在反射色边界外。',
    state: {
      source: 'dwg-linear',
      target: 'oklab',
      overlayOptimal: true,
      pointSize: 0.7,
      density: 9,
    },
    // The extended Oklab coordinates of DWG's blue-magenta edge exceed the other cubes.
    view: { ...WIDE, zoom: 0.42 },
  },
  {
    id: 'awg4',
    highlight:
      '线性 AWG4 的 9³ 样本中，376 / 729 超出最优反射色范围。选红、蓝两角，比较它们与白色线圈的位置。边界采用等能白 E、Y = 1 并经 Bradford 适配到 D65。处理 ARRI 素材还需匹配 LogC4 编码，这里的比例无法衡量摄影机动态范围。',
    state: {
      source: 'camera-arri4',
      target: 'oklab',
      overlayOptimal: true,
      pointSize: 0.7,
      density: 9,
    },
    view: WIDE,
  },
  {
    id: 'sgamut3',
    highlight:
      '线性 S-Gamut3 中有 374 / 729 个样本超出最优反射色范围，进入 AP1 后的变化见「ACES Reference Gamut Compression」。选蓝色观察它与白色线圈的位置。这里采用等能白 E、Y = 1 并经 Bradford 适配到 D65。实拍时还需确认记录的是 S-Gamut3 还是其他色域。',
    state: {
      source: 'camera-sgamut3',
      target: 'oklab',
      overlayOptimal: true,
      pointSize: 0.7,
      density: 9,
    },
    view: WIDE,
  },
  {
    id: 'optimal',
    highlight:
      '白色线圈标出理想反射色的九层切片，发光物体仍能超出这一范围。沿明度方向观察轮廓变化。等能光源 E 下令完美漫反射体 Y = 1，在 5 nm 网格上用矩形带通或带阻反射率近似 L* 10–90 的边界，再用 Bradford 适配到 D65。',
    state: { target: 'oklab', overlayOptimal: true, pointSize: 0.7 },
    view: ISO,
  },
  {
    id: 'pointer',
    highlight:
      'Pointer 的金色线圈在青绿色区域有部分超出 sRGB。选青色后从俯视角对照边界。Pointer（1980）根据 4089 个物体表面样本推得 16 层 × 36 个色相的边界表。L* 15–90 属于 SC 原始参考白，绘图时经 Bradford 适配到 D65。',
    state: { target: 'lab-d65', overlayPointer: true, pointSize: 0.7 },
    view: ISO,
  },
];
