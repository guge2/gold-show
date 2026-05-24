#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const TROY_OUNCE_GRAMS = 31.1034768;
const DEFAULT_TIMEOUT_MS = 7000;
const CACHE_DIR = process.env.GOLD_SHOW_CACHE_DIR
  || path.join(os.homedir(), "Library", "Caches", "gold-show");
const CACHE_FILE = path.join(CACHE_DIR, "latest.json");

const endpoints = {
  primaryGold: process.env.GOLD_SHOW_GOLD_API_URL
    || "https://api.gold-api.com/price/XAU",
  fallbackGold: process.env.GOLD_SHOW_VANG_URL
    || "https://www.vang.today/api/prices?type=XAUUSD",
  fx: process.env.GOLD_SHOW_FX_URL
    || "https://api.frankfurter.dev/v2/rate/USD/CNY",
};

function asPositiveNumber(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${label} is not a positive number`);
  }
  return number;
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

async function fetchJson(url) {
  const timeoutMs = Number(process.env.GOLD_SHOW_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      headers: {
        "accept": "application/json",
        "user-agent": "gold-show/1.0",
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

async function fetchPrimaryGold() {
  if (process.env.GOLD_SHOW_DISABLE_PRIMARY === "1") {
    throw new Error("primary gold source disabled");
  }

  const data = await fetchJson(endpoints.primaryGold);
  const goldUsdPerOz = asPositiveNumber(data.price, "Gold API price");

  return {
    goldUsdPerOz,
    source: "Gold API",
    sourceKey: "gold-api",
    goldUpdatedAt: data.updatedAt || null,
  };
}

async function fetchFallbackGold() {
  if (process.env.GOLD_SHOW_DISABLE_FALLBACK === "1") {
    throw new Error("fallback gold source disabled");
  }

  const data = await fetchJson(endpoints.fallbackGold);
  if (data.success !== true) {
    throw new Error("vang.today returned an unsuccessful response");
  }

  const goldUsdPerOz = asPositiveNumber(data.buy, "vang.today XAUUSD buy");
  const timestamp = Number(data.timestamp);
  const goldUpdatedAt = Number.isFinite(timestamp)
    ? new Date(timestamp * 1000).toISOString()
    : [data.date, data.time].filter(Boolean).join(" ") || null;

  return {
    goldUsdPerOz,
    source: "vang.today",
    sourceKey: "vang-today",
    goldUpdatedAt,
  };
}

async function fetchGold() {
  const errors = [];

  try {
    return await fetchPrimaryGold();
  } catch (error) {
    errors.push(error.message);
  }

  try {
    const fallback = await fetchFallbackGold();
    return {
      ...fallback,
      warning: `Primary source failed: ${errors[0]}`,
    };
  } catch (error) {
    errors.push(error.message);
  }

  throw new Error(`Gold sources failed: ${errors.join("; ")}`);
}

async function fetchFx() {
  const data = await fetchJson(endpoints.fx);
  const usdCny = asPositiveNumber(data.rate, "USD/CNY rate");

  return {
    usdCny,
    fxDate: data.date || null,
    fxSource: "Frankfurter",
  };
}

async function readCache() {
  const raw = await readFile(CACHE_FILE, "utf8");
  return JSON.parse(raw);
}

async function writeCache(payload) {
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(CACHE_FILE, `${JSON.stringify(payload, null, 2)}\n`);
}

function buildPayload(gold, fx) {
  const cnyPerGramRaw = (gold.goldUsdPerOz * fx.usdCny) / TROY_OUNCE_GRAMS;

  return {
    ok: true,
    stale: false,
    cnyPerGram: round(cnyPerGramRaw, 2),
    cnyPerGramRaw,
    goldUsdPerOz: gold.goldUsdPerOz,
    usdCny: fx.usdCny,
    source: gold.source,
    sourceKey: gold.sourceKey,
    goldUpdatedAt: gold.goldUpdatedAt,
    fxDate: fx.fxDate,
    fxSource: fx.fxSource,
    fetchedAt: new Date().toISOString(),
    formula: "XAU/USD * USD/CNY / 31.1034768",
    warning: gold.warning || null,
    error: null,
  };
}

async function main() {
  try {
    const [gold, fx] = await Promise.all([fetchGold(), fetchFx()]);
    const payload = buildPayload(gold, fx);
    await writeCache(payload);
    console.log(JSON.stringify(payload));
  } catch (error) {
    try {
      const cached = await readCache();
      console.log(JSON.stringify({
        ...cached,
        ok: false,
        stale: true,
        error: error.message,
      }));
    } catch {
      console.log(JSON.stringify({
        ok: false,
        stale: true,
        cnyPerGram: null,
        cnyPerGramRaw: null,
        goldUsdPerOz: null,
        usdCny: null,
        source: null,
        sourceKey: null,
        goldUpdatedAt: null,
        fxDate: null,
        fxSource: null,
        fetchedAt: new Date().toISOString(),
        formula: "XAU/USD * USD/CNY / 31.1034768",
        warning: null,
        error: error.message,
      }));
    }
  }
}

await main();
