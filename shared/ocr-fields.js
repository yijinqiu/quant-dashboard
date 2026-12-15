const compact = s => s.replace(/\s/g, '').replace(/：/g, ':');
const quantityPattern = /^(?:持仓数量|股票数量|持有数量|证券数量|股份余额|持仓|数量|余额)(?:[(/]?可用(?:数量)?[)]?)?$/;
const costPattern = /^(?:成本价|成本价格|摊薄成本|持仓成本|成本)(?:[(/]?(?:现价|市价|当前价)[)]?)?$/;
const headerPattern = /^(?:证券名称|证券代码|名称|代码|市值|市值\/盈亏|持仓盈亏|盈亏|可用|现价|市价|成本|数量|持仓|持仓数量|成本价|证券账户|总资产)$/;
const center = cell => cell.x + cell.width / 2;
const numericCell = cell => {
  if (cell.confidence != null && cell.confidence < 0.6) return null;
  if (!/^\d+(?:[,，]\d{3})*(?:\.\d+)?$/.test(compact(cell.text))) return null;
  const n = Number(compact(cell.text).replace(/[,，]/g, ''));
  return Number.isFinite(n) ? n : null;
};

export function ocrHeaders(observations) {
  return observations.filter(o => quantityPattern.test(compact(o.text)) || costPattern.test(compact(o.text)));
}
export function isNumericColumn(cell, observations) {
  return ocrHeaders(observations).some(h => h.y < cell.y && Math.abs(center(h) - center(cell)) < 0.065);
}
export function fillOCRFields(rows, observations) {
  const cells = observations.map(o => ({ ...o, text: compact(o.text) }));
  const anchors = rows.map(r => cells.find(o => o.text.includes(r.code.slice(2))));
  rows.forEach((row, index) => {
    const anchor = anchors[index];
    if (!anchor) return;
    const prior = Math.max(0, ...anchors.filter(a => a && a.y < anchor.y - .025).map(a => a.y));
    const next = Math.min(1, ...anchors.filter(a => a && a.y > anchor.y + .025).map(a => a.y));
    // A broker often puts the security name above its code and stacks quantity/available and cost/current.
    const names = cells.filter(o => /[\u4e00-\u9fff]/.test(o.text) && !headerPattern.test(o.text) &&
      !/市值|盈亏|成本|数量|可用|总资产|持仓|证券账户/.test(o.text) &&
      o.y >= Math.max(prior + .02, anchor.y - .05) && o.y <= anchor.y + .022 &&
      (Math.abs(o.x - anchor.x) < .08 || (o.x < anchor.x && Math.abs(o.y - anchor.y) < .022)));
    names.sort((a, b) => Math.abs(a.y - anchor.y) - Math.abs(b.y - anchor.y));
    if (names[0]) row.name = names[0].text.replace(row.code.slice(2), '').replace(/^(sh|sz|bj|hk)/i, '').slice(0, 60);
    const start = Math.min(anchor.y, names[0]?.y ?? anchor.y) - .018;
    const end = Math.min(next - .035, anchor.y + .07);
    for (const [field, pattern] of [['quantity', quantityPattern], ['cost', costPattern]]) {
      const headers = cells.filter(o => pattern.test(o.text) && o.y < start);
      if (!headers.length) continue;
      const header = headers.sort((a, b) => b.y - a.y)[0];
      const paired = field === 'quantity' ? /可用/ : /现价|市价|当前价/;
      const stacked = paired.test(header.text) || cells.some(o => paired.test(o.text) &&
        Math.abs(center(o) - center(header)) < .065 && o.y > header.y && o.y < start);
      const values = cells.filter(o => o !== anchor && o.y >= start && o.y <= end &&
        Math.abs(center(o) - center(header)) < .065 && numericCell(o) !== null).sort((a, b) => a.y - b.y);
      if (values.length !== 1 && !(stacked && values.length === 2 && values[1].y - values[0].y > .012)) continue;
      const value = numericCell(values[0]);
      if (field === 'cost' ? value >= 0 : value > 0 && Number.isInteger(value)) row[field] = value;
    }
    // Locally labelled fields also occur in card-style screenshots, without a table header.
    for (const [field, pattern] of [['quantity', /(?:持仓数量|股票数量|持有数量|股份余额)[:]?([\d,，]+)(?![\d.])/], ['cost', /(?:成本价|摊薄成本|持仓成本)[:]?([\d,，]+(?:\.\d+)?)/]]) {
      if (row[field] !== '') continue;
      const matches = cells.filter(o => o.y >= start && o.y <= end && (o.confidence == null || o.confidence >= .6)).map(o => o.text.match(pattern)).filter(Boolean);
      if (matches.length === 1) row[field] = Number(matches[0][1].replace(/[,，]/g, ''));
    }
  });
  return rows;
}
