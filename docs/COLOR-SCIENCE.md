# 影视色彩工作流、色度学与数值验证

同一个灰点经过不同处理阶段会得到不同数值。**场景曝光**以线性 0.18 表示中灰。**显示光**用 cd/m² 表示，取决于输出变换和监看条件。**画布预览**将显示光归一到浏览器可绘制的范围。改变画布色域会影响预览色和裁剪提示，摄影机码值、工作空间坐标和监看读数保持不变。

## 摄影机、调色与监看

三个视图使用同一幅合成 D65 场景。312 × 104 的线性 BT.2020 测试信号包括漫反射和高光、彩色色块，以及围绕 18% 灰的 −6 至 +6 EV 灰阶。球面测试信号按 1/64 档构造，轮廓在场景光中混合。平面色块与灰阶保留独立的精确输入。0 EV 处相对 Y = 0.18，+6 EV 处 Y = 11.52。原始采样网格由 [test-frame.ts](../src/science/test-frame.ts) 定义，独立于画布尺寸和设备像素比。

| 视图        | 保持不变的条件               | 读图方法                                                                                                 |
| ----------- | ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `pipeline`  | 同一场景                     | 沿灰阶比较摄影机 G′、工作空间 G 和监看信号第二分量。点选画面读取该像素的完整处理过程。                   |
| `workspace` | 摄影机、曝光、调色参数和监看 | A、B 分别用 DWG / Intermediate 与 ACEScct，按所选工作空间决定顺序。下图读取当前像素所在行的调色后 G 值。 |
| `monitor`   | 摄影机、曝光和工作空间处理   | 比较同一 AP0 刺激经两种输出变换后的信号和绝对显示光。示波器跟踪 A。                                      |

默认链路为 ARRI Wide Gamut 4 / LogC4 → DaVinci Wide Gamut / Intermediate → ACES 2.0 → BT.709 / BT.1886，监看对照为 P3-D65 限制色域的 1000 cd/m² PQ。摄影机输入提供下文的 11 种组合。虚拟摄影机用基色矩阵、白点适配与曲线对同一刺激编码，保留超出 0–1 的浮点 Log，未模拟光谱响应、噪声、机内裁剪或专用 IDT。手动输入的三个 0–1 Log 值直接替换指定色块，其他像素保持原样。切换摄影机预设后，同一手动数值按新曲线和基色重新解读。

### 场景处理

1. 将摄影机信号解码到相对 XYZ D65，乘以 `2^EV`。曝光补偿范围为 −4 至 +4 EV，保留原始摄影机码值。
2. 转入所选工作空间。设 x 为某一通道的编码值，m 为三个编码值的算术平均，p 为该曲线对线性 0.18 的编码。对比度 c 取 0.5–1.5，饱和度 s 取 0–2。教学算子为 `p + c × (x − p) + c × (s − 1) × (x − m)`。m 仅用于计算通道偏差。两个控制均为 1 时保留原值。
3. 把调色结果限制到场景线性 ±65504 对应的编码范围，再解码并转入 ACES2065-1。先限幅可避免负色域分量经强饱和度调整后触发指数溢出。此处仅模拟半精度容器的幅度上限，未模拟其量化舍入。解析曲线本身不加这道限制。

### ACES 2.0 输出条件

输出变换先按所选限制色域和亮度渲染，再转换到交付信号的基色、白点与编码。各预设使用 D65 创作白，具体组合见 [monitor.ts](../src/science/monitor.ts) 和 [Academy 输出参数](https://docs.acescentral.com/system-components/output-transforms/parameters/)。

| 监看 ID                        | 渲染限制色域 | 交付信号                         | 峰值 cd/m² |
| ------------------------------ | ------------ | -------------------------------- | ---------: |
| `rec709`                       | BT.709       | BT.709 D65，零黑位 BT.1886       |        100 |
| `p3-d65`                       | P3-D65       | P3-D65，Gamma 2.6                |        100 |
| `p3-dci`                       | P3-D65       | P3-DCI，Bradford 适配，Gamma 2.6 |         48 |
| `dci-xyz`                      | P3-D65       | DCDM X′Y′Z′，D65，ST 428-1       |         48 |
| `pq-1000`、`pq-4000`           | P3-D65       | BT.2020 D65，ST 2084 PQ          | 1000、4000 |
| `pq-1000-2020`、`pq-4000-2020` | BT.2020      | BT.2020 D65，ST 2084 PQ          | 1000、4000 |
| `hlg-1000`                     | P3-D65       | BT.2020 D65，BT.2100 HLG         |       1000 |

两种 48 cd/m² 影院条件共用 P3-D65 的 100 cd/m² SDR 渲染，再把输出光标定到 48 cd/m²。P3-DCI 将白点适配到 xy (0.314, 0.351)。[DCDM](https://colour.readthedocs.io/en/latest/_modules/colour/models/rgb/transfer_functions/dcdm.html) 保留 D65 创作白，对 XYZ 各分量按 `(分量 / 52.37)^(1/2.6)` 编码，12-bit 白点约为 (3883, 3960, 4092)。

限制色域内的渲染结果先在显示线性光中限幅。转换到交付基色后仍可能出现负通道，HLG 的逆 OOTF 也可能产生超过 1 的信号。`signal_clipped` 标记交付编码阶段的裁剪。发生裁剪时，读数按实际保留的浮点信号重算，HLG 三通道一起解码。画布把各自的显示光除以各自峰值，DCI 白另做 Bradford 到 D65 的预览适配。色差计算保留原生显示白与绝对亮度。

### 示波器与逐像素 CSV

视频分析读取 A 的浮点 R′G′B′。波形图按原图列位置累积 Y′，RGB 分量图分别累积三通道，矢量示波器用 Cb 作横轴、Cr 作纵轴。重合样本按对数密度分档，越界提示优先显示。BT.709 的 `Kr/Kb` 为 0.2126/0.0722，BT.2020 为 0.2627/0.0593。非恒定亮度矩阵按 `Y′ = Kr R′ + (1 − Kr − Kb) G′ + Kb B′`、`Cb = (B′ − Y′) / [2(1 − Kb)]`、`Cr = (R′ − Y′) / [2(1 − Kr)]` 计算。Y′ 是编码信号，显示光 Y 来自线性 XYZ。

| 10-bit 4:4:4 | R′G′B′ 与 Y′    | Cb、Cr            | 可存视频码 |
| ------------ | --------------- | ----------------- | ---------- |
| Legal        | 64 + 876 × 信号 | 512 + 896 × 色差  | 4–1019     |
| Full         | 1023 × 信号     | 512 + 1023 × 色差 | 0–1023     |

取最接近的整数，半码向远离零的方向取整，再限到视频数据范围。Legal 保留标称黑位以下与白位以上的余量。色差分量 −0.5 和 +0.5 在 Legal 下分别为 64、960，在 Full 下为 1、1023。P3 以 10-bit Full 显示分量，DCDM 用 12-bit Full，均不套用视频 Y′CbCr 矩阵。切换 Full/Legal 只改整数码与示波器刻度，浮点信号和计算亮度不变。[BT.2100-3 表 9](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.2100-3-202502-I%21%21PDF-E.pdf)

CSV 默认导出整帧，也可只取当前行或单个像素。`extent` 分别为 `frame`、`scanline`、`point`。原图的 `width_px`、`height_px` 和行优先坐标保留不变，左上角为 `x=0, y=0`。`selected` 标记取样点，每种范围的首条记录都含 `replay_url`。链接的 `pipe` 参数保存摄影机、工作空间、A/B 监看、曝光和调色参数、像素索引、手动色块、码值范围和示波器。参数无效时恢复默认条件并提示。

- `camera_log_*`、`decoded_d65_*`、`exposed_d65_*` 分别记录摄影机码值、解码与曝光后的相对 XYZ。
- `work_input_*`、`work_raw_*`、`work_output_*` 依次记录调色前、限幅前与实际送往解码器的坐标。`work_limited` 记录限幅，`aces2065_1_*` 为场景线性 AP0。
- `signal_*`、`code_*`、`y_prime_code`、`cb_code`、`cr_code` 对应交付信号、整数分量码和视频读数。影院输出不适用的矩阵和色差码列留空。双路实验分别保存 A、B 的浮点信号、整数码、位深和范围。B 路字段添加 `b_` 前缀。视频矩阵和示波器列针对 A。
- `display_cd_m2_*` 为原生白点 XYZ，`y_cd_m2` 取 Y。`display_x`、`display_y` 与 `display_u_prime`、`display_v_prime` 分别是 CIE 1931 xy 和 CIE 1976 u′v′，黑点留空。`linear_bt2020_cd_m2_*` 表示同一物理刺激在 BT.2020 基色中的绝对值。`preview_8bit_*` 只描述浏览器预览。双路视图另有 `b_*` 列和有效时的 `delta_e_itp`。

## 三维工作台

### 22 个源与 43 个目标

22 个源都可作目标。这里用基色矩阵、白点适配和编码函数转换同一个颜色，单纯选择 Log、PQ 或 HLG 不会调用 ACES 输出变换。XYZ 的共同基准为 D65 相对 Y = 1。

| 源类型     | 可重放的模型 ID                                                               |
| ---------- | ----------------------------------------------------------------------------- |
| 调色与交换 | `dwg-intermediate`、`dwg-linear`、`acescct`、`acescc`、`acescg`、`aces2065-1` |
| 摄影机 Log | `arri-logc4`、`sony-slog3-cine`、`red-log3g10`、`canon-clog2`                 |
| 摄影机线性 | `camera-arri4`、`camera-sgamut3`                                              |
| 视频与 HDR | `rec709`、`rec1886`、`rec2020`、`rec2100-pq`、`rec2100-hlg`                   |
| 平面与网页 | `p3`、`srgb`、`srgb-linear`、`a98rgb`、`prophoto`                             |

另有 21 个分析目标。感知与三刺激模型包括 Oklab、OKLCH、CIELAB D50/D65、CIELCh D50、CIELUV、LChuv、XYZ D50/D65。信号与几何模型包括两种 Y′CbCr、HSL、HSV、HSV 六棱锥、HSL 双六棱锥。视觉与 HDR 模型包括 LMS-HPE、IPT、CAM16-UCS、Jzazbz、ZCAM、PQ 版 ICtCp。自定义 Look 和 LUT 属于处理模式，另行计算。

各通道在**源编码坐标**内等距采样，可取 5³、9³、13³ 点。线性和普通 RGB 取 0–1，Log 取场景线性 0 与 1 编码后的两个端点。DWG / Intermediate 约为 0–0.513837，ACEScct 约为 0.072906–0.554795，LogC4 约为 0.092864–0.427519。这个切片不覆盖摄影机的完整动态范围。PQ 从 0 采到所选峰值的信号，HLG 固定 0–1。目标坐标允许超出绘图标尺。

`rec709` 在三维工作台表示 BT.709 OETF，`rec1886` 表示 BT.709 基色与 BT.1886 显示响应，`rec2020` 使用 Gamma 2.4。影视监看预设中的 `rec709` 指 ACES 渲染后的 BT.1886 交付。`p3` 是 Display P3，区别于监看页采用 Gamma 2.6 的 P3-D65。

### 严格视图

新实验开启「严格等比例」「无光照点色」，LUT 默认四面体插值。对于缺少这些字段的旧 URL，仍使用示意比例、球面着色和三线性插值。控件显示实际状态。

- Oklab 绘图位置为 `(a, L − 0.5, b)`，三轴使用同一单位。
- CIELAB 与 CAM16-UCS 都按 `(a/200, (明度−50)/200, b/200)` 放置。CIELAB 用 `L*`、`a*`、`b*`，CAM16-UCS 用 J′、a′、b′。严格模式保持同一模型内三个分量的相对比例。
- CIELUV 与 CIELAB 共用严格标尺，三个笛卡尔分量均除以 200。两侧每单位 `L*` 对应相同长度。CIELCh 和 LChuv 先还原相应的笛卡尔分量，示意模式保留原有比例。
- XYZ、线性 RGB 与影视 Log 各轴统一缩放和平移。0–1 是参考标尺，浮点工作空间仍保留负通道和超白值。
- 共同绘图空间的两侧复用相同轴定义、数值端点、正交相机与缩放，不分别适配点云大小。
- 原生视图与自动预览也使用模型对应的数值轴。圆柱模型的水平轴标注为笛卡尔分量，ACEScc 标尺为 −0.36 至 0.56。
- HSL / HSV 圆柱按 S%/200 绘制半径，六棱锥按 C = max − min 缩放，中心到顶点为 C/2。对 sRGB 单位立方体，两图高度均为 1。Display P3 纯红转 HSL 时 S = 152.3457%、半径为 0.76173，转 HSV 时 V = 109.3066%。输出色样越过显示边界时，工作台列出裁剪前的显示编码与实际 8-bit RGB。
- 正交投影会丢失深度信息。在 XYZ 中量出的欧氏距离也没有感知色差的含义。工作台比较的是相对 XYZ 往返误差。同色异谱图另按所选光源和适配白点计算 CIEDE2000。

关闭「严格等比例」可查看示意轴。球面着色会添加高光和阴影，独立色样始终使用纯色。LUT 与 Look 的输出色样对应当前混合强度，不受「保留输入色」影响。标准转换的色样取目标实际解码色，映射进度只改变图形位置。超出画布范围的颜色在 sRGB 或 Display P3 预览中标记并裁剪，转换坐标不变。

BT.1886、PQ、HLG 的非负显示光约束与 ACEScc 的编码下限、解码上限会造成不可逆损失。逐样本比较转换前后的相对 XYZ，任一分量非有限或绝对误差大于 10⁻⁷ 时，状态栏计数并为选中样本显示提示。此阈值仅用于数值往返检查。共同视图按目标实际解码结果绘图。

HSL / HSV 使用 `S ≤ 0.001%` 的无效色相约定，并检查 sRGB 通道间 `1e-12` 的中性容差，避免白色附近的饱和度除法放大舍入误差。无效色相显示为「未定义」，重新解码时传回 Color.js 的缺省角度。

### Look、LUT 与分享状态

自定义 Look 的默认处理空间为 DWG / Intermediate，也可以使用 ACEScct、线性 ACEScg 或兼容旧分享的扩展 sRGB。先把源样本转入所选空间，依次计算启用的教学阶段，再在**该空间的三个通道上**按强度混合原值与处理结果。对立轴中的 E 是通道算术平均，不能当作物理亮度。除旧 sRGB 阶段外，解码前按场景线性 ±65504 限幅。LUT 则先按输入约定编码，查表后按输出约定解码，最终在**相对 XYZ** 中混合强度。两种处理都使用共同绘图空间，绘图选择不会改变处理结果。

从主流程进入三维 Look 会沿用当前工作空间，进入 PQ 图例会沿用监看 A 的 4000 cd/m² 峰值（其余预设从 1000 cd/m² 开始）。这些图例有独立的点阵和处理参数。三维分享使用 `state` v3，记录源、`lookSpace`、`hdrPeak`、处理参数、图形设置和筛选条件。选中样本编号随链接保存。旧版 v1/v2 缺失源时按 sRGB 重放，Look 也保留扩展 sRGB 处理，旧原生 Look 和 LUT 视图迁入共同 Oklab。v3 要求明确的源、处理空间和 PQ 峰值，原生处理视图回放时转入共同 DWG / Intermediate。v1 的目标或对照 `ycbcr709` 重放为 `ycbcr-srgb`，即 sRGB 编码配 BT.709 矩阵。v2 起两种模型分开存储。重新分享会保留迁移后的定义。

标准 `ycbcr709` 先取 BT.709 OETF 编码的 R′G′B′，再用 BT.709 矩阵得到浮点全范围 Y′ 和以零为中心的 Cb、Cr。「色度平面」沿 Y′ 轴正投影。ICtCp 图的对应投影沿 I 轴。

### 取景与导出

PNG 按导出尺寸重绘两侧点阵，两图使用同一视角和缩放。「PNG 导出样本」默认只保留模型域内点，两侧共用原始样本索引，按可见集合及参考图例重新取景。选择「全部样本（含域外外推）」可包含模型域外点。页脚按实际绘制集合统计显示裁剪与往返损失，另列域外数量、所选样本编号、绘图坐标、可见线圈及白点适配。LUT 附上两端编码、插值、DOMAIN 钳制数量和适用的亮度条件。显式指定的 `?display=srgb|p3` 会随链接保留。自动模式由接收设备决定。重开带 LUT 的实验需重新选择文件。

原生跨空间映射在 0% 使用源标尺，100% 使用目标标尺，中间帧隐藏数值轴和物体色边界。读数与色样标明最终转换。点击「适合全部点」后，工作台会在改变筛选、展开或收起「高级」、改变窗口尺寸时，按两幅画布的可见点与参考线重新计算共用的缩放比例。手动缩放或重置相机会退出自动取景。切换图例会按该图例的相机预设重新取景。

### HDR 坐标、ICtCp 与色貌模型

三维坐标转换以相对 XYZ 为共同基准。PQ、HLG、ICtCp、Jzazbz 和 ZCAM 使用 **Y = 1 对应 203 cd/m²**，Rec.709／BT.1886 预设使用 100 cd/m²。两端独立解释白位，LUT 输出采用自身声明的显示编码与白位。纯坐标变换保留相对 Y，跨标尺时物理亮度可能改变。切换左侧对照只改变绘图。摄影机 Log 未指定显示条件时，输入光量和输入 ΔEITP 留空。影视监看页另用 ACES 渲染后的实际模型亮度。

- **PQ** 按 [BT.2100 表 4](https://www.itu.int/rec/R-REC-BT.2100-3-202502-I) 采用 ST 2084 逐通道变换绝对线性 BT.2020 显示光。203 cd/m² 白的归一化信号约为 0.580689。源峰值可选 1000、4000、10000 cd/m²，采样上端分别约为 0.751827、0.902572、1。改变采样上端不改变参考白或曲线。
- **HLG** 三维空间和 LUT 采用 BT.2020、零黑位、1000 cd/m² 参考显示。逆 OETF 得到场景 RGB 后，先算 `Ys = 0.2627 R + 0.6780 G + 0.0593 B`，再把三通道都乘以 `峰值 × Ys^(γ−1)`。γ = 1.2 时，75% 中性信号约对应 203.152 cd/m²，精确的 203 cd/m² 对应约 0.749877。逆变换也共用亮度增益，饱和色可产生大于 1 的编码。三维坐标保留该外延，监看输出按交付范围处理。底层函数另按 [BT.2100-3 表 5 注 5f](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.2100-3-202502-I%21%21PDF-E.pdf#page=9) 区分 400–2000 cd/m² 和范围外的系统 γ 公式。传递函数图只画场景 OETF。
- **ICtCp** 先将绝对线性 BT.2020 转到 LMS，逐锥体应用 PQ 逆 EOTF，再按 BT.2100 表 7 得到 I、Cₜ、Cₚ。图和数据都保存原始 Cₜ。按 [BT.2124 附件 1](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.2124-0-201901-I%21%21PDF-E.pdf#page=5) 计算 `ΔEITP = 720 × √(ΔI² + (ΔCₜ/2)² + ΔCₚ²)`。即使源是 HLG，也先还原成绝对显示光再转换到 PQ 版 ICtCp。两端线性 BT.2020 各分量均须在 0–10000 cd/m² 内，边界舍入容差为 10⁻⁸ cd/m²。负锥体响应的对称外延仅用于绘图和反算。跨监看条件的差值包含实际亮度和白点差异，不能直接作为母版验收阈值。

[CAM16-UCS](https://doi.org/10.1002/col.22131) 使用 Color.js 的 CAM16-JMh 环境，D65、参考白 Yw = 100、背景 Yb = 20、适应亮度 LA = 0.2 × 64/π ≈ 4.07 cd/m²，平均环绕，非完全适应。普通域内 `J′ = 1.7J / (1 + 0.007J)`，`M′ = ln(1 + 0.0228M) / 0.0228`，以 h 把 M′ 分解为 a′、b′。该条件下 D65 白约为 (100, −1.90, −1.08)。对于部分虚基色，正向压缩按符号外延，反算恢复负半径与原色相。这只保证所测点阵的几何回算，不能解释为真实色貌。

同色异谱读数保留原光源下的刺激 xy，另列 Bradford 到 D65 后的 xy。色样使用适配结果，ΔE₀₀ 在 Color.js 的 D50 CIELAB 中计算。单色光和黑体色样先裁剪负线性显示通道，再将峰值通道归一为 1。等色相线的色带标记当前显示色域的裁剪区段，坐标路径和色相漂移使用裁剪前的数据。

CAM16-UCS、Jzazbz、ZCAM 和 ICtCp 图对负 XYZ 或可见色度凸包外的输入标出域外。Jzazbz 与 ZCAM 另查负锥体响应，ICtCp 另查 BT.2020 分量范围。凸包取 CIE 1931 2° 的 360–830 nm、1 nm 数据，xy 边界容差约 0.00071，负 XYZ 的相对容差为 10⁻¹⁰。零光刺激有效。页面分别报告模型域外、显示裁剪与 XYZ 往返损失。

ZCAM 采用 D65 相对 XYZ。源白与适配目标白的色度相同、两步适应程度相等时，CAT02 增益相消。计算相对明度 J 与彩度 C 时，分子和参考白亮度中的共同因子也相消。由此直接缓存参考白亮度、背景亮度与环境因子 F_s 对应的系数。这一简化限于固定 D65 的相对量，不能直接用于不同白点或绝对亮度 Q、绝对彩色度 M。另用六组白亮度、背景和环境变化核对连续调用的正反转换。[Colour 的 ZCAM 计算流程](https://colour.readthedocs.io/en/latest/_modules/colour/appearance/zcam.html)

## 双点、切片和数据导出

正交投影时，选中点可能被更靠前的样本遮挡。三维图按深度绘制点阵，再按选中点的原始投影位置叠加无光照点色和编号引线。虚线引线表示原点色被遮挡，方框表示 A，圆环表示 B。共用缩放使一个绘图单位短于标注色样的宽度时，引线末端改用当前画布的 8-bit RGB 数字。点击圆心或编号按标记拾取，普通点按从前到后的顺序拾取。重合时 B 居上，可通过各自的编号色样选择。独立输入/输出色样用于核对实际颜色，尤其是选择「保留输入色」或启用球面着色时。

- 参考网格经过当前绘图模型的原点。笛卡尔图按标尺的四分之一划分，极坐标图采用同心圆，六棱锥图采用六边形。虚线将选中点沿竖轴投到基准面，代表几何位置。网格不表示物理色域边界。没有定义坐标的映射过渡帧不绘制网格或投影。
- 「CIE XYZ · D65」跟踪当前所选点。固定 A 后，这个点为 B。输入取源空间转得的相对 XYZ，输出取目标解码或当前强度混合后、显示裁剪前的颜色。xy 按三刺激值之和归一，u′v′ 使用 CIE 1976 坐标。Δu′v′ 为输入与输出色度的欧氏距离，不含亮度。[CIE 1976 色度图定义](https://cie.co.at/eilvterm/17-23-073)
- CSV 和 JSON 的 `source_xyz_d65_*`、`output_xyz_d65_*` 为相对三刺激值，白点 Y = 1。两端分别给出 `xy_d65_x`、`xy_d65_y`、`u_prime`、`v_prime` 和 `chromaticity` 状态。XYZ 任一分量非有限记为 `invalid`，三分量绝对值均不超过 10⁻¹² 记为 `black`，超出可实现范围记为 `outside`。只有 `defined` 给出色度，两端都有效时才写入 `delta_uv_prime`。单纯在屏幕色域外的刺激仍可具有有效色度。
- `left_position_x/y/z` 与 `right_position_x/y/z` 保存左右图正在使用的三维绘图位置，已应用模型的比例和居中规则，尚未做相机投影。标准转换的 `target_*` 始终表示终点坐标。跨空间的过渡位置仅用于重现画面。
- `display_unclipped_*` 和 `display_8bit_*` 分别表示当前输出色样在所选画布色域中的浮点值与裁剪量化结果。`output_srgb_*` 保留颜色在扩展 sRGB 中的中间表示。请按 `display` 字段解释画布通道。`dot_color_source` 指定辅助跟踪是否沿用输入色。`right_dot_8bit_*` 记录右图点色，`dot_shading` 标记是否附加明暗效果。带光照的点色记录的是底色。
- 8-bit 量化将显示通道钳制到 0–1，再乘以 255 并四舍五入。距离半整数不超过 10⁻⁹ 个码值时按半码向上取整，例如 Oklab 往返把 0.5 变为 0.49999999999999994 时仍取 128。该规则仅用于绘制与导出的 8-bit 通道，XYZ、浮点信号、色差和越界判定不做此处理。
- A、B 都对应原始采样格点，编号从 1 开始。改变密度时按归一化通道位置就近取新网格点。中灰快捷键选相对 Y 最接近 0.18 的中性样本，白点快捷键选采样上端。PQ 的上端对应所选峰值。
- 分别比较输入 A/B 和输出 A/B。标准转换取终点解码色，Look 和 LUT 取当前强度下的结果，都使用显示裁剪前的 XYZ。ΔE₀₀ 在 CIELAB D50 中计算，ΔEOK 保留 Oklab D65 原单位。任一刺激无效、在可实现色度范围外或相对 Y 超过 1 加 10⁻⁷ 时，这两项留空。HDR 实验另按绝对光域判断 ΔEITP，亮度超过参考白仍可有效。只有固定 A 后的 B 行写入 `ab_input_delta_e_00`、`ab_input_delta_e_ok`、适用的 `ab_input_delta_e_itp` 和对应的 `ab_output_*`。
- 三维筛选在两幅图上保留同一组原始编号。目标负通道检查 RGB 坐标，LUT 模式检查 100% 原始输出。Log 空间按负码值筛选。以 ACEScc 为例，线性黑点编码约为 −0.3584，负码值本身无法判断色域越界。显示负通道与显示越界检查当前显示色域裁剪前的输出。通道判定容差为 10⁻⁷。PNG 将筛选结果与 HDR 样本选项取交集。页脚分别报告筛选隐藏的数量、剩余样本中因 HDR 输入域而省略的数量及全网格域外总数。A、B 的未绘制原因单独标注，同时满足两个排除条件时两者均列出。未选中的点不参与绘制和鼠标取样，已固定的读数保留。
- 二维切片将完整 RGB 网格的六个面映射到 Oklab，每个网格单元按相同对角线分成两个三角形。固定 L 时画出与等明度平面的交线，横纵轴为 a、b。固定 h 时使用通过中性轴的半平面，仅保留 C ≥ 0，横纵轴为 C、L。「取当前源色」保留未舍入的明度或色相，分享链接也使用该值。切面只接触单一顶点时显示接触点，共面三角形保留边线。灰线为输入，彩线为输出，最大 C 取所有交线端点与接触点的最大色度。切片独立于三维筛选。线性插值精度受采样密度影响，非线性映射折叠或内部极值可能使截线与真实边界不同。
- LUT 诊断对原文件每通道统计小于 0 和大于 1 的节点数。沿同名输入轴相邻两节点，输出下降记为局部反转，连续为 0 或连续为 1 记为边界平台。容差均为 10⁻⁷。平台仅提示可能发生裁剪。灰轴最大 C 和最大 |Δh| 使用当前网格和处理强度，按显示裁剪前的 Oklab 值计算。色相仅比较两端 C ≥ 0.01 的非中性输入，取最短角距。
- CSV 与 JSON 保存完整网格。字段 `selected`、`pinned`、`visible` 分别标记当前点、固定点与三维筛选结果。CSV 的空字段和 JSON 的 `null` 表示无效或不适用。CSV 首条数据的 `replay_url` 和 JSON 的 `replayUrl` 指向实验。JSON 另含设置、双点色差及适用的 LUT 诊断结果。数据文件可包含本地 LUT 名称和计算结果，分享前请核对。
- `source_min`、`source_max` 给出原生采样端点。`source_R/G/B` 是相应源的原生坐标。`source_reference_white_cd_m2` 与 `output_reference_white_cd_m2` 分列输入、输出对应的参考白。只有标尺已知且 Y 非负时，才填写 `source_y_cd_m2`、`output_y_cd_m2`。`hdr_reference_white_cd_m2` 记录涉及 HDR 时的 203 cd/m² 约定。`source_peak_cd_m2` 用于 PQ 或 HLG 源。
- Look 的 `stage_space`、`stage_input_*`、各阶段列、`stage_mixed_*`、`stage_output_*` 和 `stage_limited` 区分处理坐标、强度混合与实际限幅。LUT 的 `lut_input_*`、`lut_lookup_*`、`lut_output_raw_*` 分别记录查表前、DOMAIN 限制后和原始查表结果。`lut_decode_input_*` 保存送入解码器的值，`lut_output_limited` 标记输出端处理。PQ 仅在 0–1 内解码，HLG 负信号按零处理，扩展 LUT 可保留 HLG 的正向超白。BT.1886 两端按需列黑白位，PQ/HLG 列参考白，HLG 另列峰值。
- 可用 Web Crypto 时，按原始文件字节计算 SHA-256，同时分批解析 LUT。选择新文件或恢复默认会使尚未完成的旧读取失效。带指纹的链接会在首次导入及后续每次换文件时核对原始指纹。不匹配时保留此前已加载的文件。「解除指纹关联」只解除本次复现的限制，新分享链接仍记录当前文件的指纹。普通本地实验和旧版无指纹链接可自由更换文件。无法使用 Web Crypto 时，带指纹的链接需在 HTTPS 或 localhost 下核验，或先解除关联。链接不含 LUT 文件内容。

## 视觉与色度实验

播放时连续累积时间，曲线、读数和标签共用控件实际落到的采样值。配色函数每步 1 nm，黑体对照每步 5 nm，相机拟合随表格或共同网格取 5 或 10 nm。方向键逐点移动，按住 Shift 每次移动十点。曝光游标每步 0.05 EV 并显示两位小数。在 S-Log3 的标称上限附近，+5.25 EV 对应 Full 1022，+5.30 EV 已进入公式外推。

### 演示与出版图版

演示视图、窄屏读数和出版图版复用相同的计算结果。每张图保留当前条件和关键读数。演示时可展开详细参数。三维分享 URL 在演示时增加 `mode=present`，模型数值、采样与 LUT 指纹的约定不变。

图版将当前参数和读数固定为一次快照。二维绘图复用原始绘图函数，按出版矩形重新绘制。三维图版沿用 PNG 的筛选、HDR 模型输入域及相机取景规则。位深实验保留原画布像素，以免重采样时虚增可辨灰阶。SVG 使用独立的路径、文字、渐变和嵌入的图像。色度底色及可选球面着色包含栅格。纸面主题不修改图内观察背景。SVG 适合继续编辑，文字使用阅读端的可用字体。[W3C SVG 路径](https://www.w3.org/TR/SVG2/paths.html)

PNG 和 PDF 由浏览器把同一份图版绘入 sRGB。宽色域源画布转到 sRGB 后可能有额外的色域裁剪，数值验算应使用 CSV 或 JSON。PDF 为宽 10 英寸的单页 RGB 图像，2400 和 3600 px 分别对应 240 和 360 ppi。像素采用无损压缩，中文与数学符号固定在图像中。文件没有印刷用 ICC 输出条件，也不代表实际屏幕的 HDR 亮度。[PDF 图像字典](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.6.pdf#page=340)

### 图表数值与 CSV

图表按点击导出时的控件状态生成 UTF-8 CSV。正在播放的图表会暂停并保留文件中所选的取样位置。取样列保留计算精度，`selected` 标记当前行。物理量、取样和裁剪按下列约定解释。浏览器未允许下载时，仍可查看和复制同一快照。自动复制去掉文件开头的 UTF-8 BOM，文本框中的换行由浏览器规范化。

- **白点局部图**在 CIE 1960 uv 平面等比例绘制，轴范围随两点缩放。箭头从黑体指向对照，蓝色虚线经过对照色温对应的普朗克轨迹点并沿法线延伸。两点重合时不绘制方向箭头。导出的 `blackbody_u_1960`、`blackbody_v_1960` 和对应的 `reference_*` 为此图的坐标。1976 坐标满足 u′ = u、v′ = 1.5v。

- **黑体辐射**按波长计算相对辐射，380–780 nm 每 5 nm 一行，各自除以 560 nm 处的值。默认对照为 [CIE D65](https://cie.co.at/datatable/cie-standard-illuminant-d65)，固定黑体后换用所选温度下的光谱。CSV 的 `blackbody_*` 和 `reference_*` 含两组 xy、u′v′、反算 CCT 及 Duv，另列当前倒色温、峰值波长和两者的 `delta_uv_prime`。勾选六档叠加时附加六列，并将纵轴固定到 0–8。底色以单色光示意波长。光谱峰值来自连续的波长域普朗克函数，λmax = c₂ / (4.965114231744276 × T)，其中 c₂ 与本图使用的 1.4388×10⁻² m·K 一致。[NIST · Wien 位移常数的表达式](https://physics.nist.gov/cuu/pdf/RevModPhys.93.025010.pdf#page=49)
- **白点与色度距离**使用完整 [CIE 1931 2° 观察者](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer) 的 360–830 nm 数据积分黑体。D65 对照点采用 [BT.709 标称白点](https://www.itu.int/rec/R-REC-BT.709/en) (0.3127, 0.3290)，与短窗口光谱单独定义。6504 K 黑体和 D65 的 Δu′v′ 约为 0.00383。Duv 在 CIE 1960 uv 中计算相对普朗克轨迹的有符号距离，两个值分别约为 0 和 +0.00321。[Ohno · CCT 与 Duv](https://www.nist.gov/publications/practical-use-and-calculation-cct-and-duv)
- **配色函数**每张表有 401 行。两图均含 2° XYZ 配色函数和同一波长的 xy、u′v′。XYZ 图开启 10° 叠加时额外导出 10° 配色函数和 xy。RGB 图用 `rgb_interpolated` 标记在相邻原表点间插值的 320 行。XYZ 与 RGB 的单位不同。
- **相机拟合**使用页面载入的六位小数传感器表。令 S 与 C 分别为每列对应一个波长的相机 RGB 矩阵与观察者 XYZ 配色函数矩阵。拟合矩阵 M = C Sᵀ (S Sᵀ)⁻¹，局部残差为 M S − C，合计相对残差为两者的 Frobenius 范数之比 ‖M S − C‖ / ‖C‖。CSV 逐点输出参与拟合的网格、原表 `sensor_*`、上图 `plotted_*`、观察者、拟合结果和带符号残差。`matrix_X_R` 等九列为原表拟合系数，`relative_rms` 和各通道残差按比例导出。切到共同网格时，两图、读数和文件都使用 400–680 nm 间的 29 个相机点。上图仍按该相机原表的最大通道值归一，这一步不参与拟合。
- **CIE 色度图**比较 17 组原生基色和白点。交付与工作空间包括 BT.709、P3-D65、BT.2020、DWG、AP0、AP1。摄影机包括 ARRI Wide Gamut 3/4、S-Gamut3 与 S-Gamut3.Cine、REDWideGamutRGB、Canon Cinema Gamut、V-Gamut、Blackmagic Wide Gamut 和 D-Gamut。另保留 Adobe RGB (1998) 与 ProPhoto RGB。sRGB 与 BT.709、N-Gamut 与 BT.2020 分别共用基色。选择 ACES 白点可直接读取 xy (0.32168, 0.33767)。
- 色度图 CSV 每行代表一个所选三角形与同一对照三角形。`gamut_id`、`reference_id` 记录内部 ID，BT.709 沿用 `srgb-linear`。原生基色和两个白点同时提供 xy 与 u′v′。`probe_*` 仅在当前行记录取样位置、可见域和色域分类、有效的 CCT、Duv 及距所选白点的 Δu′v′。
- xy 与 u′v′ 分别求面积。面积比和覆盖率均以对照面积作分母，分子分别为所选面积与交集面积。CSV 中 1 表示 100%。交集按对照三角形的三个半平面逐边裁切，保留虚基色，独立于视野缩放和可见色度凸包。Adobe RGB (1998) 相对 P3-D65 的 xy 面积比约为 99.44%，覆盖率约为 87.76%。这两个比例只描述二维几何。
- **传递函数**的 `ev_reference` 为 `reference_white`，`linear_input = 2^EV`。每条已选曲线在 −10 至 +10 EV 导出 401 个样本。影视组默认展示 BT.709、Gamma 2.4、PQ、HLG、LogC4、S-Log3、DaVinci Intermediate 和 ACEScct，sRGB 可另选。PQ 的 `pq_cd_m2` 为 203 × 输入倍数。HLG 的 `hlg_scene_light` 以信号 75% 对应的场景光为基准。对 Log，实线到归一化码 1 为止，超出绘图标称范围仍可有有效浮点值。
- **色调映射**按中性输入比较直接裁剪、Reinhard、Hable、ACES 2.0 和 Minimal AgX。`ev_reference` 为 `scene_gray_0.18`，`linear_input = 0.18 × 2^EV`，每条已选曲线在 −8 至 +8 EV 导出 321 点。`display_encoding` 默认 BT.1886，可切换 sRGB。`display_y_cd_m2` 取输出线性光乘以 100。切换编码改变信号与斜率，灰阶条、亮度与调色算子保持不变。
- 两张曲线图以 0.01 EV 绘图和查找斜率峰，标称端点在两个网格点之间时另插入精确分界。游标和 CSV 以 0.05 EV 取样。`vertical_axis` 标记信号或斜率视图，`slope_per_ev` 用 ±0.01 EV 中心差分。外推段保留浮点信号和斜率，`code_10bit` 与 `code_slope_per_ev` 留空。LogC4 和 S-Log3 的 `native_code_10bit` 保留厂商原生码值，Legal 重映射单列。

- **局部视图与双游标**在已勾选曲线上保留完整的 0.05 EV 网格。`focused` 标记突出曲线，`in_view_window` 表示曝光是否在当前横轴范围，`nominal_only` 表示隐藏外推段。原始采样值与 `extrapolated` 仍保留。固定游标 A 后，`cursor_a` 标记锚点，`cursor_a_ev` 记录锚点曝光，`selected` 仍标记当前游标 B。仅 B 行写入 `b_minus_a_ev`、`b_minus_a_signal`、`b_minus_a_slope_per_ev`、`b_minus_a_code_10bit`。斜率差的单位为信号/档。码值差由同一码值范围中两个已量化的整数相减，任一端外推时留空。

### 像素实验与 CSV

三项实验使用 BT.709 D65 信号和零黑位、100 cd/m² 白位的 BT.1886 显示条件。浏览器预览经过单独的显示编码和 8-bit 量化。导出中的预览亮度按相同参考白反算，不能据此测量设备亮度。

- **色度抽样**保留每个像素的 Y′。4:4:4、4:2:2、4:2:0 分别对 1×1、2×1、2×2 区块的 Cb、Cr 取均值，按最近邻重建。`stored_y_prime` 与共享色度用于反算 `raw_*_prime`。把重建通道限制到 0–1 后重算 `rebuilt_y_prime`。`abs_error_y_cd_m2` 比较经过 BT.1886 和原生基色矩阵得到的线性 Y，单位为 cd/m²。`clipped` 和 `preview_clipped` 分别标记重建信号和浏览器预览越界。
- **位深**按画布背板的实际列数，对 8-bit 与 10-bit 灰阶各导出一组逐列样本。`source_levels` 为量化区间的理论级数，`sampled_levels` 为实际采到的不同源码值数量，`canvas_levels` 为最终 8-bit 预览的灰级数。`source_code` 与 `quantized_y_cd_m2` 保留源结果。放大对比只改变窄范围的预览，未使用抖动。
- **拜耳**先解码到线性 Rec.709，再按 RGGB 采样。实采通道直接保留，缺失通道按相邻同色采样双线性插值，边界只取画面内的样本。`cfa_channel` 和 `cfa_linear` 记录实采值，`source_linear_*`、`rebuilt_linear_*` 和 `abs_error_linear_*` 保留每通道的原始、重建和绝对误差。MSE 包含全部像素的三个通道，峰值为 1，`PSNR = 10 log₁₀(1/MSE)`。误差图将线性误差放大 4 倍后截断，`amplified_error_clips` 表示该像素截断的通道数。`stage`、`selected` 和 `preview_*` 对应当前图像与选中点。理想化 CFA 未模拟相机光谱响应、噪声或光学低通滤镜。

### 其他实验条件

- **白点适配**采用 CSS 的 D65 和 D50 白点，将同一组 D65 XYZ 直接作为 D50 数值解读，或用 Bradford 求 D50 对应色。两个结果在同一 D50 CIELAB 中计算 ΔE₀₀，并按各自的白点转为同屏色样。18% 线性中灰在正确适配下保持中性，两种解读相差 ΔE₀₀ 8.903。物体换光后的反射光谱另见同色异谱图。[W3C CSS Color 4 转换公式](https://www.w3.org/TR/css-color-4/#color-conversion-code)
- **PQ 参考灰**采用 BT.2408-7 表 1 的标称制作条件。18% 反射灰卡对应约 26 cd/m²，ST 2084 编码后为 10-bit Full 389、Legal 397。取 203 cd/m² 显示白的 18% 则是 36.54 cd/m²，分别为 420、424。曲线保留显示光横轴，方点标记灰卡，汇总表随码值范围切换。[ITU-R BT.2408-7 表 1](https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-BT.2408-7-2023-PDF-E.pdf#page=8)
- **双光源加色混合**对 460 nm 与 610 nm 取 CIE 1931 2° 配色函数，对标准光源 A 与 D65 在项目的 380–780 nm、5 nm 网格上积分。两端各归一到相对 Y = 0.20。第二光源贡献总亮度的比例为 t 时，先求 (1 − t) XYZ₁ + t XYZ₂，再求 xy。图中的圆点每隔 10% 亮度配比取样。色样经过显示色域裁剪，xy 与 Y 读数保留原始结果。[CIE 1931 2° 配色函数](https://www.cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer)
- **色适应与负后像**使用相对 Y 约为 0.305 的暖橙、青蓝或中性灰色盘。连续注视 20 秒后切换到 sRGB 灰码 150，中央十字保持原位。观察阶段始终呈现中性灰，体验到的色偏来自观察者。切到后台或将十字滚出视野会中断本轮，再次开始时重新计时。[Alzeer 等的后像研究](https://doi.org/10.3758/s13414-022-02570-8)
- **同时明度对比**固定左块灰码为 128，右块由观察者调节。切到统一背景会保留双方的中心灰码，方便比较刚刚作出的等亮匹配。相对 Y 读数按 sRGB 传递函数解码。[Sinha 等的同时亮度对比研究](https://web.mit.edu/sinhalab/Papers/Brightness_VR2020.pdf)
- **HDR 亮度辨别**将目标亮端量化到最近的 10-bit Full PQ 码，向下取 1、4、16 或 32 个码值作为暗端。ST 2084 EOTF 给出两者的模型亮度，最大为 10,000 cd/m²。绘图时先把亮端映射到 SDR 相对 Y = 0.8，再用同一比例缩放暗端，最后按 sRGB 曲线编码为 8-bit 灰码。每组在相同条件下做六次随机左右双选。成绩描述当前屏幕和观看条件下的辨别表现。杜比论文记录的是受试者对阴影、漫反射白与高光亮度的偏好，个人绝对亮度阈值需要专用显示设备和受控测量。[ITU-R BT.2100 表 4](https://www.itu.int/rec/R-REC-BT.2100-3-202502-I) · [Daly 等的杜比 HDR 观看偏好研究](https://doi.org/10.1002/j.2168-0159.2013.tb06271.x)

## 传递函数

[DaVinci Wide Gamut / Intermediate](https://documents.blackmagicdesign.com/InformationNotes/DaVinci_Resolve_17_Wide_Gamut_Intermediate.pdf) 采用 D65，线性 0.18 编码约 0.336043。[ACEScct](https://docs.acescentral.com/encodings/acescct/) 使用 AP1 和 ACES 白点，0.18 编码约 0.413588。两者各自的线性趾部都可表示负值。[ACES2065-1](https://docs.acescentral.com/encodings/aces2065-1/) 是线性 AP0 交换空间，蓝基色 y = −0.077。AP0 与 AP1 共用 ACES 白点，转到 D65 时做 Bradford 适配。

| 选项                   | 精确定义                                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| ProPhoto 原生          | Gamma 1.8 + 暗部线性段，编码转折为线性 1/512，解码转折为 1/32                                                                     |
| Adobe RGB 原生         | 解码指数 563/256，编码为其倒数                                                                                                    |
| BT.2020 OETF（12-bit） | 使用标准舍入常数 α=1.0993、β=0.0181，不使用连续性修正后的另一套常数                                                               |
| BT.709                 | 使用标准舍入常数，反函数转折取正向 OETF 在 0.018 的输出                                                                           |
| ACEScc                 | 正输入编码转折为 `2⁻¹⁵`，保留非正输入编码下限，解码上限为 65504，标准空间与 LUT 共用实现                                          |
| ACEScct                | 线性值 ≤ 0.0078125 时使用线性趾部，逆变换的编码分界为 0.155251141552511。其余部分与 ACEScc 的对数段相同，解析解码不设半精度上限。 |
| DaVinci Intermediate   | 线性值 ≤ 0.00262409 时乘以 10.44426855，其余使用 `(log₂(x + 0.0075) + 7) × 0.07329248`。解码按厂商舍入的 0.02740668 分界。        |

sRGB 在精确值 0.04045 处采用 CSS 的线性分支。Colour 0.4.4 使用非线性分支，差为约 2.33×10⁻⁹。独立报告单独记录此定义差异，此点由项目边界单测验证，不混入相同定义的误差统计。

注册的 ACEScc 空间使用项目的共享传递函数，修正 Color.js 0.7.1 在 `2⁻¹⁶` 处提前切换编码分支的问题。矩阵、AP1 基色和白点仍由 Color.js 管理。参见[ACEScc 编码规范](https://docs.acescentral.com/encodings/acescc/#encoding-function)。

原生曲线参见[W3C CSS Color 4 转换定义](https://www.w3.org/TR/css-color-4/#color-conversion-code)、[BT.709](https://www.itu.int/rec/R-REC-BT.709/en)、[BT.1886](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.1886-0-201103-I!!PDF-E.pdf)。BT.1886 按每端白位归一化到相对 Y=1。黑位为零时，非负通道与 Gamma 2.4 相同。负通道按非负光输出处理，项目的纯幂 Gamma 则保留符号。

## 摄影机色域与 Log 预设

摄影机视图和 LUT 编码选择器共用下列 11 个预设。LUT 还提供 DWG / Intermediate、ACEScct、ACEScg、ACES2065-1、BT.709 / BT.1886、PQ 和 HLG 组合。选定预设后同步色域与曲线。HLG 使用 BT.2020 亮度权重，必须配套该基色。其他组合可分别选择。未指定的编码不会根据文件名推断。

| 厂商       | 支持组合                                  | 约定                                               |
| ---------- | ----------------------------------------- | -------------------------------------------------- |
| ARRI       | AWG3 / LogC3                              | SUP 3.x、Linear Scene Exposure Factor、固定 EI 800 |
| ARRI       | AWG4 / LogC4                              | 厂商第三方软件公式                                 |
| Sony       | S-Gamut3 / S-Log3、S-Gamut3.Cine / S-Log3 | 10-bit 归一化码值，反射率输入                      |
| Canon      | Cinema Gamut / Canon Log 2、Log 3         | v1.2、反射率约定，包含厂商 0.9 因子                |
| Panasonic  | V-Gamut / V-Log                           | 厂商归一化码值、反射率输入                         |
| RED        | REDWideGamutRGB / Log3G10                 | v3                                                 |
| Blackmagic | Blackmagic Wide Gamut / Film Gen 5        | 仅支持 Gen 5，保留其白点定义并做适配               |
| Nikon      | N-Gamut / N-Log                           | 10-bit 归一化码值、反射率输入                      |
| DJI        | D-Gamut / D-Log                           | 保留厂商舍入系数，不适用于 D-Log M                 |

这些组合固定了基色、白点和编码，无法自动识别机型、固件、EI 或其他 Log 变体。摄影机曲线采用相对场景曝光或反射率约定，中灰为 0.18。三维工作台把显示参考样本转入 Log 时沿用相对标尺，未附加曝光匹配或调色软件的显示渲染变换。

Sony、Canon、V-Log、N-Log 的公式已经规定其归一化码值。LUT 处理链直接使用这些码值。传递函数图可显式选择 Legal 重映射，并为 S-Log3 和 LogC4 并列显示原生码值。自定义 LUT 若使用不同数据范围，必须匹配其真实约定。

摄影机矩阵采用 Colour Science 0.4.4 收录的厂商前向矩阵，反向通过求逆得到，避免前后方向分别舍入造成往返漂移。DJI 厂商逆矩阵只保留四位小数，与精确求逆的差异在报告中单列。

编码细节参见[ARRI LogC 文档](https://www.arri.com/en/learn/camera-systems/image-science/log-c)、[Sony S-Gamut3 / S-Log3 技术说明](https://pro.sony/s3/cms-static-content/uploadfile/06/1237494271406.pdf)、[Colour 摄影机传递函数及其原始文献](https://colour.readthedocs.io/en/v0.4.4/colour.models.html)。

## LUT 插值

支持三线性和四面体，且独立于 33³ / 65³ 的表格尺寸。四面体算法依据单元格内三个小数坐标的排序选择六个四面体之一，使用四个顶点插值。相等分量位于共享面，边界连续。域外输入仍按 DOMAIN 钳制并计数。

输入范围可用 `DOMAIN_MIN` / `DOMAIN_MAX`（逐通道）或 Resolve 的 `LUT_3D_INPUT_RANGE`（三通道共用）声明，两者不能同时出现。一维 shaper（`LUT_1D_…`）不支持，会明确报错而不是忽略。

LUT 颜色管理与查表使用浮点数。BT.1886、PQ 和 HLG 的显示光分量有非负下限，DOMAIN 另限制查表范围。对同一输入，两种插值方式可能给出不同的非节点结果。与调色软件比较时需要同时对齐输入输出编码、DOMAIN、插值与处理强度。

## 可复现的独立交叉验证

应用通过 Color.js 和 TypeScript 执行转换。独立参考环境固定 Colour Science 0.4.4、NumPy 1.26.4、SciPy 1.13.1 和 OpenColorIO 2.6.0。**直接运行单测**会读取仓库内的参考值，无需 Python。以下命令均在仓库根目录执行。

```sh
npm ci
npm run typecheck
npm test -- tests/film-spaces.test.ts tests/monitor.test.ts tests/pipeline-reference.test.ts tests/pipeline.test.ts tests/scopes.test.ts tests/pixel-data.test.ts tests/figures-science.test.ts tests/transform-lattice.test.ts
npm test
```

端到端检查采用项目配置的无头 WebKit。下面的命令校验构建产物中的影视视图、三维工作台、图表读数和导出路径。首次使用该环境时需要安装 WebKit。

```sh
npx playwright install webkit
npm run build
PLAYWRIGHT_TEST_BUILD=1 npm run test:e2e -- tests/e2e/film-workflow.spec.ts tests/e2e/instrument.spec.ts tests/e2e/workbench.spec.ts tests/e2e/presentation.spec.ts
```

**重新生成参考数据**会写入 `src/data/` 和 `tests/reference/`，建议对照版本库检查差异。以下示例使用 Python 3.12。最后一条命令单独验证原有色彩转换及 LUT 基准，在 `artifacts/` 保存输入、报告和运行日志。

```sh
python3.12 -m venv /tmp/chromatic-reference
/tmp/chromatic-reference/bin/pip install -r scripts/reference-requirements.txt
export REFERENCE_PYTHON=/tmp/chromatic-reference/bin/python
npm run generate:figure-data
npm test
mkdir -p artifacts
set -o pipefail
npm run verify:reference 2>&1 | tee artifacts/reference-run.log
```

### 影视模型的独立参考与容差

[生成入口](../scripts/generate-figure-data.mjs) 分别执行光谱与色度、ACES 原有晶格、监看、影视链路、工作空间和示波器脚本。只更新单项时可运行 `"$REFERENCE_PYTHON" -I scripts/generate-film-spaces-reference.py`，或替换成相应脚本名。下表为测试覆盖范围和判定上限，样本间有重叠。

| 参考文件                                                | 样本与检验                                                                                                               | 主要绝对容差                                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| [film-spaces.json](../tests/reference/film-spaces.json) | 7 个场景空间各 11 组输入，检查原生空间、LUT、负通道、曲线转折和超白。另测 10 组显示光、15 组 HLG 信号与 6 组 CAM16-UCS。 | 通常 10⁻⁹，扩展峰值 HLG 显示光 10⁻⁸，OCIO 浮点显示码 2×10⁻⁶                           |
| [monitor.json](../tests/reference/monitor.json)         | 9 种监看各 758 组 AP0 输入，含 9³ 网格和 29 组灰阶、边界及极端色。另核对相对 XYZ 入口、实际输出光和 P3-DCI 近抵消样本。  | 常规信号按预设为 3×10⁻⁶ 至 6×10⁻⁵，29 组显示光小于峰值的 2×10⁻⁶                       |
| [pipeline.json](../tests/reference/pipeline.json)       | 16 条手动输入路径覆盖 11 种摄影机组合，从解码、曝光、工作空间、半精度限幅一路核对到 AP0、监看与双路差异。                | 解码和工作码 10⁻¹⁰，AP0 10⁻⁹，交付信号 3×10⁻⁶，ΔEITP 10⁻⁴                             |
| [scopes.json](../tests/reference/scopes.json)           | 95 组 PQ 版 ICtCp 及相邻样本 ΔEITP。BT.709、BT.2020 各 77 组非恒定亮度矩阵输入，含越界信号。                             | ICtCp 正向 5×10⁻¹³，逆向 10⁻⁸ cd/m²，ΔEITP 5×10⁻¹⁰，浮点 Y′CbCr 10⁻¹⁴，整数码逐项相等 |

工作空间参考通过 Colour 的原生基色和 Bradford 适配生成。CAM16-UCS 的常规样本与 Colour 对照，负响应只验证 AP0 点阵的可逆性。测试将场景相对 Y、绝对 cd/m² 和 OCIO 显示变换入口的 XYZ（100 cd/m² 对应 1）分开核对。影视链路的显示光容差随样本强度收紧，最高 0.005 cd/m²。详见 [逐阶段测试](../tests/pipeline-reference.test.ts)。

[监看生成器](../scripts/generate-monitor-reference.py) 提取 5 组额外 ACES 2.0 渲染参数到 `src/data/aces2-monitors.json`。用 OCIO CPU 比对交付编码，再由 Colour 反算实际显示光。P3-DCI 的独立边界样本在白点适配后，红分量约为 0.00019 cd/m²。Gamma 2.6 逆显示曲线会放大近黑偏差，单独要求线性光差低于 0.00005 cd/m²、归一化信号差低于 1/1023。

**HLG 深暗部有已知参考实现差异。** [OpenColorIO 2.6.0 的 REC2100_SURROUND](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/v2.6.0/src/OpenColorIO/ops/fixedfunction/FixedFunctionOpCPU.cpp#L1382-L1416) 对增益输入设 10⁻⁴ 下限。换算到该 1000 cd/m² 显示变换，界限约为 `10⁻⁴ × 1000 / 3^1.2 ≈ 0.02676 cd/m²`。更暗处 OCIO 的 HLG 信号可能偏低。项目按 BT.2100 逆 OOTF 延续到零，参考值采用 OCIO 的 ACES 渲染和 Colour 的 HLG 逆 EOTF。另存 OCIO 原生输出，单独检查偏差方向与亮度范围。详见 [监看测试](../tests/monitor.test.ts)。

### 既有颜色管理与 LUT 基准

`generate-reference.py` 不调用网站代码，也不读取 Color.js 实现。它生成确定性测试输入、Colour 参考值以及非线性 2³ / 33³ / 65³ LUT。随后 Vitest 调用真正的生产转换、插值与完整 LUT 处理链进行比较。

Colour 0.4.4 的内置 Oklab 使用旧 XYZ 矩阵，白点与 CSS 定义不完全相同。参考生成器使用 **Colour 的通用 XYZ_to_Iab 引擎 + W3C §19 公布的 D65 一致矩阵**，明确对齐数学定义，未更改生产代码或放宽 Oklab 误差阈值。

原始验证覆盖以下五组案例，与影视模型分开统计。

- 1,755 个原生／摄影机传递函数案例，含转折、负值、灰阶和高光。
- 106 个标准 ACEScc 空间编解码案例，直接调用 `convertColor`，包含 `2⁻¹⁶`、`2⁻¹⁵` 及其两侧，防止只验证 LUT 工具函数而遗漏界面入口。
- 2,880 个 XYZ、Oklab、CIELAB 转换案例，覆盖 16 种基色及 Bradford 白点适配。
- 804 个三线性／四面体插值案例，覆盖全部六个区域、共享面、节点、端点、域外输入及完整 33³ / 65³ 文件。
- 360 个相机编码 → 非线性 LUT → BT.1886 → XYZ 混合的完整链路案例。

以下保留既有记录的最大误差，共 5,905 个案例、14,205 个标量分量。当前运行的实际数值应查看重新生成的报告。

| 分类                 | 最大绝对误差 |
| -------------------- | -----------: |
| 传递函数             |   5.69×10⁻¹⁴ |
| XYZ 解码             |    7.94×10⁻⁶ |
| XYZ 编码             |    8.99×10⁻⁵ |
| Oklab，同一 W3C 定义 |   8.33×10⁻¹⁶ |
| CIELAB               |   1.14×10⁻¹³ |
| LUT 插值             |   3.34×10⁻¹⁶ |
| 完整颜色管理链       |   1.43×10⁻¹¹ |

XYZ 误差主要来自不同文献中 ProPhoto 基色和摄影机矩阵的舍入精度，尤其 DJI 的四位小数逆矩阵。`artifacts/color-reference-report.json` 记录每组阈值、最大误差、最差输入和期望值，原始参考数据在 `artifacts/color-reference.json`。

参考引擎 NumPy 的 `where/select` 会同时求值未选中的对数分支，因此对负值案例产生运行时警告。结果必须全部有限，生成器用 `allow_nan=False` 强制验证，警告保留在日志。未安装 Matplotlib 不影响数值 API。

该验证不代表所有摄影机固件或所有 LUT 都与 Resolve/Baselight 一致，也不等于显示器测量校准或视觉外观认证。

## 图例数据与新增模型的验证

以下是 [generate-figure-data.py](../scripts/generate-figure-data.py) 和 [generate-aces2-reference.py](../scripts/generate-aces2-reference.py) 使用的原始资料和生成结果。

- `scripts/data/cie/CIE_xyz_1931_2deg.csv` 为 [CIE 2019 原表](https://doi.org/10.25039/CIE.DS.xvudnb9b)（CC BY-SA 4.0），生成器按 CIE 公布的 SHA-256 核验。Colour 0.4.4 对 819–829 nm 间的八个微小 ȳ 值有末位舍入，应用直接采用 CIE 原数值，独立对照保留 Colour 的表。光谱轨迹、凸包和 5 nm 积分权重均由同一份原表生成。[数据出处与许可](../scripts/data/cie/README.md)
- `src/data/spectral.json` 包含 360–830 nm、1 nm 的 CIE 1931 2° 和 CIE 1964 10° 观察者。配色函数图直接读取 380–780 nm 内的 401 个表值，色度图使用完整轨迹。10° 原表从 560 nm 起缺省的 z̄₁₀ 沿用 Colour 的零值约定。历史 CIE RGB 曲线来自 Wright 和 Guild 实验换基后的 5 nm 数据，网格间的读数标为插值。A 与 D65 的光谱积分使用配套的 5 nm 权重。[CIE 2° 原表](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer) · [CIE 10° 原表](https://cie.co.at/datatable/cie-1964-colour-matching-functions-10-degree-observer) · [CIE RGB 历史依据](https://doi.org/10.1002/col.20020)
- 相机网格按来源表的采样点计数。Sigma SD Merrill 有 29 点（400–680 nm、10 nm），另外三份表各有 81 点（380–780 nm、5 nm）。「四机共同网格」取四表共有的 29 个波长。Sony 在 730–780 nm 的 11 行 RGB 值相同，保留表值参与拟合。网格间隔和行数只能说明公开表的分辨率，独立测量次数须查仪器记录。Sigma 合计相对 RMS 为 36.14%。ARRI D21 与 Sony α7S III 原表随附于 `scripts/data/rawtoaces-data/`。[rawtoaces 原表](https://github.com/AcademySoftwareFoundation/rawtoaces-data/tree/e9b8503cf8a0641f40e5345d9757bde60c15f423/data/camera) · [NPL 相机数据](https://github.com/colour-science/colour/blob/v0.4.4/colour/characterisation/datasets/cameras/dslr/sensitivities.py)
- `src/data/gamuts.json` 保存 Pointer（1980）色域（SC 光源下的 LCh，以及经 Bradford 适配到 D65 的 XYZ）、MacAdam（1942）椭圆（计算值列），以及 CIE 1931 2° 原始观察者 360–830 nm、1 nm 的 xy 轨迹。
- `src/data/tm30.json` 保存按 TM-30-18 从 99 条 CES 计算出的参考均值、被测均值、各分区样本数及其参考色相角平均值。§4.5 式 58–59 用后者定位矢量起点。HP1 的 h13 有 5 个样本，起点在 287.0294°。Rcs 与 Rhs 则使用该区标称中线 281.25° 分解位移。光谱视图使用同次 TM-30 计算的参考光谱，将被测与参考 SPD 按 5 nm 网格的 2° ȳ 加权到相同亮度。该归一化仅用于展示。[TM-30 §4.5–4.7](https://www.lightingservicesinc.com/sites/default/files/2023-04/ies_technical_memorandum_tm-30-20-e1_0.pdf#page=26)
- `tests/reference/figures.json` 保存供 `tests/figures-science.test.ts` 比对的独立参考值。
- `src/data/aces2-rec709-100nit.json` 保存固定预设的 360 组尖点明度 J、平滑后的彩度 M 和上包络逆指数。生成脚本读取 OpenColorIO 2.6.0 的着色器参数表，无需 GPU，并核对写入的十进制数能逐项还原原始单精度系数。浏览器以双精度计算非均匀色相节点、AP1 可达彩度表、插值和逐点变换。独立 CPU 对照使用同一预设，网页不读取测试输出。
- `tests/reference/aces2.json` 由 `scripts/generate-aces2-reference.py` 调用 OpenColorIO 2.6.0 的 CPU 路径生成。线性 Rec.709 经 Bradford 适配进入 ACES2065-1，再经 `ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - SDR-100nit-REC709_2.0` 与 `DISPLAY - CIE-XYZ-D65_to_sRGB` 得到 sRGB 码值。样本覆盖 9³ 色调映射晶格、−10 至 +8 档中性灰阶、14 个极值与边界色及 2,048 个非晶格样本。

基色验证采用 Colour 的原生三角形。摄影机使用厂商 RGB→XYZ 前向矩阵反推各列色度，以保留 RED、DJI 等矩阵的舍入约定。ProPhoto RGB 在 Colour 0.4.4 中只保留四位小数，生成器按 [W3C 公布的六位小数](https://www.w3.org/TR/css-color-4/#predefined-prophoto-rgb) 对齐。Colour 0.4.4 经 Luv 反算 XYZ 时会丢失 X=0 的 AP0 绿基色，故用 `xy_to_Luv_uv` 直接验证 (0, 1) → (0, 0.6)。SciPy 按六个半平面求交，以 Qhull 求面积，浏览器采用逐边裁切。旧版的 9 组基色共 81 对，本版扩至 17 组、289 个有序对。黑体峰值在 Python 中单独对连续辐射函数做数值寻优，相机矩阵用 NumPy 最小二乘解交叉验证。

以下容差由 [figures-science.test.ts](../tests/figures-science.test.ts) 检查。

| 项目                                                     | 参考                                           |                            容差 |
| -------------------------------------------------------- | ---------------------------------------------- | ------------------------------: |
| 17 种色域的 289 组有序对，xy 与 u′v′ 面积比和覆盖率      | SciPy HalfspaceIntersection / ConvexHull       |                       各 1×10⁻⁹ |
| 六个温度下的 610 nm 相对值、峰值波长、至 D65 的 Δu′v′    | Colour 黑体光谱、SciPy 寻优、Luv               |      1×10⁻¹²、0.0001 nm、1×10⁻⁹ |
| 四机两种网格，3×3 矩阵、550 nm 拟合值和合计相对残差      | NumPy lstsq                                    |                          1×10⁻⁹ |
| ZCAM J、C、h（白 203 cd/m²，L_A = Y_b = 40.6，普通环境） | `XYZ_to_ZCAM`                                  |                          1×10⁻⁶ |
| ZCAM 逆变换往返                                          | —                                              |                          1×10⁻⁷ |
| IPT、HPE LMS                                             | `XYZ_to_IPT`                                   |                         1×10⁻¹² |
| Color.js Jzazbz（白 203 cd/m²）                          | `XYZ_to_Jzazbz`                                |                          1×10⁻⁶ |
| DaVinci Wide Gamut 矩阵、DaVinci Intermediate            | `RGB_COLOURSPACES`、`oetf_DaVinciIntermediate` |                         1×10⁻¹⁰ |
| PQ、HLG、LogC4、S-Log3                                   | `eotf_inverse_ST2084` 等                       |                          1×10⁻⁹ |
| 普朗克轨迹（c₂ = 1.4388×10⁻²）、日光轨迹                 | `sd_blackbody`、`CCT_to_xy_CIE_D`              |                          1×10⁻⁹ |
| 最优色（等能白下的矩形反射率）                           | `sd_to_XYZ`                                    |                          1×10⁻⁹ |
| CCT、Duv（7 个色度点）                                   | `uv_to_CCT_Ohno2013`                           |      CCT 绝对 0.1 K，Duv 1×10⁻⁶ |
| 等色温线（9 个温度，18 个端点）                          | `planck_law` 与五点中心差分                    | CCT 绝对 0.001 K，uv 各 1×10⁻¹⁰ |
| 10-bit / 8-bit Full 与 Legal range 码值                  | ITU-R BT.709、BT.2100 定义                     |                            精确 |

### ACES 2.0 参考晶格与历史记录

此处的历史结果仅对应 BT.709 D65、100 cd/m²、sRGB-Piecewise 的 ACES 2.0 输出，以 OpenColorIO 2.6.0 的 CPU 输出为对照。原有 2,864 例包括 814 个基础输入、2,048 个非晶格样本（NumPy 种子 20261211，各通道相对 0.18 在 ±6.5 EV 内均匀取档）和两个橙黄边界样本。最大 sRGB 通道绝对误差约 6.57×10⁻⁶。额外保留了高饱和蓝和两个含负通道的输入，这 3 例的最大误差约 1.94×10⁻⁵。全部 2,867 例沿用 2×10⁻⁵ 上限。尖点和上包络系数使用同一预设，按 `(h − h₀)/(h₁ − h₀)` 插值，保留非均匀色相间距。[OpenColorIO 2.6 色域边界计算](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/v2.6.0/src/OpenColorIO/ops/fixedfunction/ACES2/Transform.cpp#L1171)

ACES 晶格和中性灰曲线默认用零黑位 BT.1886 逆 EOTF 输出 BT.709 信号。线性中灰 0.18 约对应 10 cd/m²，BT.1886 码值约 0.383118，切到 sRGB-Piecewise 为 0.349189。两者的渲染光和浏览器色样保持相同。9³ 个 BT.1886 输出坐标与 OCIO 的通道绝对误差须小于 10⁻⁵，另逐点核对监看模块的信号和显示 Y。详见 [晶格回归测试](../tests/transform-lattice.test.ts)。

选择 sRGB 对照时，ACES 采用学院参考实现的 sRGB-Piecewise 显示编码。幂段的 γ 为 2.4，偏移为 0.055，暗部按切线连接，线性光连接点约 0.00303993464，斜率约 12.92321018。普通 sRGB 编码、选定 sRGB 的 LUT 与其他算子的 sRGB 对照使用标准舍入常数 0.0031308、12.92。[ACES 显示编码参考 CTL](https://github.com/aces-aswf/aces-core/blob/main/lib/Lib.Academy.DisplayEncoding.ctl#L53-L70) · [CSS Color 4 转换公式](https://www.w3.org/TR/css-color-4/#color-conversion-code)

常规测试还检查AgX 多项式近似（中性灰阶输出在 0–1 内，红通道在 +6.500 至 +6.501 EV 的高光截点附近有小于 4×10⁻⁷ 的 sRGB 编码回落）、ACES RGC（阈值内不变、极限映射到边界）、同色异谱样本（D65 下 XYZ 相等、A 下不同）。宽色域图例中超出最优色边界的采样比例（AP1 254/729、DWG 428/729、AWG4 376/729、S-Gamut3 374/729）由同一生成脚本用 Colour 的 `XYZ_outer_surface` 凸包检查得到，记录在 `tests/reference/figures.json` 的 `outsideOptimal`，并由单元测试与图例文字逐项核对。

最优色体积取等能光源 E 和 0–1 反射率，完美漫反射体 Y = 1。凸包统计和绘图都用同一 5 nm 网格的积分白（XYZ 约 1.00000924、1、1.00000994）做 Bradford 适配。越界判定取点到凸包各面的最大有符号距离，容差为相对 XYZ 的 10⁻⁹，黑白端点均在壳面上。适配后的 E 色体积与直接用 D65 光谱积分得到的体积有区别。真实发光色也可能落在反射色边界外，因此越界比例不能用来推断虚色或不可见颜色比例。白色线圈用 5 nm 网格的矩形带通或带阻反射率近似 E 下 L* 10–90 的切片，未覆盖黑白端点。

Minimal AgX 的多项式与 outset 输出按 2.2 次幂解码成线性 Rec.709 显示值，再做标准 sRGB 分段编码。在 Blender 4.3.0 的官方 sRGB 显示、AgX 视图、曝光 0、无附加 Look 下，同一 9³ 晶格的最大 sRGB 通道差为 0.21114。「蓝色对照」取节点 (0, 3, 5)，线性输入约为 (0.00198874, 0.05835778, 0.55519590)。表中并列标出两种实现的输出，并给出中灰对照。若要重新生成这两个外部参考样本，运行 `npm run generate:figure-data` 时将 `BLENDER_OCIO_CONFIG` 设为 Blender 4.3.0 的 `colormanagement/config.ocio` 路径。生成器核对该配置和所用 LUT 的哈希，写入 `src/data/agx-reference.json`。[Blender 4.3.0 配置及 LUT](https://github.com/blender/blender/tree/v4.3.0/release/datafiles/colormanagement)

CCT 与 Duv 在 CIE 1960 uv 平面求普朗克轨迹最近点。轨迹、黑体读数和等色温线共用完整 360–830 nm、1 nm 的 CIE 1931 2° 观察者。对倒色温 m（MK⁻¹）求导时，普朗克因子 `w = 1 / expm1(k·m)` 满足 `dw/dm = −k·w·(1+w)`。对光谱积分和 uv 归一化同步求导，用切线的法向量画等色温线。反算时先在 5 MK⁻¹ 的表上定位区间，再用区间内的割线迭代求切向残差的零点，必要时回退到二分。这样可避免在高色温端直接比较两个非常接近的距离。范围包含 1000 K 和 100000 K 两端。独立对照另用 Colour 的光谱和五点中心差分生成 9 组 Duv = ±0.02 的端点，温度容差 0.001 K。CIE 1976 u′v′ 用于显示，Duv 在 uv = (u′, 2v′/3) 中计算。D65 取 xy (0.3127, 0.3290)，Duv 约 +0.0032。[CCT 和 Duv 的定义与计算方法](https://www.nist.gov/publications/practical-use-and-calculation-cct-and-duv)

像素回归测试见 [pixel-data.test.ts](../tests/pixel-data.test.ts)。当前拜耳页面选择 BT.1886 解码及线性误差，旧版 sRGB 合成样本只用于兼容路径的单独测试。

### RGB 变换晶格的坐标与动画

- [ACES 2.0 输出变换](../src/science/aces2.ts) 移植 aces-core 的 `Lib.Academy.OutputTransform` 与 `Lib.Academy.Tonescale`。色调映射晶格从线性 BT.709 D65 出发，经 Bradford 适配转入 AP0。先在 AP1 中钳制到 0–1024，再转入 JMh（简化 Hellwig 2022 CAM，LA = 100、Yb = 20、昏暗环绕）。色调曲线作用于 J，色度压缩调整 M，色域压缩沿等 h 线移动。最终按 BT.709 D65 的 100 cd/m² 条件限制显示光，选择 BT.1886 或 sRGB-Piecewise 编码。
- 该 100 cd/m² 预设的中性场景值到 128 才达显示白。以中灰为中心的 ±6.5 EV 晶格没有节点到达显示白。JMh 压缩保持色相，原晶格记录的最终裁剪色相偏差最大约 3.7°。监看页另有 P3、影院及 HDR 输出，项目只实现以上列出的正向变换，未提供 D60 创作白模拟或 ACES 逆输出变换。
- ACES 图的 CSV 包含 9³ 个节点，跟踪色在网格外时追加一行，`node_index` 留空。`selected` 标记跟踪色。每行包含分通道曝光、场景值、线性显示光、`display_y_cd_m2`、所选显示编码与浮点全范围信号。导出时先结束关键帧过渡，`stage` 表示停留在输入端或输出端。
- 关键帧之间以 `s = 3t² − 2t³` 做坐标插值，中间帧标为「过渡示意」，不代表变换强度或新的色彩空间。跨坐标域时轴标签标明「过渡」，仅关键帧显示对应的输入／输出状态。固定色样及矩阵读数明确标注输入与最终输出。
- RGC 第一步将 S-Gamut3 坐标过渡到 AP1，期间不显示 AP1 越界统计。第二步在 AP1 中插值，逐帧按当前未平移的坐标统计含负通道的节点（容差 `1e-9`）。通道大于 1 不算 AP1 色域之外。RGC 的 AP1 阶段按当前线性坐标重新生成显示颜色。各阶段颜色以扩展 sRGB 交给显示层裁剪，Display P3 屏幕上保留 sRGB 之外的部分。
- RGC 使用 `A = max(R,G,B)` 和 `d = (A − c) / abs(A)`。`A = 0` 时距离为零，重建结果也为零，包括 `[-1,0,0]` 等含负通道的输入。其余距离压缩和参数不变。

回归验证覆盖 ACES 2.0 与 OpenColorIO 的逐点比对、六个彩色方向的高曝光白收敛、显示编码、RGC 零最大值及邻域，以及 RGC 进度 `1 / 1.6 / 2` 对应的当前越界节点数 `206 / 117 / 0`。图例单元测试调用实际采样与插值函数，WebKit 检查状态标签、坐标域、读数及窄屏展示。

变换细节参见[ACES 2.0 参考 CTL（aces-core）](https://github.com/aces-aswf/aces-core)、[ACES 输出变换文档](https://docs.acescentral.com/system-components/output-transforms/)、[Minimal AgX](https://iolite-engine.com/blog_posts/minimal_agx_implementation)、[ACES RGC 规范](https://docs.acescentral.com/rgc/specification/)。
