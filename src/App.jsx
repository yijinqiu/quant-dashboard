import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Download,
  ExternalLink,
  FileText,
  History,
  ImagePlus,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Upload,
  Wallet,
  X,
  Radar,
  Newspaper,
  Menu,
  AlertTriangle,
  ScanLine,
  ArrowRight,
  Database,
  Eye,
  CircleDot,
  LogOut,
  Cloud,
} from "lucide-react";
import * as echarts from "echarts/core";
import { LineChart, PieChart, ScatterChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  LegendComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { LabelLayout } from "echarts/features";
import Papa from "papaparse";
import {
  SECTORS,
  INDICES,
  sectorById,
  sectorForCode,
  quoteURL,
  fundURL,
} from "../shared/catalog.js";
import {
  REFRESH_MS,
  normalizeCode,
  numeric,
  portfolio,
  validateHolding,
  cleanHolding,
  mergeHoldings,
  validateBackup,
  movingAverage,
  rangeLabel,
  currencyForCode,
  marketLabel,
} from "../shared/finance.js";
import { holdingNewsImpact } from "../shared/news-impact.js";
import { ReviewJournal, ReviewEditor } from "./ReviewJournal.jsx";
import { reviewText, reviewCategories } from "../shared/reviews.js";
import { NEWS_TOPICS, newsTopics } from "../shared/news-topics.js";
import { extractTHSHoldings } from "../shared/ths-ocr.js";
import { matchOCRSecurity } from '../shared/security-search.js';
import { VolumePrice } from './VolumePrice.jsx';
import { SignalBadge, SignalDetail, SignalControls, SIGNAL_MAX_AGE_MS } from './TradeSignal.jsx';
import { riskQuoteIsCurrent } from '../shared/trade-signals.js';
import { freshData } from '../shared/account-data.js';

echarts.use([
  LineChart,
  PieChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  LegendComponent,
  CanvasRenderer,
  LabelLayout,
]);
const STORE = "zhiheng.v1";
const browserOCR = import.meta.env.VITE_OCR_MODE === 'browser';
const appURL = (url) => `${import.meta.env.BASE_URL}${url.replace(/^\//, '')}`;
const fresh = freshData;
const emptyRow = () => ({
  code: "",
  name: "",
  quantity: "",
  cost: "",
  sector: "other",
});
const uid = () => crypto.randomUUID();
const number = (n, d = 2) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("zh-CN", {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      });
const pct = (n) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? "—"
    : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "muted");
const fmtTime = (t) =>
  t
    ? new Date(t).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Shanghai",
      })
    : "尚未获取";
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
    new Date(),
  );
function safeLoad() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE));
    return validateBackup(d)
      ? { ...fresh(), ...d, settings: { ...fresh().settings, ...d.settings } }
      : fresh();
  } catch {
    return fresh();
  }
}
async function post(url, body, timeout = 80000) {
  const res = await fetch(appURL(url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "服务暂不可用");
  return data;
}
function download(name, data, type = "application/json") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Btn({
  icon: Icon,
  children,
  onClick,
  className = "",
  disabled = false,
  title,
  type = "button",
  ...props
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      className={`btn ${children ? "" : "icon-btn"} ${className}`}
      disabled={disabled}
      title={title || (typeof children === "string" ? children : undefined)}
      aria-label={
        title || (typeof children === "string" ? children : undefined)
      }
      {...props}
    >
      {Icon && <Icon size={16} />} {children}
    </button>
  );
}
function Tag({ children, className = "" }) {
  return <span className={`tag ${className}`}>{children}</span>;
}
function Empty({ icon: Icon = FileText, title, children, action }) {
  return (
    <div className="empty">
      <Icon size={28} />
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
function Section({ title, eyebrow, action, children, className = "" }) {
  return (
    <section className={`section ${className}`}>
      <div className="section-head">
        <div>
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
function Modal({ title, children, onClose, wide = false }) {
  const ref = useRef();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prior = document.activeElement;
    ref.current?.focus();
    const handler = (e) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab") {
        const items = [
          ...ref.current.querySelectorAll(
            "button:not(:disabled),input:not(:disabled),textarea,select,a[href]",
          ),
        ];
        if (!items.length) return;
        const first = items[0],
          last = items.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = old;
      prior?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`modal ${wide ? "wide" : ""}`}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <Btn icon={X} title="关闭" onClick={onClose} />
        </div>
        {children}
      </div>
    </div>
  );
}
function Chart({ option, height = 240, label }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current) return;
    const c = echarts.init(ref.current);
    c.setOption(option);
    const o = new ResizeObserver(() => c.resize());
    o.observe(ref.current);
    return () => {
      o.disconnect();
      c.dispose();
    };
  }, [option]);
  return (
    <div
      ref={ref}
      role="img"
      aria-label={label}
      style={{ height, width: "100%", minWidth: 0 }}
    />
  );
}
function PriceChart({ sector }) {
  const option = useMemo(
    () => ({
      animation: false,
      grid: { left: 44, right: 16, top: 38, bottom: 28 },
      legend: { top: 0, itemWidth: 18, textStyle: { fontSize: 11 }, data: ["收盘价", "20日均线", "60日均线"] },
      tooltip: { trigger: "axis", renderMode: "richText" },
      xAxis: {
        type: "category",
        data: sector?.history?.slice(-90).map((r) => r.date) || [],
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "#e5e9ee" } },
        axisLabel: { color: "#8b929d", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 3,
        axisLabel: { color: "#8b929d", fontSize: 10 },
        splitLine: { lineStyle: { color: "#eef0f3" } },
      },
      series: [
        {
          name: "收盘价",
          type: "line",
          data: sector?.history?.slice(-90).map((r) => r.close) || [],
          showSymbol: false,
          lineStyle: { width: 2, color: "#4265cf" },
          areaStyle: { color: "#edf1fb" },
        },
        ...[[20, "#b36b13"], [60, "#208779"]].map(([period, color]) => ({
          name: `${period}日均线`, type: "line", showSymbol: false, connectNulls: false,
          data: movingAverage(sector?.history || [], period).slice(-90),
          lineStyle: { width: 2, color }, itemStyle: { color },
        })),
      ],
    }),
    [sector],
  );
  return (
    <div className="price-context">
      <Chart option={option} height={220} label={`${sector?.name}收盘价、20日均线与60日均线`} />
      <div className="ma-values">
        <span>20日平均价 <b>{number(movingAverage(sector?.history || [], 20).at(-1), 3)}</b></span>
        <span>60日平均价 <b>{number(movingAverage(sector?.history || [], 60).at(-1), 3)}</b></span>
        <span>{sector?.historyStale ? "日线缓存待更新" : "前复权 · 当日未收盘值可能变化"}</span>
      </div>
    </div>
  );
}
function AllocationChart({ rows }) {
  const data = Object.entries(
    rows.reduce((a, r) => {
      const name = sectorById(r.sector)?.name || "未分类";
      a[name] = (a[name] || 0) + (r.value || 0);
      return a;
    }, {}),
  ).map(([name, value]) => ({ name, value }));
  const option = useMemo(
    () => ({
      animation: false,
      tooltip: {
        trigger: "item",
        renderMode: "richText",
        formatter: "{b}: {d}%",
      },
      series: [
        {
          type: "pie",
          radius: ["58%", "78%"],
          center: ["50%", "50%"],
          avoidLabelOverlap: true,
          label: { show: false },
          data: data.map((d, i) => ({
            ...d,
            itemStyle: {
              color: SECTORS.find((s) => s.name === d.name)?.color || "#8d9aad",
            },
          })),
        },
      ],
    }),
    [JSON.stringify(data)],
  );
  return <Chart option={option} height={158} label="持仓行业市值分布" />;
}
function RotationChart({ sectors, onSelect }) {
  const ref = useRef();
  useEffect(() => {
    const c = echarts.init(ref.current);
    const valid = sectors.filter(
      (s) => s.position !== null && s.momentum !== null && !s.historyStale,
    );
    const range = Math.max(5, Math.ceil(Math.max(0, ...valid.map((s) => Math.abs(s.momentum) + 1)) / 5) * 5);
    c.setOption({
      animation: false,
      grid: { left: 52, right: 35, top: 28, bottom: 40 },
      tooltip: {
        renderMode: "richText",
        formatter: (p) =>
          `${p.name}\n${rangeLabel(p.value[0])}\n区间进度 ${p.value[0].toFixed(1)}%（低点0，高点100）\n近5日涨跌 ${pct(p.value[1])}`,
      },
      xAxis: {
        min: 0,
        max: 100,
        name: "近60日区间：低点 → 高点",
        nameLocation: "middle",
        nameGap: 26,
        axisLabel: { formatter: v => v === 0 ? "低点" : v === 100 ? "高点" : `${v}%`, fontSize: 10 },
        splitLine: { lineStyle: { color: "#eef0f4" } },
      },
      yAxis: {
        min: -range,
        max: range,
        name: "近5日涨跌",
        axisLabel: { formatter: "{value}%", fontSize: 10 },
        splitLine: { lineStyle: { color: "#eef0f4" } },
      },
      series: [
        {
          type: "scatter",
          symbolSize: 14,
          labelLayout: { hideOverlap: true },
          emphasis: { label: { show: true } },
          data: valid.map((s) => ({
            id: s.id,
            name: s.name,
            value: [s.position, s.momentum],
            itemStyle: { color: s.color },
            label: {
              show: true,
              formatter: s.name,
              position: s.position > 80 ? "left" : "right",
              fontSize: 10,
              color: "#596171",
            },
          })),
          markLine: {
            symbol: "none",
            silent: true,
            label: { show: false },
            lineStyle: { color: "#a5adba", type: "dashed", width: 1 },
            data: [{ yAxis: 0 }, { xAxis: 35 }, { xAxis: 75 }],
          },
        },
      ],
    });
    c.on("click", (p) => onSelect(p.data.id));
    const o = new ResizeObserver(() => c.resize());
    o.observe(ref.current);
    return () => {
      o.disconnect();
      c.dispose();
    };
  }, [sectors, onSelect]);
  return (
    <div
      ref={ref}
      style={{ height: 310, width: "100%" }}
      role="img"
      aria-label="板块轮动散点图，横轴价格位置，纵轴五日动量"
    />
  );
}

export default function App({ workspace }) {
  const [localData, setLocalData] = useState(safeLoad);
  const data = workspace?.data || localData;
  const setData = workspace?.setData || setLocalData;
  const [view, setView] = useState("overview"),
    [market, setMarket] = useState(null),
    [volumeReports, setVolumeReports] = useState([]),
    [news, setNews] = useState({ items: [], sources: [] });
  const [busy, setBusy] = useState(false),
    [errors, setErrors] = useState({}),
    [lastAttempt, setLastAttempt] = useState(null),
    [now, setNow] = useState(Date.now());
  const [importOpen, setImportOpen] = useState(false),
    [reviewDraft, setReviewDraft] = useState(null),
    [settingsOpen, setSettingsOpen] = useState(false),
    [sectorId, setSectorId] = useState(null),
    [holdingCode, setHoldingCode] = useState(null),
    [toast, setToast] = useState(""),
    [mobileNav, setMobileNav] = useState(false),
    [storageError, setStorageError] = useState("");
  const [newsFilter, setNewsFilter] = useState("全部"),
    [newsTopic, setNewsTopic] = useState('重点行业'),
    [newsSource, setNewsSource] = useState('全部来源'),
    [query, setQuery] = useState(""),
    [radarFilter, setRadarFilter] = useState("全部"),
    [chartId, setChartId] = useState("semiconductor");
  const busyRef = useRef(false),
    pendingRefreshRef = useRef(false),
    dataRef = useRef(data),
    lastRef = useRef(0);
  dataRef.current = data;
  const quotes = market?.quotes || {},
    sectors =
      market?.sectors ||
      SECTORS.map((s) => ({
        ...s,
        position: null,
        momentum: null,
        signal: "等待数据",
        history: [],
      }));
  const p = useMemo(
    () => portfolio(data.holdings, quotes),
    [data.holdings, quotes],
  );
  const notify = useCallback((message) => {
    setToast(message);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (workspace) return;
    try {
      localStorage.setItem(STORE, JSON.stringify(data));
      setStorageError("");
    } catch {
      setStorageError("本地存储不可用或已满，请立即导出备份。");
    }
  }, [data]);
  const refresh = useCallback(async (force = false) => {
    if (busyRef.current) {
      pendingRefreshRef.current = true;
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setLastAttempt(new Date().toISOString());
    lastRef.current = Date.now();
    const d = dataRef.current;
    const keywords = [
      ...new Set(
        [
          ...d.holdings.map((h) => h.name),
          ...d.holdings.map((h) => sectorById(h.sector)?.name),
          ...NEWS_TOPICS.map(t => t.name),
          ...d.watch.map((id) => sectorById(id)?.name),
        ].filter(Boolean),
      ),
    ].slice(0, 12);
    const codes = [
      ...d.holdings.map((h) => h.code),
    ];
    await Promise.all([
      post("/api/market", { codes, force })
        .then((m) => {
          setMarket(m);
          setErrors((e) => ({ ...e, market: "" }));
          const snapshot = portfolio(d.holdings, m.quotes);
          if (d.holdings.length && !snapshot.missing && !m.stale)
            setData((prev) => ({
              ...prev,
              snapshots: [
                ...prev.snapshots.filter((s) => s.date !== today()),
                ...snapshot.groups.map(group => ({
                  date: today(),
                  currency: group.currency,
                  value: group.total,
                  cost: group.cost,
                  holdings: d.holdings.filter(h => group.rows.some(r => r.code === h.code)).map((h) => ({ ...h })),
                  fetchedAt: m.fetchedAt,
                })),
              ].slice(-365),
            }));
        })
        .catch((e) => {
          setErrors((v) => ({ ...v, market: e.message }));
          setMarket((m) => (m ? { ...m, stale: true } : m));
        }),
      (codes.length ? post('/api/volume-price', { codes, force }, 100000) : Promise.resolve({ items: [] }))
        .then(result => {
          setVolumeReports(result.items);
          setErrors(e => ({ ...e, volumeTransport: '', volume: result.items.some(r => r.stale || r.error) ? '部分持仓日线暂不可用，详情见量价记录' : '' }));
        }).catch(error => {
          setErrors(e => ({ ...e, volume: error.message, volumeTransport: error.message }));
          setVolumeReports(rows => rows.map(r => ({ ...r, stale: true })));
        }),
      post("/api/news", { keywords, force })
        .then((n) => {
          setNews(n);
          setErrors((e) => ({
            ...e,
            news: n.stale ? "资讯源暂不可用，可能显示缓存" : n.sources.some(s => s.fallback || s.error) ? '部分资讯来源降级或暂不可用，详情见市场情报' : "",
          }));
        })
        .catch((e) => {
          setErrors((v) => ({ ...v, news: e.message }));
          setNews((n) => ({ ...n, stale: true }));
        }),
    ]);
    busyRef.current = false;
    setBusy(false);
    if (pendingRefreshRef.current) {
      pendingRefreshRef.current = false;
      queueMicrotask(() => refresh(false));
    }
  }, []);
  const holdingSignature = JSON.stringify(
    data.holdings.map((h) => [h.code, h.name, h.sector]),
  );
  useEffect(() => {
    refresh();
  }, [refresh, holdingSignature, JSON.stringify(data.watch)]);
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      if (
        dataRef.current.settings.auto &&
        Date.now() - lastRef.current >= REFRESH_MS
      )
        refresh();
    }, 1000);
    const wake = () => {
      if (
        document.visibilityState === "visible" &&
        dataRef.current.settings.auto &&
        Date.now() - lastRef.current >= REFRESH_MS
      )
        refresh();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [refresh]);
  const patch = (key, value) =>
    setData((prev) => ({
      ...prev,
      [key]: typeof value === "function" ? value(prev[key]) : value,
    }));
  const toggleWatch = (id) =>
    patch("watch", (w) =>
      w.includes(id) ? w.filter((x) => x !== id) : [...w, id],
    );
  const openReview = (seed = {}) =>
    setReviewDraft({
      id: uid(),
      date: today(),
      planId: "",
      conclusion: "",
      mistake: "",
      next: "",
      process: [],
      ...seed,
    });
  const impacts = useMemo(() => new Map(news.items.map(n => [n.id,
    data.holdings.map(h => holdingNewsImpact({...n, stale: n.stale || news.stale}, h)).filter(Boolean),
  ])), [news.items, news.stale, data.holdings]);
  const impactsFor = n => impacts.get(n.id) || data.holdings.map(h => holdingNewsImpact(n, h)).filter(Boolean);
  const relatedNews = (h) => news.items.filter(n => impactsFor(n).some(i => i.code === h.code));
  const personalNews = news.items.filter(n => impactsFor(n).length);
  const addSaved = (n) => {
    patch("savedNews", (saved) =>
      saved.some((x) => x.id === n.id)
        ? saved.filter((x) => x.id !== n.id)
        : [{ ...n, savedAt: new Date().toISOString() }, ...saved].slice(0, 100),
    );
  };
  const go = (v) => {
    setView(v);
    setMobileNav(false);
    window.scrollTo({ top: 0 });
  };
  const nextMinutes = Math.max(
    0,
    Math.min(30, Math.ceil((REFRESH_MS - (now - lastRef.current)) / 60000)),
  );
  const latestQuote = Object.values(quotes)
    .map((q) => q.time)
    .sort()
    .at(-1);
  const oldQuote = latestQuote && now - Date.parse(latestQuote) > 36 * 3600000;
  const nav = [
    ["overview", "总览", LayoutDashboard],
    ["holdings", "持仓监测", Wallet],
    ["rotation", "板块轮动", Radar],
    ["news", "市场情报", Newspaper],
    ["review", "定期复盘", History],
  ];
  const newsList = (items, limit = 100) =>
    items.slice(0, limit).map((n) => (
      <article className="news-item" key={n.id}>
        <div className="news-meta">
          <span>{n.publisher}</span>
          {n.source && n.source !== n.publisher && <span>{n.source}</span>}
          <span>{n.dateOnly ? n.publishedAt : fmtTime(n.publishedAt)}</span>
          {n.kind === "机构观点摘录" && <Tag className="blue">机构观点</Tag>}
          {n.access && <Tag>{n.access}</Tag>}
          {!n.official && /高盛|Goldman Sachs/i.test(n.title + n.excerpt) && <Tag className="amber">媒体转述高盛</Tag>}
          {n.stale && <Tag className="amber">缓存</Tag>}
        </div>
        <a href={n.url} target="_blank" rel="noreferrer" className="news-title">
          {n.title}
          <ArrowUpRight size={14} />
        </a>
        {n.excerpt && <p>{n.excerpt}</p>}
        {impactsFor(n).length > 0 && (
          <div className="holding-impacts">
            {impactsFor(n).map(impact => (
              <div className="holding-impact" key={impact.code}>
                <div className="tags">
                  <strong>{impact.name}</strong>
                  <Tag className={`impact-${impact.tone}`}>{impact.label}</Tag>
                  <small className="muted">{impact.scope}</small>
                </div>
                <p>{impact.summary}</p>
                <details><summary>判断依据</summary><p>原文摘要：{impact.evidence}</p><small>规则初筛，仅基于标题和摘要，未核验全文；事件强度不等于股价涨跌幅。</small></details>
              </div>
            ))}
          </div>
        )}
        <div className="news-bottom">
          <div className="tags">
            {n.tags
              .filter((t) => t !== "市场")
              .slice(0, 3)
              .map((t) => (
                <Tag key={t}>{t}</Tag>
              ))}
          </div>
          <div className="actions">
            <Btn
              icon={Bookmark}
              title={
                data.savedNews.some((x) => x.id === n.id)
                  ? "取消收藏"
                  : "收藏资讯"
              }
              className={
                data.savedNews.some((x) => x.id === n.id) ? "selected" : ""
              }
              onClick={() => addSaved(n)}
            />
            <Btn
              icon={Plus}
              title="记入复盘"
              onClick={() => openReview({ content: `${n.title}\n来源：${n.url}\n` })}
            />
          </div>
        </div>
      </article>
    ));
  const signalProps = (holding) => ({
    report: volumeReports.find(report => report.code === holding.code),
    holding,
    pauseBuys: data.settings.pauseBuys !== false,
    concentration: data.settings.concentration,
    riskAvailable: !!market && !market.stale && !errors.market &&
      now - Date.parse(market.fetchedAt) <= SIGNAL_MAX_AGE_MS &&
      Date.parse(market.fetchedAt) - now <= 5 * 60 * 1000 &&
      p.groups.some(group => group.currency === holding.currency && group.missing === 0 &&
        group.rows.every(row => Number.isFinite(row.quote?.price) && row.quote.price > 0 &&
          riskQuoteIsCurrent(row.quote?.time, { code: row.code, now }))),
    transportError: errors.volumeTransport,
    now,
    busy,
  });
  const holdingTable = (compact = false) => (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>证券 / 行业</th>
            <th>最新价</th>
            <th>涨跌幅</th>
            <th>量 / 前3日均量</th>
            {!compact && <th>数量 / 成本</th>}
            <th>持仓市值</th>
            <th>浮动盈亏</th>
            <th>同币种权重</th>
            <th>买卖信号</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {p.rows.map((h) => (
            <tr key={h.code}>
              <td>
                <button
                  className="text-link security"
                  onClick={() => setHoldingCode(h.code)}
                >
                  <strong>{h.name}</strong>
                  <small>
                    {h.code.slice(2)} · {sectorById(h.sector)?.name || "未分类"}{h.code.startsWith('hk') ? ' · 港股' : ''}
                  </small>
                </button>
              </td>
              <td className="numeric">
                {number(h.quote?.price, 3)}
                <small className="quote-time">
                  {h.currency} · {h.quote?.time?.slice(11, 16) || "缺失"}
                </small>
              </td>
              <td className={`numeric ${tone(h.quote?.change)}`}>
                {pct(h.quote?.change)}
              </td>
              <td className="numeric">{(() => {
                const report = volumeReports.find(r => r.code === h.code), day = report?.days?.[0];
                return <>{day?.ratio != null ? `${number(day.ratio)}倍` : '—'}<small>{report?.stale || report?.error || errors.volumeTransport ? '待核实' : day ? `${day.date.slice(5)} · ${day.label}` : busy ? '获取中' : '暂无日线'}</small></>;
              })()}</td>
              {!compact && (
                <td className="numeric">
                  {number(h.quantity, 0)}
                  <small className="quote-time">{number(h.cost, 3)}</small>
                </td>
              )}
              <td className="numeric">{number(h.value)}</td>
              <td className={`numeric ${tone(h.pnl)}`}>
                {number(h.pnl)}
                <small>
                  {h.pnl !== null && h.costValue
                    ? pct((h.pnl / h.costValue) * 100)
                    : "—"}
                </small>
              </td>
              <td className="numeric">
                {h.weight !== null
                  ? number(h.weight, 1) + "%"
                  : "—"}
              </td>
              <td className="trade-signal-cell">
                <SignalBadge {...signalProps(h)} onClick={() => setHoldingCode(h.code)} />
              </td>
              <td>
                <Btn
                  icon={ChevronRight}
                  title={`查看${h.name}`}
                  onClick={() => setHoldingCode(h.code)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const sectorTiles = (items) => (
    <div className="sector-tiles">
      {items.map((s) => (
        <button
          key={s.id}
          className={`sector-tile ${tone(quotes[s.code]?.change)}`}
          onClick={() => setSectorId(s.id)}
        >
          <div>
            <strong>{s.name}</strong>
            <ArrowUpRight size={14} />
          </div>
          <b className="numeric">{pct(quotes[s.code]?.change)}</b>
          <span>
            {s.historyStale ? "日线缓存" : s.signal}
            <i className="tile-dot" style={{ background: s.color }} />
          </span>
        </button>
      ))}
    </div>
  );
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
        <div className="workspace-label">
          个人工作区 <Tag>{workspace ? 'CLOUD' : 'LOCAL'}</Tag>
        </div>
        <nav>
          {nav.map(([id, name, Icon]) => (
            <button
              key={id}
              className={view === id ? "active" : ""}
              onClick={() => go(id)}
            >
              <Icon size={18} />
              <span>{name}</span>
              {view === id && <i />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy">
            <ShieldCheck size={16} />
            <span>{workspace ? `账户数据 · ${workspace.status}` : '持仓保存在本机浏览器'}</span>
          </div>
          <button onClick={() => setSettingsOpen(true)}>
            <Settings2 size={17} /> 数据与设置
          </button>
          <div className="profile">
            <span className="avatar">我</span>
            <div>
              <strong>{workspace?.username || '个人研究账户'}</strong>
              <small>独立决策 · 持续复盘</small>
            </div>
          </div>
        </div>
      </aside>
      {mobileNav && (
        <div className="mobile-shade" onClick={() => setMobileNav(false)} />
      )}
      <main>
        <header className={`topbar ${workspace ? 'account-topbar' : ''}`}>
          <div className="crumb">
            <Btn
              className="mobile-menu"
              icon={Menu}
              title="导航菜单"
              onClick={() => setMobileNav((v) => !v)}
            />
            <span>工作区</span>
            <ChevronRight size={14} />
            <b>{nav.find((n) => n[0] === view)?.[1]}</b>
          </div>
          <div className="top-actions">
            {workspace && <Btn icon={Cloud} className="sync-indicator" title="立即同步账户数据" onClick={workspace.retry}>{workspace.status}</Btn>}
            <span className="date">
              {new Date().toLocaleDateString("zh-CN", {
                month: "long",
                day: "numeric",
                weekday: "long",
                timeZone: "Asia/Shanghai",
              })}
            </span>
            <Btn
              icon={Bell}
              title="复盘经验库"
              onClick={() => go("review")}
            />
            <span className="avatar small">我</span>
          </div>
        </header>
        {workspace?.error && <div className="account-sync-error" role="alert"><AlertTriangle size={17} /><span>{workspace.error}</span><Btn icon={RefreshCw} title="重新同步" onClick={workspace.retry} /><Btn icon={Download} title="导出未同步数据" onClick={workspace.exportBackup} /></div>}
        <div className="page">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {view === "overview"
                  ? "MARKET & MY PORTFOLIO"
                  : "PERSONAL INVESTMENT DESK"}
              </div>
              <h1>
                {
                  {
                    overview: "我的投资总览",
                    holdings: "持仓监测",
                    rotation: "板块轮动",
                    news: "市场情报",
                    review: "定期复盘",
                  }[view]
                }
              </h1>
              <div className="status-line">
                <span
                  className={`status-dot ${market?.stale || errors.market ? "warning" : ""}`}
                />
                {busy
                  ? "正在同步市场数据"
                  : market
                    ? `行情 ${fmtTime(latestQuote)}`
                    : "等待市场数据"}
                {oldQuote && <Tag className="amber">非近期交易报价</Tag>}
                <span className="sep-dot">·</span>
                <span>
                  {data.settings.auto
                    ? `${nextMinutes} 分钟后刷新`
                    : "自动刷新已暂停"}
                </span>
              </div>
            </div>
            <div className="heading-actions">
              <label className="switch-label">
                <input
                  type="checkbox"
                  checked={data.settings.auto}
                  onChange={(e) =>
                    patch("settings", (s) => ({ ...s, auto: e.target.checked }))
                  }
                />
                <span className="switch" />
                30分钟自动
              </label>
              <Btn
                icon={RefreshCw}
                title="手动刷新市场与资讯"
                className={busy ? "spinning" : ""}
                disabled={busy}
                onClick={() => refresh(true)}
              />
              <Btn
                icon={Upload}
                className="primary"
                onClick={() => setImportOpen(true)}
              >
                导入持仓
              </Btn>
            </div>
          </div>
          {(storageError || errors.market || errors.news || errors.volume || market?.stale) && (
            <div className="notice warning" role="alert">
              <AlertTriangle size={17} />
              <span>
                {storageError ||
                  [
                    errors.market && `行情：${errors.market}`,
                    errors.news && `资讯：${errors.news}`,
                    errors.volume && `量价：${errors.volume}`,
                    market?.stale && "行情为上次成功缓存，未用估算替代",
                  ]
                    .filter(Boolean)
                    .join("；")}
              </span>
            </div>
          )}
          {view === "overview" && (
            <>
              <div className="index-strip">
                {INDICES.map((code) => (
                  <div key={code}>
                    <span>
                      {quotes[code]?.name ||
                        {
                          sh000001: "上证指数",
                          sh000300: "沪深300",
                          sz399006: "创业板指",
                          sh000688: "科创50",
                        }[code]}
                    </span>
                    <strong className="numeric">
                      {number(quotes[code]?.price)}
                    </strong>
                    <b className={`numeric ${tone(quotes[code]?.change)}`}>
                      {pct(quotes[code]?.change)}
                    </b>
                  </div>
                ))}
              </div>
              <div className="metrics">
                <Metric
                  label={p.missing ? "已获取报价市值" : "持仓总市值"}
                  value={<PortfolioValue portfolio={p} field="total" />}
                  meta={`${data.holdings.length} 个持仓 · 分币种，不折算汇率`}
                  icon={Wallet}
                />
                <Metric
                  label="按当前持仓估算当日变动"
                  value={<PortfolioValue portfolio={p} field="day" />}
                  color={tone(p.day)}
                  meta="数量 ×（最新价 − 昨收），非券商当日盈亏"
                  icon={Activity}
                />
                <Metric
                  label="持仓浮动盈亏"
                  value={<PortfolioValue portfolio={p} field="pnl" />}
                  color={tone(p.pnl)}
                  meta={
                    p.cost && p.pnl !== null
                      ? `${pct((p.pnl / p.cost) * 100)} · 不含历史已实现盈亏`
                      : "以导入成本计算"
                  }
                  icon={ArrowUpRight}
                />
                <Metric
                  label="复盘经验"
                  value={String(data.reviews.length).padStart(2, "0")}
                  meta={`${new Set(data.reviews.flatMap(reviewCategories)).size} 类经验 · ${data.watch.length} 个关注行业`}
                  icon={ListChecks}
                />
              </div>
              <div className="overview-grid">
                <div>
                  <Section
                    title="我的持仓"
                    eyebrow="PORTFOLIO"
                    action={
                      <Btn
                        icon={ArrowRight}
                        title="全部持仓"
                        onClick={() => go("holdings")}
                      />
                    }
                  >
                    {p.rows.length ? (
                      holdingTable(true)
                    ) : (
                      <Empty
                        icon={Wallet}
                        title="还没有导入持仓"
                        children="暂无个人资产数据"
                        action={
                          <Btn
                            icon={ImagePlus}
                            onClick={() => setImportOpen(true)}
                          >
                            导入持仓截图
                          </Btn>
                        }
                      />
                    )}
                  </Section>
                  <Section
                    title="板块温度"
                    eyebrow="SECTOR WATCH"
                    action={
                      <button
                        className="text-link"
                        onClick={() => go("rotation")}
                      >
                        轮动全景 <ArrowRight size={14} />
                      </button>
                    }
                  >
                    {sectorTiles(sectors.slice(0, 8))}
                    <div className="section-foot">
                      固定ETF样本表现，不代表全市场行业指数{" "}
                      <span>来源：腾讯财经</span>
                    </div>
                  </Section>
                  <Section
                    title="价格与判断"
                    eyebrow="PRICE CONTEXT"
                    action={
                      <select
                        aria-label="选择价格图行业"
                        value={chartId}
                        onChange={(e) => setChartId(e.target.value)}
                      >
                        {SECTORS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    }
                  >
                    <div className="chart-heading">
                      <div>
                        <strong>
                          {quotes[sectorById(chartId)?.code]?.name ||
                            sectorById(chartId)?.name}
                        </strong>
                        <span className="muted">
                          {" "}
                          {sectorById(chartId)?.code.slice(2)}
                        </span>
                      </div>
                      <Tag>前复权日线</Tag>
                    </div>
                    {sectors.find((s) => s.id === chartId)?.history?.length ? (
                      <PriceChart
                        sector={sectors.find((s) => s.id === chartId)}
                      />
                    ) : (
                      <Empty title={busy ? "日线同步中" : "暂无可用历史行情"} />
                    )}
                  </Section>
                </div>
                <aside className="right-rail">
                  <Section
                    title="与我相关"
                    eyebrow="NEWS & VIEWS"
                    action={
                      <Btn
                        icon={ArrowRight}
                        title="全部市场情报"
                        onClick={() => go("news")}
                      />
                    }
                  >
                    <div className="rail-intro">
                      <CircleDot size={14} />
                      {data.holdings.length
                        ? "实际持仓关联 · 影响标签为规则初筛"
                        : "按关注行业与市场资讯展示"}
                    </div>
                    {newsList(
                      data.holdings.length ? personalNews : news.items.filter(n => n.tags.some(t => t !== "市场")),
                      4,
                    )}
                    {!(data.holdings.length ? personalNews : news.items).length && (
                      <Empty
                        icon={Newspaper}
                        title={busy ? "正在获取资讯" : data.holdings.length ? "暂无与持仓匹配的资讯" : "暂无可用资讯"}
                      />
                    )}
                    <button className="rail-more" onClick={() => go("news")}>
                      全部情报 <ArrowRight size={14} />
                    </button>
                  </Section>
                  <Section
                    title="最近复盘"
                    action={
                      <Btn
                        icon={Plus}
                        title="记录复盘"
                        onClick={() => openReview()}
                      />
                    }
                  >
                    {data.reviews
                      .slice(0, 3)
                      .map((review) => (
                        <button
                          className="task-line"
                          key={review.id}
                          onClick={() => setReviewDraft(review)}
                        >
                          <span className="task-icon">
                            <ListChecks size={15} />
                          </span>
                          <span>
                            <strong>{reviewText(review).slice(0, 45)}</strong>
                            <small>{review.date} · {reviewCategories(review).join(' / ')}</small>
                          </span>
                          <ChevronRight size={15} />
                        </button>
                      ))}
                    {!data.reviews.length && (
                      <div className="quiet-empty">暂无复盘经验</div>
                    )}
                  </Section>
                  <div className="research-note">
                    <ShieldCheck size={20} />
                    <div>
                      <strong>先有依据，再做决定</strong>
                      <p>
                        行情和资讯可能延迟。观察信号不是买卖指令，行业ETF仍有集中度与亏损风险。
                      </p>
                    </div>
                  </div>
                </aside>
              </div>
            </>
          )}
          {view === "holdings" && (
            <>
              <div className="metrics three">
                <Metric
                  label="持仓市值"
                  value={<PortfolioValue portfolio={p} field="total" />}
                  meta={
                    p.missing
                      ? `${p.missing} 个持仓缺少报价，合计不完整`
                      : "分币种，不折算汇率，不含现金"
                  }
                  icon={Wallet}
                />
                <Metric
                  label="浮动盈亏"
                  value={<PortfolioValue portfolio={p} field="pnl" />}
                  color={tone(p.pnl)}
                  meta="以导入数量和成本计算"
                  icon={Activity}
                />
                <Metric
                  label="集中度预警"
                  value={String(
                    p.rows.filter(
                      (r) =>
                        r.weight > data.settings.concentration,
                    ).length,
                  )}
                  meta={`同币种内证券市值占比超过 ${data.settings.concentration}%`}
                  icon={ShieldCheck}
                />
              </div>
              <SignalControls
                pauseBuys={data.settings.pauseBuys}
                concentration={data.settings.concentration}
                onChange={pauseBuys => patch('settings', settings => ({ ...settings, pauseBuys }))}
                onSettings={() => setSettingsOpen(true)}
              />
              <div className="holdings-layout">
                <Section
                  title="持仓明细"
                  action={
                    <div className="actions">
                      <Btn
                        icon={Pencil}
                        title="编辑持仓"
                        onClick={() => setImportOpen(true)}
                      />
                      <Btn
                        icon={Download}
                        title="导出持仓CSV"
                        onClick={() =>
                          download(
                            "持仓.csv",
                            "\uFEFF" +
                              Papa.unparse(
                                data.holdings.map((h) => ({
                                  代码: h.code,
                                  名称: h.name,
                                  数量: h.quantity,
                                  成本: h.cost,
                                  币种: currencyForCode(h.code),
                                  行业: sectorById(h.sector)?.name || "未分类",
                                })),
                              ),
                            "text/csv;charset=utf-8",
                          )
                        }
                      />
                    </div>
                  }
                >
                  {p.rows.length ? (
                    <>
                      {holdingTable()}
                      <div className="section-foot">表格可横向滑动，查看右侧买卖信号；点击信号查看依据。</div>
                    </>
                  ) : (
                    <Empty
                      icon={Wallet}
                      title="暂无持仓"
                      action={
                        <Btn onClick={() => setImportOpen(true)} icon={Plus}>
                          添加持仓
                        </Btn>
                      }
                    />
                  )}
                </Section>
                <Section title="行业分布">
                  {p.groups.some(g => g.total) ? p.groups.map(group => (
                    <div className="currency-allocation" key={group.currency}>
                      <h3>{group.currency}{group.missing ? ' · 报价不完整' : ''}</h3>
                      <AllocationChart rows={group.rows} />
                      <div className="allocation-legend">
                        {[...new Set(group.rows.map((r) => r.sector))].map((id) => {
                          const value = group.rows
                            .filter((r) => r.sector === id)
                            .reduce((s, r) => s + (r.value || 0), 0);
                          return (
                            <div key={id}>
                              <span>
                                <i
                                  style={{
                                    background:
                                      sectorById(id)?.color || "#8d9aad",
                                  }}
                                />
                                {sectorById(id)?.name || "未分类"}
                              </span>
                              <b>{group.total ? number((value / group.total) * 100, 1) + '%' : '—'}</b>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )) : (
                    <Empty title="等待持仓数据" />
                  )}
                </Section>
              </div>
              <Section title="持仓每日量价" action={<Tag>对比前3个交易日</Tag>}>
                <VolumePrice holdings={data.holdings} reports={volumeReports} busy={busy} error={errors.volumeTransport} />
              </Section>
              <Section title="持有期间 · 需要核实的变化">
                <div className="monitor-grid">
                  {p.rows.map((h) => (
                    <div key={h.code} className="monitor-item">
                      <div className="row-between">
                        <strong>{h.name}</strong>
                        <Tag>{sectorById(h.sector)?.name || "未分类"}</Tag>
                      </div>
                      {h.weight >
                        data.settings.concentration ? (
                        <p className="amber-text">
                          {h.currency} 持仓内占比 {number(h.weight, 1)}
                          %，超过你设置的 {data.settings.concentration}%
                          观察阈值。
                        </p>
                      ) : (
                        <p className="muted">
                          {sectorById(h.sector)?.risk ||
                            "尚未指定行业，相关资讯可能不完整。"}
                        </p>
                      )}
                      {relatedNews(h)
                        .slice(0, 2)
                        .map((n) => (
                          <a
                            key={n.id}
                            href={n.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {n.title}
                            <ExternalLink size={12} />
                          </a>
                        ))}
                      {!relatedNews(h).length && (
                        <small className="muted">
                          本次检索未匹配相关报道，不代表没有新事件。
                        </small>
                      )}
                      <button
                        className="text-link"
                        onClick={() =>
                          openReview({content: `${h.name} · 持有复盘\n`})
                        }
                      >
                        记录持有复盘 <Plus size={13} />
                      </button>
                    </div>
                  ))}
                </div>
                {!p.rows.length && <Empty title="导入持仓后查看变化" />}
              </Section>
            </>
          )}
          {view === "rotation" && (
            <>
              <div className="notice">
                <Radar size={18} />
                <span>
                  近60个交易日的价格区间：越靠左越接近低点，越靠右越接近高点。
                  这不是60日均线，也不代表估值便宜或贵。
                </span>
                <Btn
                  icon={CircleHelp}
                  title="查看信号方法"
                  onClick={() => setSectorId("method")}
                />
              </div>
              <div className="rotation-layout">
                <Section title="高低切观察" action={<Tag>区间高低 / 近5日涨跌</Tag>}>
                  <div className="quadrant-labels">
                    <span>低位转强</span>
                    <span>高位延续</span>
                  </div>
                  <RotationChart sectors={sectors} onSelect={setSectorId} />
                  <div className="quadrant-labels bottom">
                    <span>低位承压</span>
                    <span>高位回落</span>
                  </div>
                </Section>
                <Section
                  title="我的行业自选"
                  action={<Tag>{data.watch.length} 个</Tag>}
                >
                  {sectors
                    .filter((s) => data.watch.includes(s.id))
                    .map((s) => (
                      <button
                        key={s.id}
                        className="watch-row"
                        onClick={() => setSectorId(s.id)}
                      >
                        <span
                          className="color-marker"
                          style={{ background: s.color }}
                        />
                        <span>
                          <strong>{s.name}</strong>
                          <small>
                            {s.historyStale ? "缓存待更新" : s.signal}
                          </small>
                        </span>
                        <b
                          className={`numeric ${tone(quotes[s.code]?.change)}`}
                        >
                          {pct(quotes[s.code]?.change)}
                        </b>
                        <ChevronRight size={14} />
                      </button>
                    ))}
                  {!data.watch.length && <Empty title="暂无自选行业" />}
                </Section>
              </div>
              <Section
                title="行业ETF观察池"
                action={
                  <select
                    aria-label="筛选轮动信号"
                    value={radarFilter}
                    onChange={(e) => setRadarFilter(e.target.value)}
                  >
                    {[
                      "全部",
                      "我的自选",
                      "低位转强",
                      "高位回落",
                      "低位承压",
                      "高位延续",
                      "中位观察",
                    ].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                }
              >
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>行业 / 代理ETF</th>
                        <th>当日涨跌</th>
                        <th>近60日区间高低</th>
                        <th>近5日涨跌</th>
                        <th>观察信号</th>
                        <th>典型公司</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {sectors
                        .filter(
                          (s) =>
                            radarFilter === "全部" ||
                            (radarFilter === "我的自选"
                              ? data.watch.includes(s.id)
                              : s.signal === radarFilter),
                        )
                        .map((s) => (
                          <tr key={s.id}>
                            <td>
                              <button
                                className="security text-link"
                                onClick={() => setSectorId(s.id)}
                              >
                                <strong>
                                  <i
                                    className="inline-dot"
                                    style={{ background: s.color }}
                                  />
                                  {s.name}
                                </strong>
                                <small>
                                  {s.code.slice(2)} ·{" "}
                                  {quotes[s.code]?.name || "ETF"}
                                </small>
                              </button>
                            </td>
                            <td
                              className={`numeric ${tone(quotes[s.code]?.change)}`}
                            >
                              {pct(quotes[s.code]?.change)}
                            </td>
                            <td>
                              <div className="range-bar">
                                <span
                                  style={{
                                    width: `${s.position || 0}%`,
                                    background: s.color,
                                  }}
                                />
                              </div>
                              <small>
                                {s.position !== null
                                  ? rangeLabel(s.position)
                                  : "数据不足"}
                              </small>
                            </td>
                            <td className={`numeric ${tone(s.momentum)}`}>
                              {pct(s.momentum)}
                            </td>
                            <td>
                              <Tag
                                className={
                                  s.historyStale
                                    ? "amber"
                                    : s.signal === "低位转强"
                                      ? "blue"
                                      : s.signal === "高位回落"
                                        ? "amber"
                                        : ""
                                }
                              >
                                {s.historyStale ? "缓存待更新" : s.signal}
                              </Tag>
                            </td>
                            <td className="typical">
                              {s.companies.map((c) => c[0]).join(" / ")}
                            </td>
                            <td>
                              <div className="actions">
                                <Btn
                                  icon={Bookmark}
                                  title={
                                    data.watch.includes(s.id)
                                      ? `取消关注${s.name}`
                                      : `关注${s.name}`
                                  }
                                  className={
                                    data.watch.includes(s.id) ? "selected" : ""
                                  }
                                  onClick={() => toggleWatch(s.id)}
                                />
                                <Btn
                                  icon={ChevronRight}
                                  title={`查看${s.name}ETF`}
                                  onClick={() => setSectorId(s.id)}
                                />
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                <div className="section-foot">
                  典型公司仅为行业认知示例，不表示当前ETF成分股或个股推荐。ETF信息与最新持仓以基金公告为准。
                </div>
              </Section>
            </>
          )}
          {view === "news" && (
            <>
              <div className="toolbar">
                <div className="tabs">
                  {["全部", "持仓相关", "机构观点", "已收藏"].map((t) => (
                    <button
                      key={t}
                      className={newsFilter === t ? "active" : ""}
                      onClick={() => setNewsFilter(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <label className="search">
                  <Search size={16} />
                  <input
                    placeholder="搜索标题、行业、来源"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              <div className="news-layout">
                <Section
                  title="资讯时间线"
                  action={<Tag>新闻7日 · 官方研究90日</Tag>}
                >
                  <div className="toolbar news-filters"><select aria-label="资讯行业" value={newsTopic} onChange={e=>setNewsTopic(e.target.value)}>{['重点行业','全部行业',...NEWS_TOPICS.map(t=>t.name)].map(t=><option key={t}>{t}</option>)}</select><select aria-label="资讯来源" value={newsSource} onChange={e=>setNewsSource(e.target.value)}>{['全部来源',...new Set(news.items.map(n=>n.source||n.publisher))].map(s=><option key={s}>{s}</option>)}</select></div>
                  {(() => {
                    const items = (
                      newsFilter === "已收藏" ? data.savedNews : news.items
                    )
                      .filter(n=>newsSource==='全部来源'||(n.source||n.publisher)===newsSource)
                      .filter(n=>newsTopic==='全部行业'||(newsTopic==='重点行业'?(newsTopics(n).length||impactsFor(n).length):newsTopics(n).includes(newsTopic)))
                      .filter(
                        (n) =>
                          newsFilter !== "机构观点" ||
                          n.kind === "机构观点摘录",
                      )
                      .filter(
                        (n) =>
                          newsFilter !== "持仓相关" ||
                          data.holdings.some((h) =>
                            relatedNews(h).some((r) => r.id === n.id),
                          ),
                      )
                      .filter((n) =>
                        (n.title + n.publisher + n.tags.join(""))
                          .toLowerCase()
                          .includes(query.toLowerCase()),
                      );
                    return items.length ? (
                      newsList(items)
                    ) : (
                      <Empty
                        icon={Newspaper}
                        title={busy ? "正在检索" : "没有匹配资讯"}
                        children="未匹配不代表没有相关事件"
                      />
                    );
                  })()}
                </Section>
                <aside>
                  <Section title="检索范围">
                    <div className="tags">
                      {news.sources.map((s) => (
                        <Tag key={s.keyword} className={s.error ? "amber" : ""}>
                          {s.keyword} · {s.count}
                        </Tag>
                      ))}
                    </div>
                    <div className="source-status">
                      {news.sources.filter(s=>s.coverage).map(s=><p key={s.id}><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a> · {s.error?'暂不可用 / 缓存':`${s.count}条`}<br/>{s.coverage}</p>)}
                      {news.sources
                        .filter((s) => s.error)
                        .map((s) => (
                          <p key={s.keyword}>
                            {s.keyword}：{s.error}
                          </p>
                        ))}
                    </div>
                    <p className="muted small-text">
                      东方财富、新浪财经、华尔街见闻、腾讯财经/科技与高盛官方公开内容。各源均为有限公开样本，不是全网检索，不包含付费研报全文。影响摘要在浏览器内生成，数量、成本不发送给资讯服务。
                    </p>
                    <details className="impact-method"><summary>利好 / 利空标签口径</summary><p>基于标题和摘要的规则初筛，不是全文研判或收益预测。经营改善标利好，经营恶化标利空；预测、否定或缓存标待核实，正反信息同时出现标多空分歧，无明确事件标中性。</p><p>“超级”仅用于直接提及个股的已披露净利润翻倍等重大业绩信息，或已公告退市、破产清算；行业消息和ETF不自动升级。所有结论均需查原文。</p></details>
                    <p className="muted small-text">
                      机构观点为公开报道摘录，不代表合作、授权背书或本站结论。产品推广内容可能包含利益关系，请阅读原文。
                    </p>
                    <small className="muted">
                      最近请求 {fmtTime(news.fetchedAt)}
                    </small>
                  </Section>
                  <Section title="关注行业">
                    {SECTORS.map((s) => (
                      <label key={s.id} className="check-row">
                        <input
                          type="checkbox"
                          checked={data.watch.includes(s.id)}
                          onChange={() => toggleWatch(s.id)}
                        />
                        <span>{s.name}</span>
                      </label>
                    ))}
                  </Section>
                </aside>
              </div>
            </>
          )}

          {view === "review" && <ReviewJournal reviews={data.reviews} onCreate={() => openReview()} onEdit={setReviewDraft} onDelete={id => { if (confirm("删除这条复盘经验？")) patch("reviews", rows => rows.filter(r => r.id !== id)); }} />}

          <footer>
            <span>30分钟采样，非实时交易终端 · 无自动下单 · 无收益保证</span>
            <button className="text-link" onClick={() => setSettingsOpen(true)}>
              数据与隐私 <ShieldCheck size={12} />
            </button>
          </footer>
        </div>
      </main>
      {importOpen && (
        <ImportModal
          holdings={data.holdings}
          quotes={quotes}
          onClose={() => setImportOpen(false)}
          onImport={(rows, replace) => {
            patch("holdings", (h) => mergeHoldings(h, rows, replace));
            setImportOpen(false);
            notify(`已保存 ${rows.length} 条经核对持仓`);
          }}
        />
      )}

      {reviewDraft && <ReviewEditor draft={reviewDraft} Modal={Modal} onClose={() => setReviewDraft(null)} onSave={review => { patch("reviews", rows => [review, ...rows.filter(r => r.id !== review.id)]); setReviewDraft(null); notify("复盘经验已保存"); }} />}
      {sectorId && (
        <Modal
          title={
            sectorId === "method"
              ? "轮动信号方法"
              : `${sectorById(sectorId)?.name} · 行业观察`
          }
          wide
          onClose={() => setSectorId(null)}
        >
          {sectorId === "method" ? (
            <div className="method">
              <h3>高低切观察，不等于低估高估</h3>
              <p>
                每个行业使用一个固定ETF作为代理，样本不覆盖全市场。日线为前复权价格，包含数据源已返回的当日未收盘日线。
              </p>
              <p>
                把近60个交易日最低价放在左端、最高价放在右端，看最后收盘价靠哪一侧。
                例如最低10元、最高20元，当前12元，就在区间的20%处，比较靠近低点。
              </p>
              <p>区间进度 =（收盘价 − 区间最低价）÷（区间最高价 − 区间最低价）。它不是涨跌幅，也不是估值。20日、60日均线则分别是最近20、60个交易日收盘价的平均值。</p>
              <p>5日动量 =（最后收盘价 ÷ 5个交易日前收盘价 − 1）× 100%。</p>
              <ul>
                <li>低位转强：位置 ≤ 35%，且5日动量 &gt; 0。</li>
                <li>低位承压：位置 ≤ 35%，且5日动量 ≤ 0。</li>
                <li>高位回落：位置 ≥ 75%，且5日动量 &lt; 0。</li>
                <li>高位延续：位置 ≥ 75%，且5日动量 ≥ 0。</li>
                <li>其余为中位观察，少于60条有效日线则不计算。</li>
              </ul>
              <p>
                阈值为固定观察规则，未经收益验证。没有资金流数据时不推断资金流入/流出，不因低位信号自动推荐买入。日线缓存失效的板块不进入散点图。
              </p>
            </div>
          ) : (
            <SectorDetail
              sector={sectors.find((s) => s.id === sectorId)}
              quote={quotes[sectorById(sectorId)?.code]}
              items={news.items.filter(
                (n) =>
                  n.tags.includes(sectorById(sectorId)?.name) ||
                  sectorById(sectorId)?.keywords.some((k) =>
                    n.title.includes(k),
                  ),
              )}
              watch={data.watch.includes(sectorId)}
              onWatch={() => toggleWatch(sectorId)}
              onReview={() => {
                const s = sectorById(sectorId);
                setSectorId(null);
                openReview({content: `${s.name} · 行业复盘\n`});
              }}
            />
          )}
        </Modal>
      )}
      {holdingCode && (
        <Modal
          title={`${data.holdings.find((h) => h.code === holdingCode)?.name} · 持有跟踪`}
          onClose={() => setHoldingCode(null)}
        >
          {(() => {
            const h = p.rows.find((h) => h.code === holdingCode);
            if (!h) return null;
            return (
              <div className="holding-detail">
                <div className="detail-price">
                  <b className="numeric">{number(h.quote?.price, 3)} <small>{h.currency}</small></b>
                  <span className={tone(h.quote?.change)}>
                    {pct(h.quote?.change)}
                  </span>
                  <a href={quoteURL(h.code)} target="_blank" rel="noreferrer">
                    原始行情 <ExternalLink size={14} />
                  </a>
                </div>
                <p className="muted">
                  报价时间 {fmtTime(h.quote?.time)} · 腾讯财经
                </p>
                <div className="notice">
                  <ShieldCheck size={18} />
                  {sectorById(h.sector)?.risk || "该证券尚未指定行业分类。"}
                </div>
                <SignalDetail {...signalProps(h)} />
                <h3>每日量价</h3>
                <VolumePrice holdings={[h]} reports={volumeReports} busy={busy} error={errors.volumeTransport} />
                <h3>关联报道</h3>
                {newsList(relatedNews(h), 4)}
                {!relatedNews(h).length && (
                  <Empty title="本次检索暂无匹配报道" />
                )}
                <div className="modal-actions">
                  <Btn
                    icon={Trash2}
                    className="danger-text"
                    onClick={() => {
                      if (confirm(`移除${h.name}的持仓记录${workspace ? '，并同步到其他设备' : ''}？`)) {
                        patch("holdings", (rows) =>
                          rows.filter((r) => r.code !== h.code),
                        );
                        setHoldingCode(null);
                      }
                    }}
                  >
                    移除
                  </Btn>
                  <Btn
                    icon={ListChecks}
                    className="primary"
                    onClick={() => {
                      setHoldingCode(null);
                      openReview({content: `${h.name} · 持有复盘\n`});
                    }}
                  >
                    记录复盘
                  </Btn>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
      {settingsOpen && (
        <SettingsModal
          workspace={workspace}
          data={data}
          lastAttempt={lastAttempt}
          market={market}
          onClose={() => setSettingsOpen(false)}
          onSettings={(s) => patch("settings", s)}
          onRestore={(d) => {
            setData(d);
            setSettingsOpen(false);
            notify(workspace ? '备份已恢复，正在同步到账户' : '本地备份已恢复');
          }}
        />
      )}
      {toast && (
        <div role="status" className="toast">
          <CheckCircle2 size={18} />
          {toast}
        </div>
      )}
    </div>
  );
}

function PortfolioValue({ portfolio, field }) {
  if (!portfolio.groups.length) return '—';
  return <span className={`currency-values ${portfolio.groups.length > 1 ? 'multiple' : ''}`}>{portfolio.groups.map(group => <span key={group.currency} className={field === 'total' ? '' : tone(group[field])}><small>{group.currency}</small> {number(group[field])}</span>)}</span>;
}

function Metric({ label, value, meta, icon: Icon, color = "" }) {
  return (
    <div className="metric">
      <div className="row-between">
        <span>{label}</span>
        <Icon size={17} />
      </div>
      <strong className={`numeric ${color}`}>{value}</strong>
      <small>{meta}</small>
    </div>
  );
}

function ImportModal({ holdings, quotes, onClose, onImport }) {
  const [tab, setTab] = useState("截图识别"),
    [rows, setRows] = useState(
      holdings.length ? holdings.map((h) => ({ ...h })) : [emptyRow()],
    ),
    [replace, setReplace] = useState(false),
    [busy, setBusy] = useState(false),
    [ocrProgress, setOcrProgress] = useState(''),
    [error, setError] = useState(""),
    [ocr, setOcr] = useState(null),
    [preview, setPreview] = useState(null);
  const fileRef = useRef(),
    csvRef = useRef(),
    urlRef = useRef(),
    abortRef = useRef(),
    activeRef = useRef(true);
  useEffect(
    () => () => {
      activeRef.current = false;
      abortRef.current?.abort();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );
  const runOCR = useCallback(
    async (file) => {
      if (!file || busy) return;
      if (!/^image\//.test(file.type) || file.size > 12 * 1024 * 1024) {
        setError("请选择12MB以内的图片");
        return;
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(file);
      setPreview(urlRef.current);
      setBusy(true);
      setError("");
      setOcr(null);
      setOcrProgress(browserOCR ? '正在加载本地识别引擎' : '本机OCR识别中…');
      abortRef.current = new AbortController();
      try {
        let result;
        if (browserOCR) {
          const { recognizeInBrowser } = await import('./browser-ocr.js');
          result = await recognizeInBrowser(file, text => activeRef.current && setOcrProgress(text), abortRef.current.signal);
        } else {
          const form = new FormData();
          form.append("image", file);
          const response = await fetch(appURL('/api/ocr'), {
            method: "POST", body: form,
            signal: AbortSignal.any([abortRef.current.signal, AbortSignal.timeout(50000)]),
          });
          result = await response.json();
          if (!response.ok) throw new Error(result.error);
        }
        if (!activeRef.current) return;
        setOcr(result);
        let parsed = extractTHSHoldings(result.text, result.lines);
        const names=[...new Set(parsed.map(row=>row.name).filter(Boolean))];
        if(names.length){
          setOcrProgress('已识别名称与数值，正在联网查询证券代码');
          try{
            const lookup=await post('/api/securities/resolve',{names},60000);
            if(!activeRef.current)return;
            parsed=parsed.map(row=>{
              const info=lookup.items.find(item=>item.query===row.name);
              const matched = matchOCRSecurity(row, info, row.marketHint || 'auto');
              return {...matched, sector:sectorForCode(matched.code)?.id || row.sector};
            });
          }catch{parsed=parsed.map(row=>({...row,lookupStatus:'error'}));}
        }
        setRows(parsed.length ? parsed : [emptyRow()]);
        if (!parsed.length) setError("未识别到持仓名称，请裁剪到完整持仓列表后重试。");
      } catch (e) {
        if (activeRef.current) setError(e.message);
      } finally {
        if (activeRef.current) setBusy(false);
      }
    },
    [busy, quotes],
  );
  useEffect(() => {
    const paste = (e) => {
      const image = [...(e.clipboardData?.files || [])].find((f) =>
        f.type.startsWith("image/"),
      );
      if (image) {
        e.preventDefault();
        setTab("截图识别");
        runOCR(image);
      }
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [runOCR]);
  function update(i, key, value) {
    setRows((prev) =>
      prev.map((r, j) => {
        if (i !== j) return r;
        const next = { ...r, [key]: value };
        if (key === "code") {
          const code = normalizeCode(value),
            q = quotes[code];
          if (q) next.name = q.name;
          const s = sectorForCode(code);
          if (s) next.sector = s.id;
        }
        return next;
      }),
    );
  }
  async function parseCSV(file) {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setError("CSV不能超过1MB");
      return;
    }
    const text = await file.text();
    const result = Papa.parse(text, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.trim().replace(/^\uFEFF/, ""),
    });
    if (result.errors.length) {
      setError("CSV格式异常，请检查列数和引号");
      return;
    }
    const records = result.data.map((r) => ({
      code: r["代码"] || r.code || "",
      name: r["名称"] || r.name || "",
      quantity: r["数量"] || r.quantity || "",
      cost: r["成本"] ?? r.cost ?? "",
      sector:
        SECTORS.find((s) => s.name === r["行业"] || s.id === r.sector)?.id ||
        sectorForCode(normalizeCode(r["代码"] || r.code))?.id ||
        "other",
    }));
    setRows(records.length ? records : [emptyRow()]);
    setError("");
  }
  function submit() {
    const invalid = rows
      .map((r, i) => ({ message: validateHolding(r), i }))
      .find((x) => x.message);
    if (invalid) {
      setError(`第${invalid.i + 1}行：${invalid.message}`);
      return;
    }
    if (rows.length > 80) {
      setError("最多支持80条持仓");
      return;
    }
    if (new Set(rows.map((r) => normalizeCode(r.code))).size !== rows.length) {
      setError("存在重复代码，请合并后再导入");
      return;
    }
    onImport(rows.map(cleanHolding), replace);
  }
  return (
    <Modal title="导入 / 编辑持仓" wide onClose={onClose}>
      <div className="modal-body">
        <div className="tabs">
          {["截图识别", "手动录入", "CSV导入"].map((t) => (
            <button
              key={t}
              className={tab === t ? "active" : ""}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === "截图识别" && (
          <>
            <div
              className="upload-zone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                runOCR(e.dataTransfer.files[0]);
              }}
            >
              <div>
                {preview ? (
                  <img src={preview} alt="仅在本机处理的持仓截图" />
                ) : (
                  <ScanLine size={32} />
                )}
                <strong>{busy ? ocrProgress : "持仓截图"}</strong>
                <span>{browserOCR ? 'PNG / JPG' : 'PNG / JPG / HEIC'} · 最大12MB · 支持粘贴</span>
                <Btn
                  icon={busy ? Loader2 : ImagePlus}
                  disabled={busy}
                  onClick={() => fileRef.current.click()}
                >
                  选择截图
                </Btn>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => runOCR(e.target.files[0])}
                />
              </div>
            </div>
            <div className="privacy-line">
              <ShieldCheck size={14} />{" "}
              {browserOCR ? '截图在浏览器识别，不上传原图；名称用于查询代码，确认后的持仓数量和成本同步到你的账户。' : '本机OCR识别；仅证券名称用于联网查代码，不发送数量和成本。'}
            </div>
            {ocr && (
              <details>
                <summary>
                  识别原文 · {ocr.lines.length}行 · {ocr.engine || 'Apple Vision'}
                </summary>
                <pre className="ocr-text">{ocr.text || "未识别出文字"}</pre>
                <p className="small-text muted">
                  识别结果仅在当前浏览器内存中处理。
                </p>
              </details>
            )}
          </>
        )}
        {tab === "CSV导入" && (
          <div className="csv-actions">
            <Btn icon={Upload} onClick={() => csvRef.current.click()}>
              选择CSV
            </Btn>
            <Btn
              icon={Download}
              onClick={() =>
                download(
                  "持仓模板.csv",
                  "\uFEFF代码,名称,数量,成本,行业\n512480,半导体ETF,1000,0.800,半导体\n",
                  "text/csv;charset=utf-8",
                )
              }
            >
              下载模板
            </Btn>
            <input
              ref={csvRef}
              hidden
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => parseCSV(e.target.files[0])}
            />
          </div>
        )}
        <div className="row-between import-title">
          <h3>
            待确认持仓 <span className="muted">{rows.length}</span>
          </h3>
          <Btn
            icon={Plus}
            title="增加一行"
            disabled={busy || rows.length >= 80}
            onClick={() => {
              setRows((r) => [...r, emptyRow()]);
            }}
          />
        </div>
        <div className="table-wrap">
          <table className="import-table">
            <thead>
              <tr>
                <th>代码</th>
                <th>名称</th>
                <th>数量</th>
                <th>成本价</th>
                <th>行业</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    <input
                      aria-label={`代码${i + 1}`}
                      aria-invalid={!!ocr && !normalizeCode(r.code)}
                      value={r.code}
                      placeholder="512480 / 00700"
                      onChange={(e) => update(i, "code", e.target.value)}
                    />
                    {!!r.candidates?.length && !r.code && <select aria-label={`匹配证券${i+1}`} value="" onChange={e=>{
                      const candidate=r.candidates.find(c=>c.code===e.target.value);
                      if(candidate)setRows(rows=>rows.map((v,j)=>j===i?{...v,code:candidate.code,name:candidate.name,sector:sectorForCode(candidate.code)?.id||v.sector,lookupStatus:'confirmed'}:v));
                    }}><option value="">请选择市场与证券</option>{r.candidates.map(c=><option key={c.code} value={c.code}>{marketLabel(c.code)} · {c.name} {c.code.slice(2)}</option>)}</select>}
                    {r.lookupStatus==='exact' && <small className="muted">名称已联网匹配</small>}
                    {r.lookupStatus==='missing' && !r.code && <small className="form-error">名称未匹配，请校正</small>}
                    {r.lookupStatus==='error' && <small className="form-error">代码查询失败，可手填</small>}
                  </td>
                  <td>
                    <input
                      aria-label={`名称${i + 1}`}
                      aria-invalid={!!ocr && !r.name.trim()}
                      value={r.name}
                      placeholder="证券名称"
                      onChange={(e) => update(i, "name", e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`数量${i + 1}`}
                      aria-invalid={!!ocr && !(numeric(r.quantity) > 0)}
                      inputMode="numeric"
                      type="number"
                      min="1"
                      step="1"
                      value={r.quantity}
                      placeholder="待确认"
                      onChange={(e) => update(i, "quantity", e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`成本${i + 1}`}
                      aria-invalid={!!ocr && (numeric(r.cost) === null || numeric(r.cost) < 0)}
                      inputMode="decimal"
                      type="number"
                      min="0"
                      step="0.001"
                      value={r.cost}
                      placeholder="待确认"
                      onChange={(e) => update(i, "cost", e.target.value)}
                    />
                    {normalizeCode(r.code) && <small className="muted">{quotes[normalizeCode(r.code)]?.currency || currencyForCode(normalizeCode(r.code))} / 股或份</small>}
                  </td>
                  <td>
                    <select
                      aria-label={`行业${i + 1}`}
                      value={r.sector}
                      onChange={(e) => update(i, "sector", e.target.value)}
                    >
                      <option value="other">未分类</option>
                      {SECTORS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <Btn
                      icon={Trash2}
                      title={`移除第${i + 1}行`}
                      disabled={rows.length === 1 || busy}
                      onClick={() => {
                        setRows((r) => r.filter((_, j) => i !== j));
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="import-options">
          <label>
            <input
              type="radio"
              name="importmode"
              checked={!replace}
              onChange={() => setReplace(false)}
            />{" "}
            合并，更新同代码持仓
          </label>
          <label>
            <input
              type="radio"
              name="importmode"
              checked={replace}
              onChange={() => setReplace(true)}
            />{" "}
            替换全部持仓
          </label>
        </div>
        {ocr && <p className="ocr-status" role="status">{rows.some(r => validateHolding(r))
          ? "部分字段未能可靠识别，请补齐标注字段。"
          : `已自动填入${rows.length}条持仓，待确认。`}</p>}
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Btn onClick={onClose}>取消</Btn>
          <Btn
            icon={Check}
            className="primary"
            disabled={busy || rows.some(r => !!validateHolding(r))}
            onClick={submit}
          >
            确认保存持仓
          </Btn>
        </div>
      </div>
    </Modal>
  );
}





function SectorDetail({
  sector: s,
  quote: q,
  items,
  watch,
  onWatch,
  onReview,
}) {
  return (
    <div className="modal-body sector-detail">
      <div className="row-between">
        <div>
          <Tag className={s.historyStale ? "amber" : "blue"}>
            {s.historyStale ? "日线缓存待更新" : s.signal}
          </Tag>
          <h3>
            {q?.name || s.name + "ETF"}{" "}
            <small className="muted">{s.code.slice(2)}</small>
          </h3>
        </div>
        <Btn
          icon={Bookmark}
          className={watch ? "selected" : ""}
          title={watch ? "取消行业自选" : "加入行业自选"}
          onClick={onWatch}
        />
      </div>
      <div className="detail-price">
        <b>{number(q?.price, 3)}</b>
        <span className={tone(q?.change)}>{pct(q?.change)}</span>
        <small>{fmtTime(q?.time)}</small>
      </div>
      {s.history.length ? (
        <PriceChart sector={s} />
      ) : (
        <Empty title="历史行情暂缺" />
      )}
      <div className="detail-stats">
        <div>
          <small>近60日区间高低</small>
          <b>{rangeLabel(s.position)}</b>
          <small>低点 {number(s.low, 3)} · 高点 {number(s.high, 3)}</small>
        </div>
        <div>
          <small>近5日涨跌</small>
          <b className={tone(s.momentum)}>{pct(s.momentum)}</b>
        </div>
        <div>
          <small>日线截至</small>
          <b>{s.date || "—"}</b>
        </div>
      </div>
      <div className="notice warning">
        <ShieldCheck size={17} />
        {s.risk}
      </div>
      <h3>典型公司</h3>
      <div className="companies">
        {s.companies.map(([name, code]) => (
          <a key={code} href={quoteURL(code)} target="_blank" rel="noreferrer">
            <span>
              {name}
              <small>{code.slice(2)}</small>
            </span>
            <ExternalLink size={15} />
          </a>
        ))}
      </div>
      <p className="small-text muted">
        仅为行业示例，并非当前基金成分名单或个股买入建议。
      </p>
      <h3>公开观点与新闻</h3>
      {items.slice(0, 4).map((n) => (
        <a
          className="detail-news"
          key={n.id}
          href={n.url}
          target="_blank"
          rel="noreferrer"
        >
          <span>
            {n.title}
            <small>
              {n.publisher} ·{" "}
              {n.dateOnly ? n.publishedAt : fmtTime(n.publishedAt)}
            </small>
          </span>
          <ArrowUpRight size={15} />
        </a>
      ))}
      {!items.length && (
        <p className="muted">暂无匹配报道。关注该行业后会纳入资讯检索。</p>
      )}
      <div className="source-links">
        <a href={quoteURL(s.code)} target="_blank" rel="noreferrer">
          腾讯财经行情 <ExternalLink size={12} />
        </a>
        <a href={fundURL(s.code)} target="_blank" rel="noreferrer">
          基金资料与公告 <ExternalLink size={12} />
        </a>
      </div>
      <div className="modal-actions">
        <Btn icon={History} className="primary" onClick={onReview}>
          记录行业复盘
        </Btn>
      </div>
    </div>
  );
}



function SettingsModal({
  workspace,
  data,
  onSettings,
  onClose,
  onRestore,
  lastAttempt,
  market,
}) {
  const restoreRef = useRef(),
    [error, setError] = useState("");
  async function restore(file) {
    if (!file) return;
    try {
      if (file.size > 5e6) throw new Error("备份不能超过5MB");
      const d = JSON.parse(await file.text());
      if (!validateBackup(d))
        throw new Error("备份结构或字段无效");
      if (confirm(workspace ? '用此备份替换账户持仓和复盘？修改将同步到其他设备，服务器会保留上一版本。' : '用此备份替换本浏览器的持仓和复盘记录？'))
        onRestore({ ...fresh(), ...d });
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <Modal title="数据与设置" onClose={onClose}>
      <div className="modal-body settings">
        {workspace && <div className="account-settings">
          <h3>账户 · {workspace.username}</h3>
          <p>{workspace.status} · 最近保存：{fmtTime(workspace.updatedAt)}</p>
          <div className="actions"><Btn icon={Cloud} onClick={workspace.retry}>立即同步</Btn><Btn icon={LogOut} onClick={workspace.logout}>退出登录</Btn></div>
        </div>}
        <h3>刷新与风险观察</h3>
        <label className="check-row">
          <input
            type="checkbox"
            checked={data.settings.auto}
            onChange={(e) =>
              onSettings({ ...data.settings, auto: e.target.checked })
            }
          />{" "}
          每30分钟刷新行情与新闻
        </label>
        <label className="setting-row">
          单一证券集中度阈值
          <input
            type="number"
            min="5"
            max="100"
            value={data.settings.concentration}
            onChange={(e) => {
              const value = Number(e.target.value);
              if (value >= 5 && value <= 100)
                onSettings({ ...data.settings, concentration: value });
            }}
          />{" "}
          %
        </label>
        <p className="small-text muted">
          自动刷新仅在页面打开时运行。系统休眠或浏览器后台冻结后，回到页面会补刷新；不是后台定时服务。
        </p>
        <h3>{workspace ? '账户数据与备份' : '本地数据'}</h3>
        <p>
          {workspace ? '持仓、数量、成本、复盘、收藏和设置保存到本站服务器，同一账号跨设备同步；本浏览器保留缓存与未同步修改。' : '持仓和复盘保存在当前浏览器。'}截图只在本机内存中识别，证券名称用于联网查询代码；语音可能由浏览器服务商处理，本站不保存录音。旧版历史数据仍随备份保留。
        </p>
        <p className="small-text muted">
          为了检索行情和资讯，{browserOCR ? '本站服务器会接收并转发查询：' : ''}向腾讯财经发送证券代码，向东方财富发送持仓名称与行业关键词；不会向行情和资讯供应商发送数量、成本、账户资产或截图。
        </p>
        <div className="actions">
          <Btn
            icon={Download}
            onClick={() =>
              download(
                `持仓备份-${today()}.json`,
                JSON.stringify(data, null, 2),
              )
            }
          >
            导出备份
          </Btn>
          <Btn icon={Upload} onClick={() => restoreRef.current.click()}>
            恢复备份
          </Btn>
          <input
            hidden
            ref={restoreRef}
            type="file"
            accept=".json"
            onChange={(e) => restore(e.target.files[0])}
          />
        </div>
        {error && <p className="form-error">{error}</p>}
        <h3>数据状态</h3>
        <dl>
          <dt>最近刷新请求</dt>
          <dd>{fmtTime(lastAttempt)}</dd>
          <dt>行情最近成功采集</dt>
          <dd>{fmtTime(market?.fetchedAt)}</dd>
          <dt>行情状态</dt>
          <dd>{!market ? "未获取" : market.stale ? "使用缓存" : "已获取"}</dd>
          <dt>网络范围</dt>
          <dd>{browserOCR ? 'HTTPS · 密码保护的小范围试用' : '127.0.0.1 · 仅本机'}</dd>
        </dl>
        <p className="small-text muted">
          公共数据源无服务保证，不具备商用授权承诺。扩大试用前需接入获授权数据、账户隔离与访问控制，并审查投资咨询和营销边界。个人试用并不自动免除合规责任。
        </p>
      </div>
    </Modal>
  );
}
