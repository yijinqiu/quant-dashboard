import test from 'node:test';
import assert from 'node:assert/strict';
import { tesseractObservations } from '../shared/ocr.js';
import { extractOCRRows } from '../shared/finance.js';

test('Browser OCR cells preserve separate numeric columns and join Chinese header words', () => {
  const word = (text, x0, y0, width) => ({ text, confidence: 95, bbox: {x0, y0, x1: x0+width, y1: y0+20} });
  const data = { blocks: [{ paragraphs: [{ lines: [
    {words: [word('名称',20,10,40),word('代码',220,10,40),word('数',440,10,20),word('量',461,10,20),word('成本价',660,10,60)]},
    {words: [word('半导体ETF',20,60,110),word('512480',220,60,65),word('1000',440,60,44),word('0.800',660,60,55)]},
  ] }]}] };
  const lines = tesseractObservations(data, 900, 400);
  assert.equal(lines.length, 8);
  const rows = extractOCRRows(lines.map(l => l.text).join('\n'), lines);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].quantity, 1000);
  assert.equal(rows[0].cost, 0.8);
  assert.equal(rows[0].name, '半导体ETF');
});
