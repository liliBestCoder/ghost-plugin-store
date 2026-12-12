# 链动小铺插件授权

买家收到的卡密是 https://ghost-license-server.ghostproxifier.workers.dev/claim 加上 # 和一条独立兑换码。打开链接只预览插件和套餐，点击领取才开始计时。领取页也接受粘贴完整链接或兑换码。任何持码人都能取回同一份离线许可，请勿公开卡密。

## 发行和补货

在受信任的本机安装 Python cryptography，使用客户端信任的生产根密钥。私钥只在本机使用。输出目录必须是 Git 仓库之外的新目录。

```sh
python tools/issue_vouchers.py --key <root-private.pem> --plugin pat-all-in-one --count 50 --out <private-dir>
npx wrangler d1 execute ghost-licenses --remote --file=<private-dir>/vouchers.sql
```

先核对数据库各档数量，再将 month.txt、quarter.txt、year.txt 分别用链动小铺「加卡 → TXT导入」上传至匹配的商品。每行一张，开启去重。SQL 中只有兑换码散列、加密的签名数据与授权元信息。TXT 是有价库存，须私密备份。不要把同一批次重复入库或跨商品混用。茄盒使用参数 `--plugin snagbox`，需单独生成。

一张卡有一个许可编号。签发器按北京时间为每个候选领取日预签，再通过兑换码派生的 AES-GCM 密钥封装签名。首次领取时 Worker 校验签名，D1 用条件更新锁定首次领取时间。按首次领取日的次日零点加 30、90、365 天计算截止时间，保证足期，最多多出不到一天。重复领取沿用原日期。默认支持连续 1095 天首次领取，已领取的卡超过窗口后仍可找回原许可。窗口到期前需为未售卡换批，为已售未领卡续签或补发，保留旧记录供找回。

## 运维

在 wrangler.jsonc 里配置目标 D1 数据库标识。首次部署执行以下命令。库存接口使用独立的管理员密钥。

```sh
npm test
npx wrangler d1 execute ghost-licenses --remote --file=schema.sql
npx wrangler secret put ADMIN_IMPORT_TOKEN
npx wrangler deploy
```

- GET /claim 或 / 展示同一领码页。链接的片段不会随 GET 发给服务器，页面读取后清除片段。
- POST /api/claim 接收 JSON 字段 token。传入布尔值 preview 为 true 时只预览，不领码。客户端不指定套餐或时间。
- GET /api/admin/stock 需要 Bearer 认证，按插件和套餐返回总数、已领、可领和未领卡最早截止日。last_day 是北京时间的 Unix 日编号。
- GET /health 返回服务模式。
