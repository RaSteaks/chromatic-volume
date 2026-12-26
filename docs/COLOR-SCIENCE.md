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

原生跨空间映射在 0% 使用源标尺，100% 使用目标标尺，中间帧隐藏数值轴和物体色边界。读数与色样标明最终转换。点击「适合全部点」后，工作台会在改变筛选、展开或收起「高级」、改变窗口尺寸时，按两幅画布的可见点与参考线重新计算共用的缩放比例。手动缩放或重置相机会退出自动取景。切换命名图例会恢复该图例完整的相机预设，包括缩放。

新分享链接使用 v2。已发布的 v1 链接中，目标或左侧对照的 `ycbcr709` 均按原始的 sRGB 编码与 BT.709 矩阵重放，界面明确标为「Y′CbCr · sRGB 编码 / BT.709 矩阵」。重新分享后保留该定义。v2 以不同模型标识区分两种约定。未发布的过渡版本若也写为 v1，链接本身无法辨认其编码意图。此类实验可在「高级」中选定标准 BT.709 OETF 模型后重新分享。

标准 BT.709 Y′CbCr 工作台基于 BT.709 OETF 编码的 R′G′B′，使用浮点全范围及以零为中心的 Cb/Cr。「色度平面」沿 Y′ 轴精确正投影。色度抽样图另取 sRGB 编码测试图并直接使用 BT.709 矩阵。它保留存储的 Y′ 平面，列出重建 RGB 的裁剪像素数、重算 Y′ 的最大变化和相对参考白的线性 Y 误差。位深图在画布背板上逐整数像素写入 8-bit 显示通道，分列原始信号码值级数与实际绘制的灰级。

同色异谱读数保留原光源下的刺激 xy，另列 Bradford 到 D65 后的 xy。色样使用适配结果，ΔE₀₀ 在 Color.js 的 D50 CIELAB 中计算。单色光和黑体色样先裁剪负线性显示通道，再将峰值通道归一为 1。等色相线的色带标记当前显示色域的裁剪区段，坐标路径和色相漂移使用裁剪前的数据。

Jzazbz 与 ZCAM 工作台对负 XYZ、可见色度凸包外的刺激或负锥体响应标出输入域外。凸包由 CIE 1931 2° 的 360–830 nm、1 nm 数据生成，使用约 0.00071 的 xy 边界容差以容纳基色舍入。零光刺激有效，负分量的相对参考白容差为 10⁻¹⁰。界面保留外推坐标供追踪，分别报告域外数与 XYZ 往返损失数。

ZCAM 采用 D65 相对 XYZ。源白与适配目标白的色度相同、两步适应程度相等时，CAT02 增益相消。计算相对明度 J 与彩度 C 时，分子和参考白亮度中的共同因子也相消。由此直接缓存参考白亮度、背景亮度与环境因子 F_s 对应的系数。这一简化限于固定 D65 的相对量，不能直接用于不同白点或绝对亮度 Q、绝对彩色度 M。另用六组白亮度、背景和环境变化核对连续调用的正反转换。[Colour 的 ZCAM 计算流程](https://colour.readthedocs.io/en/latest/_modules/colour/appearance/zcam.html)

## 双点、切片和数据导出

正交投影时，选中点可能被更靠前的样本遮挡。三维图按深度绘制点阵，再按选中点的原始投影位置叠加无光照点色和编号引线。虚线引线表示原点色被遮挡，方框表示 A，圆环表示 B。共用缩放使一个绘图单位短于标注色样的宽度时，引线末端改用当前画布的 8-bit RGB 数字。点击圆心或编号按标记拾取，普通点按从前到后的顺序拾取。重合时 B 居上，可通过各自的编号色样选择。独立输入/输出色样用于核对实际颜色，尤其是选择「保留输入色」或启用球面着色时。

- 参考网格经过当前绘图模型的原点。笛卡尔图按标尺的四分之一划分，极坐标图采用同心圆，六棱锥图采用六边形。虚线将选中点沿竖轴投到基准面，代表几何位置。网格不表示物理色域边界。没有定义坐标的映射过渡帧不绘制网格或投影。
- 「CIE XYZ · D65」跟踪当前所选点。固定 A 后，这个点为 B。输入取源空间转得的相对 XYZ，输出取目标解码或当前强度混合后、显示裁剪前的颜色。xy 按三刺激值之和归一，u′v′ 使用 CIE 1976 坐标。Δu′v′ 为输入与输出色度的欧氏距离，不含亮度。[CIE 1976 色度图定义](https://cie.co.at/eilvterm/17-23-073)
- CSV 和 JSON 的 `source_xyz_d65_*`、`output_xyz_d65_*` 为相对三刺激值，白点 Y = 1。两端分别给出 `xy_d65_x`、`xy_d65_y`、`u_prime`、`v_prime` 和 `chromaticity` 状态。XYZ 任一分量非有限记为 `invalid`，三分量绝对值均不超过 10⁻¹² 记为 `black`，超出可实现范围记为 `outside`。只有 `defined` 给出色度，两端都有效时才写入 `delta_uv_prime`。单纯在屏幕色域外的刺激仍可具有有效色度。
- `left_position_x/y/z` 与 `right_position_x/y/z` 保存左右图正在使用的三维绘图位置，已应用模型的比例和居中规则，尚未做相机投影。标准转换的 `target_*` 始终表示终点坐标。跨空间的过渡位置仅用于重现画面。
- `display_unclipped_*` 和 `display_8bit_*` 表示当前输出色样在所选画布色域中的浮点值与裁剪量化结果。`dot_color_source` 指定辅助跟踪是否沿用输入色。`right_dot_8bit_*` 记录右图点色，`dot_shading` 标记是否附加明暗效果。带光照的点色记录的是底色。
- 8-bit 量化将显示通道钳制到 0–1，再乘以 255 并四舍五入。距离半整数不超过 10⁻⁹ 个码值时按半码向上取整，例如 Oklab 往返把 0.5 变为 0.49999999999999994 时仍取 128。该规则仅用于绘制与导出的 8-bit 通道，XYZ、浮点信号、色差和越界判定不做此处理。
- A、B 都对应原始采样格点，编号从 1 开始。改变密度时将各通道的归一化位置舍入到新网格。中灰快捷键在 R = G = B 的样本中选取相对 Y 最接近 0.18 的一点，白点对应采样区间上端。ACEScc 的端点沿用编码后的线性 0 与 1。
- 分别对输入 A/B 和输出 A/B 计算色差。两端均使用显示裁剪前的颜色，ΔE₀₀ 按 CIELAB D50，ΔEOK 为 Oklab D65 原单位。标准转换取终点解码色，Look 取实际混合强度。固定 A 后，数据文件仅在 B 所在行写入 `ab_input_delta_e_00`、`ab_input_delta_e_ok` 和对应的 `ab_output_*` 数值。XYZ 无效、超出可实现色度或相对 Y 高于参考白时省略相应一行的色差。这些指标无法预测 HDR 观看条件下的绝对感知阈值。
- 三维筛选在两幅图上保留同一组原始编号。目标负通道检查 RGB 坐标，LUT 模式检查 100% 原始输出。ACEScc 按编码后的通道值筛选，标为「ACEScc 负码值」。线性黑点编码约为 −0.3584，负码值本身无法判断色域越界。显示负通道与显示越界检查当前显示色域裁剪前的输出。通道判定容差为 10⁻⁷。PNG 将筛选结果与 HDR 样本选项取交集。页脚分别报告筛选隐藏的数量、剩余样本中因 HDR 输入域而省略的数量及全网格域外总数。A、B 的未绘制原因单独标注，同时满足两个排除条件时两者均列出。未选中的点不参与绘制和鼠标取样，已固定的读数保留。
- 二维切片将完整 RGB 网格的六个面映射到 Oklab，每个网格单元按相同对角线分成两个三角形。固定 L 时画出与等明度平面的交线，横纵轴为 a、b。固定 h 时使用通过中性轴的半平面，仅保留 C ≥ 0，横纵轴为 C、L。「取当前源色」保留未舍入的明度或色相，分享链接也使用该值。切面只接触单一顶点时显示接触点，共面三角形保留边线。灰线为输入，彩线为输出，最大 C 取所有交线端点与接触点的最大色度。切片独立于三维筛选。线性插值精度受采样密度影响，非线性映射折叠或内部极值可能使截线与真实边界不同。
- LUT 诊断对原文件每通道统计小于 0 和大于 1 的节点数。沿同名输入轴相邻两节点，输出下降记为局部反转，连续为 0 或连续为 1 记为边界平台。容差均为 10⁻⁷。平台仅提示可能发生裁剪。灰轴最大 C 和最大 |Δh| 使用当前网格和处理强度，按显示裁剪前的 Oklab 值计算。色相仅比较两端 C ≥ 0.01 的非中性输入，取最短角距。
- CSV 与 JSON 保存完整网格。字段 `selected`、`pinned`、`visible` 分别标记当前点、固定点与三维筛选结果。CSV 的空字段和 JSON 的 `null` 表示无效或不适用。CSV 首条数据的 `replay_url` 和 JSON 的 `replayUrl` 指向实验。JSON 另含设置、双点色差及适用的 LUT 诊断结果。数据文件可包含本地 LUT 名称和计算结果，分享前请核对。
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
- **CIE 色度图**每行表示一种工作空间相对所选对照空间的结果。xy 与 u′v′ 各自用原生基色三角形计算。面积比 = 所选面积 / 对照面积，覆盖率 = 交集面积 / 对照面积。两者按比例导出，1 表示 100%。选中行的 `probe_x` 和 `probe_y` 保存当前取样点的 xy。其余 `probe_*` 列记录 u′v′、可见范围及色域分类、CCT、Duv 和距所选白点的 Δu′v′。仅在有效范围内给出 CCT、Duv。可见范围用 1 nm 光谱轨迹的凸包判断，主色域和对照色域的面积计算独立于该凸包。自由取样时可点击或按回车锁定，再移动到导出按钮。交集由对照三角形的三个半平面依次裁切得到。保留虚基色，视野缩放和光谱轨迹均不参与裁切。Adobe RGB (1998) 对 Display P3 的 xy 面积比约 99.44%，覆盖率约 87.76%。这两项指标不能代表三维色体积或设备实测覆盖率。
- **传递函数和色调映射**绘制曲线和查找斜率峰值使用百分之一档网格。标称端点在两点之间时另插入精确的分界值。每条已选曲线按控件的 0.05 EV 网格导出，游标、读数和文件都使用绘图网格中的同一采样点。`vertical_axis` 标记当前显示信号或斜率。传递函数的 `linear_input` 是各自相对参考白的线性倍数，PQ 另给 cd/m²，HLG 另给参考白换算后的场景光。色调映射以 0.18 为零档，`linear_input` 已含中灰系数。斜率是 ±0.01 档中心差分的每档信号变化。公式外推保留浮点信号和 `slope_per_ev`，`code_10bit` 与 `code_slope_per_ev` 留空。LogC4 与 S-Log3 的 `native_code_10bit` 保留原生码，切换 Legal 不会覆盖该值。

- **局部视图与双游标**在已勾选曲线上保留完整的 0.05 EV 网格。`focused` 标记突出曲线，`in_view_window` 表示曝光是否在当前横轴范围，`nominal_only` 表示隐藏外推段。原始采样值与 `extrapolated` 仍保留。固定游标 A 后，`cursor_a` 标记锚点，`cursor_a_ev` 记录锚点曝光，`selected` 仍标记当前游标 B。仅 B 行写入 `b_minus_a_ev`、`b_minus_a_signal`、`b_minus_a_slope_per_ev`、`b_minus_a_code_10bit`。斜率差的单位为信号/档。码值差由同一码值范围中两个已量化的整数相减，任一端外推时留空。

### 其他实验条件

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

- `scripts/data/cie/CIE_xyz_1931_2deg.csv` 为 [CIE 2019 原表](https://doi.org/10.25039/CIE.DS.xvudnb9b)（CC BY-SA 4.0），生成器按 CIE 公布的 SHA-256 核验。Colour 0.4.4 对 819–829 nm 间的八个微小 ȳ 值有末位舍入，应用直接采用 CIE 原数值，独立对照保留 Colour 的表。光谱轨迹、凸包和 5 nm 积分权重均由同一份原表生成。[数据出处与许可](../scripts/data/cie/README.md)
- `src/data/spectral.json` 包含 360–830 nm、1 nm 的 CIE 1931 2° 和 CIE 1964 10° 观察者。配色函数图直接读取 380–780 nm 内的 401 个表值，色度图使用完整轨迹。10° 原表从 560 nm 起缺省的 z̄₁₀ 沿用 Colour 的零值约定。历史 CIE RGB 曲线来自 Wright 和 Guild 实验换基后的 5 nm 数据，网格间的读数标为插值。A 与 D65 的光谱积分使用配套的 5 nm 权重。[CIE 2° 原表](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer) · [CIE 10° 原表](https://cie.co.at/datatable/cie-1964-colour-matching-functions-10-degree-observer) · [CIE RGB 历史依据](https://doi.org/10.1002/col.20020)
- 相机网格按来源表的采样点计数。Sigma SD Merrill 有 29 点（400–680 nm、10 nm），另外三份表各有 81 点（380–780 nm、5 nm）。「四机共同网格」取四表共有的 29 个波长。Sony 在 730–780 nm 的 11 行 RGB 值相同，保留表值参与拟合。网格间隔和行数只能说明公开表的分辨率，独立测量次数须查仪器记录。Sigma 合计相对 RMS 为 36.14%。ARRI D21 与 Sony α7S III 原表随附于 `scripts/data/rawtoaces-data/`。[rawtoaces 原表](https://github.com/AcademySoftwareFoundation/rawtoaces-data/tree/e9b8503cf8a0641f40e5345d9757bde60c15f423/data/camera) · [NPL 相机数据](https://github.com/colour-science/colour/blob/v0.4.4/colour/characterisation/datasets/cameras/dslr/sensitivities.py)
- `src/data/gamuts.json`：Pointer（1980）色域（SC 光源下的 LCh，以及经 Bradford 适配到 D65 的 XYZ）、MacAdam（1942）椭圆（计算值列），以及 CIE 1931 2° 原始观察者 360–830 nm、1 nm 的 xy 轨迹。
- `src/data/tm30.json` 保存按 TM-30-18 从 99 条 CES 计算出的参考均值、被测均值、各分区样本数及其参考色相角平均值。§4.5 式 58–59 用后者定位矢量起点。HP1 的 h13 有 5 个样本，起点在 287.0294°。Rcs 与 Rhs 则使用该区标称中线 281.25° 分解位移。光谱视图使用同次 TM-30 计算的参考光谱，将被测与参考 SPD 按 5 nm 网格的 2° ȳ 加权到相同亮度。该归一化仅用于展示。[TM-30 §4.5–4.7](https://www.lightingservicesinc.com/sites/default/files/2023-04/ies_technical_memorandum_tm-30-20-e1_0.pdf#page=26)
- `tests/reference/figures.json`：供 `tests/figures-science.test.ts` 比对的独立参考值。
- `src/data/aces2-rec709-100nit.json` 保存固定预设的 360 组尖点明度 J、平滑后的彩度 M 和上包络逆指数。生成脚本读取 OpenColorIO 2.6.0 的着色器参数表，无需 GPU，并核对写入的十进制数能逐项还原原始单精度系数。浏览器以双精度计算非均匀色相节点、AP1 可达彩度表、插值和逐点变换。独立 CPU 对照使用同一预设，网页不读取测试输出。
- `tests/reference/aces2.json`：由 `scripts/generate-aces2-reference.py` 调用 OpenColorIO 2.6.0 的内置变换生成（CPU 路径）：线性 Rec.709 经 Bradford 内置变换进入 ACES2065-1，再经 `ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - SDR-100nit-REC709_2.0` 与 `DISPLAY - CIE-XYZ-D65_to_sRGB` 得到 sRGB 码值；覆盖 9³ 色调映射晶格、−10 至 +8 档中性灰阶、14 个极值与边界色及 2,048 个非晶格样本。

对照基色时，独立计算使用 Colour 的原生三角形。ProPhoto RGB 在 Colour 0.4.4 中仅保留四位小数，生成器明确改用 [W3C 公布的六位小数](https://www.w3.org/TR/css-color-4/#predefined-prophoto-rgb) 对齐定义。SciPy 按两个三角形的六个半平面求交，以 Qhull 求面积。浏览器逐边裁切。黑体峰值在 Python 中单独对连续辐射函数做数值寻优，相机矩阵以 NumPy 最小二乘解交叉验证。

已核对（`tests/figures-science.test.ts`）：

| 项目                                                     | 参考                                           |                            容差 |
| -------------------------------------------------------- | ---------------------------------------------- | ------------------------------: |
| 九种色域的 81 组有序对，xy 与 u′v′ 面积比和覆盖率        | SciPy HalfspaceIntersection / ConvexHull       |                       各 1×10⁻⁹ |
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

ACES 2.0 以 OpenColorIO 2.6.0 的 CPU 输出为对照。原有 2,864 例包括 814 个基础输入、2,048 个非晶格样本（NumPy 种子 20261211，各通道相对 0.18 在 ±6.5 EV 内均匀取档）和两个橙黄边界样本。最大 sRGB 通道绝对误差约 6.57×10⁻⁶。额外保留了高饱和蓝和两个含负通道的输入，这 3 例的最大误差约 1.94×10⁻⁵。全部 2,867 例沿用 2×10⁻⁵ 上限。尖点和上包络系数使用同一预设，按 `(h − h₀)/(h₁ − h₀)` 插值，保留非均匀色相间距。[OpenColorIO 2.6 色域边界计算](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/v2.6.0/src/OpenColorIO/ops/fixedfunction/ACES2/Transform.cpp#L1171)

ACES 图例和中性灰曲线使用学院参考实现的 sRGB-Piecewise 显示编码。幂段的 γ 为 2.4，偏移为 0.055，暗部按切线连接，线性光连接点约 0.00303993464，斜率约 12.92321018。工作台普通 sRGB、LUT 和其他色调映射仍使用标准舍入常数 0.0031308、12.92。[ACES 显示编码参考 CTL](https://github.com/aces-aswf/aces-core/blob/main/lib/Lib.Academy.DisplayEncoding.ctl#L53-L70) · [CSS Color 4 转换公式](https://www.w3.org/TR/css-color-4/#color-conversion-code)

下列部分在仓库常规测试中采用性质检查：AgX 多项式近似（中性灰阶输出在 0–1 内，红通道在 +6.500 至 +6.501 EV 的高光截点附近有小于 4×10⁻⁷ 的 sRGB 编码回落）、ACES RGC（阈值内不变、极限映射到边界）、同色异谱样本（D65 下 XYZ 相等、A 下不同）。宽色域图例中超出最优色边界的采样比例（AP1 254/729、DWG 428/729、AWG4 376/729、S-Gamut3 374/729）由同一生成脚本用 Colour 的 `XYZ_outer_surface` 凸包检查得到，记录在 `tests/reference/figures.json` 的 `outsideOptimal`，并由单元测试与图例文字逐项核对。

最优色体积在等能光源 E 下取反射率 0–1，完美漫反射体 Y=1。凸包统计与绘图使用同一 5 nm 网格的积分白（XYZ 约为 1.00000924、1、1.00000994）做 Bradford 适配。越界判定取点到凸包各面的最大有符号距离，容差为相对 XYZ 的 10⁻⁹；黑、白两端都在壳面上。适配后的 E 色体积不是重新用 D65 光谱积分的结果。边界外比例不是虚色比例，也不是摄影机色域中不可见颜色的比例：真实的发光色也可能在该反射色体积之外。白色线圈用 5 nm 网格的矩形带通或带阻反射率近似 E 下 L* 10–90 的切片，不构成包含黑白端点的完整外壳。

Minimal AgX 的多项式与 outset 输出按 2.2 次幂解码成线性 Rec.709 显示值，再做标准 sRGB 分段编码。在 Blender 4.3.0 的官方 sRGB 显示、AgX 视图、曝光 0、无附加 Look 下，同一 9³ 晶格的最大 sRGB 通道差为 0.21114。「蓝色对照」取节点 (0, 3, 5)，线性输入约为 (0.00198874, 0.05835778, 0.55519590)。表中并列标出两种实现的输出，并给出中灰对照。若要重新生成这两个外部参考样本，运行 `npm run generate:figure-data` 时将 `BLENDER_OCIO_CONFIG` 设为 Blender 4.3.0 的 `colormanagement/config.ocio` 路径。生成器核对该配置和所用 LUT 的哈希，写入 `src/data/agx-reference.json`。[Blender 4.3.0 配置及 LUT](https://github.com/blender/blender/tree/v4.3.0/release/datafiles/colormanagement)

CCT 与 Duv 在 CIE 1960 uv 平面求普朗克轨迹最近点。轨迹、黑体读数和等色温线共用完整 360–830 nm、1 nm 的 CIE 1931 2° 观察者。对倒色温 m（MK⁻¹）求导时，普朗克因子 `w = 1 / expm1(k·m)` 满足 `dw/dm = −k·w·(1+w)`。对光谱积分和 uv 归一化同步求导，用切线的法向量画等色温线。反算时先在 5 MK⁻¹ 的表上定位区间，再用区间内的割线迭代求切向残差的零点，必要时回退到二分。这样可避免在高色温端直接比较两个非常接近的距离。范围包含 1000 K 和 100000 K 两端。独立对照另用 Colour 的光谱和五点中心差分生成 9 组 Duv = ±0.02 的端点，温度容差 0.001 K。CIE 1976 u′v′ 用于显示，Duv 在 uv = (u′, 2v′/3) 中计算。D65 取 xy (0.3127, 0.3290)，Duv 约 +0.0032。[CCT 和 Duv 的定义与计算方法](https://www.nist.gov/publications/practical-use-and-calculation-cct-and-duv)

拜耳图例把程序生成的 sRGB 测试图先解码为线性 RGB，再进行 RGGB 采样和双线性插值，最终编码回 sRGB 显示。误差 ×4 与 PSNR 均比较重建图与原图的 sRGB 编码值，PSNR 的峰值为 1；它们不表示线性曝光误差。回归测试覆盖黑白边缘的线性插值、已测通道保留与边界处的均匀色重建。

### RGB 变换晶格的坐标与动画

- ACES 2.0 输出变换（`src/science/aces2.ts`）移植 aces-core 参考 CTL（`Lib.Academy.OutputTransform`、`Lib.Academy.Tonescale`，transform ID `v2.0 … a2.v1`），预设为 `Output.Academy.Rec709-D65_100nit_in_Rec709-D65_sRGB-Piecewise`：线性 Rec.709 经 Bradford 适配转为 ACES2065-1，按 AP1 钳制到 `[0, 1024]`，转入 JMh（简化 Hellwig 2022 CAM，L_A = 100，Y_b = 20，dim 环境），色调曲线只作用于 J，色度压缩改 M，色域压缩沿等 h 线向焦点移动，最后以 Rec.709 D65 极限色域输出并裁剪到 0–1。中性灰只经过标量色调曲线。彩色输入首次调用时生成色相节点和 reach M 表，载入预设的尖点及上包络系数。中性灰 0.18 输出约 10 cd/m²，场景值 128（`r_hit`）到达 100 cd/m²，晶格的 ±6.5 EV 范围内没有节点到达显示白；裁剪前 JMh 色相不变，晶格中由最终裁剪造成的色相偏差最大 3.7°。未实现 D60 白点模拟、其他峰值亮度与逆变换。Minimal AgX 与 Blender 4.3.0 的对照使用上文相同的晶格与显示编码。
- 关键帧之间以 `s = 3t² − 2t³` 做坐标插值，中间帧标为「过渡示意」，不代表变换强度或新的色彩空间。跨坐标域时轴标签标明「过渡」，仅关键帧显示对应的输入／输出状态。固定色样及矩阵读数明确标注输入与最终输出。
- RGC 第一步将 S-Gamut3 坐标过渡到 AP1，期间不显示 AP1 越界统计。第二步在 AP1 中插值，逐帧按当前未平移的坐标统计含负通道的节点（容差 `1e-9`）；通道大于 1 不算 AP1 色域之外。RGC 的 AP1 阶段按当前线性坐标重新生成显示颜色；各阶段颜色以扩展 sRGB 交给显示层裁剪，Display P3 屏幕上保留 sRGB 之外的部分。
- RGC 使用 `A = max(R,G,B)` 和 `d = (A − c) / abs(A)`；`A = 0` 时距离为零，重建结果也为零，包括 `[-1,0,0]` 等含负通道的输入。其余距离压缩和参数不变。

回归验证覆盖 ACES 2.0 与 OpenColorIO 的逐点比对、六个彩色方向的高曝光白收敛、显示编码、RGC 零最大值及邻域，以及 RGC 进度 `1 / 1.6 / 2` 对应的当前越界节点数 `206 / 117 / 0`。图例单元测试调用实际采样与插值函数；WebKit 检查状态标签、坐标域、读数及窄屏展示。

依据：[ACES 2.0 参考 CTL（aces-core）](https://github.com/aces-aswf/aces-core)、[ACES 输出变换文档](https://docs.acescentral.com/system-components/output-transforms/)、[Minimal AgX](https://iolite-engine.com/blog_posts/minimal_agx_implementation)、[ACES RGC 规范](https://docs.acescentral.com/rgc/specification/)。
