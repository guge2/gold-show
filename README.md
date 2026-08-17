# Gold Show

A compact Übersicht widget that converts international gold quotes into a CNY reference price per gram.

```text
CNY/g = XAU/USD × USD/CNY ÷ 31.1034768
```

The result is a reference quote. It is not a bank buy/sell price, recycling price, or jewelry price.

## Requirements

- macOS with [Übersicht](https://tracesof.net/uebersicht/)
- Node.js 18 or newer
- Internet access for fresh quotes

The installer can install Übersicht with Homebrew when it is not already present. Gold Show has no npm dependencies.

## Install

```bash
./scripts/install.sh
```

The installer validates Node.js, installs Übersicht only when needed, links `gold-show.widget` into the Übersicht widgets folder, and opens Übersicht. Existing non-symlink widgets with the same name are timestamped and backed up.

If the card is not visible, choose **Refresh All Widgets** from the Übersicht menu.

## What the card shows

- Converted CNY reference price per gram
- 24-hour percentage movement as a pill, absolute movement in the footer
- A 24-hour sparkline with a dashed line marking the reference price
- International XAU/USD quote and USD/CNY rate
- Quote source and freshness state

Rising prices are red and falling prices are green, following the mainland convention.

The 24-hour movement is calculated from local samples. Gold Show retains 48 hours of successful samples and compares the latest price with the sample closest to 24 hours earlier, within a two-hour tolerance. A new installation displays `24h 收集中` and a flat placeholder line until a suitable reference sample exists.

The sparkline is drawn from a thinned copy of the last 24 hours (at most 48 points) that travels inside the payload, so the card keeps its shape even when the network is down.

Fresh data is requested every five minutes. When all sources fail:

- Cache up to 24 hours old is shown as `缓存`.
- Older cache is retained but clearly marked `已过期`.
- Missing or invalid cache is shown as `暂不可用`.

## Data sources

- Gold primary: `https://api.gold-api.com/price/XAU`
- Gold fallback: `https://www.vang.today/api/prices?type=XAUUSD`
- FX: `https://api.frankfurter.dev/v2/rate/USD/CNY`

The primary source is treated as a spot reference. The fallback uses the provider's `buy` field and is labeled `vang.today 买入参考` so the quote types are not presented as identical.

Successful responses and rolling history are stored in:

```text
~/Library/Caches/gold-show/latest.json
~/Library/Caches/gold-show/history.json
```

Every payload carries the same fields whatever its state (`live`, `cached`, `expired`, `unavailable`), so the card never has to guess. Caches written by an older version are read field by field and anything unrecognized is dropped.

## Verify

Run the deterministic test suite and syntax checks:

```bash
node --test
node --check gold-show.widget/fetch-price.mjs
bash -n gold-show.widget/run.sh scripts/install.sh
```

Fetch a live quote:

```bash
./gold-show.widget/run.sh | jq
```

Simulate primary-source failure:

```bash
GOLD_SHOW_DISABLE_PRIMARY=1 ./gold-show.widget/run.sh | jq
```

Simulate full network failure and cache fallback:

```bash
GOLD_SHOW_GOLD_API_URL=http://127.0.0.1:9 \
GOLD_SHOW_VANG_URL=http://127.0.0.1:9 \
GOLD_SHOW_FX_URL=http://127.0.0.1:9 \
./gold-show.widget/run.sh | jq
```

Supported overrides include `GOLD_SHOW_NODE_BIN`, `GOLD_SHOW_CACHE_DIR`, `GOLD_SHOW_TIMEOUT_MS`, and the three endpoint variables shown above.

## Uninstall

```bash
rm "$HOME/Library/Application Support/Übersicht/widgets/gold-show.widget"
rm -rf "$HOME/Library/Caches/gold-show"
```

## License

[MIT](LICENSE)
