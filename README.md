# Gold Show

把国际金价换算成人民币克价的 macOS 桌面组件,基于 [Übersicht](https://tracesof.net/uebersicht/)。

<p align="center">
  <img src="docs/card-light.png" alt="浅色模式下的卡片" width="384">
  <img src="docs/card-dark.png" alt="深色模式下的卡片" width="384">
</p>

```text
人民币克价 = XAU/USD × USD/CNY ÷ 31.1034768
```

算出来的是**参考价**,不是银行买卖价,也不是回收价或首饰价。

## 环境要求

- macOS,并安装 Übersicht
- Node.js 18 或更高版本
- 能联网取报价

Übersicht 缺席时安装脚本可以用 Homebrew 装上。项目本身没有任何 npm 依赖。

## 安装

```bash
./scripts/install.sh
```

脚本会校验 Node.js 版本、按需安装 Übersicht、把 `gold-show.widget` 软链接进 Übersicht 的组件目录,然后启动它。同名的非软链接组件会被带时间戳备份,不会直接覆盖。

看不到卡片时,从 Übersicht 菜单里选 **Refresh All Widgets**。

## 卡片上有什么

- 人民币克价,整数与小数分级排版
- 24 小时涨跌幅药丸,绝对涨跌额放在页脚
- 24 小时走势图,虚线标出 24 小时前的参考价位
- 国际金价 XAU/USD 与汇率 USD/CNY
- 报价来源与数据新鲜度

涨红跌绿,沿用国内习惯。

24 小时涨跌来自本地采样:保留 48 小时内的成功样本,拿最新价和「最接近 24 小时前」的那个样本比较,容差 2 小时。样本还不够时显示 `24h 收集中`,走势图位置留一条占位虚线,卡片高度不会跳。

走势图画的是最近 24 小时的抽稀样本,最多 48 个点。这份序列跟着数据一起下发,所以断网时卡片形状照旧。

## 数据来源

| 用途 | 接口 |
| --- | --- |
| 金价 · 主源 | `https://api.gold-api.com/price/XAU` |
| 金价 · 备源 | `https://www.vang.today/api/prices?type=XAUUSD` |
| 汇率 | `https://api.frankfurter.dev/v2/rate/USD/CNY` |

主源按现货参考处理。备源取的是对方的 `buy` 字段,因此来源标注为 `vang.today 买入参考`——两者口径不同,不当作同一种报价混用。

## 取数与降级

每 5 分钟取一次新数据。所有来源都失败时,卡片按缓存新鲜度降级:

| 状态 | 卡片显示 | 含义 |
| --- | --- | --- |
| `live` | 取数时间 | 本次取数成功 |
| `cached` | `缓存 · N 分钟前` | 取数失败,缓存在 24 小时以内 |
| `expired` | `已过期 · N 天前` | 缓存超过 24 小时,整块内容淡出 |
| `unavailable` | `暂不可用` | 没有缓存,或缓存已损坏 |

四种状态下 payload 的字段结构完全一致,渲染层不必猜。旧版本写下的缓存会逐字段读取,不认识的字段直接丢弃。

成功的响应和滚动历史存在这里:

```text
~/Library/Caches/gold-show/latest.json
~/Library/Caches/gold-show/history.json
```

## 验证

跑一遍确定性测试和语法检查:

```bash
node --test
```

```bash
node --check gold-show.widget/fetch-price.mjs && bash -n gold-show.widget/run.sh scripts/install.sh
```

取一次实时报价:

```bash
./gold-show.widget/run.sh | jq
```

模拟主源失败,验证备源接管:

```bash
GOLD_SHOW_DISABLE_PRIMARY=1 ./gold-show.widget/run.sh | jq
```

模拟彻底断网,验证缓存降级:

```bash
GOLD_SHOW_GOLD_API_URL=http://127.0.0.1:9 GOLD_SHOW_VANG_URL=http://127.0.0.1:9 GOLD_SHOW_FX_URL=http://127.0.0.1:9 ./gold-show.widget/run.sh | jq
```

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `GOLD_SHOW_NODE_BIN` | 指定 Node.js 可执行文件,绕过自动查找 |
| `GOLD_SHOW_CACHE_DIR` | 缓存目录,默认 `~/Library/Caches/gold-show` |
| `GOLD_SHOW_TIMEOUT_MS` | 单次请求超时,默认 `7000` |
| `GOLD_SHOW_GOLD_API_URL` | 覆盖金价主源 |
| `GOLD_SHOW_VANG_URL` | 覆盖金价备源 |
| `GOLD_SHOW_FX_URL` | 覆盖汇率接口 |
| `GOLD_SHOW_DISABLE_PRIMARY` | 置 `1` 跳过主源 |
| `GOLD_SHOW_DISABLE_FALLBACK` | 置 `1` 跳过备源 |
| `UBERSICHT_WIDGETS_DIR` | 安装脚本的目标组件目录 |
| `GOLD_SHOW_SKIP_OPEN` | 置 `1` 让安装脚本不要启动 Übersicht |

取数逻辑本身([`lib/price.mjs`](gold-show.widget/lib/price.mjs))是纯 Node,不依赖 macOS。配合 `GOLD_SHOW_CACHE_DIR` 就能在别的系统上拿到同样的 JSON,接给别的桌面组件用。

## 卸载

```bash
rm "$HOME/Library/Application Support/Übersicht/widgets/gold-show.widget"
```

```bash
rm -rf "$HOME/Library/Caches/gold-show"
```

## 许可

[MIT](LICENSE)
