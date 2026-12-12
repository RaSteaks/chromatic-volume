# 色彩定义、摄影机输入与数值验证

## 严格视图

新实验默认开启「严格等比例」「无光照点色」，LUT 默认四面体插值。旧 URL 中缺少这些字段时保留旧行为：示意比例、球面着色、三线性插值。控件会显示实际状态。

- Oklab：绘图位置为 `(a, L − 0.5, b)`，三轴使用同一单位。
- CIELAB：`(a*/200, (L*−50)/200, b*/200)`；三轴均除以 200，只有统一缩放与平移。
- CIELUV 与 CIELAB 共用严格标尺，三个笛卡尔分量均除以 200。两侧每单位 L* 对应相同长度。CIELCh 和 LChuv 先还原相应的笛卡尔分量，示意模式保留原有比例。
- XYZ / 线性 RGB：各轴使用同样的数值比例与平移。
- 共同绘图空间的两侧复用相同轴定义、数值端点、正交相机与缩放，不分别适配点云大小。
- 原生视图与自动预览也使用模型对应的数值轴；圆柱模型的水平轴标注为笛卡尔分量，ACEScc 标尺为 −0.36 至 0.56。
- HSL / HSV 圆柱按 S%/200 绘制半径，六棱锥按 C = max − min 缩放，中心到顶点为 C/2。对 sRGB 单位立方体，两图高度均为 1。Display P3 纯红转 HSL 时 S = 152.3457%、半径为 0.76173，转 HSV 时 V = 109.3066%。输出色样越过显示边界时，工作台列出裁剪前的显示编码与实际 8-bit RGB。
- 即使使用等单位坐标，屏幕投影距离也不是三维距离。XYZ 的欧氏距离也不表示感知色差。工作台以相对 XYZ 的往返误差检测颜色损失。同色异谱图另行计算两条反射光谱在所选光源下经白点适配后的 CIEDE2000 色差。

「严格等比例」关闭后保留之前的示意轴比例。球面着色也可单独启用，但它添加了高光与阴影。输入／输出独立色样始终使用纯色填充；LUT 与处理阶段的输出色样对应当前混合强度，不受「保留输入色」影响。标准转换的目标色样始终对应目标坐标实际解码的颜色；映射进度只改变图形位置。超出当前显示范围（sRGB，或支持时为 Display P3）会标记并裁剪，仅影响显示，不改变转换坐标。

标准转换不假定颜色必然保留：BT.1886 的非负光输出、ACEScc 的负值编码下限与解码上限可能造成不可逆损失。逐样本比较转换前后相对 XYZ，任一分量非有限或绝对误差大于 `1e-7` 时，在状态栏计数并为选中样本显示提示。这是数值往返容差，不是感知色差阈值。共同视图按目标实际解码结果绘图，不复用输入点位。

自定义阶段在编码 sRGB 中处理，随后转换到共同绘图空间，避免把线性 RGB 与编码 RGB 坐标差异误认为 Look 的作用。旧分享链接中的原生阶段视图会迁移到共同 Oklab。HSL / HSV 使用 `S ≤ 0.001%` 的无效色相约定，并检查 sRGB 通道间 `1e-12` 的中性容差，避免白色附近的饱和度除法放大舍入误差。界面保留无效色相的「未定义」读数，重新解码时将该角度传回 Color.js 的缺省坐标表示。

PNG 按导出尺寸重绘两侧点阵，两图使用同一视角与缩放。遇到 Jzazbz 或 ZCAM 域外输入时，「PNG 导出样本」默认选择域内样本，两图保留相同的原始样本索引集合，重新按该集合与参考图例取景。选择「全部样本（含域外外推）」可保留完整点阵。页脚给出实际绘制数量、域外数量及所选样本编号，显示裁剪与往返损失按本图绘制的样本统计。每侧列出实际绘图空间及其可见的叠加线圈、原始光源和白点适配。图中记录轴比例、点色方式、当前显示色域及输出越界数，标准模型转换另记 XYZ 往返损失。原生视图选择左侧对照模型时，PNG 使用该对照模型的名称与绘图空间，共同视图则优先使用共同绘图空间。LUT 另外记录两端编码、黑白位、插值和 DOMAIN 钳制数量。分享链接保存选中样本的编号、Look 检查器当前阶段及 PNG 样本选项。显式指定的 `?display=srgb|p3` 会随图例、阶段、交叉引用和独立导出链接保留。自动模式由接收设备决定。重开后再选同一份 LUT，继续使用已恢复的混合强度。

原生跨空间映射在 0% 使用源标尺，100% 使用目标标尺，中间帧隐藏数值轴和物体色边界。读数与色样标明最终转换。点击「适合全部点」后，工作台会在展开或收起「高级」、改变窗口尺寸时，按两幅画布重新计算共用的缩放比例。手动缩放或重置相机会退出自动取景。切换命名图例会恢复该图例完整的相机预设，包括缩放。

新分享链接使用 v2。已发布的 v1 链接中，目标或左侧对照的 `ycbcr709` 均按原始的 sRGB 编码与 BT.709 矩阵重放，界面明确标为「Y′CbCr · sRGB 编码 / BT.709 矩阵」。重新分享后保留该定义。v2 以不同模型标识区分两种约定。未发布的过渡版本若也写为 v1，链接本身无法辨认其编码意图。此类实验可在「高级」中选定标准 BT.709 OETF 模型后重新分享。

标准 BT.709 Y′CbCr 工作台基于 BT.709 OETF 编码的 R′G′B′，使用浮点全范围及以零为中心的 Cb/Cr。「色度平面」沿 Y′ 轴精确正投影。色度抽样图另取 sRGB 编码测试图并直接使用 BT.709 矩阵。它保留存储的 Y′ 平面，列出重建 RGB 的裁剪像素数、重算 Y′ 的最大变化和相对参考白的线性 Y 误差。位深图在画布背板上逐整数像素写入 8-bit 显示通道，分列原始信号码值级数与实际绘制的灰级。

同色异谱读数保留原光源下的刺激 xy，另列 Bradford 到 D65 后的 xy。色样使用适配结果，ΔE₀₀ 在 Color.js 的 D50 CIELAB 中计算。单色光和黑体色样先裁剪负线性显示通道，再将峰值通道归一为 1。等色相线的色带标记当前显示色域的裁剪区段，坐标路径和色相漂移使用裁剪前的数据。

Jzazbz 与 ZCAM 工作台对负 XYZ、可见色度凸包外的刺激或负锥体响应标出输入域外。凸包由 CIE 1931 2° 的 360–830 nm、1 nm 数据生成，使用约 0.00071 的 xy 边界容差以容纳基色舍入。零光刺激有效，负分量的相对参考白容差为 10⁻¹⁰。界面保留外推坐标供追踪，分别报告域外数与 XYZ 往返损失数。

## 视觉与色度实验

播放时连续累积时间，曲线、读数和标签共用控件实际落到的采样值。波长游标每步 1 nm，曝光游标每步 0.05 EV 并显示两位小数。在 S-Log3 的标称上限附近，+5.25 EV 对应 Full 1022，+5.30 EV 已进入公式外推。

- **白点适配**采用 CSS 的 D65 和 D50 白点，将同一组 D65 XYZ 直接作为 D50 数值解读，或用 Bradford 求 D50 对应色。两个结果在同一 D50 CIELAB 中计算 ΔE₀₀，并按各自的白点转为同屏色样。18% 线性中灰在正确适配下保持中性，两种解读相差 ΔE₀₀ 8.903。物体换光后的反射光谱另见同色异谱图。[W3C CSS Color 4 转换公式](https://www.w3.org/TR/css-color-4/#color-conversion-code)
- **PQ 参考灰**采用 BT.2408-7 表 1 的标称制作条件。18% 反射灰卡对应约 26 cd/m²，ST 2084 编码后为 10-bit Full 389、Legal 397。取 203 cd/m² 显示白的 18% 则是 36.54 cd/m²，分别为 420、424。曲线保留显示光横轴，方点标记灰卡，汇总表随码值范围切换。[ITU-R BT.2408-7 表 1](https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-BT.2408-7-2023-PDF-E.pdf#page=8)
- **双光源加色混合**对 460 nm 与 610 nm 取 CIE 1931 2° 配色函数，对标准光源 A 与 D65 在项目的 380–780 nm、5 nm 网格上积分。两端各归一到相对 Y = 0.20。第二光源贡献总亮度的比例为 t 时，先求 (1 − t) XYZ₁ + t XYZ₂，再求 xy。图中的圆点每隔 10% 亮度配比取样。色样经过显示色域裁剪，xy 与 Y 读数保留原始结果。[CIE 1931 2° 配色函数](https://www.cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer)
- **色适应与负后像**使用相对 Y 约为 0.305 的暖橙、青蓝或中性灰色盘。连续注视 20 秒后切换到 sRGB 灰码 150，中央十字保持原位。观察阶段始终呈现中性灰，体验到的色偏来自观察者。切到后台或将十字滚出视野会中断本轮，再次开始时重新计时。[Alzeer 等的后像研究](https://doi.org/10.3758/s13414-022-02570-8)
- **同时明度对比**固定左块灰码为 128，右块由观察者调节。切到统一背景会保留双方的中心灰码，方便比较刚刚作出的等亮匹配。相对 Y 读数按 sRGB 传递函数解码。[Sinha 等的同时亮度对比研究](https://web.mit.edu/sinhalab/Papers/Brightness_VR2020.pdf)
- **HDR 亮度辨别**将目标亮端量化到最近的 10-bit Full PQ 码，向下取 1、4、16 或 32 个码值作为暗端。ST 2084 EOTF 给出两者的模型亮度，最大为 10,000 cd/m²。绘图时先把亮端映射到 SDR 相对 Y = 0.8，再用同一比例缩放暗端，最后按 sRGB 曲线编码为 8-bit 灰码。每组在相同条件下做六次随机左右双选。成绩描述当前屏幕和观看条件下的辨别表现。杜比论文记录的是受试者对阴影、漫反射白与高光亮度的偏好，个人绝对亮度阈值需要专用显示设备和受控测量。[ITU-R BT.2100 表 4](https://www.itu.int/rec/R-REC-BT.2100-3-202502-I) · [Daly 等的杜比 HDR 观看偏好研究](https://doi.org/10.1002/j.2168-0159.2013.tb06271.x)

## 传递函数

新增的原生选项与纯幂 Gamma 分开命名：

| 选项                   | 精确定义                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| ProPhoto 原生          | Gamma 1.8 + 暗部线性段；编码转折为线性 1/512，解码转折为 1/32                            |
| Adobe RGB 原生         | 解码指数 563/256，编码为其倒数                                                           |
| BT.2020 OETF（12-bit） | 使用标准舍入常数 α=1.0993、β=0.0181，不使用连续性修正后的另一套常数                      |
| BT.709                 | 使用标准舍入常数；反函数转折取正向 OETF 在 0.018 的输出                                  |
| ACEScc                 | 正输入编码转折为 `2⁻¹⁵`；保留非正输入编码下限，解码上限为 65504；标准空间与 LUT 共用实现 |

sRGB 在精确值 0.04045 处采用 CSS 的线性分支。Colour 0.4.4 使用非线性分支，差为约 2.33×10⁻⁹；独立报告单独记录此定义差异，此点由项目边界单测验证，不混入相同定义的误差统计。

注册的 ACEScc 空间使用项目的共享传递函数，修正 Color.js 0.7.1 在 `2⁻¹⁶` 处提前切换编码分支的问题；矩阵、AP1 基色和白点仍由 Color.js 管理。依据：[ACEScc 编码规范](https://docs.acescentral.com/encodings/acescc/#encoding-function)。

原生曲线依据：[W3C CSS Color 4 转换定义](https://www.w3.org/TR/css-color-4/#color-conversion-code)、[BT.709](https://www.itu.int/rec/R-REC-BT.709/en)、[BT.1886](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.1886-0-201103-I!!PDF-E.pdf)。BT.1886 按每端白位归一化到相对 Y=1。黑位为零时，非负通道与 Gamma 2.4 相同。负通道按非负光输出处理，项目的纯幂 Gamma 则保留符号。

## 摄影机色域与 Log 预设

LUT 输入和输出均提供同一组可选预设，选中后同步设置色域与 Gamma；仍可分别修改。未选择时不推断、不按文件名自动应用。

| 厂商       | 支持组合                                  | 约定                                               |
| ---------- | ----------------------------------------- | -------------------------------------------------- |
| ARRI       | AWG3 / LogC3                              | SUP 3.x、Linear Scene Exposure Factor、固定 EI 800 |
| ARRI       | AWG4 / LogC4                              | 厂商第三方软件公式                                 |
| Sony       | S-Gamut3 / S-Log3；S-Gamut3.Cine / S-Log3 | 10-bit 归一化码值，反射率输入                      |
| Canon      | Cinema Gamut / Canon Log 2、Log 3         | v1.2、反射率约定，包含厂商 0.9 因子                |
| Panasonic  | V-Gamut / V-Log                           | 厂商归一化码值、反射率输入                         |
| RED        | REDWideGamutRGB / Log3G10                 | v3                                                 |
| Blackmagic | Blackmagic Wide Gamut / Film Gen 5        | 仅 Gen 5；保留其白点定义并做适配                   |
| Nikon      | N-Gamut / N-Log                           | 10-bit 归一化码值、反射率输入                      |
| DJI        | D-Gamut / D-Log                           | 厂商舍入解码系数；不是 D-Log M                     |

这些是明确的色域／编码组合，不是所有机型、固件、EI、Log 变体的自动识别。源颜色采样范围仍由源选项决定，不会因为选择一个 Log 输入就扩展成相机完整动态范围。摄影机编码使用相对场景曝光／反射率约定（中灰 .18）；从显示参考样本转换时，相对标尺是工作台约定，不包含场景到显示的 OOTF、曝光匹配或调色软件 DRT。

Sony、Canon、V-Log、N-Log 的公式已经规定其归一化码值。LUT 处理链直接使用这些码值。传递函数图可显式选择 Legal 重映射，并为 S-Log3 和 LogC4 并列显示原生码值。自定义 LUT 若使用不同数据范围，必须匹配其真实约定。

矩阵采用 Colour Science 0.4.4 收录的厂商前向矩阵；逆矩阵由前向矩阵求逆，避免前后方向分别舍入造成往返漂移。DJI 厂商逆矩阵只有四位小数，与精确求逆的结果不同；这项误差在报告中单列，不宣称二者逐位相同。

参考：[ARRI LogC 文档](https://www.arri.com/en/learn/camera-systems/image-science/log-c)、[Sony S-Gamut3 / S-Log3 技术说明](https://pro.sony/s3/cms-static-content/uploadfile/06/1237494271406.pdf)、[Colour 摄影机传递函数及其原始文献](https://colour.readthedocs.io/en/v0.4.4/colour.models.html)。

## LUT 插值

支持三线性和四面体，且独立于 33³ / 65³ 的表格尺寸。四面体算法依据单元格内三个小数坐标的排序选择六个四面体之一，使用四个顶点插值。相等分量位于共享面，边界连续。域外输入仍按 DOMAIN 钳制并计数。

输入范围可用 `DOMAIN_MIN` / `DOMAIN_MAX`（逐通道）或 Resolve 的 `LUT_3D_INPUT_RANGE`（三通道共用）声明，两者不能同时出现。一维 shaper（`LUT_1D_…`）不支持，会明确报错而不是忽略。

LUT 颜色管理与查表使用浮点数。最终显示才裁剪至当前显示色域（sRGB 或 Display P3）并量化；不同插值方式可能给出不同的非节点结果，应与参考调色软件使用同一种方式。

## 可复现的独立交叉验证

网站运行引擎为 Color.js + 项目 TypeScript；参考引擎为独立 Python 虚拟环境中的 **Colour Science 0.4.4**，固定 numpy 1.26.4、scipy 1.13.1。ACES 2.0 输出预设另由 OpenColorIO 2.6.0 验证。

```sh
python3 -m venv /tmp/chromatic-reference
/tmp/chromatic-reference/bin/pip install -r scripts/reference-requirements.txt
REFERENCE_PYTHON=/tmp/chromatic-reference/bin/python npm run verify:reference
```

`generate-reference.py` 不调用网站代码，也不读取 Color.js 实现。它生成确定性测试输入、Colour 参考值以及非线性 2³ / 33³ / 65³ LUT。随后 Vitest 调用真正的生产转换、插值与完整 LUT 处理链进行比较。

Colour 0.4.4 的内置 Oklab 使用旧 XYZ 矩阵，白点与 CSS 定义不完全相同。参考生成器使用 **Colour 的通用 XYZ_to_Iab 引擎 + W3C §19 公布的 D65 一致矩阵**，明确对齐数学定义，未更改生产代码或放宽 Oklab 误差阈值。

已验证：

- 1,755 个原生／摄影机传递函数案例，含转折、负值、灰阶和高光。
- 106 个标准 ACEScc 空间编解码案例，直接调用 `convertColor`，包含 `2⁻¹⁶`、`2⁻¹⁵` 及其两侧，防止只验证 LUT 工具函数而遗漏界面入口。
- 2,880 个 XYZ、Oklab、CIELAB 转换案例，覆盖 16 种基色及 Bradford 白点适配。
- 804 个三线性／四面体插值案例，覆盖全部六个区域、共享面、节点、端点、域外输入及完整 33³ / 65³ 文件。
- 360 个相机编码 → 非线性 LUT → BT.1886 → XYZ 混合的完整链路案例。

本次结果（5,905 个案例，14,205 个标量分量）：

| 分类                 | 最大绝对误差 |
| -------------------- | -----------: |
| 传递函数             |   5.69×10⁻¹⁴ |
| XYZ 解码             |    7.94×10⁻⁶ |
| XYZ 编码             |    8.99×10⁻⁵ |
| Oklab，同一 W3C 定义 |   8.33×10⁻¹⁶ |
| CIELAB               |   1.14×10⁻¹³ |
| LUT 插值             |   3.34×10⁻¹⁶ |
| 完整颜色管理链       |   1.43×10⁻¹¹ |

XYZ 误差主要来自不同文献中 ProPhoto 基色和摄影机矩阵的舍入精度，尤其 DJI 的四位小数逆矩阵。每组的阈值、最大误差、最差输入和期望值全部保留在 `artifacts/color-reference-report.json`；原始参考数据为 `artifacts/color-reference.json`，日志为 `artifacts/reference-run.log`。这些是实际执行结果，不是手工填写的通过标记。

参考引擎 NumPy 的 `where/select` 会同时求值未选中的对数分支，因此对负值案例产生运行时警告；结果必须全部有限，生成器用 `allow_nan=False` 强制验证，警告保留在日志。未安装 Matplotlib 不影响数值 API。

该验证不代表所有摄影机固件或所有 LUT 都与 Resolve/Baselight 一致，也不等于显示器测量校准或视觉外观认证。

## 图例数据与新增模型的验证

`npm run generate:figure-data`（需要与上文相同的 `REFERENCE_PYTHON` 环境）运行 `scripts/generate-figure-data.py`，从 Colour Science 0.4.4 导出：

- `src/data/spectral.json` 包含 360–830 nm、1 nm 的 CIE 1931 2° 和 CIE 1964 10° 观察者。配色函数图直接读取 380–780 nm 内的 401 个表值，色度图使用完整轨迹。10° 原表从 560 nm 起缺省的 z̄₁₀ 沿用 Colour 的零值约定。历史 CIE RGB 曲线来自 Wright 和 Guild 实验换基后的 5 nm 数据，网格间的读数标为插值。A 与 D65 的光谱积分使用配套的 5 nm 权重。[CIE 2° 原表](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer) · [CIE 10° 原表](https://cie.co.at/datatable/cie-1964-colour-matching-functions-10-degree-observer) · [CIE RGB 历史依据](https://doi.org/10.1002/col.20020)
- 相机网格按来源表的采样点计数。Sigma SD Merrill 有 29 点（400–680 nm、10 nm），另外三份表各有 81 点（380–780 nm、5 nm）。「四机共同网格」取四表共有的 29 个波长。Sony 在 730–780 nm 的 11 行 RGB 值相同，保留表值参与拟合。网格间隔和行数只能说明公开表的分辨率，独立测量次数须查仪器记录。Sigma 合计相对 RMS 为 36.14%。ARRI D21 与 Sony α7S III 原表随附于 `scripts/data/rawtoaces-data/`。[rawtoaces 原表](https://github.com/AcademySoftwareFoundation/rawtoaces-data/tree/e9b8503cf8a0641f40e5345d9757bde60c15f423/data/camera) · [NPL 相机数据](https://github.com/colour-science/colour/blob/v0.4.4/colour/characterisation/datasets/cameras/dslr/sensitivities.py)
- `src/data/gamuts.json`：Pointer（1980）色域（SC 光源下的 LCh，以及经 Bradford 适配到 D65 的 XYZ）、MacAdam（1942）椭圆（计算值列），以及 CIE 1931 2° 原始观察者 360–830 nm、1 nm 的 xy 轨迹。
- `src/data/tm30.json` 保存按 TM-30-18 从 99 条 CES 计算出的参考均值、被测均值、各分区样本数及其参考色相角平均值。§4.5 式 58–59 用后者定位矢量起点。HP1 的 h13 有 5 个样本，起点在 287.0294°。Rcs 与 Rhs 则使用该区标称中线 281.25° 分解位移。光谱视图使用同次 TM-30 计算的参考光谱，将被测与参考 SPD 按 5 nm 网格的 2° ȳ 加权到相同亮度。该归一化仅用于展示。[TM-30 §4.5–4.7](https://www.lightingservicesinc.com/sites/default/files/2023-04/ies_technical_memorandum_tm-30-20-e1_0.pdf#page=26)
- `tests/reference/figures.json`：供 `tests/figures-science.test.ts` 比对的独立参考值。
- `src/data/aces2-rec709-100nit.json` 只包含固定预设的 360 个上包络逆指数及来源信息。生成脚本通过 OpenColorIO 2.6.0 的着色器描述读取参数，无需 GPU。下述 CPU 对照和网页共享这组预设参数，色相节点、尖点与可达色度表仍由浏览器计算。
- `tests/reference/aces2.json`：由 `scripts/generate-aces2-reference.py` 调用 OpenColorIO 2.6.0 的内置变换生成（CPU 路径）：线性 Rec.709 经 Bradford 内置变换进入 ACES2065-1，再经 `ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - SDR-100nit-REC709_2.0` 与 `DISPLAY - CIE-XYZ-D65_to_sRGB` 得到 sRGB 码值；覆盖 9³ 色调映射晶格、−10 至 +8 档中性灰阶、14 个极值与边界色及 2,048 个非晶格样本。

已核对（`tests/figures-science.test.ts`）：

| 项目                                                     | 参考                                           |                       容差 |
| -------------------------------------------------------- | ---------------------------------------------- | -------------------------: |
| ZCAM J、C、h（白 203 cd/m²，L_A = Y_b = 40.6，普通环境） | `XYZ_to_ZCAM`                                  |                     1×10⁻⁶ |
| ZCAM 逆变换往返                                          | —                                              |                     1×10⁻⁷ |
| IPT、HPE LMS                                             | `XYZ_to_IPT`                                   |                    1×10⁻¹² |
| Color.js Jzazbz（白 203 cd/m²）                          | `XYZ_to_Jzazbz`                                |                     1×10⁻⁶ |
| DaVinci Wide Gamut 矩阵、DaVinci Intermediate            | `RGB_COLOURSPACES`、`oetf_DaVinciIntermediate` |                    1×10⁻¹⁰ |
| PQ、HLG、LogC4、S-Log3                                   | `eotf_inverse_ST2084` 等                       |                     1×10⁻⁹ |
| 普朗克轨迹（c₂ = 1.4388×10⁻²）、日光轨迹                 | `sd_blackbody`、`CCT_to_xy_CIE_D`              |                     1×10⁻⁹ |
| 最优色（等能白下的矩形反射率）                           | `sd_to_XYZ`                                    |                     1×10⁻⁹ |
| CCT、Duv（7 个色度点，Duv 绝对值至 0.01）                | `uv_to_CCT_Ohno2013`                           | CCT 绝对 0.1 K，Duv 1×10⁻⁶ |
| 10-bit / 8-bit Full 与 Legal range 码值                  | ITU-R BT.709、BT.2100 定义                     |                       精确 |

ACES 2.0 以 OpenColorIO 2.6.0 的逐点输出为对照，包含 814 个原始输入、2,048 个非晶格样本（NumPy 种子 20261211，各通道相对 0.18 在 ±6.5 EV 内均匀取档）和两个橙黄边界样本。2,864 个输入的 sRGB 通道绝对误差上限设为 2×10⁻⁵，实测最大差约 9.85×10⁻⁶。接近显示白时，浮点舍入会改变上包络拟合的二分判定，影响整段色相。浏览器直接使用该预设的逆指数并按 `(h − h₀)/(h₁ − h₀)` 插值，以适应非均匀色相间隔。审查样本 (12.97835519, 7.65910739, 0.03379499) 的最大通道差从 2.04×10⁻⁵ 降至约 1.19×10⁻⁷。[OpenColorIO 2.6 上包络拟合](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/v2.6.0/src/OpenColorIO/ops/fixedfunction/ACES2/Transform.cpp#L1171)

下列部分在仓库常规测试中采用性质检查：AgX 多项式近似（中性灰阶输出在 0–1 内，红通道在 +6.500 至 +6.501 EV 的高光截点附近有小于 4×10⁻⁷ 的 sRGB 编码回落）、ACES RGC（阈值内不变、极限映射到边界）、同色异谱样本（D65 下 XYZ 相等、A 下不同）。宽色域图例中超出最优色边界的采样比例（AP1 254/729、DWG 428/729、AWG4 376/729、S-Gamut3 374/729）由同一生成脚本用 Colour 的 `XYZ_outer_surface` 凸包检查得到，记录在 `tests/reference/figures.json` 的 `outsideOptimal`，并由单元测试与图例文字逐项核对。

最优色体积在等能光源 E 下取反射率 0–1，完美漫反射体 Y=1。凸包统计与绘图使用同一 5 nm 网格的积分白（XYZ 约为 1.00000924、1、1.00000994）做 Bradford 适配。越界判定取点到凸包各面的最大有符号距离，容差为相对 XYZ 的 10⁻⁹；黑、白两端都在壳面上。适配后的 E 色体积不是重新用 D65 光谱积分的结果。边界外比例不是虚色比例，也不是摄影机色域中不可见颜色的比例：真实的发光色也可能在该反射色体积之外。白色线圈用 5 nm 网格的矩形带通或带阻反射率近似 E 下 L* 10–90 的切片，不构成包含黑白端点的完整外壳。

Minimal AgX 的多项式与 outset 输出按 2.2 次幂解码成线性 Rec.709 显示值，再与 ACES 2.0 共用 sRGB 分段编码。在 Blender 4.3.0 的官方 sRGB 显示、AgX 视图、曝光 0、无附加 Look 下，同一 9³ 晶格的最大 sRGB 通道差为 0.21114。「蓝色对照」取节点 (0, 3, 5)，线性输入约为 (0.00198874, 0.05835778, 0.55519590)。表中并列标出两种实现的输出，并给出中灰对照。若要重新生成这两个外部参考样本，运行 `npm run generate:figure-data` 时将 `BLENDER_OCIO_CONFIG` 设为 Blender 4.3.0 的 `colormanagement/config.ocio` 路径。生成器核对该配置和所用 LUT 的哈希，写入 `src/data/agx-reference.json`。[Blender 4.3.0 配置及 LUT](https://github.com/blender/blender/tree/v4.3.0/release/datafiles/colormanagement)

CCT 与 Duv 在 CIE 1960 uv 平面求普朗克轨迹最近点。轨迹、黑体读数和等色温线共用完整 360–830 nm、1 nm 的 CIE 1931 2° 观察者。先按倒色温定位区间，再用黄金分割细化。包含 1000 K 和 100000 K 两个端点，超出范围返回空值。独立黑体积分覆盖 999.9、1000、75000、99000、100000、100001 K 等点。CIE 1976 u′v′ 用于显示，Duv 在 uv = (u′, 2v′/3) 中计算。「读数位置」的 D65 取 xy (0.3127, 0.3290)，其 Duv 约 +0.0032；相近色温的 6504 K 黑体在轨迹上。

拜耳图例把程序生成的 sRGB 测试图先解码为线性 RGB，再进行 RGGB 采样和双线性插值，最终编码回 sRGB 显示。误差 ×4 与 PSNR 均比较重建图与原图的 sRGB 编码值，PSNR 的峰值为 1；它们不表示线性曝光误差。回归测试覆盖黑白边缘的线性插值、已测通道保留与边界处的均匀色重建。

### RGB 变换晶格的坐标与动画

- ACES 2.0 输出变换（`src/science/aces2.ts`）移植 aces-core 参考 CTL（`Lib.Academy.OutputTransform`、`Lib.Academy.Tonescale`，transform ID `v2.0 … a2.v1`），预设为 `Output.Academy.Rec709-D65_100nit_in_Rec709-D65_sRGB-Piecewise`：线性 Rec.709 经 Bradford 适配转为 ACES2065-1，按 AP1 钳制到 `[0, 1024]`，转入 JMh（简化 Hellwig 2022 CAM，L_A = 100，Y_b = 20，dim 环境），色调曲线只作用于 J，色度压缩改 M，色域压缩沿等 h 线向焦点移动，最后以 Rec.709 D65 极限色域输出并裁剪到 0–1。首次调用时生成 cusp 与 reach M 表，并装入该预设的上包络逆指数。中性灰 0.18 输出约 10 cd/m²，场景值 128（`r_hit`）到达 100 cd/m²，晶格的 ±6.5 EV 范围内没有节点到达显示白；裁剪前 JMh 色相不变，晶格中由最终裁剪造成的色相偏差最大 3.7°。未实现 D60 白点模拟、其他峰值亮度与逆变换。Minimal AgX 与 Blender 4.3.0 的对照使用上文相同的晶格与显示编码。
- 关键帧之间以 `s = 3t² − 2t³` 做坐标插值，中间帧标为「过渡示意」，不代表变换强度或新的色彩空间。跨坐标域时轴标签标明「过渡」，仅关键帧显示对应的输入／输出状态。固定色样及矩阵读数明确标注输入与最终输出。
- RGC 第一步将 S-Gamut3 坐标过渡到 AP1，期间不显示 AP1 越界统计。第二步在 AP1 中插值，逐帧按当前未平移的坐标统计含负通道的节点（容差 `1e-9`）；通道大于 1 不算 AP1 色域之外。RGC 的 AP1 阶段按当前线性坐标重新生成显示颜色；各阶段颜色以扩展 sRGB 交给显示层裁剪，Display P3 屏幕上保留 sRGB 之外的部分。
- RGC 使用 `A = max(R,G,B)` 和 `d = (A − c) / abs(A)`；`A = 0` 时距离为零，重建结果也为零，包括 `[-1,0,0]` 等含负通道的输入。其余距离压缩和参数不变。

回归验证覆盖 ACES 2.0 与 OpenColorIO 的逐点比对、六个彩色方向的高曝光白收敛、显示编码、RGC 零最大值及邻域，以及 RGC 进度 `1 / 1.6 / 2` 对应的当前越界节点数 `206 / 117 / 0`。图例单元测试调用实际采样与插值函数；WebKit 检查状态标签、坐标域、读数及窄屏展示。

依据：[ACES 2.0 参考 CTL（aces-core）](https://github.com/aces-aswf/aces-core)、[ACES 输出变换文档](https://docs.acescentral.com/system-components/output-transforms/)、[Minimal AgX](https://iolite-engine.com/blog_posts/minimal_agx_implementation)、[ACES RGC 规范](https://docs.acescentral.com/rgc/specification/)。
