<div align="center">

# Chromatic Volume

**把颜色空间画成可以旋转的三维体积**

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
| **流程导航**    | 37 个图例按 拍摄 → 调色 → 交付 分组；源色域、目标模型、LUT、显示与导出收在默认折叠的「高级」里                                                                                                                    |
| **源色域**      | 13 种：sRGB、线性 sRGB、Display P3、Rec.2020 · Gamma 2.4、Adobe RGB、ProPhoto RGB、ACEScg、ACEScc、Rec.709 OETF、Rec.709 + BT.1886、DaVinci Wide Gamut、ARRI Wide Gamut 4、S-Gamut3                               |
| **目标模型**    | 32 种（含旧版 Y′CbCr 兼容模型）：Oklab / OKLCH、CIELAB（D50 / D65）/ LCh、CIELUV / LChuv、CIE XYZ（D65 / D50）、RGB 工作空间与 Log 编码、宽色域与摄影机色域、HSL / HSV 及其六棱锥、Y′CbCr、LMS、IPT、Jzazbz、ZCAM |
| **3D LUT**      | 导入 2³–65³ 的 `.cube` 文件，完整加载不降采样；三线性 / 四面体插值；内置 ARRI、Sony、Canon、Panasonic、RED、Blackmagic、Nikon、DJI 摄影机预设；支持 DOMAIN_MIN / MAX 与 LUT_3D_INPUT_RANGE                        |
| **自定义 Look** | 十种可开关、可调整顺序的处理阶段，观察每一步怎样拉伸、剪切、压扁色体积                                                                                                                                            |
| **映射进度**    | 在源与终点的绘图位置间插值，跨空间过渡帧隐藏数值轴与边界                                                                                                                                                          |
| **精确读数**    | 点击任一点查看各阶段坐标；看点栏报告颜色损失与超出显示范围的点数                                                                                                                                                  |
| **交互**        | 拖动 / 方向键旋转，两侧同步；滚轮 / `+` `-` 缩放；`Home` 复位；可选自动旋转                                                                                                                                       |
| **导出与分享**  | 两侧按同一视角与比例导出。HDR 有域外点时默认导出域内样本，可选全部点。分享链接保留显式显示色域、样本、Look 阶段和处理强度，导入的 LUT 需重选                                                                      |
| **自动预览**    | `/preview` 固定展示 sRGB → Oklab 缓慢旋转，可直接嵌入                                                                                                                                                             |

<br />

### 可动手的实验

- **拍摄 → 光源 → 双光源加色混合**　调节两束光各占多少亮度，在 CIE xy 图上追踪混合光。
- **调色 → 视觉实验 → 色适应与负后像**　注视暖橙或青蓝色盘 20 秒，观察切回中性灰时的色偏。可选灰色盘做对照。
- **调色 → 视觉实验 → 同时明度对比**　在深浅背景上匹配两块灰，再统一背景核对自己的判断。
- **交付 → 编码与 HDR → HDR 亮度辨别**　在随机排列的两个灰块中选出较亮的一侧，查看 PQ 码值、模型亮度和六轮成绩。模型最高为 10,000 nit，屏幕呈现 SDR 相对亮度预览。

## 🛠️ 技术实现

- **渲染**：Canvas 2D 正交投影真实三维坐标，按深度排序由远及近绘制，无 WebGL 依赖；按需重绘，预览页限制 24 fps，不可见时暂停。
- **色彩引擎**：[Color.js](https://colorjs.io/) 负责标准转换；BT.709 / BT.1886、ACEScc 与八家摄影机 Log 曲线由项目实现并注册为 Color.js 空间。
- **严格比例**：色度与色相还原为笛卡尔分量后，严格视图对三轴统一缩放。HSL / HSV 使用参数图：圆柱的最大半径为 0.5，六棱锥的顶点半径为 C/2，两者的总高度均为 1。LUT 与自定义 Look 两侧共用同一绘图空间、轴和相机。
- **数值验证**：用独立的 Python [Colour Science](https://www.colour-science.org/) 生成参考值，与生产代码交叉比对 5,905 个案例。详见 [色彩科学与验证说明](docs/COLOR-SCIENCE.md)。
- **构建**：TypeScript + Vite，输出纯静态站点；Vitest 单元测试，Playwright headless WebKit 端到端测试。构建时设置 `SITE_URL`（如 `SITE_URL=https://example.com npm run deploy`），`og:image` 会写成社交平台预览所需的绝对地址。

<br />

## 📄 许可证

本项目基于 [GNU Affero General Public License v3.0](LICENSE) 开源。
