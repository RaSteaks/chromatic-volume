<div align="center">

# Chromatic Volume

**面向拍摄、调色和交付的交互式色彩科学工作台**

![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)
![Color.js](https://img.shields.io/badge/Color.js-0.7-E0457B)
![Canvas 2D](https://img.shields.io/badge/Render-Canvas%202D-222222)

<img src="public/cover.png" alt="sRGB 色域在 Oklab 中的映射" width="860" />

<sub>同一组 9³（729 个）sRGB 样本在编码 RGB 与 Oklab 中的离散分布</sub>

</div>

<br />

## 🖼️ 图例

前六张使用同一组 sRGB 输入。最后三张分别展示 Display P3、Rec.2020 与自定义 Look 的工作台渲染。

<table>
  <tr>
    <td width="33%"><img src="docs/images/srgb-oklab.png" alt="sRGB 在 Oklab 中" /></td>
    <td width="33%"><img src="docs/images/srgb-cielab.png" alt="sRGB 在 CIELAB D50 中" /></td>
    <td width="33%"><img src="docs/images/srgb-cieluv.png" alt="sRGB 在 CIELUV 中" /></td>
  </tr>
  <tr>
    <td><b>Oklab</b><br /><sub>立方体被扭成斜置的块：黄色角的 Oklab 明度 L 较高，蓝色角较低</sub></td>
    <td><b>CIELAB · D50</b><br /><sub>同为对立色坐标，与 Oklab 并排可看出两者对蓝紫区域的处理差异</sub></td>
    <td><b>CIELUV · D65</b><br /><sub>严格视图与 CIELAB 共用 L* 标尺，红色角沿 u* 方向伸展</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/srgb-linear.png" alt="sRGB 在线性 sRGB 中" /></td>
    <td><img src="docs/images/srgb-hsv.png" alt="sRGB 在 HSV 中" /></td>
    <td><img src="docs/images/srgb-hsl.png" alt="sRGB 在 HSL 中" /></td>
  </tr>
  <tr>
    <td><b>线性 sRGB</b><br /><sub>去掉传递函数后，均匀编码的样本向暗部聚拢</sub></td>
    <td><b>HSV</b><br /><sub>色相绕轴旋转，饱和度沿半径展开，明度向上</sub></td>
    <td><b>HSL</b><br /><sub>R、G、B、C、M、Y 处于参数 L = 50%，黑点与白点在中性轴两端</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/p3-xyz.png" alt="Display P3 在 CIE XYZ 中" /></td>
    <td><img src="docs/images/rec2020-oklab.png" alt="Rec.2020 Gamma 2.4 样本在 Oklab 中" /></td>
    <td><img src="docs/images/look-film.png" alt="自定义处理后的色体积" /></td>
  </tr>
  <tr>
    <td><b>Display P3 → CIE XYZ</b><br /><sub>线性三刺激值中，RGB 立方体变成一个斜切的平行六面体</sub></td>
    <td><b>Rec.2020 · Gamma 2.4 → Oklab</b><br /><sub>更宽的色域把体积推向 a / b 轴外侧</sub></td>
    <td><b>自定义 Look</b><br /><sub>叠加饱和度、串扰、高光褪色等阶段后，色体积被压扁并剪切</sub></td>
  </tr>
</table>

<sub>着色只能显示屏幕色域（sRGB，支持时为 Display P3）内的颜色，更宽的点在着色时会被裁剪；点的位置不受影响。</sub>

<br />

## ✨ 工作台功能

| 功能            | 说明                                                                                                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **流程导航**    | 38 个图例按 拍摄 → 调色 → 交付 分组。顶部「专题实验」串联 5 个影视制作问题。图例按需展开原理、验证方式和适用范围                                                                                                  |
| **源色域**      | 13 种：sRGB、线性 sRGB、Display P3、Rec.2020 · Gamma 2.4、Adobe RGB、ProPhoto RGB、ACEScg、ACEScc、Rec.709 OETF、Rec.709 + BT.1886、DaVinci Wide Gamut、ARRI Wide Gamut 4、S-Gamut3                               |
| **目标模型**    | 32 种（含旧版 Y′CbCr 兼容模型）：Oklab / OKLCH、CIELAB（D50 / D65）/ LCh、CIELUV / LChuv、CIE XYZ（D65 / D50）、RGB 工作空间与 Log 编码、宽色域与摄影机色域、HSL / HSV 及其六棱锥、Y′CbCr、LMS、IPT、Jzazbz、ZCAM |
| **3D LUT**      | 导入 2³–65³ 的 `.cube` 文件，完整加载不降采样；三线性 / 四面体插值；内置 ARRI、Sony、Canon、Panasonic、RED、Blackmagic、Nikon、DJI 摄影机预设；支持 DOMAIN_MIN / MAX 与 LUT_3D_INPUT_RANGE                        |
| **自定义 Look** | 十种可开关、可调整顺序的处理阶段，观察每一步怎样拉伸、剪切、压扁色体积                                                                                                                                            |
| **映射进度**    | 在源与终点的绘图位置间插值，跨空间过渡帧隐藏数值轴与边界                                                                                                                                                          |
| **精确读数**    | 可固定 A 点，选择 B 点并比较输入和输出的 ΔE₀₀ 与 ΔEOK。色样快捷键定位原始网格点                                                                                                                                   |
| **交互**        | 拖动 / 方向键旋转，两侧同步；滚轮 / `+` `-` 缩放；`Home` 复位；可选自动旋转                                                                                                                                       |
| **导出与分享**  | 标题旁的「导出」支持 PNG 对比图、CSV、JSON 和复制实验链接。链接保留双点、筛选、切片、显式显示色域、Look 阶段和处理强度，导入的 LUT 需重选                                                                         |
| **自动预览**    | `/preview` 固定展示 sRGB → Oklab 缓慢旋转，可直接嵌入                                                                                                                                                             |

<br />

### 分析、演示与出版

- **分析**　默认显示图例、绘图区和详细读数。在手机上，关键读数紧贴图表，滚动到控件时仍可查看。表格和验证方法保留在下方。
- **演示**　顶栏的投影图标收起目录和次要控件，保留观察条件、主图和关键读数。用「图例」换图，用「参数与读数」展开详细设置。按 Esc 或点「退出演示」返回分析界面。可直接打开 `/?fig=blackbody&mode=present`。跨图导航和三维实验链接会保留演示状态。
- **出版图版**　标题旁的「图版」固定当前实验，可更改图注、纸面明暗和输出宽度（2400 或 3600 px）。SVG 保留可编辑的曲线、点阵、文字以及必要的栅格图层。PNG 与单页 PDF 保留同一份 sRGB 栅格。修改纸色不改变图内色样的中性背景。
- **CSV 下载受限**　导出提示保留原文件。可重新下载、查看或复制。若自动复制失败，快照文本会被选中。移动游标不会改写快照。切换图例、新一轮导出或关闭提示会清除上一次图表的下载入口。

### 使用分析工具

- 顶栏显示画布使用的 sRGB 或 Display P3。点击可查看显示限制。桌面上可收起目录放大图表，图例右栏把实时读数、读图要点和验证依据分开排列。
- 黑体辐射、两张配色函数图、相机灵敏度、CIE 色度图、色调映射曲线和传递函数均支持「导出 CSV」。导出时会暂停播放并保留游标或所选色域标记。各列含义和近似条件见[数据说明](docs/COLOR-SCIENCE.md)。
- 在「调色 → 感知空间 → sRGB 在 Oklab 中」选择「对照黄与蓝」，两侧同时标记 A、B。遮挡时会在原投影位置显示纯色中心，并用虚线引出样本编号和点色。可直接点选标记或引线旁的色样。点击图中任一点可以更换 B，选择「交换」后可改选另一端。中灰色样取相对 Y 最接近 0.18 的中性网格点，右栏列出实际 Y。
- 展开色样下方的「CIE XYZ · D65」可对照当前点的输入和输出，查看 XYZ、xy、u′v′ 和 Δu′v′。圆点的投影虚线指向当前标尺的基准面。几何过渡帧隐藏无定义的标尺。
- 用画布下方的「筛选」单独观察显示越界、负通道、转换损失、LUT 输入钳制或 HDR 模型域外点。ACEScc 单独标注负码值。开启「适合全部点」后，更改筛选会重新取景，手动缩放后保留自选比例。用「切片」在 Oklab 中按明度或色相对照完整输入与输出。
- 从标题旁的「LUT」进入导入面板，明确指定两端色域和编码。展开「LUT 诊断与文件指纹」查看原表的通道范围、局部反转与边界平台，或点击灰轴色度和色相偏移的极值编号定位样本。
- PNG 使用当前三维筛选和 HDR 导出范围。CSV、JSON 保存完整网格、相机投影前的位置、A/B 色差及显示标记。选择「保留输入色」时，导出分别记录点色和实际输出色样。用 CSV 首条数据的 `replay_url` 或 JSON 的 `replayUrl` 恢复实验。打开带指纹的链接后，每次选择 LUT 都会核对 SHA-256。换用其他版本前请选择「解除指纹关联」。文件内容始终留在本机。
- 顶部「专题实验」提供灯光匹配、多机匹配、高饱和灯光、蓝色高光和交付排查。专题网址保留当前步骤，图表游标由读者按任务提示调节。改用自定义设置会暂停引导，选「恢复本步」会重新载入图例设置，选「退出专题」会保留当前设置。

### 可动手的实验

- **交付 → 编码与 HDR → 传递函数**　切到 HDR 组，突出 PQ，选择「标称范围」。在 0 EV 固定游标 A，把 B 移到 +1 EV，对照信号差与 10-bit 码值差。可以放大到 4 EV 的窗口。切换「含外推」查看超出标称输入域的曲线。
- **拍摄 → 光源 → 黑体辐射**　选择 6504 K，比较黑体与 D65 在 610 nm 的相对光谱值和两者的 Duv。局部图用 CIE 1960 uv 标出位移方向及等色温线，全图用 CIE 1931 xy 定位白点。固定黑体后调节色温，可比较任意两个温度。开启「叠加六档黑体」可固定纵轴，点选下方读数可切到对应温度。
- **调色 → 工作色域 → 白点适配（D65 → D50）**　并排查看 18% 中性灰直接按 D50 解读与经 Bradford 适配后的色样、Lab 坐标和 ΔE₀₀。
- **调色 → 工作色域 → CIE 色度图**　选择 Adobe RGB (1998)，以 Display P3 作对照，比较面积比与覆盖率。通过「读数位置 → 输入 xy」定位自己的测量值。自由取点时可点击图表或按回车锁定坐标，再切换视图或导出。
- **拍摄 → 光源 → TM-30 色矢量图**　选 HP1 的 h13，读出五个参考样本的平均色相角。切到「等亮光谱」，可比较被测光源和参考光源的谱峰。
- **拍摄 → 标准观察者 → CIE 配色函数**　以 1 nm 为步长比较 2° 和 10° 观察者。试着将游标移到 517 nm，观察两套色度读数的差异。
- **拍摄 → 摄影机 → 相机灵敏度与 Luther 条件**　先按各机原表网格拟合，再用四份表共有的 29 个波长比较通道残差。用方向键逐点查看原表 RGB、拟合结果和局部误差，展开矩阵核对系数。
- **交付 → 显示变换 → Minimal AgX**　选中灰或「蓝色对照」，逐通道查看与 Blender 4.3.0 官方 AgX 视图的 sRGB 输出差异。
- **拍摄 → 光源 → 双光源加色混合**　调节两束光各占多少亮度，在 CIE xy 图上追踪混合光。
- **调色 → 视觉实验 → 色适应与负后像**　注视暖橙或青蓝色盘 20 秒，观察切回中性灰时的色偏。可选灰色盘做对照。
- **调色 → 视觉实验 → 同时明度对比**　在深浅背景上匹配两块灰，再统一背景核对自己的判断。
- **交付 → 编码与 HDR → HDR 亮度辨别**　在随机排列的两个灰块中选出较亮的一侧，查看 PQ 码值、模型亮度和六轮成绩。模型最高为 10,000 nit，屏幕呈现 SDR 相对亮度预览。

## 🛠️ 技术实现

- **渲染**：Canvas 2D 正交投影真实三维坐标，按深度排序由远及近绘制，无 WebGL 依赖；按需重绘，预览页限制 24 fps，不可见时暂停。
- **色彩引擎**使用 Color.js 进行标准转换。项目注册了摄影机线性色域、BT.709 OETF 与 BT.1886 空间，并为 ACEScc 提供共享编解码函数。八家摄影机的 Log 曲线由 LUT 预设与色域配对，传递函数图也调用其中的 LogC4 和 S-Log3。[Color.js](https://colorjs.io/)
- **严格比例**下，笛卡尔模型的三轴统一缩放。HSL / HSV 的圆柱按 S%/200 取半径，六棱锥的顶点半径为 C/2。对 sRGB 单位立方体，两者最大半径为 0.5、总高度为 1。宽色域输入保留扩展坐标，例如 Display P3 纯红的 HSL 饱和度为 152.35%。LUT 与自定义 Look 两侧共用绘图空间、轴和相机。
- **数值验证**：用独立的 Python [Colour Science](https://www.colour-science.org/) 生成参考值，与生产代码交叉比对 5,905 个案例。详见 [色彩科学与验证说明](docs/COLOR-SCIENCE.md)。
- **构建**：TypeScript + Vite，输出纯静态站点；Vitest 单元测试，Playwright headless WebKit 端到端测试。构建时设置 `SITE_URL`（如 `SITE_URL=https://example.com npm run deploy`），`og:image` 会写成社交平台预览所需的绝对地址。

<br />

## 📄 许可证

项目代码基于 [GNU Affero General Public License v3.0](LICENSE) 开源。CIE 1931 2° 原表和相应衍生数据按 [CC BY-SA 4.0](scripts/data/cie/README.md) 提供。
