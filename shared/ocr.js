// Rebuild table cells from word boxes, without inferring unlabelled numeric columns.
export function tesseractObservations(data, width, height) {
  const cells = [];
  for (const block of data.blocks || []) for (const paragraph of block.paragraphs || []) for (const line of paragraph.lines || []) {
    let cell;
    for (const word of line.words || []) {
      const text = word.text?.trim();
      if (!text || !word.bbox) continue;
      const b = word.bbox;
      if (cell && b.x0 - cell.x1 < Math.max(8, (b.y1 - b.y0) * 0.8)) {
        cell.text += text;
        cell.x1 = b.x1;
        cell.y0 = Math.min(cell.y0, b.y0);
        cell.y1 = Math.max(cell.y1, b.y1);
      } else {
        cell = { text, ...b, confidence: word.confidence / 100 };
        cells.push(cell);
      }
    }
  }
  return cells.map(c => ({ text: c.text, confidence: c.confidence, x: c.x0 / width, y: c.y0 / height, width: (c.x1 - c.x0) / width, height: (c.y1 - c.y0) / height }))
    .sort((a, b) => Math.abs(a.y - b.y) < 0.012 ? a.x - b.x : a.y - b.y);
}
