import { createWorker, PSM } from 'tesseract.js';
import { tesseractObservations } from '../shared/ocr.js';

export async function recognizeInBrowser(file, onProgress, signal) {
  let worker, bitmap, timer, cancelled = false, rejectRun;
  const aborted = new Promise((_, reject) => { rejectRun = reject; });
  const cancel = () => {
    cancelled = true;
    worker?.terminate();
    rejectRun(new Error('识别已取消或超时，请裁剪截图后重试'));
  };
  signal?.addEventListener('abort', cancel, { once: true });
  timer = setTimeout(cancel, 120000);
  const task = async () => {
    onProgress('正在读取图片');
    try { bitmap = await createImageBitmap(file); }
    catch { throw new Error('浏览器无法解码此图片，请使用PNG或JPG截图'); }
    if (bitmap.width * bitmap.height > 24000000) throw new Error('图片超过2400万像素，请裁剪后重试');
    const ratio = Math.min(2, 2400 / bitmap.width, 6000 / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close(); bitmap = null;
    if (cancelled || signal?.aborted) throw new Error('识别已取消');
    const assets = new URL(`${import.meta.env.BASE_URL}ocr/v6/`, location.origin).href;
    worker = await createWorker(['chi_sim', 'eng'], 1, {
      workerPath: `${assets}worker.min.js`, corePath: assets, langPath: assets,
      workerBlobURL: false,
      errorHandler: e => rejectRun(new Error(String(e))),
      logger: m => {
        if (!cancelled) onProgress(m.status === 'recognizing text'
          ? `浏览器OCR识别中 ${Math.round(m.progress * 100)}%` : '正在加载本地识别引擎');
      },
    });
    if (cancelled || signal?.aborted) { await worker.terminate(); throw new Error('识别已取消'); }
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    const lines = tesseractObservations(data, canvas.width, canvas.height);
    canvas.width = canvas.height = 0;
    return { text: lines.length ? lines.map(l => l.text).join('\n') : data.text, lines, engine: 'Tesseract · 浏览器本地' };
  };
  try { return await Promise.race([task(), aborted]); }
  finally {
    cancelled = true;
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    bitmap?.close();
    if (worker) await worker.terminate();
  }
}
