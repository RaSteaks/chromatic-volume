export type CsvRow = Record<string, string | number | boolean | null>;

function csvCell(value: CsvRow[string]) {
  if (value === null || (typeof value === 'number' && !Number.isFinite(value)))
    return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Numeric exports share one UTF-8 format. Each measurement supplies the same
 * columns on every row, with an empty cell for undefined quantities. */
export function csvFile(rows: CsvRow[]) {
  const columns = Object.keys(rows[0]);
  const lines = [
    columns.map(csvCell).join(','),
    ...rows.map((row) => columns.map((key) => csvCell(row[key])).join(',')),
  ];
  return new Blob(['\uFEFF', lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
}
