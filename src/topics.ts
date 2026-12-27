/** Keep each figure unique within a topic, so the figure URL also identifies the step. */
export interface Topic {
  id: string;
  name: string;
  question: string;
  steps: { figure: string; task: string }[];
}

export const topics: Topic[] = [
  {
    id: 'scene-to-screen',
    name: '从摄影机到监看',
    question: '同一档曝光在 Log、调色空间和交付信号中如何变化？',
    steps: [
      {
        figure: 'pipeline',
        task: '选 18% 灰，切换 LogC4 与 S-Log3。比较摄影机 G′ 码值和解码后的相对 Y。',
      },
      {
        figure: 'workspace',
        task: '选一个彩色色块，把饱和度调至 1.30。在相同监看条件下，对照 DWG 和 ACEScct 的输出。',
      },
      {
        figure: 'monitor',
        task: '固定调色结果，比较 SDR 与 PQ 的绝对亮度。切换 Legal 与 Full，观察码值和亮度各自的变化。',
      },
    ],
  },
  {
    id: 'lighting',
    name: '灯光匹配',
    question: '两盏灯都标 5600 K，为什么拍出来颜色不同？',
    steps: [
      {
        figure: 'blackbody',
        task: '将色温调到 5600 K，比较蓝端与红端的高度。这条曲线描述理想黑体，实际灯具还要看光谱。',
      },
      {
        figure: 'cie1931',
        task: '在「读数位置」切换 D65 白点和 6504 K 黑体。两者相关色温相近，比较 Duv 就能看到色度偏差。',
      },
      {
        figure: 'metamerism',
        task: '把 D65 日光换成 A 白炽灯，记录白点适配后两种材料的 ΔE₀₀。此处演示换光源的影响，两种光源的色温不同。',
      },
      {
        figure: 'tm30',
        task: '选 FL11，对比它和参考光源的等亮光谱，再看色矢量中偏移大的分区。选灯时还应带实际服装和摄影机试拍。',
      },
    ],
  },
  {
    id: 'cameras',
    name: '多机匹配',
    question: '不同摄影机拍出的肤色为什么难以匹配？',
    steps: [
      {
        figure: 'cmf',
        task: '将波长移到 517 nm，叠加 10° 曲线，比较两套观察者的读数。下一步以 2° 配色函数作为相机拟合目标。',
      },
      {
        figure: 'luther',
        task: '选「四机共同网格」，在同一组 29 个波长上比较不同相机的拟合残差。实际肤色偏差还取决于光源和皮肤反射光谱。',
      },
    ],
  },
  {
    id: 'negative-ap1',
    name: '高饱和灯光',
    question: '饱和 LED 灯光进入 ACEScg 后为什么会出现负值？',
    steps: [
      {
        figure: 'sgamut3',
        task: '旋转线性 S-Gamut3 点阵，观察白色线圈外的点。线圈标记理想反射色的切片，发光物体可以超出这条边界。',
      },
      {
        figure: 'ap1',
        task: '对照 AP1 的蓝色角与白色线圈。两图分别在各自的 RGB 空间取样，下一步再用同一批颜色检查负通道。',
      },
      {
        figure: 'rgc',
        task: '跟踪「蓝」，从 S-Gamut3 切到 AP1，再选「RGC 后」。比较负通道节点数，注意 AP1 通道大于 1 仍可表示高光。',
      },
    ],
  },
  {
    id: 'blue-highlights',
    name: '蓝色高光',
    question: '高光中的蓝色为什么可能偏紫？',
    steps: [
      {
        figure: 'hue-lines',
        task: '将色带色相切到蓝，对照两条等色相路径和最大漂移。漂移反映两个模型的分歧，视觉判断还需要观察实验。',
      },
      {
        figure: 'aces',
        task: '跟踪「高亮蓝」，切换输入和输出，观察蓝色向白色收拢时红、绿通道的变化。这里采用 100 cd/m² 的输出预设。',
      },
      {
        figure: 'agx',
        task: '选「蓝色对照」，比较 Minimal AgX 与 Blender AgX 的红通道。留意这个样本中近似算法给出的红通道值更高。',
      },
    ],
  },
  {
    id: 'playback',
    name: '交付排查',
    question: '同一画面在调色软件和播放器里为什么明暗不同？',
    steps: [
      {
        figure: 'transfer',
        task: '对照各曲线的参考灰码值。先确认信号采用哪种传递函数，并区分场景光和显示光的参考白。',
      },
      {
        figure: 'tonemap',
        task: '把曝光游标放在 0 档，比较 ACES 2.0 和 Minimal AgX 的中灰落点。保持输入相同，观察显示变换对亮度的影响。',
      },
      {
        figure: 'bit-depth',
        task: '选「全范围 0–1」，切换 Full 和 Legal，核对 10-bit 黑白码值从 0–1023 变为 64–940。再检查文件标记与播放器设置是否一致。',
      },
    ],
  },
];

export function currentTopic() {
  const params = new URLSearchParams(location.search);
  // A saved workbench can contain settings unrelated to the curated figure.
  if (params.has('state')) return;
  const topic = topics.find((entry) => entry.id === params.get('topic'));
  if (!topic) return;
  const figure = params.get('fig');
  const index = topic.steps.findIndex((step) => step.figure === figure);
  if (index >= 0) return { topic, index };
}
