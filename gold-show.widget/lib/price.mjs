import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const SCHEMA_VERSION = 2;
export const TROY_OUNCE_GRAMS = 31.1034768;
export const DEFAULT_TIMEOUT_MS = 7000;
export const CACHE_FRESH_MS = 24 * 60 * 60 * 1000;
export const HISTORY_PERIOD_MS = 24 * 60 * 60 * 1000;
export const HISTORY_TOLERANCE_MS = 2 * 60 * 60 * 1000;
export const HISTORY_RETENTION_MS = 48 * 60 * 60 * 1000;

const DEFAULT_ENDPOINTS = {
  primaryGold: "https://api.gold-api.com/price/XAU",
  fallbackGold: "https://www.vang.today/api/prices?type=XAUUSD",
  fx: "https://api.frankfurter.dev/v2/rate/USD/CNY",
};

export function asPositiveNumber(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${label} is not a positive number`);
  }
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

  const timestamp = Number(data.timestamp);
  const goldUpdatedAt = Number.isFinite(timestamp)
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

  const timeoutMs = Number(value);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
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
        "user-agent": "gold-show/2.0",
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
  const errors = [];

  try {
    if (disablePrimary) throw new Error("primary gold source disabled");
    return parsePrimaryGold(await fetchJson(endpoints.primaryGold, { fetchImpl, timeoutMs }));
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (disableFallback) throw new Error("fallback gold source disabled");
    return {
      ...parseFallbackGold(await fetchJson(endpoints.fallbackGold, { fetchImpl, timeoutMs })),
      warning: `Primary source failed: ${errors[0]}`,
    };
  } catch (error) {
    errors.push(error.message);
  }

  throw new Error(`Gold sources failed: ${errors.join("; ")}`);
}

function isValidDate(value) {
  return typeof value === "string" && Number.isFinite(new Date(value).getTime());
}

function isValidSample(sample) {
  return sample
    && isValidDate(sample.at)
    && Number.isFinite(Number(sample.cnyPerGram))
    && Number(sample.cnyPerGram) > 0;
}

export function normalizeHistory(value) {
  const samples = Array.isArray(value) ? value : value?.samples;
  if (!Array.isArray(samples)) return [];
  return samples
    .filter(isValidSample)
    .map((sample) => ({
      at: new Date(sample.at).toISOString(),
      cnyPerGram: Number(sample.cnyPerGram),
    }))
    .sort((left, right) => new Date(left.at) - new Date(right.at));
}

export function pruneHistory(samples, nowMs) {
  const oldestAllowed = nowMs - HISTORY_RETENTION_MS;
  const newestAllowed = nowMs + 5 * 60 * 1000;
  return normalizeHistory(samples).filter((sample) => {
    const timestamp = new Date(sample.at).getTime();
    return timestamp >= oldestAllowed && timestamp <= newestAllowed;
  });
}

export function calculateTrend24h(samples, currentPrice, nowMs) {
  const target = nowMs - HISTORY_PERIOD_MS;
  let reference = null;
  let closestDistance = Number.POSITIVE_INFINITY;

  for (const sample of normalizeHistory(samples)) {
    const distance = Math.abs(new Date(sample.at).getTime() - target);
    if (distance <= HISTORY_TOLERANCE_MS && distance < closestDistance) {
      reference = sample;
      closestDistance = distance;
    }
  }

  if (!reference) return null;

  const referencePrice = Number(reference.cnyPerGram);
  const rawChange = Number(currentPrice) - referencePrice;
  return {
    referenceAt: reference.at,
    referencePrice,
    absoluteChange: round(rawChange, 2),
    percentChange: round((rawChange / referencePrice) * 100, 2),
  };
}

export function validateLatestCache(value) {
  if (!value || !isValidDate(value.fetchedAt)) return null;
  if (!Number.isFinite(Number(value.cnyPerGram)) || Number(value.cnyPerGram) <= 0) return null;

  return {
    ...value,
    cnyPerGram: Number(value.cnyPerGram),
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

export function buildLivePayload(gold, fx, { fetchedAt, trend24h }) {
  const cnyPerGramRaw = calculateCnyPerGram(gold.goldUsdPerOz, fx.usdCny);
  return {
    schemaVersion: SCHEMA_VERSION,
    status: "live",
    ok: true,
    stale: false,
    cacheAgeMs: 0,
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
    fetchedAt,
    formula: "XAU/USD * USD/CNY / 31.1034768",
    trend24h,
    warning: gold.warning || null,
    error: null,
  };
}

export function buildCachedPayload(cached, error, nowMs) {
  const validCache = validateLatestCache(cached);
  if (!validCache) return buildUnavailablePayload(error, nowMs);

  const cacheAgeMs = Math.max(0, nowMs - new Date(validCache.fetchedAt).getTime());
  return {
    ...validCache,
    schemaVersion: SCHEMA_VERSION,
    status: cacheAgeMs <= CACHE_FRESH_MS ? "cached" : "expired",
    ok: false,
    stale: true,
    cacheAgeMs,
    trend24h: validCache.trend24h || null,
    error: error?.message || String(error),
  };
}

export function buildUnavailablePayload(error, nowMs) {
  return {
    schemaVersion: SCHEMA_VERSION,
    status: "unavailable",
    ok: false,
    stale: true,
    cacheAgeMs: null,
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
    fetchedAt: new Date(nowMs).toISOString(),
    formula: "XAU/USD * USD/CNY / 31.1034768",
    trend24h: null,
    warning: null,
    error: error?.message || String(error),
  };
}

export async function runPriceFetch({
  env = process.env,
  fetchImpl = fetch,
  now = () => Date.now(),
} = {}) {
  const nowMs = now();
  const cacheDir = env.GOLD_SHOW_CACHE_DIR
    || path.join(os.homedir(), "Library", "Caches", "gold-show");
  const latestPath = path.join(cacheDir, "latest.json");
  const historyPath = path.join(cacheDir, "history.json");
  const endpoints = {
    primaryGold: env.GOLD_SHOW_GOLD_API_URL || DEFAULT_ENDPOINTS.primaryGold,
    fallbackGold: env.GOLD_SHOW_VANG_URL || DEFAULT_ENDPOINTS.fallbackGold,
    fx: env.GOLD_SHOW_FX_URL || DEFAULT_ENDPOINTS.fx,
  };

  try {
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
    const history = await readJson(historyPath).then(normalizeHistory).catch(() => []);
    const currentPrice = round(calculateCnyPerGram(gold.goldUsdPerOz, fx.usdCny), 2);
    const trend24h = calculateTrend24h(history, currentPrice, nowMs);
    const payload = buildLivePayload(gold, fx, { fetchedAt, trend24h });
    const nextHistory = pruneHistory([
      ...history,
      { at: fetchedAt, cnyPerGram: payload.cnyPerGram },
    ], nowMs);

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
