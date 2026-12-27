import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function shot(page: Page, name: string) {
  await expect
    .poll(() =>
      page
        .locator('.film-plot canvas')
        .evaluate((c: HTMLCanvasElement) =>
          Math.abs(c.width / c.clientWidth - c.height / c.clientHeight),
        ),
    )
    .toBeLessThan(0.005);
  await page.screenshot({
    path: 'artifacts/cinema/' + name + '.png',
    fullPage: true,
  });
}
async function download(page: Page, label: string) {
  const result = page.waitForEvent('download');
  await page.getByRole('button', { name: label, exact: true }).click();
  return readFile(await (await result).path(), 'utf8');
}

// Only controlled identifiers, URL-encoded state and numeric columns appear
// in these fixtures. Look at the actual download rather than DOM metadata.
async function selectedRow(page: Page) {
  const text = await download(page, '导出 CSV');
  const [head, ...rows] = text.trim().split('\r\n');
  const keys = head.split(',');
  const selected = keys.indexOf('selected');
  expect(selected).toBeGreaterThanOrEqual(0);
  const decode = (line: string) => {
    const cells = line.split(',');
    expect(cells.length).toBe(keys.length);
    return Object.fromEntries(keys.map((key, k) => [key, cells[k]]));
  };
  const matches = rows.filter(
    (line) => line.split(',', selected + 1)[selected] === 'true',
  );
  expect(matches).toHaveLength(1);
  return {
    count: rows.length,
    row: decode(matches[0]),
    first: decode(rows[0]),
  };
}

test('camera, working code and output reference remain distinct across production stages', async ({
  page,
}) => {
  await page.goto('/?display=srgb');
  const camera = page.getByLabel('摄影机输入', { exact: true });
  const work = page.getByLabel('调色工作空间', { exact: true });
  const panel = page.locator('.film-readings');
  await expect(camera).toHaveValue('camera-arri4-logc4');
  await expect(work).toHaveValue('dwg-intermediate');
  await expect(panel).toContainText('0.2784');
  await expect(panel).toContainText('0.3360');
  await expect(panel).toContainText('0.3831');
  await expect(page.locator('.film-plot canvas')).toHaveAttribute(
    'data-painted',
    /\d+/,
  );
  await shot(page, 'capture');
  await camera.selectOption('camera-sgamut3cine-slog3');
  await work.selectOption('acescct');
  await expect(panel).toContainText('0.4106');
  await expect(panel).toContainText('0.4136');
  await page.locator('#film-ev').fill('1');
  const csv = await selectedRow(page);
  expect(csv.count).toBe(32448);
  expect(csv.row).toMatchObject({
    x: '156',
    y: '95',
    work_space: 'acescct',
    camera_transfer: 'slog3',
    exposure_ev: '1',
  });
  expect(Number(csv.row.decoded_d65_Y)).toBeCloseTo(0.18, 6);
  expect(Number(csv.row.exposed_d65_Y)).toBeCloseTo(0.36, 6);
  expect(Number(csv.row.camera_log_g) * 1023).toBeCloseTo(420, 2);
  await page.getByRole('button', { name: '暖色色块' }).click();
  await page.getByRole('link', { name: '调色', exact: true }).click();
  await expect(work).toHaveValue('acescct');
  await expect(page.locator('#film-ev')).toHaveValue('1');
  await expect(panel).toContainText('156, 77');
  await expect(page.locator('.film-levels strong').last()).toHaveText('0.000');
  await page.locator('#film-saturation').fill('1.3');
  const grade = await selectedRow(page);
  expect(grade.row.b_work_space).toBe('dwg-intermediate');
  expect(Number(grade.row.delta_e_itp)).toBeGreaterThan(0.1);
  await expect(panel).toContainText(Number(grade.row.delta_e_itp).toFixed(3));
  await page.getByRole('button', { name: '关闭导出提示' }).click();
  await shot(page, 'grade');
  await page.getByRole('link', { name: '交付', exact: true }).click();
  await expect(panel).toContainText('156, 77');
  await expect(panel).toContainText(Number(grade.row.y_cd_m2).toFixed(2));
  await page.goto(grade.first.replay_url);
  await expect(page.locator('#film-saturation')).toHaveValue('1.3');
  await expect(camera).toHaveValue('camera-sgamut3cine-slog3');
  await expect(panel).toContainText(Number(grade.row.delta_e_itp).toFixed(3));
  await page.locator('.film-plot canvas').press('ArrowRight');
  await expect(panel).toContainText('157, 77');
  await page.locator('.film-plot canvas').press('Home');
  await expect(panel).toContainText('156, 95');
  await page.locator('a[data-figure="look"]').click();
  await expect(page.locator('#look-space')).toHaveValue('acescct');
  await expect(page.locator('#source')).toHaveValue('acescct');
  await expect(page.locator('#plot')).toHaveValue('acescct');
});

test('the scopes follow video range and a DCDM master switches to native XYZ', async ({
  page,
}) => {
  await page.goto('/?fig=monitor');
  const monitor = page.getByLabel('监看 A', { exact: true });
  const panel = page.locator('.film-readings');
  const legal = await selectedRow(page);
  expect(legal.row).toMatchObject({
    code_g: '400',
    matrix: 'bt709',
    code_range: 'legal',
    y_prime_code: '400',
    cb_code: '512',
    cr_code: '512',
    b_monitor: 'pq-1000',
  });
  await expect(panel).toContainText('400');
  await page.getByRole('button', { name: '关闭导出提示' }).click();
  await shot(page, 'monitor');
  await page.getByRole('button', { name: 'Full', exact: true }).click();
  await page.getByRole('button', { name: 'RGB Parade' }).click();
  const full = await selectedRow(page);
  expect(full.row).toMatchObject({
    code_g: '392',
    scope: 'parade',
    y_prime_code: '392',
    y_cd_m2: legal.row.y_cd_m2,
    delta_e_itp: legal.row.delta_e_itp,
  });
  await expect(panel).toContainText('392');
  await page.getByRole('button', { name: '关闭导出提示' }).click();
  await page.getByRole('button', { name: '交换 A / B' }).click();
  await expect(monitor).toHaveValue('pq-1000');
  await page.getByRole('button', { name: '矢量', exact: true }).click();
  await page.getByRole('button', { name: '演示模式' }).click();
  await expect(page.locator('.reading-strip')).toContainText(
    Number(full.row.delta_e_itp).toFixed(3),
  );
  await expect(page.locator('.film-stage')).toHaveAttribute(
    'data-vectorscope',
    '',
  );
  await shot(page, 'vector-present');
  await page.getByRole('button', { name: '退出演示' }).click();
  await monitor.selectOption('dci-xyz');
  await expect(page.getByRole('group', { name: '示波器' })).toHaveCount(0);
  await expect(panel).toContainText('12-bit Full');
  const cinema = await selectedRow(page);
  expect(cinema.row).toMatchObject({
    monitor: 'dci-xyz',
    encoding: 'ST 428-1',
    signal_bits: '12',
    matrix: '',
    y_prime_code: '',
    code_range: 'full',
    white: 'D65',
    peak_cd_m2: '48',
  });
  expect(Number(cinema.row.code_Y)).toBe(
    Math.round((Number(cinema.row.y_cd_m2) / 52.37) ** (1 / 2.6) * 4095),
  );
  await expect(panel).toContainText(cinema.row.code_Y);
  await page.getByText('显示光 · XYZ 与色度', { exact: true }).click();
  await expect(page.locator('.film-colorimetry')).toContainText('0.31270');
  expect(Number(cinema.row.display_x)).toBeCloseTo(0.3127, 6);
  expect(Number(cinema.row.display_y)).toBeCloseTo(0.329, 6);
  expect(cinema.row.b_signal_bits).toBe('10');
  expect(cinema.row.b_code_g).toBe(full.row.code_g);
  await monitor.selectOption('p3-dci');
  await page.getByLabel('CSV 范围', { exact: true }).selectOption('point');
  const dci = (await selectedRow(page)).row;
  expect(Number(dci.display_x)).toBeCloseTo(0.314, 6);
  expect(Number(dci.display_y)).toBeCloseTo(0.351, 6);
  await expect(page.locator('.film-colorimetry')).toContainText('0.31400');
  await expect(page.locator('.film-colorimetry')).toContainText(
    Number(dci.display_v_prime).toFixed(5),
  );
  await monitor.selectOption('hlg-1000');
  await expect(
    page.getByRole('button', { name: '矢量', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(panel).toContainText('BT.2020');
  await monitor.selectOption('pq-4000-2020');
  await page.locator('a[data-figure="ictcp"]').click();
  await expect(page.locator('#hdr-peak')).toHaveValue('4000');
});

test('an extreme custom Log patch stays finite and preserves the unclamped grade in CSV', async ({
  page,
}) => {
  await page.goto('/?fig=workspace&pipe=broken');
  await expect(page.getByRole('alert')).toContainText('参数无效');
  await page.getByText('自定义摄影机码值').click();
  for (const [name, v] of [
    ['R′', '0'],
    ['G′', '1'],
    ['B′', '0'],
  ])
    await page.getByLabel('摄影机 ' + name, { exact: true }).fill(v);
  await page.getByRole('button', { name: '应用码值' }).click();
  await page.locator('#film-ev').fill('4');
  await page.locator('#film-saturation').fill('2');
  await page.locator('#film-contrast').fill('0.5');
  await expect(page.locator('.film-readings')).toContainText('±65504');
  await expect(page.locator('.film-readings')).not.toContainText(
    /NaN|Infinity/,
  );
  const { row, first } = await selectedRow(page);
  expect(row).toMatchObject({
    manual_patch: 'true',
    camera_log_g: '1',
    work_limited: 'true',
  });
  expect(Number(row.work_raw_g)).toBeGreaterThan(100);
  expect(Number(row.work_output_g)).toBeLessThan(2);
  await page.goto(first.replay_url);
  await expect(page.locator('.film-readings')).toContainText('±65504');
  await page.getByRole('button', { name: '复位', exact: true }).click();
  await expect(page.locator('.film-readings')).toContainText('18% 灰');
});

test('the ACES lattice and tone-map keep physical Y when only the monitor encoding changes', async ({
  page,
}) => {
  for (const fig of ['aces', 'tonemap']) {
    await page.goto('/?fig=' + fig);
    const csvRow = async () => {
      if (fig === 'aces') return (await selectedRow(page)).row;
      const text = await download(page, '导出 CSV');
      const [head, ...lines] = text.trim().split('\r\n');
      const keys = head.split(',');
      const line = lines.find((line) => {
        const cells = line.split(',');
        return (
          cells[keys.indexOf('curve')] === 'ACES 2.0' &&
          cells[keys.indexOf('selected')] === 'true'
        );
      })!;
      const cells = line.split(',');
      return Object.fromEntries(keys.map((key, i) => [key, cells[i]]));
    };
    const video = await csvRow();
    const column = fig === 'aces' ? 'signal_g' : 'signal';
    expect(Number(video[column])).toBeCloseTo(0.3831176076, 8);
    await page
      .getByRole('button', {
        name: fig === 'aces' ? 'sRGB-Piecewise' : 'sRGB',
        exact: true,
      })
      .click();
    const web = await csvRow();
    expect(Number(web[column])).toBeCloseTo(0.349189076, 8);
    expect(web.display_y_cd_m2).toBe(video.display_y_cd_m2);
    expect(Number(web.display_y_cd_m2)).toBeCloseTo(10, 3);
  }
});

test('the export window respects the spatial coordinate, and recovery keeps the original selection', async ({
  page,
}) => {
  await page.goto('/?fig=monitor');
  const extent = page.getByLabel('CSV 范围', { exact: true });
  await extent.selectOption('scanline');
  const line = await selectedRow(page);
  expect(line.count).toBe(312);
  expect(line.first).toMatchObject({ x: '0', y: '95', extent: 'scanline' });
  expect(line.row).toMatchObject({ x: '156', y: '95', selected: 'true' });
  await extent.selectOption('point');
  const single = await selectedRow(page);
  expect(single.count).toBe(1);
  expect(single.first).toMatchObject({ x: '156', y: '95', extent: 'point' });
  await page.locator('.film-plot canvas').press('Shift+ArrowRight');
  await expect(page.locator('.film-point')).toContainText('180, 95');
  const retry = page.waitForEvent('download');
  await page.getByRole('link', { name: '重新下载 CSV' }).click();
  const bytes = await readFile(await (await retry).path(), 'utf8');
  expect(bytes).toContain(single.first.replay_url);
  expect(bytes).toContain(',156,95,true,');
  await page.goto(single.first.replay_url);
  await expect(page.locator('.film-point')).toContainText('156, 95');
});

test('the Look reads the actual processing domain, and keeps the original values on replay', async ({
  page,
}) => {
  await page.goto('/?fig=look');
  const work = page.locator('#look-space');
  await expect(work).toHaveValue('dwg-intermediate');
  await page.locator('#param-redGreen').fill('1.4');
  await page.locator('#strength').fill('0.4');
  await work.selectOption('acescct');
  await expect(page.locator('#coordinate-label')).toContainText('ACEScct');
  await expect(page.locator('#plot')).toHaveValue('dwg-intermediate');
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const { first, row } = await selectedRow(page);
  expect(row.stage_space).toBe('acescct');
  expect(row.stage_input_srgb_R).toBeUndefined();
  const before = Number(row.stage_input_R);
  const after = Number(row.stage_saturation_R);
  expect(before).not.toBeCloseTo(after, 4);
  expect(Number(row.stage_output_R)).toBeCloseTo(
    0.6 * before + 0.4 * after,
    11,
  );
  const values = page.locator('#coordinate-values dd');
  await expect(values.first()).toHaveText(
    Number(row.stage_output_R).toFixed(4),
  );
  const stages = await page.locator('#stage-values').innerText();
  expect(stages).toContain(before.toFixed(4));
  expect(stages).toContain(after.toFixed(4));
  await page.goto(first.replay_url);
  await expect(work).toHaveValue('acescct');
  await expect(page.locator('#stage-values')).toHaveText(stages);
  await expect(page.locator('#strength')).toHaveValue('0.4');
  await expect(values.first()).toHaveText(
    Number(row.stage_output_R).toFixed(4),
  );
});

test('PQ sample peak changes Y, ICtCp and the absolute pair metric together', async ({
  page,
}) => {
  await page.goto('/?fig=ictcp&display=srgb');
  await page.locator('.advanced > summary').click();
  const peak = page.locator('#hdr-peak');
  await expect(peak).toHaveValue('1000');
  await expect(page.locator('#input-values')).toHaveText(
    '0.7518 / 0.7518 / 0.7518',
  );
  await page.getByRole('button', { name: '色度平面' }).click();
  await peak.selectOption('4000');
  await expect(page.locator('#coordinate-values dd')).toHaveText([
    '0.9026',
    '0.0000',
    '0.0000',
  ]);
  await page.locator('#pin-sample').click();
  await page.getByRole('button', { name: '黑', exact: true }).click();
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const { row, first } = await selectedRow(page);
  expect(row).toMatchObject({
    source: 'rec2100-pq',
    source_peak_cd_m2: '4000',
    hdr_reference_white_cd_m2: '203',
    ab_input_delta_e_00: '',
  });
  expect(Number(row.ab_input_delta_e_itp)).toBeCloseTo(649.852, 1);
  expect(Number(row.ab_output_delta_e_itp)).toBeCloseTo(
    Number(row.ab_input_delta_e_itp),
    6,
  );
  await expect(page.locator('#sample-comparison')).toContainText(
    Number(row.ab_input_delta_e_itp).toFixed(3),
  );
  await page.goto(first.replay_url);
  await expect(peak).toHaveValue('4000');
  await expect(page.locator('#input-values')).toContainText('0.9026');
});

test('an HLG LUT selection owns the required BT.2020 primaries', async ({
  page,
}) => {
  await page.goto('/?fig=look');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('lut');
  const gamma = page.getByLabel('LUT 输入 Gamma', { exact: true });
  const gamut = page.getByLabel('LUT 输入色域', { exact: true });
  await gamma.selectOption('hlg');
  await expect(gamut).toBeDisabled();
  await expect(gamut).toHaveValue('rec2020-linear');
  await gamma.selectOption('acescct');
  await expect(gamut).toBeEnabled();
  await page
    .getByLabel('LUT 输入编码预设', { exact: true })
    .selectOption({ label: 'DaVinci Wide Gamut / Intermediate' });
  await expect(gamut).toHaveValue('dwg-linear');
  await expect(gamma).toHaveValue('davinci-intermediate');
  await page
    .getByLabel('LUT 输出编码预设', { exact: true })
    .selectOption({ label: 'ACEScct · AP1' });
  await expect(page.getByLabel('LUT 输出色域', { exact: true })).toHaveValue(
    'acescg',
  );
});

test('PQ LUT overflow is labelled independently of DOMAIN clipping on import and reinterpretation', async ({
  page,
}) => {
  await page.goto('/?fig=look');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('lut');
  const preset = (side: string) =>
    page.getByLabel('LUT ' + side + '编码预设', { exact: true });
  await preset('输入').selectOption({
    label: 'DaVinci Wide Gamut / Intermediate',
  });
  await preset('输出').selectOption({ label: 'Rec.2100 · PQ' });
  await page.locator('#lut-file').setInputFiles({
    name: 'pq-out-of-range.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      ['LUT_3D_SIZE 2', ...Array(8).fill('2 2 2')].join('\n'),
    ),
  });
  const warning = page.locator('#conversion-warning');
  await expect(warning).toContainText(
    'PQ 解码前限幅至 1.0000 / 1.0000 / 1.0000',
  );
  await expect(page.locator('.model-status')).toContainText(
    '0 点进入 LUT 前被 DOMAIN 钳制 · 729 点在输出解码前限幅',
  );
  await page
    .getByLabel('LUT 输出 Gamma', { exact: true })
    .selectOption('linear');
  await expect(warning).toBeHidden();
  await page.getByLabel('LUT 输出 Gamma', { exact: true }).selectOption('pq');
  await expect(warning).toBeVisible();
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const { row } = await selectedRow(page);
  expect(row).toMatchObject({
    lut_output_raw_R: '2',
    lut_decode_input_R: '1',
    domain_clamped: 'false',
    lut_output_limited: 'true',
  });
  expect(Number(row.output_y_cd_m2)).toBeCloseTo(10000, 6);
});
