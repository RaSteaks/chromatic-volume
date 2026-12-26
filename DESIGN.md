---
version: alpha
name: Chromatic Volume
description: A focused, neutral-dark instrument for colour science in film production, ordered 拍摄 → 调色 → 交付.
colors:
  background: '#111111'
  surface: '#1c1c1c'
  canvas: '#161616'
  raised: '#292929'
  text: '#f3f3f3'
  muted: '#adadad'
  accent: '#95d2fa'
  accent-ink: '#102535'
  border: '#383838'
  success: '#9ac9b0'
typography:
  display:
    fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif'
    fontSize: '26px'
    fontWeight: 600
  lead:
    fontSize: '15px'
  body:
    fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif'
    fontSize: '14px'
  small:
    fontSize: '13px'
  ui:
    fontSize: '12px'
  label:
    fontSize: '11px'
  mono:
    fontFamily: 'SFMono-Regular, Menlo, Consolas, Liberation Mono, monospace'
rounded:
  DEFAULT: '6px'
  control: '5px'
spacing:
  page: '0'
  gutter: '24px'
components:
  button: {}
  slider: {}
  figure-list: {}
  volume-canvas: {}
---

# Chromatic Volume

## Overview

This is a colour-science figure collection for Chinese-speaking film and post-production professionals. Navigation follows the production pipeline: three stages, 拍摄 → 调色 → 交付, each with a short grouped figure list (拍摄: 光源 / 被摄物 / 标准观察者 / 摄影机; 调色: 工作色域 / 感知空间 / 视觉实验 / 调色器参数; 交付: 显示变换 / 编码与 HDR / 视频信号). The catalogue in `src/shell.ts` is the only place figures are ordered and titled. Figures with no film or post-production use are not kept (colour-vision-deficiency simulations, pigment mixing and UI gradient paths were removed). Where a Chinese name would be inaccurate, use the original English term (Reference Gamut Compression, Legal range). Figures use a title, model grade where applicable, a conditions line, reading instructions, the drawing and its controls. Live readings lead the inspector, followed by 读图要点 and the 来源与近似 or 转换细节 disclosure. The stage bar also opens five guided experiments. A guided step places one instruction row between the bar and the figure. The first sentence of a long 看点 stays visible with its cross-references. The remaining explanation expands in place.

The signature remains the synchronized pair of colour-point volumes; volume figures and plotted figures share one frame and one list, so moving between them is invisible apart from the drawing. Avoid decorative rainbow UI, promotional copy, and full-page explanations.

## Colors

The canonical runtime tokens live in `src/style.css` at `:root`; the frontmatter mirrors them. Each `colors` key maps directly to the CSS variable with the same name, e.g. `accent` → `--accent`. Shared buttons, slider tracks, controls, and text consume these variables. Every grey is achromatic (OKLCH C = 0): the drawing's surround is neutral, as in a grading suite, so the interface never tints the colours being judged. Canvas colors are intentionally fixed to match `--canvas`; sample colors come from the actual input or output coordinates, shown in the active display space (sRGB or Display P3).

Light blue identifies a selection, an editable value or a link. Color itself never carries the only indication of a selection: labels, borders and `aria-pressed` accompany it.

## Typography

Use system fonts, with Chinese fallbacks, so the application runs without font-network dependencies. Body uses `--font-body`; `--font-display` is the same system stack (SF and PingFang are drawn to pair; Avenir beside PingFang was not); numeric values and coordinates use `--font-mono` and tabular digits. Use Chinese labels alongside conventional model names. Sizes come from one scale in `:root`: `--text-title` 26 px (figure title, weight 600), `--text-lead` 15 px (dialog titles), `--text-body` 14 px (inspector headings and stage bar), `--text-small` 13 px (figure list and reading instructions), `--text-ui` 12 px (controls, conditions and readouts) and `--text-label` 11 px (secondary labels and captions). The main blackbody temperature uses a dedicated 28 px tabular display. The smallest text size is 11 px, on the page and in canvas drawings alike (tick labels, wavelength marks, annotations); canvas axis titles are 12 px. Parameter explanations remain legible with generous line height.

## Layout

The 56 px stage bar (`.stage-nav`) holds a passive wordmark, the catalogue collapse button, three pipeline links, the actual canvas colour space, 演示 and 专题实验. Each stage link opens its first figure. Below it every page uses the same grid, `.figure-workspace`: figure list / stage (heading, drawing, controls) / 看点 panel, 232 / fluid / 318 px (250 / 350 from 1600 px). The workbench fills the viewport at every size, with no page margin, outer border or radius; on desktop each column scrolls on its own. The volume stage holds the paired canvases (identical drawing dimensions), one control row (映射进度 slider, 等轴 / 正视 / 俯视, 自动旋转, a gesture note) and a 筛选 / 切片 strip next to a closed 高级 drawer. The title row opens LUT and 导出 directly. 高级 holds 源, 目标 (all models, LUT import, teaching stages), 对照 comparison, 绘图 space, 采样 density, display switches, overlays, zoom, 导出对比图 and 恢复默认. At 1200 px the 看点 panel moves below the figure, with the readout on the left and guidance plus sources on the right. At 640 px and below, or in a viewport up to 960 px wide and 520 px high, the stage bar stays visible while the page scrolls. Its 图例 control opens the native grouped select. Selecting a figure reveals its heading. The two volume canvases share the same drawing dimensions and stack in portrait. Landscape phones at least 540 px wide show them side by side. Readings refer to the source, comparison and target by role so they work in either arrangement.

For coordinate mappings, the reading describes the path and the 看点 and sample coordinates describe the endpoint. The target canvas caption identifies the current frame. An enabled boundary keeps its legend throughout the mapping. When only the target endpoint can show its rings, the legend says 映射至 100% 时显示. The PNG legend identifies the rings actually drawn in the exported frame.

Touching or editing a playback slider pauses playback at the chosen value. The CIE legend stays anchored to the canvas while the axes fit both triangles, including any imaginary primaries. Tick labels on both axes are spaced to fit the drawing area, with a gridline at every tick. Signed numeric columns, curve annotations and lattice captions reserve space for their changing values.

## Scientific reading and export

- Presentation is a view of the running experiment. `src/presentation.ts` controls the layout and the `mode=present` URL hint. Keep the same canvas, controls, A/B samples and local LUT mounted. The grouped picker stays available when the rail is hidden. Escape closes an open dialog before it exits presentation.
- The same typed readings supply the phone strip, projection view and plate. Details stay available in the inspector, with native column and row headers. The 1960 uv close-up uses equal scales and marks the comparison white’s isotherm. Never interpret its arrow length as the 1976 distance.
- When a foreground point obscures a pick, the marker carries the actual unshaded dot colour at the selected projection. A dashed leader identifies that overlay. When the projected length of one unit is smaller than the key swatch, use 8-bit display RGB numbers in the key. The centre and numbered key take precedence over ordinary depth picking. Coincident samples retain separate keys. The original lattice, fit and export coordinates are unchanged.
- Keep colour, labels and symbols together in curve legends. The dashed portion of a transfer curve always means extrapolation. Focusing one curve or zooming the EV axis does not delete rows from the export. A curve’s A/B code difference uses two quantized values in the same range.
- The publication dialog loads its drawing adapter on demand. Only detached surfaces write SVG paths. Keep the current neutral chart surround, capture all visible annotations and use the original resolution for pixel-dependent stimuli. The browser renders one opaque sRGB raster for PNG and lossless PDF output. When adding drawing commands, check the SVG implementation and both raster formats.
- A generated CSV stays available for retry, preview and copy. The recovery actions use the stored Blob even after scrubbing. Discard it on a new export or figure navigation. Keep the manual selection fallback for sandboxed and clipboard-restricted pages.

- The blackbody canvas uses the line height for spectral power and the fill only as a wavelength key. The separate xy diagram and table distinguish the nominal D65 white from the integrated Planckian white. The six-temperature overview fixes the vertical axis at 0–8.
- Spectral probes step through table values by wavelength. The camera fit snaps to the nearest participating sample after a grid change. Keep captions outside the curves and the least-squares matrix in the original camera units.
- On the chromaticity chart, a solid line and circle identify the selected space. A dashed line and square identify the comparison. Report native-triangle area ratio and intersection coverage separately in xy and u′v′. A viewport change does not change the numeric results.
- Three-dimensional guides use the plotted origin, model-specific Cartesian, radial or hexagonal divisions and a vertical projection of the selected point. Sample colourimetry compares input and decoded output before display clipping. CIE 1976 chromaticity distance and A/B colour differences answer different questions.
- Chart modules register their numeric CSV rows through `provideCsv` in `src/figures/page.ts`. Freeze active playback at the exported measurement. Keep the cursor, signal, derivative and exported sample on the same 0.05 EV grid within the finer 0.01 EV drawing grid. Keep interpolation and extrapolation explicit, and share the CSV writer with the volume workbench. The measurement contracts live in `docs/COLOR-SCIENCE.md`.

## Elevation & Depth

The stage bar and drawing use `--canvas`. Neutral panels use `--surface` with fine borders between adjacent tools. New sessions use flat unlit color dots; simulated spherical shading is an explicit optional view. Independent sample swatches always stay flat. No decorative glass or page shadows. Feedback floats in a fixed status region without moving controls.

## Shapes

The workbench itself has no outer radius. Controls and list items use 4–7 px.

## Components

| Capability     | Canonical owner               | Source of truth | Allowed variants               | Verification                                     |
| -------------- | ----------------------------- | --------------- | ------------------------------ | ------------------------------------------------ |
| Select/Listbox | src/main.ts native select     | DESIGN.md       | native                         | tests/e2e/workbench.spec.ts                      |
| Form           | src/dom.ts and src/lut.ts     | DESIGN.md       | slider, sample index, LUT file | tests/model.test.ts; tests/e2e/workbench.spec.ts |
| Scrollbar      | src/style.css global baseline | DESIGN.md       | forced colors                  | artifacts/desktop.png                            |
| Toast          | src/main.ts notify            | DESIGN.md       | informational                  | tests/e2e/workbench.spec.ts                      |

- **Button / slider / toggle:** canonical owners are `src/dom.ts`; standard native semantics, pointer hover, visible focus, pressed and disabled states. Slider values update in place without replacing the focused input.
- **Select/Listbox:** native HTML selects intentionally accept OS-owned popup geometry and keyboard behavior. The workbench target model is one grouped select in the 高级 drawer; the phone figure list is a grouped select built from the same catalogue.
- **Form:** native labeled numeric sampling input and file input. Validate `.cube` content once at `src/lut.ts`; surface errors next to the file input and retain a previous valid LUT.
- **Scrollbar:** global `src/style.css` baseline with thumb, track, hover, active, and forced-color handling. No opt-in utility class.
- **Display domain:** `src/display.ts` is the only place colours are converted for the screen. Colours travel through the app as encoded sRGB that may exceed 0–1; canvases, sprites, the chromaticity raster and DOM swatches convert to the display space and clip there. On a screen that reports P3 (and a browser with Display P3 canvases) the display space is Display P3, otherwise sRGB; the display information dialog explains the selected canvas space and calibration limits, `?display=srgb|p3` sets an explicit gamut for that page and its standalone export link (the cover script and the e2e suite pin sRGB). Every statement about clipping or "显示范围" names the active space via `displayName`, PNG exports record it, and data that is sRGB by definition (tone-mapped Rec.709 output, the pixel test images) is drawn unchanged; everything else, RGC lattice colours included, reaches the display as extended sRGB. Translucent colours take alpha through `cssColor` / `channelsCss`, never by editing the returned string. Readback tests prove out-of-sRGB pixels numerically; never claim wide-gamut output from the screenshot alone.
- **Navigation:** `src/shell.ts` owns the stage catalogue, the stage bar, the grouped figure list (`figureNav`) and 「」 reference links. Every figure is addressed as `/?fig=<id>`; a figure drawn by the same page is selected in place and pushes a history entry, any other figure is a plain link. Old `?view=<tab>` links resolve through `requestedFigure`: a known `fig` wins, otherwise the old tab's first figure, otherwise the first figure of 拍摄. `?state=` opens the workbench with that state in the 调色 stage. Collapsing the sidebar changes only the plotting width. Mobile users retain the native grouped picker.
- **Toast:** the `notify` function in `src/main.ts`, a single polite live region. File errors also stay inline.
- **Guidance:** `reading` is a required field of every `FigureDef` and is rendered as `.figure-reading`, a plain line under the conditions; the workbench writes its own in `updateLabels` for the current mode and generates its conditions line from source, density, target, white and plot settings. `step(label, …controls)` in `src/figures/plot.ts` wraps each control group as `.figure-step` with a short visible label and no number. A step label is the only visible name of a `segmented` group. Canvas gestures (pointing, rotating) are listed as a step with `stepNote` text. Reading lines describe the drawing, not the concept, and are statements, not questions.
- **Motion:** figure playback never starts by itself: a figure opens paused on a stable state (RGB transform figures on the completed transform). A change between two discrete states (RGB transform states, MacAdam xy ↔ u′v′) is a button, not a slider: the click runs a transition of under a second that cannot be stopped midway, and jumps under reduced motion. Workbench drawing is on demand. Its automatic rotation is off initially, pauses when the document is hidden, and stops when the user enables reduced motion. Explicitly starting it is permitted. The separate card preview rotates automatically at up to 24 fps, pauses offscreen or when hidden, and uses `/cover.png` under reduced motion. CSS transitions are removed under reduced motion.
- **Delivery surfaces:** `/` is the complete responsive website; `/preview` is an automatic pair of color volumes, with portrait reflow and no interaction needed. Both are physical static HTML build entries. `/cover.png` is a reproducible 1600×1000 screenshot of `/preview?motion=off`; `/lab-entry.json` supplies origin-relative delivery fields. Preview modules avoid constructing the workbench UI. Startup has a 12-second module-loading deadline, an explicit error, a cover, and recovery actions.
- **Export recovery:** PNG creation keeps the blob and download link until the next export. Persistent feedback offers a parameter-preserving standalone link because sandboxed downloads may be silently blocked; feedback reports image generation rather than claiming a completed download. Reattaching a local LUT in the standalone view preserves its saved mix. PNGs redraw both panels at export resolution with a shared fit and identify each visible overlay and its illuminant. HDR exports with out-of-domain inputs default to the same in-domain samples in both panels. The full sample set is an explicit option. Standalone links retain the sample selection, Look inspector stage, export sample set and any explicit display override.
- **Source selection:** `src/targets.ts` owns thirteen bounded RGB source presets (display, working, wide-gamut and camera spaces) and source sampling. Changing source resamples the entire lattice while retaining the target and camera. ACEScc samples the encoded endpoints of linear 0–1. Display clipping is separate from irreversible target-encoding limits: actual decoded target colors drive output swatches, and numerical XYZ round-trip loss is counted and identified for the selected sample. No additional coordinate clipping is applied. Legacy state URLs without `source` default to sRGB.
- **LUT contract:** input/output gamut and transfer are independent, initially unselected, and required to render. BT.1886 has separate black/white controls per endpoint. LUT mode forces a common plot space with identical axis scales and mixes in XYZ; standard conversions may retain the native-coordinate view. No filename inference. DOMAIN clipping is reported separately from display clipping.
- **Scientific controls:** new sessions default to equal-unit axes, flat color dots and tetrahedral LUT interpolation. Legacy URLs retain those settings; native teaching-stage plots migrate to common Oklab. A shared model transform owns both plots in native, common and preview modes; endpoint labels and accessible canvas descriptions show actual numeric values. Camera presets set gamut and transfer together, without guessing from a filename. Numeric swatches are distinct from the optional shaded illustration. All PNG exports record the actual plot spaces, scaling and coloring modes.
- **Color interpretation:** standard conversions decode the actual target coordinates for output colors and common plot positions; only lossless conversions coincide. Target-encoding loss and sRGB display clipping are distinct. Model axes and plot scaling must be explicit. Plot interpolation is not a meaningful intermediate color space. LUT and teaching-stage modes change RGB color response, always use a common plot space, and must be labeled separately.
- **RGB transform figures:** only keyframes claim a completed transform and only keyframes can be selected; frames in between appear during the transition, labeled as geometric transitions with coordinate-aware axes. One colour is always tracked: a preset swatch or any clicked lattice node. The canvas marks its position in every state, joins them with a line and enlarges the current one; the readout tabulates its coordinates and colour per state (tone-map inputs in EV). AP1 outside counts use current, uncentered coordinates and appear only after the lattice enters AP1. Swatch buttons show the input colour on the left half and the final output on the right; matrix details are labeled as final output rather than current-frame values.

- **Sample analysis** uses one-based sample numbers in the interface, exports and URLs. Fixed A is a square, current B a circle. The input and output readouts use unrounded values before display clipping. The inspector in `src/sample-analysis.ts` and the filters in `src/sample-filter.ts` share a single sample snapshot. Filtering preserves the same IDs on both canvases, vectors and picks. Active fit mode reframes the filtered points. Manual zoom stays fixed. The Oklab section uses the complete grid and runs only while enabled. The export controls in `src/analysis-export.ts` use the same mask. PNG intersects it with the HDR export setting and labels both exclusion reasons. CSV and JSON retain all samples.
- **LUT diagnostics** separate file-level node statistics from the current Look and sampling density. The saved SHA-256 fingerprint constrains every file choice during replay until the user releases it. The currently loaded file keeps its own fingerprint for subsequent exports. Verification labels describe the scope of the recorded comparison separately from the model grade.
- **Guided experiments** live in `src/topics.ts`. A step references a catalogue ID and a short task. The combination of `fig` and `topic` identifies a guided page, so its links can cross stages and survive a reload. Custom settings pause the guide. Restoring a step reapplies its figure, while leaving a topic keeps the current controls in place. The mobile picker restores its selection from the active figure on a page-cache return.

## Do's and Don'ts

- Keep a figure visible immediately on entry: `/` opens the first figure of 拍摄, each stage link opens that stage's first figure. A new figure goes into the catalogue under the stage and group where a film crew would meet it; a figure with no film or post-production use does not go in.
- Write figure text for colour-science professionals: no introductory definitions. Each figure has a one-line `conditions` specification (observer, illuminant, domain, sampling), a `reading` line naming what is drawn, a `grade` (参考 / 近似 / 示意), a 看点 stating the non-obvious result, and structured `provenance` (验证方式 / 验证范围 / 数据源 / 计算域 / 近似 / 文献). A 看点 may only mention controls that exist. Numbers belong in the live readout and are computed by the figure code, never typed into prose unless verified against that computation.
- Relate figure captions and 看点 to cinematography and post-production: camera/workspace gamuts, grading and highlights, monitoring and white points, lighting and materials, exposure and film response, sampling and delivery. Keep the project's colour-science identity, the three stage names, technical models and controls. Describe the actual plotted samples; production examples are context, not claims of real footage, measured cinema-camera performance or complete film emulation.
- Plotted figures support pointer hover, drag and arrow keys through `probe` in `src/figures/plot.ts`. On touchscreens, a tap selects a reading or sample and a horizontally initiated drag scrubs the plot or rotates a volume. Vertical swipes scroll the page and pinch gestures use browser zoom. Code values are shown in 10-bit with a Full / Legal range switch (`codeValue`). Moving a figure to another stage or group is a catalogue edit; its `/?fig=` address does not change. Figures carry no numbers.
- A 看点 that names another stage or figure quotes its exact name in 「」; `linkReferences` in `src/shell.ts` turns the quote into a link, so the quoted text must match the stage name or the catalogue title. `tests/catalogue.test.ts` checks that the catalogue and the figure definitions list the same figures.
- Keep the first finding visible below the live values. Leave extended derivations and source notes in their disclosures.
- Label approximations honestly in the figure note (ACES fit is not ACES 2.0, AgX is a polynomial approximation, the H&D curve is illustrative).
- Tone maps return linear display RGB and share sRGB display encoding. Bayer sampling and interpolation operate in linear light; its displayed error and PSNR use the explicitly labeled sRGB code domain. The optimal-solid overlay is an illuminant-E reflectance limit adapted to D65, not a boundary of all visible stimuli; outside counts are not imaginary-color counts. Comparison exports use the same plot-model resolution as the canvas.
- Generate the CIE observers, Pointer, MacAdam, TM-30 and camera tables with `npm run generate:figure-data`. The generator verifies the published CIE 1931 file before deriving the chromaticity locus and integration grid.
- Share the renderer and state between the website and embedded usage.
- Keep `/preview` an automatic presentation of the actual sRGB → Oklab math and renderer, without a toolbar or nested iframe. The full website remains responsive to its own viewport; the blog owns the outer viewer toolbar. The preview footer reports yellow, red and blue lightness directly from the same sample coordinates.
- Never claim teaching stages reproduce FilmLight Eab or Chromogen.
- Never describe an existing LUT application or standard coordinate conversion as trained model fitting.
