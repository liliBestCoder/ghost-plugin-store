# ghost-license-server

Ghost Proxifier 付费插件的自动化发码后端（Cloudflare Workers + D1，零第三方依赖）。

## 设计方案（离线预签发码池 · 根私钥永不上云）

Ghost Proxifier 客户端采用 **100% 本地离线验签**（ECDSA P-256），不依赖在线激活服务器。为了在不把「正式根私钥」上传到任何服务器的前提下实现「付款后自动发码」，服务端采用 **离线预签发码池** 方案：

```
维护者离线机器（持有根私钥）
  └─ tools/batch_issue.py 批量预签发分周到期码池（每档 100 个，分 10 周阶梯到期）
       └─ 导入 Cloudflare D1（license_pool 表，服务端仅存公钥用于入库验签）

买家在面包多完成支付
  ├─ 路径 1：面包多 POST /api/webhook/mbd ──▶ Worker 调 x.mbd.pub/api/order-detail 二次验单 ──▶ D1 原子扣减 1 个码并绑定订单
  └─ 路径 2：买家打开付费内容里的 /claim 页输入订单号 ──▶ POST /api/claim（即使回调延迟也会实时向面包多验单发码；重复查询原样找回）

买家复制授权码 ──▶ Ghost Proxifier「插件中心 → 商店 → 输入许可」──▶ 本地离线验签，立即解锁
```

### 为什么「分周阶梯到期」不会让后买的人吃亏？

Ghost 离线授权码的到期时间是固定 UTC 时间戳。`batch_issue.py` 会把每档 100 个码分成 10 批（每批间隔 7 天，如月卡 `+37d, +44d, +51d, ..., +100d`）。发码时 Worker 按 `expires_at >= 当前时间 + 套餐天数` 优先取最近一批，保证任意一天下单的买家实际可用时长都在 **30~37 天（月度）/ 90~97 天（季度）/ 365~372 天（年度）** 之间。

---

## 内置商品映射（`src/products.js`）

| 插件 | 版本 | 价格 | 面包多 `urlkey` | 最少有效天数 |
|---|---|---|---|---|
| **PAT All in One** (`com.ghostproxifier.pat-all-in-one`) | 月度版 | ¥9.9 | `YZaXk5ZpZw==` | 30 |
| **PAT All in One** (`com.ghostproxifier.pat-all-in-one`) | 季度版 | ¥22.9 | `YZaXk5Zpaw==` | 90 |
| **PAT All in One** (`com.ghostproxifier.pat-all-in-one`) | 年度版 | ¥99.9 | `YZaXk5ZpbA==` | 365 |
| **茄盒 Snagbox** (`com.ghostproxifier.snagbox`) | 月度版 | ¥19.9 | `YZaWkp1xZw==` | 30 |
| **茄盒 Snagbox** (`com.ghostproxifier.snagbox`) | 季度版 | ¥59.9 | `YZaWkp9paQ==` | 90 |
| **茄盒 Snagbox** (`com.ghostproxifier.snagbox`) | 年度版 | ¥179.9 | `YZaWkp9paw==` | 365 |

后续新增插件可直接修改 `src/products.js`，或通过环境变量 `PRODUCT_MAP_JSON` 动态追加。

---

## 一、部署 Cloudflare Worker 与 D1 数据库

```bash
cd license-server
npm install -g wrangler
wrangler login

# 1. 创建 D1 数据库，把终端输出的 database_id 填入 wrangler.jsonc
wrangler d1 create ghost-licenses

# 2. 初始化表结构
wrangler d1 execute ghost-licenses --remote --file=schema.sql

# 3. 写入生产密钥（切勿提交到仓库）
wrangler secret put MBD_DEVELOPER_KEY    # 面包多开发者 Key（https://mbd.pub/o/config/developer）
wrangler secret put ADMIN_IMPORT_TOKEN   # 自定义高强度随机串，用于导码与查库存（如 openssl rand -hex 32）

# （可选）库存不足 Telegram 提醒
wrangler secret put TELEGRAM_BOT_TOKEN
wrangler secret put TELEGRAM_CHAT_ID

# 4. 部署上线
wrangler deploy
```

部署成功后会拿到你的 Worker 地址，例如：
`https://ghost-license-server.<你的子域名>.workers.dev`

---

## 二、配置面包多（mbd.pub）

1. **开通闪电结算（必须）**：前往 [面包多交易设置](https://mbd.pub/o/config/transaction/profile) 申请并开通 **⚡️闪电结算**（未开通时面包多不会发送支付回调）。
2. **填写回调地址**：前往 [面包多开发者设置](https://mbd.pub/o/config/developer)：
   - 复制「开发者 Key」填入上面的 `MBD_DEVELOPER_KEY`；
   - 将 **回调 URL (`call_back_url`)** 设置为：
     ```
     https://ghost-license-server.<你的子域名>.workers.dev/api/webhook/mbd
     ```
3. **在商品的「付费内容」里贴上领码页链接**：
   面包多不提供向买家发私信/邮件的接口，请在每个付费作品的「付费内容」中放上领码页地址：
   ```
   感谢购买！请打开官方自助领码页，粘贴你的面包多订单号即可立即领取离线授权码：
   https://ghost-license-server.<你的子域名>.workers.dev/claim

   订单号查看方式：面包多「我的 → 订单」→ 复制订单详情里的订单号。
   领取后打开 Ghost Proxifier → 插件中心 → 商店右上角「输入许可」粘贴激活即可。
   ```

---

## 三、离线批量生成授权码并导入 D1

> ⚠️ **安全铁律**：生成的码池文件请始终放在 **Git 仓库之外的目录**（脚本会自动拒绝写入任何 `.git` 目录内），绝不要提交到公开仓库！

### 1. 本地离线批量签发

```bash
# 为 PAT All in One 三个档位各生成 100 个码（共 300 个，分 10 周阶梯到期）
python tools/batch_issue.py generate \
  --key "C:\path\to\root-private.pem" \
  --plugin com.ghostproxifier.pat-all-in-one \
  --count 100 --cohorts 10 \
  --out "C:\ghost-license-batches\pat-20261207"
```

也可以加 `--all-plugins` 一次性给所有付费插件生成。脚本会自动用内置官方根公钥对每一张码做自校验，生成：
- `import_payload.json`（给 HTTP 接口导入）
- `import_d1.sql`（给 `wrangler d1 execute` 直接导入）
- `summary.txt`（各批次数量与到期时间汇总）

### 2. 导入 Cloudflare D1（任选一种）

**方式 A：通过管理接口导入（推荐，服务端会再逐条验签）**
```bash
python tools/batch_issue.py upload \
  --file "C:\ghost-license-batches\pat-20261207\import_payload.json" \
  --url "https://ghost-license-server.<你的子域名>.workers.dev/api/admin/import" \
  --admin-token "<你的 ADMIN_IMPORT_TOKEN>"
```

**方式 B：直接执行 SQL**
```bash
wrangler d1 execute ghost-licenses --remote --file="C:\ghost-license-batches\pat-20261207\import_d1.sql"
```

### 3. 随时查看剩余库存

```bash
curl -H "Authorization: Bearer <你的 ADMIN_IMPORT_TOKEN>" \
  "https://ghost-license-server.<你的子域名>.workers.dev/api/admin/stock"
```

当某档位可用库存低于 `LOW_STOCK_THRESHOLD`（默认 `20`）时，若配置了 Telegram Bot 会自动发补货提醒。

---

## 四、接口清单

| 路径 | 方法 | 说明 |
|---|---|---|
| `/health` | `GET` | 健康检查 |
| `/` 或 `/claim` | `GET` | 买家自助领码网页（支持 `?order_id=...` 自动填入） |
| `/api/claim` | `POST` | 自助领码 JSON 接口 `{ "orderId": "..." }`，自带按 IP 限流与幂等保护 |
| `/api/webhook/mbd`（兼容 `/api/webhook`） | `POST` | 面包多作品页支付回调入口（强制经 `x.mbd.pub/api/order-detail` 二次核验） |
| `/api/admin/import` | `POST` | 管理员批量入库（`Authorization: Bearer <ADMIN_IMPORT_TOKEN>`，逐条 ECDSA 验签） |
| `/api/admin/stock` | `GET` | 管理员查询各插件档位有效库存、过期未发库存与累计订单数 |

---

## 五、运行本地自动化测试

需要 Node.js 22.5+（使用内置 `node:test` 与 `node:sqlite`，零外部依赖）：

```bash
cd license-server
npm test
```
