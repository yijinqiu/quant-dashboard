import express from "express";
import multer from "multer";
import sharp from "sharp";
import * as cheerio from "cheerio";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { SECTORS, INDICES } from "./shared/catalog.js";
import { normalizeCode, parseQuotes, rotationStats } from "./shared/finance.js";
import { parseRollingNews, matchRollingNews } from './shared/news.js';
import { EXTRA_SOURCES, fetchExtraSource } from './shared/news-sources.js';
import { NEWS_TOPICS, newsTopics } from './shared/news-topics.js';
import { parseSecuritySuggestions, resolveSecurity } from './shared/security-search.js';
import { parseDailyHistory, volumePriceDays } from './shared/volume-price.js';
import { tradeSignal } from './shared/trade-signals.js';
import { installAccount } from './shared/account-server.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT || 5188);
const basePath = process.env.BASE_PATH || '';
if (basePath && !/^\/[a-z0-9-]+$/.test(basePath)) throw new Error('Invalid BASE_PATH');
const publicOrigins = (process.env.PUBLIC_ORIGINS || '').split(',').filter(Boolean);
const hosted = publicOrigins.length > 0;
const allowedHosts = new Set(['localhost', '127.0.0.1', '::1', ...publicOrigins.map(o => new URL(o).hostname)]);
const allowedOrigins = new Set([
  `http://127.0.0.1:${port}`, `http://localhost:${port}`,
  ...(!hosted ? ['http://127.0.0.1:5189', 'http://localhost:5189'] : []),
  ...publicOrigins,
]);
const cache = new Map();
app.disable("x-powered-by");
app.use((req, res, next) => {
  const host = req.hostname;
  if (!allowedHosts.has(host))
    return res.status(403).json({ error: "访问域名不受信任" });
  if (basePath) {
    if (req.path === basePath) return res.redirect(308, `${basePath}/`);
    if (!req.url.startsWith(`${basePath}/`)) return res.status(404).end();
    req.url = req.url.slice(basePath.length);
  }
  const origin = req.get("origin");
  if (
    origin &&
    !allowedOrigins.has(origin)
  )
    return res.status(403).json({ error: "不允许跨站请求" });
  res
    .set("X-Content-Type-Options", "nosniff")
    .set("Referrer-Policy", "no-referrer")
    .set("X-Frame-Options", "DENY");
  res.set("X-Robots-Tag", "noindex, nofollow");
  if (hosted) res.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
  next();
});
app.use((req, res, next) => {
  const limit = req.path === '/api/workspace' ? '5mb' : '48kb';
  express.json({ limit })(req, res, next);
});
installAccount(app, { hosted, basePath, allowedOrigins });
async function remote(url, encoding = "utf-8") {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: {
      "User-Agent": "Mozilla/5.0",
      Referer: "https://finance.qq.com/",
    },
  });
  if (!res.ok) throw new Error(`数据源返回 ${res.status}`);
  return new TextDecoder(encoding).decode(await res.arrayBuffer());
}
async function cached(key, ttl, fn, force = false) {
  const old = cache.get(key);
  if (old?.pending) return old.pending;
  if (old?.value && Date.now() - old.time < (force ? 15000 : ttl))
    return { ...old.value, stale: false };
  const pending = (async () => {
    try {
      const value = await fn();
      cache.set(key, { value, time: Date.now() });
      if (cache.size > 400) cache.delete(cache.keys().next().value);
      return { ...value, stale: false };
    } catch (error) {
      cache.set(key, old || {});
      if (old?.value)
        return { ...old.value, stale: true, error: error.message };
      throw error;
    }
  })();
  cache.set(key, { ...old, pending });
  return pending;
}
async function quoteBatch(codes, force) {
  return cached(
    "quotes:" + codes.join(","),
    60000,
    async () => {
      const quotes = parseQuotes(
        await remote("https://qt.gtimg.cn/q=" + codes.join(","), "gb18030"),
      );
      if (!Object.keys(quotes).length)
        throw new Error("行情数据源未返回有效报价");
      return { quotes, fetchedAt: new Date().toISOString() };
    },
    force,
  );
}
async function history(code, force) {
  return cached(
    "history:" + code,
    1800000,
    async () => {
      const json = JSON.parse(
        await remote(
          `https://web.ifzq.gtimg.cn/appstock/app/${code.startsWith('hk') ? 'hkfqkline' : 'fqkline'}/get?param=${code},day,,,180,qfq`,
        ),
      );
      return { ...parseDailyHistory(json, code), fetchedAt: new Date().toISOString() };
    },
    force,
  );
}
async function mapLimited(items, fn, limit = 3) {
  const results = [];
  for (let i = 0; i < items.length; i += limit)
    results.push(...(await Promise.all(items.slice(i, i + limit).map(fn))));
  return results;
}
app.get("/api/health", (req, res) =>
  res.json({
    ok: true,
    ocr: hosted || existsSync(path.join(dir, "native/ocr")),
    ocrMode: hosted ? 'browser' : 'native',
    intervalMinutes: 30,
    localOnly: !hosted,
  }),
);
app.post("/api/market", async (req, res) => {
  const supplied = Array.isArray(req.body.codes) ? req.body.codes : [];
  if (supplied.length > 80)
    return res.status(400).json({ error: "最多支持80个证券代码" });
  const codes = [
    ...new Set([
      ...INDICES,
      ...SECTORS.map((s) => s.code),
      ...supplied.map(normalizeCode).filter(Boolean),
    ]),
  ].sort();
  const force = req.body.force === true;
  try {
    const quotes = await quoteBatch(codes, force);
    const sectors = await mapLimited(SECTORS, async (s) => {
      try {
        const h = await history(s.code, force);
        return {
          ...s,
          ...rotationStats(h.rows),
          history: h.rows,
          historyStale: h.stale,
          historyError: h.error || null,
          historyFetchedAt: h.fetchedAt,
        };
      } catch (e) {
        return {
          ...s,
          position: null,
          momentum: null,
          signal: "数据不足",
          history: [],
          historyStale: true,
          historyError: e.message,
        };
      }
    });
    res.json({
      ...quotes,
      sectors,
      missing: codes.filter((c) => !quotes.quotes[c]),
      source: "腾讯财经公开行情；前复权日线",
      intervalMinutes: 30,
    });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});
const strip = (html) => cheerio.load(String(html)).text().trim();
app.post('/api/volume-price', async (req, res) => {
  const supplied = req.body.codes;
  if (!Array.isArray(supplied) || supplied.length > 80 || supplied.some(c => typeof c !== 'string' || !normalizeCode(c)))
    return res.status(400).json({ error: '请提供最多80个有效证券代码' });
  const items = await mapLimited([...new Set(supplied.map(normalizeCode))], async code => {
    try {
      const h = await history(code, req.body.force === true);
      return { code, days: volumePriceDays(h.rows, { code, quoteTime: h.quoteTime, stale: h.stale }),
        signal: tradeSignal(h.rows, { ...h, code }),
        quoteTime: h.quoteTime, fetchedAt: h.fetchedAt, currency: h.currency,
        volumeUnit: h.volumeUnit, adjustment: h.adjustment, stale: h.stale, error: h.error || null };
    } catch (error) { return { code, days: [], stale: true, error: error.message,
      signal: tradeSignal([], { code, error: error.message, stale: true }) }; }
  }, 10);
  res.json({ items, fetchedAt: new Date().toISOString(), source: '腾讯财经日线', intervalMinutes: 30 });
});
app.post('/api/securities/resolve', async (req,res)=>{
  const names=req.body.names;
  if(!Array.isArray(names)||names.length>80||names.some(n=>typeof n!=='string'||!n.trim()||n.length>30||!/^[\p{L}\p{N}\s*＊.-]+$/u.test(n)))return res.status(400).json({error:'证券名称格式不正确，最多80条'});
  const items=await mapLimited([...new Set(names.map(n=>n.trim()))],async name=>{
    try{
      const result=await cached('security:'+name,86400000,async()=>({candidates:parseSecuritySuggestions(await remote('https://smartbox.gtimg.cn/s3/?q='+encodeURIComponent(name)+'&t=all','gb18030'))}));
      return {...resolveSecurity(name,result.candidates),stale:result.stale,source:'腾讯证券检索'};
    }catch(e){return {query:name,match:null,candidates:[],status:'error',error:e.message};}
  },5);
  res.json({items});
});
async function searchNews(keyword, force) {
  return cached(
    "news:" + keyword,
    1800000,
    async () => {
      const param = {
        uid: "",
        keyword,
        type: ["cmsArticleWebOld"],
        client: "web",
        clientType: "web",
        clientVersion: "curr",
        param: {
          cmsArticleWebOld: {
            searchScope: "default",
            sort: "default",
            pageIndex: 1,
            pageSize: 20,
            preTag: "<em>",
            postTag: "</em>",
          },
        },
      };
      const raw = await remote(
        "https://search-api-web.eastmoney.com/search/jsonp?cb=cb&param=" +
          encodeURIComponent(JSON.stringify(param)),
      );
      if (!raw.startsWith("cb(") || !/\)\s*;?$/.test(raw))
        throw new Error("资讯响应格式变化");
      const json = JSON.parse(raw.slice(3).replace(/\)\s*;?$/, ""));
      if (json.code !== 0 || !Array.isArray(json.result?.cmsArticleWebOld))
        throw new Error("资讯服务暂不可用");
      const items = json.result.cmsArticleWebOld
        .map((n) => ({
          id: n.code,
          title: strip(n.title),
          excerpt: strip(n.content).slice(0, 110),
          publisher: strip(n.mediaName) || "来源未标注",
          url: n.url.replace(/^http:/, "https:"),
          publishedAt: n.date.replace(" ", "T") + "+08:00",
          keyword,
          kind: /证券[:：]|中信建投[:：]|机构[:：]|研报|机构观点/.test(
            strip(n.title),
          )
            ? "机构观点摘录"
            : "新闻",
        }))
        .filter(
          (n) =>
            /^https:\/\/[a-z.]*eastmoney\.com\//.test(n.url) &&
            Number.isFinite(Date.parse(n.publishedAt)) &&
            Date.parse(n.publishedAt) <= Date.now() + 300000 &&
            Date.now() - Date.parse(n.publishedAt) < 7 * 86400000,
        );
      return { items, fetchedAt: new Date().toISOString() };
    },
    force,
  );
}
async function headlines(force) {
  return cached(
    "headlines",
    1800000,
    async () => {
      const $ = cheerio.load(
        await remote("https://finance.eastmoney.com/a/cywjh.html"),
      );
      const unique = new Map();
      $("a[href]").each((i, el) => {
        const a = $(el),
          url = a.attr("href"),
          m = url.match(
            /^https?:\/\/(?:finance|stock)\.eastmoney\.com\/a\/(\d{4})(\d{2})(\d{2})\d+\.html$/,
          ),
          title = a.text().trim();
        if (!m || title.length < 10 || unique.has(url)) return;
        const date = `${m[1]}-${m[2]}-${m[3]}`;
        if (Date.now() - Date.parse(date + "T00:00:00+08:00") > 7 * 86400000)
          return;
        unique.set(url, {
          id: url,
          title,
          excerpt: "",
          url: url.replace(/^http:/, "https:"),
          publisher: "东方财富聚合",
          publishedAt: date,
          dateOnly: true,
          keyword: "市场",
          kind: /证券[:：]|中信建投[:：]|研报/.test(title)
            ? "机构观点摘录"
            : "新闻",
        });
      });
      if (!unique.size) throw new Error("市场新闻页面结构变化");
      return {
        items: [...unique.values()].slice(0, 35),
        fetchedAt: new Date().toISOString(),
      };
    },
    force,
  );
}
async function rollingNews(force) {
  return cached('sina:rolling', 1800000, async () => {
    const raw = JSON.parse(await remote('https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2516&num=50&page=1'));
    const items = parseRollingNews(raw);
    if (!items.length) throw new Error('备用资讯没有最近七日的有效报道');
    return { items, fetchedAt: new Date().toISOString() };
  }, force);
}
app.post("/api/news", async (req, res) => {
  const keywords = [
    ...new Set(
      (Array.isArray(req.body.keywords) ? req.body.keywords : []).filter(
        (k) => typeof k === "string" && /^[\p{L}\p{N}\s]{2,30}$/u.test(k),
      ),
    ),
  ].slice(0, 12);
  const force = req.body.force === true;
  const extraPromise=mapLimited(EXTRA_SOURCES,async source=>{
    try{
      const result=await cached('source:'+source.id,1800000,async()=>({items:await fetchExtraSource(source.id),fetchedAt:new Date().toISOString()}),force);
      return {...source,...result,keyword:source.name};
    }catch(e){return {...source,keyword:source.name,items:[],stale:true,error:e.message};}
  });
  const results = await mapLimited(["市场", ...keywords], async (keyword) => {
    try {
      return {
        keyword,
        ...(keyword === "市场"
          ? await headlines(force)
          : await searchNews(keyword, force)),
      };
    } catch (e) {
      try {
        const alternative = await rollingNews(false);
        return {
          ...alternative, keyword,
          items: matchRollingNews(alternative.items, keyword).map(n => ({...n, keyword})),
          fallback: true,
          error: `${e.message}；使用新浪财经近50条滚动新闻匹配，非全量检索${alternative.stale ? '（缓存可能过期）' : ''}`,
        };
      } catch (fallbackError) {
        return { keyword, items: [], error: `${e.message}；${fallbackError.message}`, stale: true };
      }
    }
  });
  results.push(...await extraPromise);
  const unique = new Map();
  for (const result of results)
    for (const item of result.items) {
      const key = item.url;
      const old = unique.get(key);
      unique.set(key, {
        ...(old || item),
        source: item.source || (result.fallback ? '新浪财经' : '东方财富'),
        topics: newsTopics(item),
        tags: [...new Set([...(old?.tags || []), ...(result.id ? [] : [result.keyword]), ...newsTopics(item)])],
        stale: Boolean(old?.stale || result.stale),
      });
    }
  res.json({
    items: [...unique.values()].sort((a, b) =>
      b.publishedAt.localeCompare(a.publishedAt),
    ),
    sources: results.map(({ items, ...r }) => ({ ...r, count: items.length })),
    fetchedAt: new Date().toISOString(),
    stale: results.every((r) => r.stale),
  });
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
});
let ocrBusy = false;
app.post("/api/ocr", (req, res, next) => hosted
  ? res.status(404).json({ error: "线上版在浏览器内识别，不接收持仓截图" })
  : next(), upload.single("image"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "请选择截图" });
  if (ocrBusy)
    return res.status(429).json({ error: "正在识别另一张图片，请稍后重试" });
  if (!existsSync(path.join(dir, "native/ocr")))
    return res
      .status(503)
      .json({ error: "本机OCR未编译，请运行 npm run ocr:build" });
  ocrBusy = true;
  try {
    const png = await sharp(req.file.buffer, { limitInputPixels: 24000000 })
      .rotate()
      .resize({
        width: 2400,
        height: 6000,
        fit: "inside",
        withoutEnlargement: true,
      })
      .png()
      .toBuffer();
    const result = await new Promise((resolve, reject) => {
      const child = spawn(path.join(dir, "native/ocr"), [], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      let out = "",
        error = "";
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error("识别超时，请裁剪截图后重试"));
      }, 45000);
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (error += d));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.stdin.on("error", () => {});
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0) reject(new Error(error || "本机识别失败"));
        else {
          try {
            resolve(JSON.parse(out));
          } catch {
            reject(new Error("识别结果解析失败"));
          }
        }
      });
      child.stdin.end(png);
    });
    res.json(result);
  } catch (e) {
    res.status(422).json({ error: e.message });
  } finally {
    ocrBusy = false;
  }
});
app.use("/api", (req, res) => res.status(404).json({ error: "接口不存在" }));
const staticDir = path.resolve(dir, process.env.STATIC_DIR || "dist");
app.use(express.static(staticDir, { dotfiles: 'deny', setHeaders: res => res.set('Cache-Control', 'private, max-age=0, must-revalidate') }));
app.use('/ocr', (req, res) => res.status(404).end());
app.use('/assets', (req, res) => res.status(404).end());
app.get("/{*path}", (req, res) =>
  res.set('Cache-Control', 'no-store').sendFile(path.join(staticDir, "index.html")),
);
app.use((err, req, res, next) =>
  res
    .status(err.code === "LIMIT_FILE_SIZE" || err.type === 'entity.too.large' ? 413 : 400)
    .json({
      error:
        err.code === "LIMIT_FILE_SIZE" ? "截图不能超过12MB" : "请求格式不正确",
    }),
);
app.listen(port, "127.0.0.1", () =>
  console.log(`投资工作台 http://127.0.0.1:${port}`),
);
