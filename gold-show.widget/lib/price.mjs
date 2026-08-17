import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const SCHEMA_VERSION = 3;
export const TROY_OUNCE_GRAMS = 31.1034768;
export const FORMULA = "XAU/USD * USD/CNY / 31.1034768";
export const DEFAULT_TIMEOUT_MS = 7000;
export const CACHE_FRESH_MS = 24 * 60 * 60 * 1000;
export const HISTORY_PERIOD_MS = 24 * 60 * 60 * 1000;
export const HISTORY_TOLERANCE_MS = 2 * 60 * 60 * 1000;
export const HISTORY_RETENTION_MS = 48 * 60 * 60 * 1000;
export const SERIES_MAX_POINTS = 48;

const DEFAULT_ENDPOINTS = {
  primaryGold: "https://api.gold-api.com/price/XAU",
  fallbackGold: "https://www.vang.today/api/prices?type=XAUUSD",
  fx: "https://api.frankfurter.dev/v2/rate/USD/CNY",
};

/** The quote fields every payload carries, so all four states share one shape. */
const EMPTY_QUOTE = {
  cnyPerGram: null,
  cnyPerGramRaw: null,
  goldUsdPerOz: null,
  usdCny: null,
  source: null,
  sourceKey: null,
  quoteType: null,
  goldUpdatedAt: null,
  fxDate: null,
  fxSource: null,
  trend24h: null,
  series: [],
};

export function finiteOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function positiveOrNull(value) {
  const number = finiteOrNull(value);
  return number !== null && number > 0 ? number : null;
}

export function asPositiveNumber(value, label) {
  const number = positiveOrNull(value);
  if (number === null) throw new Error(`${label} is not a positive number`);
  return number;
}

export function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function calculateCnyPerGram(goldUsdPerOz, usdCny) {
  return (asPositiveNumber(goldUsdPerOz, "XAU/USD")
    * asPositiveNumber(usdCny, "USD/CNY")) / TROY_OUNCE_GRAMS;
}

export function parsePrimaryGold(data) {
  return {
    goldUsdPerOz: asPositiveNumber(data?.price, "Gold API price"),
    source: "Gold API",
    sourceKey: "gold-api",
    quoteType: "spot",
    goldUpdatedAt: data?.updatedAt || null,
  };
}

export function parseFallbackGold(data) {
  if (data?.success !== true) {
    throw new Error("vang.today returned an unsuccessful response");
  }

  const timestamp = finiteOrNull(data.timestamp);
  const goldUpdatedAt = timestamp !== null
    ? new Date(timestamp * 1000).toISOString()
    : [data.date, data.time].filter(Boolean).join(" ") || null;

  return {
    goldUsdPerOz: asPositiveNumber(data.buy, "vang.today XAU/USD buy"),
    source: "vang.today 买入参考",
    sourceKey: "vang-today",
    quoteType: "buy-reference",
    goldUpdatedAt,
  };
}

export function parseFx(data) {
  return {
    usdCny: asPositiveNumber(data?.rate, "USD/CNY rate"),
    fxDate: data?.date || null,
    fxSource: "Frankfurter",
  };
}

export function resolveTimeoutMs(value) {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_TIMEOUT_MS;
  }

  const timeoutMs = positiveOrNull(value);
  if (timeoutMs === null) {
    throw new Error("GOLD_SHOW_TIMEOUT_MS must be a positive number");
  }
  return timeoutMs;
}

export async function fetchJson(url, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      headers: {
        accept: "application/json",
        "user-agent": "gold-show/3.0",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchGold({
  endpoints = DEFAULT_ENDPOINTS,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  disablePrimary = false,
  disableFallback = false,
} = {}) {
  const sources = [
    { label: "primary", url: endpoints.primaryGold, parse: parsePrimaryGold, enabled: !disablePrimary },
    { label: "fallback", url: endpoints.fallbackGold, parse: parseFallbackGold, enabled: !disableFallback },
  ];
  const errors = [];

  for (const source of sources) {
    if (!source.enabled) {
      errors.push(`${source.label} gold source disabled`);
      continue;
    }

    try {
      const gold = source.parse(await fetchJson(source.url, { fetchImpl, timeoutMs }));
      return errors.length === 0 ? gold : { ...gold, warning: `Primary source failed: ${errors[0]}` };
    } catch (error) {
      errors.push(error.message);
    }
  }

  throw new Error(`Gold sources failed: ${errors.join("; ")}`);
}

function timestampOrNull(value) {
  if (typeof value !== "string") return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function normalizeHistory(value) {
  const samples = Array.isArray(value) ? value : value?.samples;
  if (!Array.isArray(samples)) return [];

  return samples
    .map((sample) => ({
      at: timestampOrNull(sample?.at),
      cnyPerGram: positiveOrNull(sample?.cnyPerGram),
    }))
    .filter((sample) => sample.at !== null && sample.cnyPerGram !== null)
    .sort((left, right) => left.at - right.at)
    .map((sample) => ({ at: new Date(sample.at).toISOString(), cnyPerGram: sample.cnyPerGram }));
}

export function pruneHistory(samples, nowMs) {
  const oldestAllowed = nowMs - HISTORY_RETENTION_MS;
  const newestAllowed = nowMs + 5 * 60 * 1000;
  return normalizeHistory(samples).filter((sample) => {
    const timestamp = Date.parse(sample.at);
    return timestamp >= oldestAllowed && timestamp <= newestAllowed;
  });
}

export function calculateTrend24h(samples, currentPrice, nowMs) {
  const target = nowMs - HISTORY_PERIOD_MS;
  let reference = null;
  let closestDistance = Number.POSITIVE_INFINITY;

  for (const sample of normalizeHistory(samples)) {
    const distance = Math.abs(Date.parse(sample.at) - target);
    if (distance <= HISTORY_TOLERANCE_MS && distance < closestDistance) {
      reference = sample;
      closestDistance = distance;
    }
  }

  if (!reference) return null;

  const rawChange = Number(currentPrice) - reference.cnyPerGram;
  return {
    referenceAt: reference.at,
    referencePrice: reference.cnyPerGram,
    absoluteChange: round(rawChange, 2),
    percentChange: round((rawChange / reference.cnyPerGram) * 100, 2),
  };
}

/**
 * Evenly thinned samples from the last 24 hours, newest sample always kept,
 * small enough to travel inside the payload and be drawn as a sparkline.
 */
export function buildSeries(samples, nowMs, maxPoints = SERIES_MAX_POINTS) {
  const window = normalizeHistory(samples)
    .filter((sample) => Date.parse(sample.at) >= nowMs - HISTORY_PERIOD_MS);
  if (window.length <= maxPoints) return window;

  const step = (window.length - 1) / (maxPoints - 1);
  return Array.from({ length: maxPoints }, (_, index) => window[Math.round(index * step)]);
}

/** Keeps only the fields we understand, so stale schemas cannot leak through. */
export function validateLatestCache(value) {
  const fetchedAt = timestampOrNull(value?.fetchedAt);
  const cnyPerGram = positiveOrNull(value?.cnyPerGram);
  if (fetchedAt === null || cnyPerGram === null) return null;

  return {
    fetchedAt: new Date(fetchedAt).toISOString(),
    quote: {
      cnyPerGram,
      cnyPerGramRaw: finiteOrNull(value.cnyPerGramRaw) ?? cnyPerGram,
      goldUsdPerOz: positiveOrNull(value.goldUsdPerOz),
      usdCny: positiveOrNull(value.usdCny),
      source: value.source || null,
      sourceKey: value.sourceKey || null,
      quoteType: value.quoteType || null,
      goldUpdatedAt: value.goldUpdatedAt || null,
      fxDate: value.fxDate || null,
      fxSource: value.fxSource || null,
      trend24h: value.trend24h || null,
      series: normalizeHistory(value.series),
    },
  };
}

export async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

export async function atomicWriteJson(filePath, payload) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;

  try {
    await writeFile(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    await rename(temporaryPath, filePath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

function buildPayload({ status, fetchedAt, cacheAgeMs, quote, warning = null, error = null }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    status,
    formula: FORMULA,
    fetchedAt,
    cacheAgeMs,
    ...EMPTY_QUOTE,
    ...quote,
    warning,
    error,
  };
}

export function buildLivePayload(gold, fx, { fetchedAt, trend24h = null, series = [] } = {}) {
  const cnyPerGramRaw = calculateCnyPerGram(gold.goldUsdPerOz, fx.usdCny);
  return buildPayload({
    status: "live",
    fetchedAt,
    cacheAgeMs: 0,
    warning: gold.warning || null,
    quote: {
      cnyPerGram: round(cnyPerGramRaw, 2),
      cnyPerGramRaw,
      goldUsdPerOz: gold.goldUsdPerOz,
      usdCny: fx.usdCny,
      source: gold.source,
      sourceKey: gold.sourceKey,
      quoteType: gold.quoteType,
      goldUpdatedAt: gold.goldUpdatedAt,
      fxDate: fx.fxDate,
      fxSource: fx.fxSource,
      trend24h,
      series,
    },
  });
}

export function buildCachedPayload(cached, error, nowMs) {
  const valid = validateLatestCache(cached);
  if (!valid) return buildUnavailablePayload(error, nowMs);

  const cacheAgeMs = Math.max(0, nowMs - Date.parse(valid.fetchedAt));
  return buildPayload({
    status: cacheAgeMs <= CACHE_FRESH_MS ? "cached" : "expired",
    fetchedAt: valid.fetchedAt,
    cacheAgeMs,
    quote: valid.quote,
    error: error?.message || String(error),
  });
}

export function buildUnavailablePayload(error, nowMs) {
  return buildPayload({
    status: "unavailable",
    fetchedAt: new Date(nowMs).toISOString(),
    cacheAgeMs: null,
    quote: {},
    error: error?.message || String(error),
  });
}

function resolveCachePaths(env) {
  const cacheDir = env.GOLD_SHOW_CACHE_DIR
    || path.join(os.homedir(), "Library", "Caches", "gold-show");
  return {
    latestPath: path.join(cacheDir, "latest.json"),
    historyPath: path.join(cacheDir, "history.json"),
  };
}

function resolveEndpoints(env) {
  return {
    primaryGold: env.GOLD_SHOW_GOLD_API_URL || DEFAULT_ENDPOINTS.primaryGold,
    fallbackGold: env.GOLD_SHOW_VANG_URL || DEFAULT_ENDPOINTS.fallbackGold,
    fx: env.GOLD_SHOW_FX_URL || DEFAULT_ENDPOINTS.fx,
  };
}

export async function runPriceFetch({
  env = process.env,
  fetchImpl = fetch,
  now = () => Date.now(),
} = {}) {
  const nowMs = now();
  const { latestPath, historyPath } = resolveCachePaths(env);

  try {
    const endpoints = resolveEndpoints(env);
    const timeoutMs = resolveTimeoutMs(env.GOLD_SHOW_TIMEOUT_MS);
    const [gold, fx] = await Promise.all([
      fetchGold({
        endpoints,
        fetchImpl,
        timeoutMs,
        disablePrimary: env.GOLD_SHOW_DISABLE_PRIMARY === "1",
        disableFallback: env.GOLD_SHOW_DISABLE_FALLBACK === "1",
      }),
      fetchJson(endpoints.fx, { fetchImpl, timeoutMs }).then(parseFx),
    ]);

    const fetchedAt = new Date(nowMs).toISOString();
    const cnyPerGram = round(calculateCnyPerGram(gold.goldUsdPerOz, fx.usdCny), 2);
    const history = await readJson(historyPath).then(normalizeHistory).catch(() => []);
    const nextHistory = pruneHistory([...history, { at: fetchedAt, cnyPerGram }], nowMs);
    const payload = buildLivePayload(gold, fx, {
      fetchedAt,
      trend24h: calculateTrend24h(history, cnyPerGram, nowMs),
      series: buildSeries(nextHistory, nowMs),
    });

    const writes = await Promise.allSettled([
      atomicWriteJson(latestPath, payload),
      atomicWriteJson(historyPath, { schemaVersion: SCHEMA_VERSION, samples: nextHistory }),
    ]);
    const failedWrite = writes.find((result) => result.status === "rejected");
    if (failedWrite) {
      payload.warning = `Cache write failed: ${failedWrite.reason.message}`;
    }
    return payload;
  } catch (error) {
    const cached = await readJson(latestPath).catch(() => null);
    return buildCachedPayload(cached, error, nowMs);
  }
}
