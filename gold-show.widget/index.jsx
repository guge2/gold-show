export const refreshFrequency = 300000;

export const command = "./gold-show.widget/run.sh";

const priceFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const goldFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const fxFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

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
  };
}

function parseOutput(output) {
  try {
    const data = JSON.parse(output);
    const legacyStatus = typeof data.stale === "boolean"
      ? (data.stale ? "cached" : "live")
      : "unavailable";
    const status = ["live", "cached", "expired", "unavailable"].includes(data.status)
      ? data.status
      : legacyStatus;
    return {
      ...emptyData(),
      ...data,
      status,
    };
  } catch {
    return emptyData();
  }
}

function formatNumber(value, formatter) {
  if (value === null || value === undefined || value === "") return "--";
  if (!Number.isFinite(Number(value))) return "--";
  return formatter.format(Number(value));
}

function formatTime(value) {
  if (!value) return "--:--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--";
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatAge(value) {
  if (!Number.isFinite(Number(value))) return "未知时间";
  const minutes = Math.max(0, Math.floor(Number(value) / 60000));
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function statusMeta(data) {
  switch (data.status) {
    case "cached":
      return { className: "cached", text: `缓存 · ${formatAge(data.cacheAgeMs)}` };
    case "expired":
      return { className: "expired", text: `已过期 · ${formatAge(data.cacheAgeMs)}` };
    case "unavailable":
      return { className: "unavailable", text: "暂不可用" };
    default:
      return { className: "live", text: formatTime(data.fetchedAt) };
  }
}

function trendMeta(data) {
  if (data.cnyPerGram === null
    || data.cnyPerGram === undefined
    || !Number.isFinite(Number(data.cnyPerGram))) {
    return { className: "collecting", text: "等待有效报价" };
  }

  const trend = data.trend24h;
  if (!trend
    || !Number.isFinite(Number(trend.absoluteChange))
    || !Number.isFinite(Number(trend.percentChange))) {
    return { className: "collecting", text: "24h 趋势收集中" };
  }

  const change = Number(trend.absoluteChange);
  const percent = Number(trend.percentChange);
  if (change === 0) {
    return { className: "flat", text: `— ¥0.00 · 0.00% / 24h` };
  }

  const direction = change > 0 ? "up" : "down";
  const arrow = change > 0 ? "↑" : "↓";
  return {
    className: direction,
    text: `${arrow} ¥${priceFormatter.format(Math.abs(change))} · ${fxFormatter.format(Math.abs(percent))}% / 24h`,
  };
}

export const render = ({ output }) => {
  const data = parseOutput(output);
  const status = statusMeta(data);
  const trend = trendMeta(data);
  const cardClass = `gold-card state-${data.status}`;

  return (
    <div className={cardClass}>
      <div className="header-row">
        <div className="heading">
          <span>黄金参考价</span>
          <span className="source">{`· ${data.source || "等待数据"}`}</span>
        </div>
        <div className={`status ${status.className}`}>
          <span className="status-dot" />
          <span>{status.text}</span>
        </div>
      </div>

      <div className="price-row">
        <span className="currency">¥</span>
        <span className="price">{formatNumber(data.cnyPerGram, priceFormatter)}</span>
        <span className="unit">/克</span>
      </div>

      <div className={`trend ${trend.className}`}>{trend.text}</div>

      <div className="metrics">
        <div className="metric">
          <span className="metric-label">XAU/USD</span>
          <strong>${formatNumber(data.goldUsdPerOz, goldFormatter)}/oz</strong>
        </div>
        <div className="metric metric-right">
          <span className="metric-label">USD/CNY</span>
          <strong>{formatNumber(data.usdCny, fxFormatter)}</strong>
        </div>
      </div>
    </div>
  );
};

export const className = `
  right: 24px;
  top: 72px;
  width: 296px;
  z-index: 20;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif;
  color: #201d18;

  .gold-card {
    box-sizing: border-box;
    width: 296px;
    padding: 18px;
    overflow: hidden;
    border: 1px solid rgba(61, 50, 33, 0.11);
    border-radius: 16px;
    background: rgba(250, 248, 243, 0.82);
    -webkit-backdrop-filter: blur(24px) saturate(1.15);
    box-shadow: 0 12px 30px rgba(35, 28, 18, 0.13), 0 2px 8px rgba(35, 28, 18, 0.06);
  }

  .header-row,
  .price-row,
  .status,
  .metrics,
  .metric {
    display: flex;
    align-items: center;
  }

  .header-row {
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }

  .heading {
    min-width: 0;
    overflow: hidden;
    color: rgba(32, 29, 24, 0.76);
    font-size: 12px;
    font-weight: 650;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .source {
    color: rgba(32, 29, 24, 0.46);
    font-weight: 520;
  }

  .status {
    flex: 0 0 auto;
    gap: 5px;
    color: rgba(32, 29, 24, 0.55);
    font-size: 11px;
    font-weight: 560;
    line-height: 1.3;
    white-space: nowrap;
  }

  .status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #b99a57;
    box-shadow: 0 0 0 3px rgba(185, 154, 87, 0.11);
  }

  .status.cached,
  .status.expired {
    color: #866522;
  }

  .status.cached .status-dot,
  .status.expired .status-dot {
    background: #b48324;
    box-shadow: 0 0 0 3px rgba(180, 131, 36, 0.12);
  }

  .status.unavailable {
    color: #8b514a;
  }

  .status.unavailable .status-dot {
    background: #a75f55;
    box-shadow: 0 0 0 3px rgba(167, 95, 85, 0.12);
  }

  .price-row {
    margin-top: 10px;
    align-items: baseline;
    gap: 4px;
    color: #181612;
    font-variant-numeric: tabular-nums;
  }

  .currency {
    font-size: 24px;
    font-weight: 680;
    letter-spacing: -0.02em;
  }

  .price {
    min-width: 0;
    overflow: hidden;
    font-size: 44px;
    font-weight: 730;
    line-height: 0.98;
    letter-spacing: -0.025em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .unit {
    color: rgba(32, 29, 24, 0.48);
    font-size: 14px;
    font-weight: 620;
  }

  .trend {
    min-height: 16px;
    margin-top: 7px;
    font-size: 12px;
    font-weight: 650;
    line-height: 1.35;
    font-variant-numeric: tabular-nums;
  }

  .trend.up {
    color: #b34d40;
  }

  .trend.down {
    color: #2f7860;
  }

  .trend.flat,
  .trend.collecting {
    color: rgba(32, 29, 24, 0.46);
    font-weight: 560;
  }

  .metrics {
    justify-content: space-between;
    gap: 12px;
    margin-top: 11px;
    padding-top: 10px;
    border-top: 1px solid rgba(61, 50, 33, 0.09);
    font-variant-numeric: tabular-nums;
  }

  .metric {
    min-width: 0;
    gap: 6px;
    overflow: hidden;
    white-space: nowrap;
  }

  .metric-right {
    justify-content: flex-end;
  }

  .metric-label {
    color: rgba(32, 29, 24, 0.42);
    font-size: 11px;
    line-height: 1.3;
  }

  .metric strong {
    min-width: 0;
    overflow: hidden;
    color: rgba(32, 29, 24, 0.76);
    font-size: 11px;
    font-weight: 650;
    line-height: 1.3;
    text-overflow: ellipsis;
  }

  .state-expired .price-row,
  .state-expired .trend,
  .state-expired .metrics {
    opacity: 0.65;
  }

  @media (prefers-color-scheme: dark) {
    color: #f3efe7;

    .gold-card {
      border-color: rgba(255, 244, 218, 0.10);
      background: rgba(28, 27, 25, 0.82);
      box-shadow: 0 14px 34px rgba(0, 0, 0, 0.30), 0 2px 8px rgba(0, 0, 0, 0.16);
    }

    .heading,
    .price-row {
      color: #f4f0e8;
    }

    .source,
    .status,
    .unit,
    .trend.flat,
    .trend.collecting,
    .metric-label {
      color: rgba(244, 240, 232, 0.50);
    }

    .metric strong {
      color: rgba(244, 240, 232, 0.80);
    }

    .metrics {
      border-top-color: rgba(255, 244, 218, 0.10);
    }

    .trend.up {
      color: #e27b6d;
    }

    .trend.down {
      color: #65b995;
    }
  }
`;
