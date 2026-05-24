# Gold Show

Mac desktop card for showing international gold converted to CNY per gram.

The card uses this formula:

```text
CNY/g = XAU/USD * USD/CNY / 31.1034768
```

This is a reference quote, not a bank buy/sell price, recycle price, or jewelry price.

## Install

```bash
./scripts/install.sh
```

The installer:

1. Installs Übersicht with Homebrew if needed.
2. Links `gold-show.widget` into the Übersicht widgets folder.
3. Opens Übersicht.

## Data Sources

- Gold primary: `https://api.gold-api.com/price/XAU`
- Gold fallback: `https://www.vang.today/api/prices?type=XAUUSD`
- FX: `https://api.frankfurter.dev/v2/rate/USD/CNY`

Successful responses are cached at:

```text
~/Library/Caches/gold-show/latest.json
```

If all network sources fail, the widget displays the cached price and marks it as stale.

## Verify

```bash
node gold-show.widget/fetch-price.mjs | jq
```

Check the conversion:

```bash
json="$(node gold-show.widget/fetch-price.mjs)"
node -e 'const d=JSON.parse(process.argv[1]); const x=d.goldUsdPerOz*d.usdCny/31.1034768; console.log({shown:d.cnyPerGram, computed:Number(x.toFixed(2))})' "$json"
```

Simulate primary-source failure and use the fallback:

```bash
GOLD_SHOW_DISABLE_PRIMARY=1 node gold-show.widget/fetch-price.mjs | jq
```

Simulate full network failure and cache fallback:

```bash
GOLD_SHOW_GOLD_API_URL=http://127.0.0.1:9 \
GOLD_SHOW_VANG_URL=http://127.0.0.1:9 \
GOLD_SHOW_FX_URL=http://127.0.0.1:9 \
node gold-show.widget/fetch-price.mjs | jq
```

## Uninstall

```bash
rm "$HOME/Library/Application Support/Übersicht/widgets/gold-show.widget"
```

To remove the cached data:

```bash
rm -rf "$HOME/Library/Caches/gold-show"
```
