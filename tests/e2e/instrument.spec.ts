import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

test('the instrument can enlarge a chart and explain its actual canvas gamut without resetting it', async ({
  page,
}) => {
  await page.goto('/?fig=blackbody&display=srgb');
  const chart = page.locator('.figure-host canvas');
  await expect(chart).toHaveAttribute('data-temperature', '3000');
  await page.locator('#temperature').fill('5600');
  const width = (await chart.boundingBox())!.width;
  await page.getByRole('button', { name: '收起图例列表' }).click();
  await expect(page.locator('.figure-list')).toBeHidden();
  await expect
    .poll(async () => (await chart.boundingBox())!.width)
    .toBeGreaterThan(width);
  await page.getByRole('button', { name: '画布色彩管理 · sRGB' }).click();
  const description = page.getByRole('dialog', { name: '画布色彩管理' });
  await expect(description).toContainText('sRGB');
  await page.keyboard.press('Escape');
  await expect(description).toBeHidden();
  await page.getByRole('button', { name: '展开图例列表' }).click();
  await expect(page.locator('.figure-list')).toBeVisible();
  await expect(chart).toHaveAttribute('data-temperature', '5600');
});

test('a pinned blackbody keeps its own spectrum and chromaticity across scrubs and resets', async ({
  page,
}) => {
  await page.goto('/?fig=blackbody');
  const spectrum = page.locator('.figure-host canvas');
  const legend = page.locator('.spectrum-legend');
  const distance = page.locator('.chroma-distance code');
  const table = page.locator('.white-coordinates');
  await expect(spectrum).toHaveAttribute('data-lambda', '610');
  await expect(legend).toContainText('1.3160');
  await expect(legend).toContainText('0.8960');
  await expect(distance).toHaveText('0.07482');
  await page.getByRole('button', { name: '6504 K' }).click();
  await expect(table).toContainText('+0.00321');
  await expect(distance).toHaveText('0.00383');
  await expect(legend).toContainText('0.9082');
  await page.getByRole('button', { name: '固定当前黑体' }).click();
  await expect(distance).toHaveText('0.00000');
  await page.locator('#temperature').fill('3000');
  await expect(legend.locator('.reference-key')).toContainText('0.9082');
  await expect(distance).not.toHaveText('0.00000');
  await spectrum.press('Shift+ArrowLeft');
  await expect(spectrum).toHaveAttribute('aria-valuenow', '560');
  await expect(legend.locator('.spectrum-key .mono')).toHaveText([
    '1.0000',
    '1.0000',
  ]);
  await page.locator('#blackbody-overview').check();
  await expect(page.locator('.reference-values code')).toHaveText(
    Array<string>(6).fill('1.0000'),
  );
  await spectrum.press('End');
  await spectrum.press('ArrowRight');
  await expect(spectrum).toHaveAttribute('data-lambda', '780');
  await spectrum.press('Home');
  await spectrum.press('ArrowRight');
  await expect(spectrum).toHaveAttribute('data-lambda', '385');
  await page.getByRole('button', { name: '恢复 D65' }).click();
  await expect(distance).toHaveText('0.07482');
  const lamp = page.getByRole('button', { name: '6500 K', exact: true });
  await lamp.press('Enter');
  await expect(lamp).toBeFocused();
  await expect(lamp).toHaveAttribute('aria-pressed', 'true');
  await expect(spectrum).toHaveAttribute('data-temperature', '6500');
  await page.locator('.figure-link[data-figure="cmf"]').click();
  await expect(
    page.locator('.reference-values, .white-plot, .spectrum-legend'),
  ).toHaveCount(0);
});

test('gamut coverage uses the full reference triangle in both planes at any zoom', async ({
  page,
}) => {
  await page.goto('/?fig=cie1931');
  const chart = page.locator('.figure-host canvas');
  const values = page.locator('.gamut-metrics .readout-grid tbody td');
  await page.locator('#gamut-cycle').press('ArrowRight');
  await expect(chart).toHaveAttribute('data-gamut', 'p3-linear');
  await page.locator('#gamut-cycle').press('ArrowRight');
  await expect(chart).toHaveAttribute('data-gamut', 'a98rgb-linear');
  await expect(values).toHaveText(['99.44%', '92.91%', '87.76%', '86.99%']);
  await page.getByRole('button', { name: '白点附近' }).click();
  await page.getByRole('button', { name: 'xy', exact: true }).click();
  await expect(values).toHaveText(['99.44%', '92.91%', '87.76%', '86.99%']);
  await page.getByLabel('对照色域').selectOption('a98rgb-linear');
  await expect(values).toHaveText(Array<string>(4).fill('100.00%'));
  await page.getByLabel('对照色域').selectOption('dwg-linear');
  await page.getByRole('button', { name: '包含所选基色' }).click();
  await expect(chart).toHaveAttribute('aria-description', /y -0\.2 至 1\.1/);
  await expect(chart).toHaveAttribute('data-comparison', 'dwg-linear');
});

async function downloadData(page: Page, format: 'JSON' | 'CSV') {
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 ' + format }).click();
  return readFile(await (await pending).path(), 'utf8');
}

test('sample readings and exported data preserve unrounded D65 coordinates, black and real decoding loss', async ({
  page,
}) => {
  await page.goto('/?fig=oklab&display=srgb');
  await page.locator('.sample-colorimetry > summary').click();
  const distance = page.locator('.sample-colorimetry summary code');
  await expect(distance).toHaveText('Δu′v′ 0.00000');
  await expect(page.locator('.stimulus-values')).toContainText('0.6400');
  await page.getByRole('button', { name: '黑', exact: true }).click();
  await expect(distance).toHaveText('Δu′v′ —');
  await expect(page.locator('.stimulus-values')).not.toContainText(
    /NaN|Infinity/,
  );
  await page.locator('.sample-chip[aria-label="红"]').click();
  await page.locator('.advanced > summary').click();
  await page.locator('#source').selectOption('p3');
  await page.locator('#target').selectOption('rec1886');
  const json = JSON.parse(await downloadData(page, 'JSON'));
  expect(json.rows).toHaveLength(729);
  expect(json.rows[0]).toMatchObject({
    source_chromaticity: 'black',
    source_xy_d65_x: null,
    output_xy_d65_y: null,
    delta_uv_prime: null,
  });
  const red = json.rows[648];
  expect(red.source_xy_d65_x).toBeCloseTo(0.68, 10);
  expect(red.source_xyz_d65_Y).toBeCloseTo(0.2289745641, 9);
  expect(red.output_xy_d65_x).toBeCloseTo(0.64, 10);
  expect(red.delta_uv_prime).toBeGreaterThan(0.04);
  await expect(distance).toHaveText('Δu′v′ ' + red.delta_uv_prime.toFixed(5));
  const csv = (await downloadData(page, 'CSV')).trim().split('\r\n');
  const columns = csv[0].split(',');
  const delta = columns.indexOf('delta_uv_prime');
  expect(csv[1].split(',')[delta]).toBe('');
  expect(Number(csv[649].split(',')[delta])).toBe(red.delta_uv_prime);
  expect(Number(csv[649].split(',')[columns.indexOf('source_xyz_d65_Y')])).toBe(
    red.source_xyz_d65_Y,
  );
});

test('direct xy entry is validated and preserved when changing plane or view on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/?fig=cie1931');
  const reference = page.getByLabel('读数位置');
  const results = page.locator('.figure-readout');
  await reference.selectOption('manual');
  const x = page.getByRole('spinbutton', { name: 'x', exact: true });
  const y = page.getByRole('spinbutton', { name: 'y', exact: true });
  await x.fill('0.6400');
  await y.fill('0.3300');
  await y.press('Enter');
  await expect(results).toContainText('x 0.6400 y 0.3300');
  await expect(results).toContainText('接近 BT.709 色域边界');
  await page.getByRole('button', { name: '白点附近' }).click();
  await expect(results).toContainText('取样点在当前视野外');
  await expect(
    results.getByText('取样点在当前视野外', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'xy', exact: true }).click();
  await page.getByRole('button', { name: '包含所选基色' }).click();
  await expect(
    results.getByText('取样点在当前视野外', { exact: false }),
  ).toBeHidden();
  await expect(results).toContainText('x 0.6400 y 0.3300');
  await x.fill('1.5');
  await page.getByRole('button', { name: '定位' }).click();
  expect(
    await x.evaluate((field: HTMLInputElement) => field.validity.rangeOverflow),
  ).toBe(true);
  await expect(results).toContainText('x 0.6400 y 0.3300');
  await x.fill('0.9');
  await y.fill('0.9');
  await page.getByRole('button', { name: '定位' }).click();
  await expect(results).toContainText('非物理刺激');
  await expect(results).not.toContainText('Duv');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({
    path: 'artifacts/redesign/cie-entry.png',
    fullPage: true,
  });
});

test('spectral keyboard steps follow the active observer and camera tables after resizing', async ({
  page,
}) => {
  await page.goto('/?fig=cmf');
  const plot = page.locator('.figure-host canvas');
  await plot.press('ArrowLeft');
  await expect(plot).toHaveAttribute('data-lambda', '519');
  await page.setViewportSize({ width: 375, height: 667 });
  await plot.press('ArrowLeft');
  await expect(plot).toHaveAttribute('data-lambda', '518');
  await page.locator('.figure-mobile').selectOption('luther');
  await expect(plot).toHaveAttribute('data-lambda', '550');
  const reading = page.locator('.camera-residual');
  await expect(reading).not.toContainText(/null|undefined|NaN/);
  await expect(reading).toContainText('-0.1461');
  await plot.press('ArrowRight');
  await expect(reading).toContainText('555 nm');
  await page.getByRole('button', { name: '四机共同网格' }).click();
  await expect(reading).toContainText('560 nm');
  await plot.press('ArrowLeft');
  await expect(reading).toContainText('-0.1417');
  await plot.press('End');
  await expect(reading).toContainText('680 nm');
  await page.getByRole('button', { name: /Sigma/ }).click();
  await page.getByRole('button', { name: '各机原表网格' }).click();
  await plot.press('Home');
  await expect(plot).toHaveAttribute('aria-valuenow', '400');
  await page.locator('.camera-matrix > summary').click();
  await expect(
    page.locator('.camera-matrix .readout-grid tbody td'),
  ).toHaveCount(9);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({
    path: 'artifacts/redesign/camera-grid.png',
    fullPage: true,
  });
});

// These exported rows contain only numerical values and controlled identifiers.
// Verify the downloaded bytes, independently of the visible rounded tables.
async function figureRows(page: Page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 CSV' }).click();
  const file = await pending;
  const content = await readFile(await file.path(), 'utf8');
  const [head, ...lines] = content.trim().split('\r\n');
  const keys = head.split(',');
  return lines.map((line) => {
    const cells = line.split(',');
    return Object.fromEntries(keys.map((key, i) => [key, cells[i]]));
  });
}

test('spectral CSVs preserve original wavelengths, pinned references and interpolated RGB flags', async ({
  page,
}) => {
  await page.goto('/?fig=blackbody');
  await page.getByRole('button', { name: '固定当前黑体' }).click();
  await page.getByRole('button', { name: '6504 K' }).click();
  const spd = await figureRows(page);
  expect(spd).toHaveLength(81);
  const selected = spd.find((row) => row.selected === 'true')!;
  expect(selected).toMatchObject({
    wavelength_nm: '610',
    temperature_K: '6504',
    reference: '3000 K',
  });
  expect(Number(selected.blackbody_relative)).toBeCloseTo(
    0.9082081494044684,
    10,
  );
  expect(Number(selected.reference_relative)).toBeCloseTo(
    1.3159699660599984,
    10,
  );
  await page.locator('.figure-link[data-figure="cmf"]').click();
  await page.locator('#cmf-10').check();
  const observer = await figureRows(page);
  expect(observer).toHaveLength(401);
  expect(
    Number(observer.find((row) => row.wavelength_nm === '445')?.z_bar_10deg),
  ).toBeCloseTo(2.0273, 5);
  await page.locator('.figure-link[data-figure="rgb-cmf"]').click();
  const rgb = await figureRows(page);
  expect(rgb.filter((row) => row.rgb_interpolated === 'false')).toHaveLength(
    81,
  );
  expect(rgb.find((row) => row.wavelength_nm === '517')?.rgb_interpolated).toBe(
    'true',
  );
  await page.locator('.figure-link[data-figure="luther"]').click();
  await page.getByRole('button', { name: '四机共同网格' }).click();
  const camera = await figureRows(page);
  expect(camera).toHaveLength(29);
  expect(
    Number(camera.find((row) => row.wavelength_nm === '550')?.fit_Z),
  ).toBeCloseTo(-0.14168679184, 9);
  const current = camera.find((row) => row.selected === 'true')!;
  expect(current.wavelength_nm).toBe('550');
  expect(Number(current.matrix_X_R)).toBeCloseTo(1.22847273412, 9);
  expect(Number(current.relative_rms)).toBeCloseTo(0.29525575294508666, 9);
  expect(Number(current.residual_Z)).toBeCloseTo(-0.15043679, 6);
  await expect(page.locator('.camera-residual')).toContainText(
    Number(current.residual_Z).toFixed(4),
  );
  await page.locator('.figure-link[data-figure="bayer"]').click();
  const bayer = await figureRows(page);
  expect(bayer).toHaveLength(504);
  for (const channel of ['R', 'G', 'B'])
    expect(bayer.filter((r) => r.cfa_channel === channel)).toHaveLength(
      channel === 'G' ? 252 : 126,
    );
  expect(Number(bayer[0].psnr_linear_db)).toBeCloseTo(12.650859522977353, 10);
  expect(Number(bayer[0].mse_linear_rgb)).toBeCloseTo(0.054314282611103167, 12);
});

test('gamut and curve CSVs export the current comparison and respect nominal code limits', async ({
  page,
}) => {
  await page.goto('/?fig=cie1931');
  await page.locator('#gamut-cycle').fill('2');
  const gamuts = await figureRows(page);
  expect(gamuts).toHaveLength(17);
  const ap0 = gamuts.find((r) => r.gamut_id === 'aces2065-1')!;
  expect(Number(ap0.green_x)).toBeCloseTo(0, 12);
  expect(Number(ap0.green_y)).toBeCloseTo(1, 12);
  expect(Number(ap0.green_v_prime)).toBeCloseTo(0.6, 12);
  const active = gamuts.find((row) => row.selected === 'true')!;
  expect(active.reference).toBe('P3-D65');
  expect(Number(active.xy_coverage)).toBeCloseTo(0.8776139605, 9);
  expect(Number(active.uv_prime_area_ratio)).toBeCloseTo(0.9291423848, 9);
  await page.goto('/?fig=transfer');
  await page.getByRole('button', { name: 'Legal range' }).click();
  await expect(page.locator('#curve-srgb')).not.toBeChecked();
  await page.locator('#curve-srgb').check();
  await page.locator('#curve-srgb').uncheck();
  const curves = await figureRows(page);
  expect(curves).toHaveLength(8 * 401);
  expect(curves.some((row) => row.curve === 'sRGB')).toBe(false);
  const pq = curves.find(
    (row) => row.curve === 'PQ' && row.selected === 'true',
  )!;
  expect(pq).toMatchObject({
    ev: '0',
    pq_cd_m2: '203',
    range: 'legal',
    extrapolated: 'false',
    code_10bit: '573',
  });
  const beyond = curves.find(
    (row) => row.curve === 'S-Log3' && row.ev === '5.3',
  )!;
  expect(beyond).toMatchObject({ extrapolated: 'true', code_10bit: '' });
  await page.locator('.figure-link[data-figure="tonemap"]').click();
  const tone = await figureRows(page);
  expect(tone.filter((row) => row.selected === 'true')).toHaveLength(5);
  expect(
    tone.find((row) => row.curve === 'ACES 2.0' && row.ev === '0')
      ?.linear_input,
  ).toBe('0.18');
});

test('phone users can reach display limits and figure evidence from the chart', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/?fig=blackbody&display=srgb');
  await page.getByRole('button', { name: '画布色彩管理 · sRGB' }).click();
  const display = page.getByRole('dialog', { name: '画布色彩管理' });
  await expect(display).toContainText('显示器');
  await display.getByRole('button', { name: '关闭' }).click();
  await page.getByRole('button', { name: '参考 · 查看来源与近似' }).click();
  await expect(page.locator('#figure-evidence summary')).toBeFocused();
  await expect(page.locator('#figure-evidence summary')).toBeInViewport();
  await expect(
    page.locator('#figure-evidence .figure-provenance'),
  ).toBeVisible();
  await expect(page.locator('#figure-evidence')).toContainText('CIE 1960 uv');
  await expect(
    page.getByRole('combobox', { name: '选择图例' }),
  ).toBeInViewport();
});

test('a locked free probe retains its true xy when changing plane and exporting', async ({
  page,
}) => {
  await page.goto('/?fig=cie1931');
  const canvas = page.locator('.figure-host canvas');
  await expect(canvas).toHaveAttribute('data-plane', 'uv');
  await canvas.click();
  const readout = page.locator('.figure-readout');
  await expect(readout).toContainText('已锁定取样');
  const xy = await readout
    .locator('span')
    .filter({ hasText: /^x [-0-9.]+ +y / })
    .innerText();
  await page.getByRole('button', { name: 'xy', exact: true }).click();
  await expect(readout).toContainText(xy);
  const row = (await figureRows(page)).find((row) => row.selected === 'true')!;
  expect(Number(row.probe_x).toFixed(4)).toBe(xy.split(/ +/)[1]);
  expect(Number(row.probe_y).toFixed(4)).toBe(xy.split(/ +/)[3]);
  await page.setViewportSize({ width: 1280, height: 780 });
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7);
  await canvas.press('Enter');
  await expect(readout).not.toContainText('已锁定取样');
  await canvas.press('ArrowRight');
  await canvas.press('Enter');
  const next = (await figureRows(page)).find(
    (entry) => entry.selected === 'true',
  )!;
  expect(Number(next.probe_y)).toBeCloseTo(Number(row.probe_y), 12);
  expect(Number(next.probe_x)).toBeGreaterThan(Number(row.probe_x));
  expect(Number(next.probe_x) - Number(row.probe_x)).toBeLessThan(0.02);
  await page.getByLabel('读数位置').selectOption('d65');
  await expect(readout).toContainText('Duv +0.0032');
});

test('integrated blackbody and reference white measurements are frozen at download', async ({
  page,
}) => {
  await page.goto('/?fig=blackbody');
  await page.getByRole('button', { name: '6504 K' }).click();
  const exported = await figureRows(page);
  const selected = exported.find((r) => r.selected === 'true')!;
  expect(Number(selected.peak_nm)).toBeCloseTo(445.54405, 4);
  expect(Number(selected.reference_duv)).toBeCloseTo(0.00321, 5);
  expect(Number(selected.delta_uv_prime)).toBeCloseTo(0.0038345225318846495, 9);
  expect(Number(selected.blackbody_cct_K)).toBeCloseTo(6504, 5);
  expect(Number(selected.blackbody_duv)).toBeCloseTo(0, 9);
  await expect(page.locator('.chroma-distance code')).toHaveText(
    Number(selected.delta_uv_prime).toFixed(5),
  );
  const play = page.locator('.play-button');
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  const moving = await figureRows(page);
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#temperature')).toHaveValue(
    moving[0].temperature_K,
  );
  await expect(page.locator('.figure-host canvas')).toHaveAttribute(
    'data-temperature',
    moving[0].temperature_K,
  );
});

test('the selected CIE entry reports the same white distance, physical domain and valid CCT in its CSV', async ({
  page,
}) => {
  await page.goto('/?fig=cie1931');
  const picker = page.getByLabel('读数位置');
  await picker.selectOption('d65');
  const white = (await figureRows(page)).find((r) => r.selected === 'true')!;
  expect(Number(white.probe_cct_K)).toBeCloseTo(6504, 0);
  expect(Number(white.probe_duv)).toBeCloseTo(0.00321, 5);
  expect(Number(white.probe_delta_uv_prime_white)).toBeCloseTo(0, 10);
  expect(white.probe_visible_region).toBe('inside');
  await picker.selectOption('manual');
  await page
    .getByRole('spinbutton', { name: 'x', exact: true })
    .fill('0.6063253515337875');
  await page
    .getByRole('spinbutton', { name: 'y', exact: true })
    .fill('0.3941124185415111');
  await page.getByRole('button', { name: '定位' }).click();
  await expect(page.locator('.figure-readout')).toContainText('非物理刺激');
  const nonphysical = (await figureRows(page)).find(
    (r) => r.selected === 'true',
  )!;
  expect(nonphysical).toMatchObject({
    probe_visible_region: 'outside',
    probe_duv: '',
    probe_cct_K: '',
    probe_delta_uv_prime_white: '',
    probe_gamut_region: '',
  });
});

test('the curve trace, slider and selected CSV row stay aligned across the clipping knee', async ({
  page,
}) => {
  await page.goto('/?fig=tonemap');
  const canvas = page.locator('.figure-host canvas');
  await page.getByRole('button', { name: '斜率', exact: true }).click();
  await page.locator('#exposure').fill('2.45');
  await canvas.press('ArrowRight');
  await expect(canvas).toHaveAttribute('aria-valuenow', '2.5');
  const clip = page
    .locator('.curve-table > span')
    .filter({ hasText: '直接裁剪' });
  await expect(clip.locator('code')).toHaveText('0.0000 信号/档');
  const samples = (await figureRows(page)).filter((r) => r.selected === 'true');
  expect(samples).toHaveLength(5);
  expect(samples.find((r) => r.curve === '直接裁剪')).toMatchObject({
    ev: '2.5',
    slope_per_ev: '0',
    code_slope_per_ev: '0',
    vertical_axis: 'slope',
    code_10bit: '1023',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await canvas.press('ArrowLeft');
  await expect(canvas).toHaveAttribute('aria-valuenow', '2.45');
  const left = (await figureRows(page)).find(
    (r) => r.selected === 'true' && r.curve === '直接裁剪',
  )!;
  // At 2.45 EV the +/- 0.01 sample pair is below the clipping knee.
  // The analytic derivative of BT.1886 inverse is signal × ln(2) / 2.4.
  expect(Number(left.slope_per_ev)).toBeCloseTo(
    (Number(left.signal) * Math.LN2) / 2.4,
    6,
  );
  await expect(clip.locator('code')).toHaveText(
    Number(left.slope_per_ev).toFixed(4) + ' 信号/档',
  );
  await page.getByRole('button', { name: '信号', exact: true }).click();
  await expect(clip.locator('code')).toHaveText(Number(left.signal).toFixed(4));
});

test('A/B analysis stays at the decoded endpoint while positions follow the geometric morph', async ({
  page,
}) => {
  await page.goto('/?fig=oklab&display=srgb');
  await page.getByRole('button', { name: '对照黄与蓝' }).click();
  await page.locator('#strength').fill('0.5');
  await expect(page.locator('.volume-panel canvas').last()).toHaveAttribute(
    'aria-description',
    /过渡示意/,
  );
  const json = JSON.parse(await downloadData(page, 'JSON'));
  const blue = json.rows[8];
  expect(blue).toMatchObject({
    selected: true,
    sample: 9,
    morph: 0.5,
    left_position_x: -0.5,
    left_position_y: -0.5,
    left_position_z: 0.5,
  });
  expect(json.rows[720].pinned).toBe(true);
  // Independent Colour 0.4.4 Bradford + CIEDE2000 and CSS D65 Oklab results.
  for (const side of ['input', 'output']) {
    expect(json.analysis.difference[side].deltaE2000).toBeCloseTo(
      101.72264014638,
      8,
    );
    expect(json.analysis.difference[side].deltaEOK).toBeCloseTo(
      0.72659343552,
      9,
    );
    expect(blue['ab_' + side + '_delta_e_00']).toBe(
      json.analysis.difference[side].deltaE2000,
    );
    expect(blue['ab_' + side + '_delta_e_ok']).toBe(
      json.analysis.difference[side].deltaEOK,
    );
  }
  await expect(page.locator('#sample-comparison')).toContainText('101.723');
  await expect(page.locator('#sample-comparison')).toContainText('0.7266');
  expect(blue.right_position_x).toBeCloseTo(-0.26622848759, 9);
  expect(blue.right_position_y).toBeCloseTo(-0.27399314091, 9);
  expect(blue.right_position_z).toBeCloseTo(0.094235917161, 9);
  expect(blue.target_L).toBeCloseTo(0.45201371817, 9);
  const csv = (await downloadData(page, 'CSV')).trim().split('\r\n');
  const keys = csv[0].split(',');
  for (const key of [
    'right_position_y',
    'ab_input_delta_e_00',
    'ab_output_delta_e_ok',
  ]) {
    expect(Number(csv[9].split(',')[keys.indexOf(key)])).toBe(blue[key]);
  }
  expect(csv[721].split(',')[keys.indexOf('ab_input_delta_e_00')]).toBe('');
});

test('a mixed LUT preserves the raw table, linear-light result, swatch and tracking colour separately', async ({
  page,
}) => {
  await page.goto('/?fig=oklab&display=srgb');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('lut');
  for (const side of ['输入', '输出']) {
    await page
      .getByLabel('LUT ' + side + '色域', { exact: true })
      .selectOption('srgb-linear');
    await page
      .getByLabel('LUT ' + side + ' Gamma', { exact: true })
      .selectOption('linear');
  }
  await page.locator('#plot').selectOption('xyz-d65');
  await page.locator('.sample-chip[aria-label="黑"]').click();
  await page.locator('#strength').fill('0.5');
  await page.locator('#lut-file').setInputFiles({
    name: 'constant-red.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      ['LUT_3D_SIZE 2', ...Array(8).fill('0.5 0 0')].join('\n'),
    ),
  });
  await expect(page.locator('.geometry-note')).toContainText(
    'constant-red.cube',
  );
  for (const tracking of [true, false]) {
    await page.locator('#preserve').setChecked(tracking);
    const data = JSON.parse(await downloadData(page, 'JSON'));
    const black = data.rows[0];
    expect(black).toMatchObject({
      sample: 1,
      selected: true,
      strength: 0.5,
      lut_output_raw_R: 0.5,
      dot_color_source: tracking ? 'input' : 'output',
      right_dot_8bit_R: tracking ? 0 : 137,
      display_8bit_R: 137,
      display_8bit_G: 0,
      display_8bit_B: 0,
      delta_uv_prime: null,
    });
    expect(black.output_xyz_d65_Y).toBeCloseTo(0.0531597514678776, 12);
    expect(black.plot_endpoint_Y).toBe(black.output_xyz_d65_Y);
    await expect(page.locator('#sample-swatches code').last()).toHaveText(
      'Y 0.0532',
    );
    await expect(page.locator('.flat-swatch').last()).toHaveCSS(
      'background-color',
      'rgb(137, 0, 0)',
    );
  }
});

test('tone strips encode the same exposure as the cursor and 10-bit export at mid-step EVs', async ({
  page,
}) => {
  await page.goto('/?fig=tonemap&display=srgb');
  const slider = page.locator('#exposure');
  const plot = page.locator('.figure-host canvas');
  const csv = await figureRows(page);
  for (const ev of ['-3.35', '0.05', '1.75', '2.15', '2.45']) {
    await slider.fill(ev);
    await expect(plot).toHaveAttribute('aria-valuenow', ev);
    const levels = await plot.evaluate(async (canvas: HTMLCanvasElement) => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      // Locate the actual vertical cursor independently of the renderer's
      // layout constants. It is the only bright line spanning all scans.
      const ctx = canvas.getContext('2d')!;
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const scale = canvas.height / canvas.clientHeight;
      const red = (x: number, y: number) =>
        image.data[4 * (y * canvas.width + x)];
      let cursor = 0,
        maximum = -1;
      for (let x = 0; x < canvas.width; x++) {
        let minimum = 255;
        for (let y = 50; y < canvas.clientHeight - 170; y += 17)
          minimum = Math.min(minimum, red(x, Math.round(y * scale)));
        if (minimum > maximum) {
          cursor = x;
          maximum = minimum;
        }
      }
      return Array.from({ length: 5 }, (_, line) =>
        red(cursor, canvas.height - Math.round((93 - line * 18) * scale)),
      );
    });
    const rows = csv.filter((row) => row.ev === ev);
    expect(rows).toHaveLength(5);
    rows.forEach((row, i) => {
      // The physical column centre can differ from the cursor by half a
      // pixel. Even at the steepest point this amounts to at most one code.
      expect(row.display_encoding).toBe('BT.1886');
      const light = Number(row.display_y_cd_m2) / 100;
      expect(Number(row.signal) ** 2.4).toBeCloseTo(light, 12);
      const preview =
        light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055;
      expect(
        Math.abs(levels[i] - Math.round(preview * 255)),
        row.curve + ' ' + ev,
      ).toBeLessThanOrEqual(1);
    });
  }
});

test('camera plot and download both remove wavelengths outside the common fit', async ({
  page,
}) => {
  await page.goto('/?fig=luther&display=srgb');
  await page.getByRole('button', { name: 'Nikon 5100' }).click();
  const plot = page.locator('.figure-host canvas');
  const spectralTail = () =>
    plot.evaluate(async (canvas: HTMLCanvasElement) => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      // The rightmost 10% of the upper graph is beyond 680 nm. Neutral axes,
      // labels and the cursor have no chroma. The three sensors overlap near zero.
      const ctx = canvas.getContext('2d')!;
      const block = ctx.getImageData(
        Math.floor(canvas.width * 0.9),
        0,
        Math.floor(canvas.width * 0.08),
        Math.floor(canvas.height / 2),
      );
      for (let i = 0; i < block.data.length; i += 4) {
        const r = block.data[i],
          g = block.data[i + 1],
          b = block.data[i + 2];
        if (Math.max(r, g, b) - Math.min(r, g, b) > 35) return true;
      }
      return false;
    });
  expect(await spectralTail()).toBe(true);
  await page.getByRole('button', { name: '四机共同网格' }).click();
  expect(await spectralTail()).toBe(false);
  const d = await figureRows(page);
  expect(d[0].wavelength_nm).toBe('400');
  expect(d.at(-1)?.wavelength_nm).toBe('680');
});

test('round-tripped neutral half codes match the swatch and every exported Oklab sample', async ({
  page,
}) => {
  await page.goto('/?fig=oklab&display=srgb');
  await page.locator('#sample-index').fill('37');
  await page.locator('#sample-index').press('Tab');
  await expect(page.locator('.flat-swatch')).toHaveCount(2);
  for (const swatch of await page.locator('.flat-swatch').all())
    await expect(swatch).toHaveCSS('background-color', 'rgb(0, 128, 0)');
  const { rows } = JSON.parse(await downloadData(page, 'JSON'));
  for (const channel of ['R', 'G', 'B']) {
    const ties = rows.filter(
      (row: Record<string, unknown>) => row['source_' + channel] === 0.5,
    );
    expect(ties).toHaveLength(81);
    expect(
      ties.map(
        (row: Record<string, unknown>) => row['display_8bit_' + channel],
      ),
    ).toEqual(Array<number>(81).fill(128));
  }
});

test('curve windows retain the source grid and report A/B code differences only in domain', async ({
  page,
}) => {
  await page.goto('/?fig=transfer');
  await page.getByLabel('曲线组', { exact: true }).selectOption('hdr');
  await page.getByLabel('突出曲线', { exact: true }).selectOption('pq');
  await page.getByRole('button', { name: '固定游标 A' }).click();
  await page.getByRole('button', { name: '标称范围' }).click();
  await page.getByRole('button', { name: '局部放大' }).click();
  const canvas = page.locator('.figure-host canvas');
  await expect(canvas).toHaveAttribute('aria-description', /-2 至 2 EV/);
  await expect(canvas).toHaveAttribute('data-curves', '2');
  await page.locator('#exposure').fill('1');
  const rows = await figureRows(page);
  expect(rows).toHaveLength(802);
  const pq = rows.filter((r) => r.curve === 'PQ');
  expect(pq.filter((r) => r.in_view_window === 'true')).toHaveLength(81);
  const a = pq.find((r) => r.cursor_a === 'true')!;
  const b = pq.find((r) => r.selected === 'true')!;
  expect(a).toMatchObject({
    ev: '0',
    pq_cd_m2: '203',
    code_10bit: '594',
    b_minus_a_code_10bit: '',
  });
  expect(b).toMatchObject({
    ev: '1',
    pq_cd_m2: '406',
    cursor_a_ev: '0',
    b_minus_a_ev: '1',
    focused: 'true',
    nominal_only: 'true',
  });
  expect(Number(b.b_minus_a_code_10bit)).toBe(Number(b.code_10bit) - 594);
  expect(Number(b.b_minus_a_signal)).toBeCloseTo(
    Number(b.signal) - Number(a.signal),
    12,
  );
  await expect(page.locator('.curve-difference')).toContainText(
    '+' + b.b_minus_a_code_10bit,
  );
  await page.getByRole('button', { name: '演示模式' }).click();
  await expect(page.locator('.reading-strip')).toContainText(
    Number(b.signal).toFixed(4),
  );
  await page.locator('#exposure').fill('6');
  await expect(canvas).toHaveAttribute('aria-description', /4 至 8 EV/);
  const beyond = (await figureRows(page)).find(
    (r) => r.curve === 'PQ' && r.selected === 'true',
  )!;
  expect(beyond).toMatchObject({
    extrapolated: 'true',
    code_10bit: '',
    b_minus_a_code_10bit: '',
    b_minus_a_ev: '6',
  });
  await page.getByLabel('曲线组', { exact: true }).selectOption('log');
  await expect(page.getByLabel('突出曲线', { exact: true })).toHaveValue('');
  await expect(canvas).toHaveAttribute('data-curves', '4');
  await page.getByRole('button', { name: '取消游标 A' }).click();
  await expect(page.locator('.reading-strip')).not.toContainText('游标 A');
});

test('the local white diagram uses 1960 uv and keeps the separate 1976 distance', async ({
  page,
}) => {
  await page.goto('/?fig=blackbody&mode=present');
  await page.locator('#temperature').fill('6504');
  const zoom = page.locator('.white-zoom canvas');
  await expect(zoom).toBeInViewport();
  await expect(page.locator('.white-detail')).toHaveAttribute('data-near', '');
  await expect(page.locator('.reading-strip')).toContainText('0.00383');
  await expect(page.locator('.white-vector')).toContainText('Duv 法线');
  const row = (await figureRows(page)).find((r) => r.selected === 'true')!;
  expect(Number(row.reference_v_1960)).toBeCloseTo(0.312213329959, 10);
  expect(Number(row.blackbody_v_1960)).toBeCloseTo(0.31033345674, 10);
  expect(Number(row.reference_duv)).toBeCloseTo(0.00320720276, 9);
  expect(Number(row.delta_uv_prime)).toBeCloseTo(0.00383452253, 9);
  await page.getByRole('button', { name: '参数与读数' }).click();
  await expect(page.locator('.white-plot canvas')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: '□ D65' })).toBeVisible();
  await page.getByRole('button', { name: '固定当前黑体' }).click();
  await expect(page.locator('.chroma-distance code')).toHaveText('0.00000');
  await expect(page.locator('.white-vector')).toContainText('6504 K');
});
