# 链动小铺插件授权

买家收到的卡密是 https://ghost-license-server.ghostproxifier.workers.dev/claim 加上 # 和一条独立兑换码。打开链接只预览插件和套餐，点击领取才开始计时。领取页也接受粘贴完整链接或兑换码。首次成功领取绑定用户输入的 16 位机器码。找回时需同时提供原兑换码和原机器码。领取前任何持码人都能抢先绑定，请勿公开卡密。

## 发行和补货

在受信任的本机安装 Python cryptography，使用客户端信任的生产根密钥。本机用于制作库存凭证，线上签名密钥仅放在内部签名 Worker 的 Secret 中。输出目录必须是 Git 仓库之外的新目录。

```sh
python tools/issue_vouchers.py --key <root-private.pem> --plugin pat-all-in-one --count 50 --out <private-dir>
npx wrangler d1 execute ghost-licenses --remote --file=<private-dir>/vouchers.sql
```

先核对数据库各档数量，再将 month.txt、quarter.txt、year.txt 分别用链动小铺「加卡 → TXT导入」上传至匹配的商品。每行一张，开启去重。SQL 中只有兑换码散列、加密的签名数据与授权元信息。TXT 是有价库存，须私密备份。不要把同一批次重复入库或跨商品混用。当前线上签发仅开放 PAT，茄盒保持下架。

每张卡的密文 sealed 在未领时保存原有的按日预签凭证。内部 Worker 校验该凭证后，用服务器当前时间和机器码签发仅含 PAT 的许可。月、季、年分别从成功签发起算 30、90、365 天。D1 条件更新同时写入 claimed_at 并用加密后的绑定许可替换 sealed。并发时仅返回胜出的许可。原卡默认支持连续 1095 天首次领取，已领卡超过窗口后仍可找回。未领卡到期前需安排换批或续签。旧版本无法解密已绑定的许可，请勿回滚至旧版领码逻辑。

## 运维

在 wrangler.jsonc 和 wrangler.signer.jsonc 配置同一个目标 D1 标识。首次部署执行以下命令。库存接口使用独立的管理员密钥。

```sh
npm test
npx wrangler d1 execute ghost-licenses --remote --file=schema.sql
npx wrangler deploy --config wrangler.signer.jsonc
# 用可信环境通过标准输入提供生产根密钥的 PKCS#8 DER Base64。禁止放进命令参数、配置文件或日志。
npx wrangler secret put LICENSE_ROOT_PKCS8 --config wrangler.signer.jsonc
npx wrangler deploy --config wrangler.jsonc
npx wrangler secret put ADMIN_IMPORT_TOKEN --config wrangler.jsonc
```

- GET /claim 或 / 展示同一领码页。链接的片段不会随 GET 发给服务器，页面读取后清除片段。
- POST /api/claim 接收 JSON 字段 token 和 machineId。传入布尔值 preview 为 true 时只预览，不领码。客户端不指定套餐或时间。
- GET /api/admin/stock 需要 Bearer 认证，按插件和套餐返回总数、已领、可领和未领卡最早截止日。last_day 是北京时间的 Unix 日编号。
- GET /health 返回公共服务模式。有效库存的预览还会校验签名密钥是否匹配客户端公钥。
- 签名 Worker 禁用 workers.dev、预览网址和公网路由，只允许内部服务绑定。根密钥另可签插件注册表，能修改签名 Worker 的人也能使用该密钥，须限制部署权限。
