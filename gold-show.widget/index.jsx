export const refreshFrequency = 300000;

export const command = 'PATH="/Users/doggod/.homebrew/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" node "/Users/doggod/Documents/goldShow/gold-show.widget/fetch-price.mjs"';

const formatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactFormatter = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

function parseOutput(output) {
  try {
    return JSON.parse(output);
  } catch (error) {
    return {
      ok: false,
      stale: true,
      cnyPerGram: null,
      goldUsdPerOz: null,
      usdCny: null,
      source: null,
      goldUpdatedAt: null,
      fxDate: null,
      fetchedAt: null,
      formula: "XAU/USD * USD/CNY / 31.1034768",
      error: `JSON parse failed: ${error.message}`,
    };
  }
}

function formatDateTime(value) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatPrice(value) {
  if (!Number.isFinite(Number(value))) return "--";
  return formatter.format(Number(value));
}

function formatCompact(value) {
  if (!Number.isFinite(Number(value))) return "--";
  return compactFormatter.format(Number(value));
}

export const render = ({ output }) => {
  const data = parseOutput(output);
  const statusText = data.stale ? "缓存数据" : "实时换算";
  const statusClass = data.stale ? "status stale" : "status live";

  return (
    <div className="gold-card">
      <div className="header-row">
        <div>
          <div className="label">国际金价换算</div>
          <div className="title">人民币/克</div>
        </div>
        <div className={statusClass}>{statusText}</div>
      </div>

      <div className="price-row">
        <span className="currency">¥</span>
        <span className="price">{formatPrice(data.cnyPerGram)}</span>
        <span className="unit">/g</span>
      </div>

      <div className="formula">XAU/USD × USD/CNY ÷ 31.1034768</div>

      <div className="metrics">
        <div>
          <span>XAU/USD</span>
          <strong>${formatCompact(data.goldUsdPerOz)}/oz</strong>
        </div>
        <div>
          <span>USD/CNY</span>
          <strong>{formatCompact(data.usdCny)}</strong>
        </div>
      </div>

      <div className="details">
        <div>
          <span>金价源</span>
          <strong>{data.source || "--"}</strong>
        </div>
        <div>
          <span>金价时间</span>
          <strong>{formatDateTime(data.goldUpdatedAt)}</strong>
        </div>
        <div>
          <span>汇率日期</span>
          <strong>{data.fxDate || "--"}</strong>
        </div>
        <div>
          <span>本地刷新</span>
          <strong>{formatDateTime(data.fetchedAt)}</strong>
        </div>
      </div>

      {(data.warning || data.error) && (
        <div className="notice">{data.error || data.warning}</div>
      )}
    </div>
  );
};

export const className = `
  right: 24px;
  top: 72px;
  width: 308px;
  z-index: 20;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif;
  color: #181818;

  .gold-card {
    box-sizing: border-box;
    width: 308px;
    padding: 16px;
    border-radius: 8px;
    border: 1px solid rgba(20, 20, 20, 0.14);
    background: rgba(250, 250, 248, 0.88);
    -webkit-backdrop-filter: blur(18px);
    box-shadow: 0 12px 34px rgba(0, 0, 0, 0.18);
  }

  .header-row,
  .price-row,
  .metrics,
  .details > div {
    display: flex;
    align-items: center;
  }

  .header-row {
    justify-content: space-between;
    gap: 12px;
  }

  .label {
    color: rgba(24, 24, 24, 0.56);
    font-size: 11px;
    line-height: 1.25;
  }

  .title {
    margin-top: 2px;
    font-size: 15px;
    font-weight: 650;
    line-height: 1.25;
  }

  .status {
    flex: 0 0 auto;
    padding: 3px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.25;
  }

  .status.live {
    color: #0f5d4c;
    background: rgba(17, 128, 103, 0.13);
  }

  .status.stale {
    color: #77560c;
    background: rgba(191, 137, 28, 0.17);
  }

  .price-row {
    margin-top: 14px;
    align-items: baseline;
    gap: 4px;
    color: #141414;
  }

  .currency {
    font-size: 23px;
    font-weight: 650;
  }

  .price {
    font-size: 42px;
    font-weight: 720;
    line-height: 0.98;
    letter-spacing: 0;
    font-variant-numeric: tabular-nums;
  }

  .unit {
    color: rgba(24, 24, 24, 0.55);
    font-size: 16px;
    font-weight: 650;
  }

  .formula {
    margin-top: 9px;
    padding: 7px 8px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.045);
    color: rgba(24, 24, 24, 0.66);
    font-family: "SF Mono", Menlo, Consolas, monospace;
    font-size: 11px;
    line-height: 1.35;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .metrics {
    margin-top: 12px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .metrics > div {
    min-width: 0;
    padding: 8px;
    border-radius: 6px;
    border: 1px solid rgba(20, 20, 20, 0.09);
    background: rgba(255, 255, 255, 0.45);
  }

  .metrics span,
  .details span {
    display: block;
    color: rgba(24, 24, 24, 0.53);
    font-size: 10px;
    line-height: 1.3;
  }

  .metrics strong {
    display: block;
    margin-top: 3px;
    overflow: hidden;
    color: rgba(24, 24, 24, 0.88);
    font-size: 13px;
    font-weight: 650;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .details {
    margin-top: 12px;
    display: grid;
    gap: 6px;
  }

  .details > div {
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }

  .details strong {
    min-width: 0;
    overflow: hidden;
    color: rgba(24, 24, 24, 0.78);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.35;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .notice {
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px solid rgba(20, 20, 20, 0.08);
    color: #7a4d0b;
    font-size: 10px;
    line-height: 1.35;
  }
`;
