import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm,
  writeFile,
} from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";

import {
  CACHE_FRESH_MS,
  SERIES_MAX_POINTS,
  atomicWriteJson,
  buildCachedPayload,
  buildSeries,
  calculateCnyPerGram,
  calculateTrend24h,
  fetchJson,
  parseFallbackGold,
  parsePrimaryGold,
  resolveTimeoutMs,
  runPriceFetch,
} from "../gold-show.widget/lib/price.mjs";

const execFileAsync = promisify(execFile);
const DAY_MS = 24 * 60 * 60 * 1000;

async function temporaryDirectory(t, suffix = "") {
  const directory = await mkdtemp(path.join(os.tmpdir(), `gold-show-${suffix}`));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function fixtureServer(t) {
  const server = http.createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    switch (request.url) {
      case "/primary":
        response.end(JSON.stringify({ price: 3000, updatedAt: "2026-01-02T03:04:05Z" }));
        break;
      case "/fallback":
        response.end(JSON.stringify({
          success: true,
          buy: 2999,
          timestamp: 1767323045,
        }));
        break;
      case "/fx":
        response.end(JSON.stringify({ rate: 7.2, date: "2026-01-02" }));
        break;
      default:
        response.statusCode = 503;
        response.end(JSON.stringify({ error: "fixture failure" }));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  return `http://127.0.0.1:${address.port}`;
}

test("converts XAU/USD to CNY per gram", () => {
  assert.equal(Number(calculateCnyPerGram(3000, 7.2).toFixed(2)), 694.46);
  assert.throws(() => calculateCnyPerGram(0, 7.2), /positive number/);
});

test("normalizes primary and fallback quote semantics", () => {
  assert.deepEqual(parsePrimaryGold({ price: "3000", updatedAt: "now" }), {
    goldUsdPerOz: 3000,
    source: "Gold API",
    sourceKey: "gold-api",
    quoteType: "spot",
    goldUpdatedAt: "now",
  });
  assert.equal(parseFallbackGold({ success: true, buy: 2999, timestamp: 0 }).quoteType, "buy-reference");
  assert.throws(() => parseFallbackGold({ success: false }), /unsuccessful/);
});

test("validates timeout values and aborts slow requests", async () => {
  assert.equal(resolveTimeoutMs(undefined), 7000);
  assert.throws(() => resolveTimeoutMs("-1"), /positive number/);

  const neverCompletes = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  await assert.rejects(
    fetchJson("https://example.test/slow", { fetchImpl: neverCompletes, timeoutMs: 10 }),
    { name: "AbortError" },
  );
});

test("selects the closest valid 24-hour reference sample", () => {
  const now = Date.parse("2026-01-02T12:00:00Z");
  const trend = calculateTrend24h([
    { at: "2026-01-01T09:30:00Z", cnyPerGram: 690 },
    { at: "2026-01-01T12:15:00Z", cnyPerGram: 700 },
    { at: "not-a-date", cnyPerGram: 1 },
  ], 707, now);

  assert.deepEqual(trend, {
    referenceAt: "2026-01-01T12:15:00.000Z",
    referencePrice: 700,
    absoluteChange: 7,
    percentChange: 1,
  });
  assert.equal(calculateTrend24h([], 707, now), null);
});

test("classifies legacy cache as cached or expired and drops unknown fields", () => {
  const fetchedAt = "2026-01-01T00:00:00.000Z";
  const legacy = { cnyPerGram: 700, fetchedAt, source: "legacy", ok: true, stale: false };
  const cached = buildCachedPayload(legacy, new Error("offline"), Date.parse(fetchedAt) + CACHE_FRESH_MS);
  const expired = buildCachedPayload(legacy, new Error("offline"), Date.parse(fetchedAt) + CACHE_FRESH_MS + 1);

  assert.equal(cached.status, "cached");
  assert.equal(cached.cnyPerGram, 700);
  assert.equal(cached.source, "legacy");
  assert.deepEqual(cached.series, []);
  assert.equal(cached.error, "offline");
  assert.ok(!("ok" in cached) && !("stale" in cached), "legacy flags must not survive");
  assert.equal(expired.status, "expired");
});

test("thins the 24-hour series and always keeps the newest sample", () => {
  const now = Date.parse("2026-01-02T12:00:00Z");
  const samples = Array.from({ length: 300 }, (_, index) => ({
    at: new Date(now - (299 - index) * 6 * 60 * 1000).toISOString(),
    cnyPerGram: 700 + index,
  }));

  const series = buildSeries(samples, now);
  assert.equal(series.length, SERIES_MAX_POINTS);
  assert.equal(series.at(-1).cnyPerGram, 999);
  assert.equal(Date.parse(series[0].at) >= now - 24 * 60 * 60 * 1000, true);
  assert.deepEqual(buildSeries(samples.slice(-3), now).length, 3);
});

test("writes JSON atomically without leaving temporary files", async (t) => {
  const directory = await temporaryDirectory(t, "atomic-");
  const file = path.join(directory, "nested", "latest.json");
  await atomicWriteJson(file, { value: 42 });

  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { value: 42 });
  assert.deepEqual(await readdir(path.dirname(file)), ["latest.json"]);
});

test("uses fallback source, history trend, and cached degradation states", async (t) => {
  const directory = await temporaryDirectory(t, "pipeline-");
  const baseUrl = await fixtureServer(t);
  const now = Date.parse("2026-01-02T12:00:00Z");
  await atomicWriteJson(path.join(directory, "history.json"), {
    schemaVersion: 2,
    samples: [{ at: "2026-01-01T12:10:00Z", cnyPerGram: 680 }],
  });

  const commonEnv = {
    GOLD_SHOW_CACHE_DIR: directory,
    GOLD_SHOW_GOLD_API_URL: `${baseUrl}/fail-primary`,
    GOLD_SHOW_VANG_URL: `${baseUrl}/fallback`,
    GOLD_SHOW_FX_URL: `${baseUrl}/fx`,
  };
  const live = await runPriceFetch({ env: commonEnv, now: () => now });
  assert.equal(live.status, "live");
  assert.equal(live.source, "vang.today 买入参考");
  assert.equal(live.quoteType, "buy-reference");
  assert.ok(live.trend24h);
  assert.equal(live.series.at(-1).cnyPerGram, live.cnyPerGram);

  const offlineEnv = {
    ...commonEnv,
    GOLD_SHOW_VANG_URL: `${baseUrl}/fail-fallback`,
    GOLD_SHOW_FX_URL: `${baseUrl}/fail-fx`,
  };
  const cached = await runPriceFetch({ env: offlineEnv, now: () => now + 60 * 60 * 1000 });
  assert.equal(cached.status, "cached");
  assert.equal(cached.cnyPerGram, live.cnyPerGram);

  const expired = await runPriceFetch({ env: offlineEnv, now: () => now + 25 * 60 * 60 * 1000 });
  assert.equal(expired.status, "expired");
});

test("returns unavailable for missing or corrupt cache", async (t) => {
  const directory = await temporaryDirectory(t, "corrupt-");
  const baseUrl = await fixtureServer(t);
  await writeFile(path.join(directory, "latest.json"), "not json", "utf8");

  const payload = await runPriceFetch({
    env: {
      GOLD_SHOW_CACHE_DIR: directory,
      GOLD_SHOW_GOLD_API_URL: `${baseUrl}/fail-primary`,
      GOLD_SHOW_VANG_URL: `${baseUrl}/fail-fallback`,
      GOLD_SHOW_FX_URL: `${baseUrl}/fail-fx`,
    },
    now: () => Date.parse("2026-01-02T12:00:00Z"),
  });
  assert.equal(payload.status, "unavailable");
  assert.equal(payload.cnyPerGram, null);
});

test("runner honors an explicit Node binary and rejects an invalid override", async (t) => {
  const directory = await temporaryDirectory(t, "runner space -");
  const fakeNode = path.join(directory, "fake node");
  await writeFile(fakeNode, `#!/usr/bin/env bash\nif [[ "$1" == "-p" ]]; then echo 22; else echo '{"runner":"override"}'; fi\n`);
  await chmod(fakeNode, 0o755);

  const runner = path.resolve("gold-show.widget/run.sh");
  const success = await execFileAsync(runner, [], {
    env: { ...process.env, GOLD_SHOW_NODE_BIN: fakeNode },
  });
  assert.deepEqual(JSON.parse(success.stdout), { runner: "override" });

  await assert.rejects(
    execFileAsync(runner, [], {
      env: { ...process.env, GOLD_SHOW_NODE_BIN: path.join(directory, "missing") },
    }),
    (error) => error.code === 127 && /does not point to Node/.test(error.stderr),
  );

  const pathDirectory = path.join(directory, "path-bin");
  await mkdir(pathDirectory);
  const pathNode = path.join(pathDirectory, "node");
  await writeFile(pathNode, `#!/usr/bin/env bash\nif [[ "$1" == "-p" ]]; then echo 22; else echo '{"runner":"path"}'; fi\n`);
  await chmod(pathNode, 0o755);
  const fromPath = await execFileAsync(runner, [], {
    env: {
      HOME: process.env.HOME,
      PATH: `${pathDirectory}:/usr/bin:/bin`,
    },
  });
  assert.deepEqual(JSON.parse(fromPath.stdout), { runner: "path" });

  const oldNode = path.join(directory, "old node");
  await writeFile(oldNode, `#!/usr/bin/env bash\nif [[ "$1" == "-p" ]]; then echo 16; else exit 1; fi\n`);
  await chmod(oldNode, 0o755);
  await assert.rejects(
    execFileAsync(runner, [], {
      env: { ...process.env, GOLD_SHOW_NODE_BIN: oldNode },
    }),
    (error) => error.code === 127 && /Node.js 18 or newer/.test(error.stderr),
  );
});

test("installer supports a custom widget directory containing spaces", async (t) => {
  const directory = await temporaryDirectory(t, "widgets space -");
  const installer = path.resolve("scripts/install.sh");
  await execFileAsync(installer, [], {
    env: {
      ...process.env,
      UBERSICHT_WIDGETS_DIR: directory,
      GOLD_SHOW_SKIP_OPEN: "1",
    },
  });

  const link = path.join(directory, "gold-show.widget");
  assert.equal(path.resolve(path.dirname(link), await readlink(link)), path.resolve("gold-show.widget"));
});
