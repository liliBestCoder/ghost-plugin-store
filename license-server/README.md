# Ghost 插件管理

[管理后台](https://ghost-plugin-admin.ghostproxifier.workers.dev/) 使用独立的管理员密钥，刷新或退出即清除页面内的登录状态。仅在可信设备上操作，切勿把管理员密钥、交付 TXT、库存密钥或签名私钥提交到仓库。

## 兑换卡

- 在「兑换卡库存」选择 PAT All in One 或隧道（Tunnels），再选择月度、季度或年度，每批生成 1 至 50 张。将 TXT 作为卡密导入链动小铺同一档商品。重复下载仍为原批次的未领取链接，不应当作补货再次导入。原有的 150 张 PAT 卡使用迁移前的交付文件。
- 商店购买时确认复制机器码。找回入口在付费插件的「输入许可」中。买家付款后打开订单里的领码链接，在原电脑粘贴机器码。打开只预览，首次领取才计时。发放记录按授权编号查询。已售未领的兑换卡也计入可领取库存。
- 同一兑换码与机器码可重复找回，到期日不变。D1 保存 token_hash、授权编号、套餐、首次领取窗口和密文。未领卡的 sealed 为 stock-v3 凭证，使用独立的 HMAC 校验。默认首次领取窗口为北京时间连续 1095 天。首次领取后由条件更新写入 claimed_at 并用 bound-v2 密文替换凭证。授权期从服务器签发时起算 30、90 或 365 天。
- CLI 也可通过同一后台生成一档库存。用 python tools/issue_vouchers.py --plugin tunnels --tier month --count 10 --out <private-dir> 并在提示时输入管理员密钥。省略 --plugin 时默认 PAT All in One。若下载中断先检查后台批次，防止重复生成。

## 社区插件

可将[提交指南与申请模板](https://ghost-plugin-admin.ghostproxifier.workers.dev/apply)发给开发者。开发者通过官方 QQ 群 945138408 提交，群消息不会自动建单。管理后台的「社区插件审核」提供四步说明。申请详情区分待审核、已签名待发布、注册表已发布待同步和已上架。只有线上注册表与商店目录都匹配该插件时才显示已上架。

1. 管理员在「社区插件审核」录入 GitHub 仓库、开发者公钥、名称和简介。请通过独立渠道核对公钥。当前只新增免费插件，已有插件更换公钥、撤销和付费配置走人工流程。
2. 系统验证最新 ghost-plugin.json、开发者签名、版本包大小和 SHA-256。审核人还需核对源码、权限和安装包是否可信。批准表示信任开发者后续用同一把密钥签发的更新。
3. 输入完整插件 ID 批准，内部服务再次检查发布物，读取经根公钥验签的最新注册表并仅追加一项，增加 seq 后签名。审核内容改变则驳回重录。前一版完成发布后再批准下一条。
4. 注册表和商店工作流每 15 分钟分别轮询，时间可能延迟。可在 GitHub Actions 手动依次运行 publish 和 Sync approved plugins。注册表验签失败、基线变更时停止，不能强制覆盖。先检查 GitHub 运行记录。注册表提交成功而 Release 失败时可重跑。商店仅添加已在签名 Release 中收录且开发者公钥匹配的条目。

## 运维

在 wrangler.jsonc 和 wrangler.signer.jsonc 填写同一 D1 标识。先执行 schema.sql，再执行 operations.sql。旧库升级时重新执行幂等的 operations.sql 创建 batch_products 表，未映射的旧批次仍按 PAT 处理。部署顺序为内部签名服务、公共领码服务、管理后台。每个配置分别运行 wrangler deploy --config <文件> --keep-vars。先运行 npm test。不要回滚到只识别旧预签名的版本。

- 内部 ghost-license-signer 禁用公网路由和预览。LICENSE_ROOT_PKCS8 为客户端信任的生产 P-256 根密钥，PKCS#8 DER Base64。STOCK_KEY 为独立的随机库存密钥，需永久安全备份，丢失会导致未领卡校验和批次导出失败。OPS_DIGEST 和 FEED_DIGEST 是两个独立的 48 字符随机 base64url 令牌的 SHA-256 小写十六进制摘要。均通过 Worker Secrets 设置。密钥变更前安排备份和迁移。
- 领码 Worker 只可转发到 /claim。管理 Worker 只转发 /ops 和 /feed，内部服务分别校验权限。只有管理员密钥能审批。两个 GitHub 仓库使用同名 GHOST_APPROVED_FEED Secret 保存只读令牌，无法写库存或签名。根密钥也能签注册表，严格限制内部服务部署权限。
- D1 保存申请快照、批准结果、签名文档、批次和日志。没有存储明文兑换卡。首次发放历史按已领卡查询。原管理员库存 API 仍使用独立的 ADMIN_IMPORT_TOKEN。
