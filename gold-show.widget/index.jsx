export const refreshFrequency = 300000;

export const command = "./gold-show.widget/run.sh";

// Card width minus its horizontal padding, so the sparkline never has to be scaled.
const SPARK_WIDTH = 284;
const SPARK_HEIGHT = 40;
const SPARK_INSET = 5;
const MINUS = "−";
const EMPTY = "—";

const priceFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const fxFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

function toFinite(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function emptyData() {
  return {
    status: "unavailable",
    cnyPerGram: null,
    goldUsdPerOz: null,
    usdCny: null,
    source: null,
    fetchedAt: null,
    cacheAgeMs: null,
    trend24h: null,
    series: [],
  };
}

function parseOutput(output) {
  try {
    const data = { ...emptyData(), ...JSON.parse(output) };
    return {
      ...data,
      status: ["live", "cached", "expired", "unavailable"].includes(data.status)
        ? data.status
        : "unavailable",
      series: Array.isArray(data.series) ? data.series : [],
    };
  } catch {
    return emptyData();
  }
}

function formatNumber(value, formatter) {
  const number = toFinite(value);
  return number === null ? EMPTY : formatter.format(number);
}

function formatUsd(value) {
  const number = toFinite(value);
  return number === null ? EMPTY : `$${priceFormatter.format(number)}`;
}

/** Splits "1,234.56" into a heavy integer part and a lighter fraction part. */
function splitPrice(value) {
  const number = toFinite(value);
  if (number === null) return { integer: EMPTY, fraction: "", empty: true };

  const parts = priceFormatter.formatToParts(number);
  const decimal = parts.findIndex((part) => part.type === "decimal");
  const join = (list) => list.map((part) => part.value).join("");
  return {
    integer: join(decimal === -1 ? parts : parts.slice(0, decimal)),
    fraction: decimal === -1 ? "" : join(parts.slice(decimal)),
    empty: false,
  };
}

function formatTime(value) {
  const date = new Date(value ?? NaN);
  if (Number.isNaN(date.getTime())) return "--:--";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatAge(value) {
  const ageMs = toFinite(value);
  if (ageMs === null) return "未知时间";

  const minutes = Math.max(0, Math.floor(ageMs / 60000));
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function statusMeta(data) {
  switch (data.status) {
    case "cached":
      return { tone: "cached", text: `缓存 · ${formatAge(data.cacheAgeMs)}` };
    case "expired":
      return { tone: "expired", text: `已过期 · ${formatAge(data.cacheAgeMs)}` };
    case "unavailable":
      return { tone: "unavailable", text: "暂不可用" };
    default:
      return { tone: "live", text: formatTime(data.fetchedAt) };
  }
}

function trendMeta(data) {
  if (toFinite(data.cnyPerGram) === null) {
    return { tone: "idle", label: "等待数据", change: EMPTY };
  }

  const change = toFinite(data.trend24h?.absoluteChange);
  const percent = toFinite(data.trend24h?.percentChange);
  if (change === null || percent === null) {
    return { tone: "idle", label: "24h 收集中", change: EMPTY };
  }

  const tone = change > 0 ? "up" : change < 0 ? "down" : "flat";
  const arrow = tone === "up" ? "▲ " : tone === "down" ? "▼ " : "";
  const sign = tone === "up" ? "+" : tone === "down" ? MINUS : "";
  return {
    tone,
    label: `${arrow}${priceFormatter.format(Math.abs(percent))}%`,
    change: `${sign}¥${priceFormatter.format(Math.abs(change))}`,
  };
}

/** Maps the 24h samples onto the sparkline box; null when there is nothing to draw. */
function sparkGeometry(series, referencePrice) {
  const values = series.map((sample) => toFinite(sample?.cnyPerGram)).filter((value) => value !== null);
  if (values.length < 2) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const usableWidth = SPARK_WIDTH - SPARK_INSET;
  const usableHeight = SPARK_HEIGHT - SPARK_INSET * 2;
  const x = (index) => (index / (values.length - 1)) * usableWidth;
  const y = (value) => (max === min
    ? SPARK_HEIGHT / 2
    : SPARK_INSET + (1 - (value - min) / (max - min)) * usableHeight);

  const line = values
    .map((value, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(value).toFixed(1)}`)
    .join(" ");
  const reference = toFinite(referencePrice);

  return {
    line,
    area: `${line} L${usableWidth},${SPARK_HEIGHT} L0,${SPARK_HEIGHT} Z`,
    lastX: usableWidth,
    lastY: y(values[values.length - 1]),
    baseline: reference !== null && reference >= min && reference <= max ? y(reference) : null,
  };
}

const Sparkline = ({ series, referencePrice, tone }) => {
  const geometry = sparkGeometry(series, referencePrice);

  return (
    <div className={`spark tone-${tone}`}>
      <svg width={SPARK_WIDTH} height={SPARK_HEIGHT} viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}>
        {geometry ? (
          <g>
            <defs>
              <linearGradient id="gold-show-spark" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={geometry.area} fill="url(#gold-show-spark)" />
            {geometry.baseline === null ? null : (
              <line
                className="spark-baseline"
                x1="0"
                y1={geometry.baseline}
                x2={SPARK_WIDTH}
                y2={geometry.baseline}
              />
            )}
            <path className="spark-line" d={geometry.line} fill="none" />
            <circle className="spark-head" cx={geometry.lastX} cy={geometry.lastY} r="2.4" />
          </g>
        ) : (
          <line className="spark-empty" x1="0" y1={SPARK_HEIGHT / 2} x2={SPARK_WIDTH} y2={SPARK_HEIGHT / 2} />
        )}
      </svg>
    </div>
  );
};

export const render = ({ output }) => {
  const data = parseOutput(output);
  const status = statusMeta(data);
  const trend = trendMeta(data);
  const price = splitPrice(data.cnyPerGram);

  return (
    <div className={`card state-${data.status}`}>
      <div className="head">
        <div className="title">
          <span className="name">黄金参考价</span>
          <span className="source">{data.source || "等待数据"}</span>
        </div>
        <div className={`status tone-${status.tone}`}>
          <span className="dot" />
          {status.text}
        </div>
      </div>

      <div className="quote">
        <div className="price">
          <span className="symbol">¥</span>
          <span className={price.empty ? "integer empty" : "integer"}>{price.integer}</span>
          <span className="fraction">{price.fraction}</span>
          <span className="unit">/克</span>
        </div>
        <div className={`chip tone-${trend.tone}`}>{trend.label}</div>
      </div>

      <Sparkline
        series={data.series}
        referencePrice={data.trend24h?.referencePrice}
        tone={trend.tone}
      />

      <div className="facts">
        <div className="fact">
          <span className="label">24h 变化</span>
          <span className={`value tone-${trend.tone}`}>{trend.change}</span>
        </div>
        <div className="fact center">
          <span className="label">XAU/USD</span>
          <span className="value">{formatUsd(data.goldUsdPerOz)}</span>
        </div>
        <div className="fact end">
          <span className="label">USD/CNY</span>
          <span className="value">{formatNumber(data.usdCny, fxFormatter)}</span>
        </div>
      </div>
    </div>
  );
};

export const className = `
  right: 24px;
  top: 72px;
  width: 320px;
  z-index: 20;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif;
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;

  --surface: rgba(253, 251, 246, 0.86);
  --edge: rgba(58, 47, 28, 0.11);
  --gloss: rgba(255, 255, 255, 0.55);
  --hairline: rgba(58, 47, 28, 0.09);
  --ink: #16140f;
  --ink-strong: rgba(22, 20, 15, 0.78);
  --ink-muted: rgba(22, 20, 15, 0.52);
  --ink-faint: rgba(22, 20, 15, 0.36);
  --up: #c0483a;
  --down: #22795c;
  --gold: #b08a3e;
  --amber: #a97d1f;
  --alert: #a3564c;
  --shadow: 0 14px 32px rgba(32, 25, 14, 0.14), 0 2px 6px rgba(32, 25, 14, 0.07);

  .card {
    box-sizing: border-box;
    width: 320px;
    padding: 15px 18px 14px;
    overflow: hidden;
    border: 1px solid var(--edge);
    border-radius: 18px;
    background: var(--surface);
    -webkit-backdrop-filter: blur(26px) saturate(1.4);
    box-shadow: var(--shadow), inset 0 1px 0 var(--gloss);
    color: var(--ink);
  }

  .head,
  .status,
  .quote,
  .price {
    display: flex;
    align-items: center;
  }

  .head {
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }

  .title {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    overflow: hidden;
    color: var(--ink-strong);
    font-size: 12px;
    font-weight: 650;
    line-height: 1.3;
    white-space: nowrap;
  }

  .name {
    flex: 0 0 auto;
  }

  .source {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--ink-faint);
    font-size: 11px;
    font-weight: 520;
    text-overflow: ellipsis;
  }

  .status {
    flex: 0 0 auto;
    gap: 5px;
    color: var(--ink-muted);
    font-size: 11px;
    font-weight: 560;
    line-height: 1.3;
    white-space: nowrap;
  }

  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    box-shadow: 0 0 0 3px var(--halo);
  }

  .status.tone-live .dot {
    color: var(--gold);
    --halo: rgba(176, 138, 62, 0.16);
  }

  .status.tone-cached,
  .status.tone-expired {
    color: var(--amber);
    --halo: rgba(169, 125, 31, 0.16);
  }

  .status.tone-unavailable {
    color: var(--alert);
    --halo: rgba(163, 86, 76, 0.16);
  }

  .quote {
    justify-content: space-between;
    gap: 10px;
    margin-top: 9px;
  }

  .price {
    align-items: baseline;
    gap: 1px;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
  }

  .symbol {
    margin-right: 2px;
    color: var(--ink-muted);
    font-size: 19px;
    font-weight: 620;
  }

  .integer {
    font-size: 39px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.028em;
  }

  .integer.empty {
    color: var(--ink-faint);
    font-weight: 600;
    letter-spacing: 0;
  }

  .fraction {
    color: var(--ink-strong);
    font-size: 22px;
    font-weight: 640;
    letter-spacing: -0.02em;
  }

  .unit {
    margin-left: 4px;
    color: var(--ink-faint);
    font-size: 12px;
    font-weight: 600;
  }

  .chip {
    flex: 0 0 auto;
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(22, 20, 15, 0.06);
    color: var(--ink-muted);
    font-size: 11.5px;
    font-weight: 650;
    line-height: 1.35;
    white-space: nowrap;
  }

  .chip.tone-up {
    background: rgba(192, 72, 58, 0.12);
    color: var(--up);
  }

  .chip.tone-down {
    background: rgba(34, 121, 92, 0.12);
    color: var(--down);
  }

  .spark {
    height: ${SPARK_HEIGHT}px;
    margin-top: 8px;
    color: var(--ink-faint);
  }

  .spark.tone-up {
    color: var(--up);
  }

  .spark.tone-down {
    color: var(--down);
  }

  .spark svg {
    display: block;
    overflow: visible;
  }

  .spark-line {
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .spark-head {
    fill: currentColor;
    stroke: var(--surface);
    stroke-width: 1.6;
  }

  .spark-baseline {
    stroke: currentColor;
    stroke-width: 1;
    stroke-dasharray: 2 4;
    opacity: 0.3;
  }

  .spark-empty {
    stroke: currentColor;
    stroke-width: 1;
    stroke-dasharray: 2 4;
    opacity: 0.45;
  }

  .facts {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-top: 9px;
    padding-top: 10px;
    border-top: 1px solid var(--hairline);
  }

  .fact {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .fact.center {
    align-items: center;
  }

  .fact.end {
    align-items: flex-end;
  }

  .label {
    color: var(--ink-faint);
    font-size: 10px;
    font-weight: 560;
    line-height: 1;
    letter-spacing: 0.02em;
  }

  .value {
    max-width: 100%;
    overflow: hidden;
    color: var(--ink-strong);
    font-size: 12px;
    font-weight: 650;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .value.tone-up {
    color: var(--up);
  }

  .value.tone-down {
    color: var(--down);
  }

  .state-expired .quote,
  .state-expired .spark,
  .state-expired .facts {
    opacity: 0.6;
  }

  @media (prefers-color-scheme: dark) {
    --surface: rgba(27, 26, 24, 0.82);
    --edge: rgba(255, 240, 210, 0.10);
    --gloss: rgba(255, 250, 240, 0.07);
    --hairline: rgba(255, 240, 210, 0.10);
    --ink: #f5f1e9;
    --ink-strong: rgba(245, 241, 233, 0.80);
    --ink-muted: rgba(245, 241, 233, 0.56);
    --ink-faint: rgba(245, 241, 233, 0.40);
    --up: #e2806c;
    --down: #63bd97;
    --gold: #cba75f;
    --amber: #d3a64a;
    --alert: #d78b7e;
    --shadow: 0 16px 36px rgba(0, 0, 0, 0.34), 0 2px 8px rgba(0, 0, 0, 0.20);

    .chip {
      background: rgba(245, 241, 233, 0.08);
    }

    .chip.tone-up {
      background: rgba(226, 128, 108, 0.16);
    }

    .chip.tone-down {
      background: rgba(99, 189, 151, 0.16);
    }
  }
`;
