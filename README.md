# Ghost Proxifier 插件商店静态站点

这是 [Ghost Proxifier](https://ghostproxifier.com) 插件商店的公开静态站点仓库，部署为 `https://store.ghostproxifier.com/`。它由主仓库（私有）的 `examples/store-static/` 同步而来，是插件中心商店页（`ghost-store/1`）的参考实现：原生 HTML/CSS/JavaScript 的响应式卡片布局，展示插件图标、版本、描述、安装按钮和主页链接，支持跳转链动小铺结账。

`v1/` 是当前部署到 `https://store.ghostproxifier.com/v1/` 的全部内容。文中提到的 `docs/plugin-sdk/spec-store-bridge.md`、`src/modules/ui/web/store-bridge.js`、`.agents/AGENTS.md`、`src/tests/frontend/` 下的测试文件均指**主仓库（私有）**里的路径，本仓库不包含它们。

| 文件 | 内容 |
|---|---|
| `v1/index.html` | 骨架。CSP 在 `<meta>` 里：`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://t.ghostproxifier.com/capture/`。没有内联脚本、没有内联样式 |
| `v1/store.js` | 商店展示与客户端桥，暴露 `window.ghostStorePage` |
| `v1/analytics.js` | 商店访问与点击统计，不加载外部 SDK |
| `v1/store.css` | 响应式卡片布局、深色/浅色主题，只用系统字体 |
| `v1/icons/` | 同源插件图标与缺失或加载失败时的默认图标 |
| `v1/catalog.json` | 展示用目录：`{v:1, plugins:[{id, version?, minAppVersion?, name:{en, zh?}, description?, homepage?, icon?, paid?, pricing?}]}`。付费插件可带 `paid:true` 与 `pricing:{currency, tiers:[{id: month|quarter|year, amount, price, checkoutUrl}]}`，其中 `checkoutUrl` 是发布者在链动小铺后台生成的结账链接，客户端内点「购买」后确认复制机器码，再打开结账链接。**只用于显示**——装什么、装哪个版本永远由 Ghost 自己验过签的注册表决定，与这份文件无关 |

## 商店页不在信任链里，所以它只说一句话

- 它发出的每条消息都是 `{ch:"ghost-store/1", v:1, type}` 加**至多**一个 `id`（`openLink` 是 `url`，`resize` 是 `height`）。**永远不带版本号**、包地址、哈希或公钥（规范 §1，见主仓库 `docs/plugin-sdk/spec-store-bridge.md`）。`catalog.json` 里的 `version` 只用来画「可升级」按钮。
- 出站只有一处：`window.parent.postMessage(msg, SHELL_ORIGIN)`，`SHELL_ORIGIN` 是固定的 `http://127.0.0.1:23551`，**绝不用 `'*'`**。
- 入站镜像壳侧（Ghost 主程序，即主仓库 `src/modules/ui/web/store-bridge.js`）的三道校验：`event.origin === SHELL_ORIGIN`、`event.source === window.parent`、信封是 `ghost-store/1` v1；再判类型与字段。不过的只计数（`dropped()`），**不回话**。
- 外来的字符串（目录、壳发来的状态）一律 `textContent`，去掉控制字符与双向控制字符。
- 一个插件同一时刻只有一个在途操作；壳对它丢弃的消息不回话，所以 5 秒内没等到 `accepted` 就把按钮还给用户。
- `result.error` 只认三个粗粒度值（`network_failed` / `verify_failed` / `user_cancelled`），各有一句固定文案，其余一律通用文案；`user_cancelled` 不显示错误。
- 商店侧已支持付费插件（价格、购买跳转、授权状态展示，见下「购买与许可」）；`activate` / `requestMachineId` 仍未由客户端发送——授权激活闭环在客户端侧实现，契约见 [license-server/README.md](license-server/README.md)。

## 购买与许可（付费插件）

付费插件的购买按钮打开对应档位的链动小铺商品页。买家付款后打开卡密中的领码链接，在官方领码页确认领取，然后在 Ghost Proxifier「插件中心 → 商店 → 输入许可」粘贴授权码。每次购买固定期限，到期手动续费。

六档售价和结账链接在 [v1/catalog.json](v1/catalog.json) 中配置。客户端内的商店经用户确认显示机器码，结账链接不携带机器码。付款后，在订单领码页粘贴机器码。签发、领码及库存维护见 [license-server](license-server/README.md)。

## 托管要求（部署时必须满足）

1. **独立子域** `store.ghostproxifier.com`，不能放在 `ghostproxifier.com/store/`：侧栏广告在 `ghostproxifier.com`，同一个 origin 会让壳的第一道校验失效。
2. **HTTPS**。
3. 响应头：
   - `Content-Security-Policy: frame-ancestors http://127.0.0.1:23551`（`<meta>` 里的 CSP 设不了 `frame-ancestors`，必须是响应头；这里补的是 `frame-ancestors` 一条，不放宽 `<meta>` 已有的 `default-src`/`script-src`/`style-src`/`img-src`/`connect-src`）
   - `Referrer-Policy: no-referrer`
   - `X-Content-Type-Options: nosniff`
4. 不设 cookie、不加载第三方脚本。只有 Ghost Proxifier 客户端中的商店会通过固定代理发送访问和点击事件。
5. `catalog.json` 与注册表同步：注册表下架或吊销的插件，目录里也要撤掉（撤不撤不影响安全——壳会拒——但会让用户看到一个点了就失败的按钮）。

**GitHub Pages 设不了自定义响应头，因此本仓库不启用 Pages。** 部署走 Cloudflare Pages 或 Netlify，两者都认根目录下的 `_headers` 文件（格式相同）：

```
/v1/*
  Content-Security-Policy: frame-ancestors http://127.0.0.1:23551
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
```

## 商店统计

仅在嵌入 WebView2 的商店收到来自 Ghost 父窗口、通过来源和内容校验的状态消息后，才默认统计访问和安装、购买点击。独立浏览器、普通网页嵌入、仅带 app 参数的链接均不上报。浏览器开启全局隐私控制（GPC）或请勿追踪（DNT）时，页面加载后不发送统计请求，并尝试移除本地随机访客标识。其他情况下，商店使用本地随机标识 ghost-store.stats.v1 做访客去重。浏览器限制存储时仅当前页面有效。不同客户端或存储分区可能各计一位访客。

统计经 `https://t.ghostproxifier.com/capture/` 发送至 PostHog，均携带 `surface=plugin_store、source=ghost_client` 和固定的商店路径。仅使用公开项目令牌。请求不附加凭据或来源地址，不主动查询 IP，代理仍能看到网络连接来源。不开启页面录制、自动采集或用户资料处理。统计请求不含机器码、许可、兑换码、搜索词、实际 URL 参数、已安装清单或桥消息。

| 事件 | 触发时机 | 业务字段 |
|---|---|---|
| `$pageview` | 商店首次可见时，页面重新加载或嵌入页从隐藏恢复时再次统计 | 无 |
| `plugin_install_click` | 客户端内点击可用的安装按钮 | `plugin_id`、`plugin_name` |
| `plugin_buy_click` | 点击购买或续费，或再次点击已选档位进入结账，仅切换档位不计 | `plugin_id`、`plugin_name`、`tier` |

名称来自校验后的目录，优先用中文名，缺失时用英文名。点击量只反映意向，不代表安装成功或完成支付。筛选、搜索及状态重绘不计访问。统计发送失败不重试，不影响商店功能。

## 测试

可选的 `icon` 展示字段只接受 `icons/文件名.png` 或 `icons/文件名.webp`，不接受外部 URL、目录跳转或查询参数。缺失或加载失败时使用 `icons/plugin-default.svg`。图标不会发送给客户端，不参与安装决策。

普通浏览器中的 Homepage 在新标签页打开；嵌入 Ghost 时仍通过 `openLink` 交给客户端打开。安装、升级、启停和卸载仍由 Ghost 客户端执行。

商店页与商店桥的测试套件（`ghost_fe_store_page_test` / `ghost_fe_store_contract_test`，`src/tests/frontend/suite_store_page.js` / `suite_store_contract.js`）位于主仓库，不随本站点仓库发布。

## 同步

本仓库的 `v1/` 内容应与主仓库 `examples/store-static/v1/` 保持字节一致；改动请先提交到主仓库，再原样同步过来。
