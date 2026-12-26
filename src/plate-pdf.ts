/** Single lossless RGB figure, ten inches wide. Rasterising the complete
 * plate preserves the browser's Chinese, Greek and combining glyphs even
 * on a reader without those fonts. SVG remains the editable format. */
export async function platePdf(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  const { data } = canvas
    .getContext('2d')!
    .getImageData(0, 0, width, height, { colorSpace: 'srgb' });
  // The plate is opaque. Strip alpha in-place instead of allocating another
  // full-size image alongside the large screen and export canvases.
  let j = 0;
  for (let i = 0; i < data.length; i += 4) {
    data[j++] = data[i];
    data[j++] = data[i + 1];
    data[j++] = data[i + 2];
  }
  const bytes = new Blob([data.subarray(0, j)]);
  const deflate = typeof CompressionStream !== 'undefined';
  const stream = deflate
    ? await new Response(
        bytes.stream().pipeThrough(new CompressionStream('deflate')),
      ).blob()
    : bytes;
  const points = ((720 * height) / width).toFixed(3);
  const commands = `q 720 0 0 ${points} 0 0 cm /Plate Do Q`;
  const objects = [
    new Blob(['<< /Type /Catalog /Pages 2 0 R >>']),
    new Blob(['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']),
    new Blob([
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 720 ${points}] /Resources << /XObject << /Plate 4 0 R >> >> /Contents 5 0 R >>`,
    ]),
    new Blob([
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 ${deflate ? '/Filter /FlateDecode' : ''} /Length ${stream.size} >>\nstream\n`,
      stream,
      '\nendstream',
    ]),
    new Blob([
      `<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`,
    ]),
  ];
  const parts = [new Blob(['%PDF-1.6\n%âãÏÓ\n'])];
  let offset = parts[0].size;
  // Cross-references are byte offsets. Each entry including LF is 20 bytes.
  const positions = ['0000000000 65535 f \n'];
  for (const [i, object] of objects.entries()) {
    positions.push(String(offset).padStart(10, '0') + ' 00000 n \n');
    const part = new Blob([`${i + 1} 0 obj\n`, object, '\nendobj\n']);
    offset += part.size;
    parts.push(part);
  }
  const count = positions.length;
  return new Blob(
    [
      ...parts,
      `xref\n0 ${count}\n`,
      ...positions,
      `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`,
    ],
    { type: 'application/pdf' },
  );
}
