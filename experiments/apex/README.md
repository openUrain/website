# 主站账号中心：隔离预演

所有文件都在 `experiments/apex`，既不是 Pages Functions 部署目录，也不是静态发布目录。
官网默认构建不会启用这些处理器。预演用本机两个不同 HTTPS 主机，
在内存中建立临时 SQLite 数据，签发模拟身份，退出即丢弃。不输入真实账号、密码或密钥。
登录页、安全页中的密码操作在正式产品由 Account 负责；本地自动验收不访问外站，
可分发的离线版用说明替代所有外站链接。

## 运行

1. 使用 Node 24、npm、OpenSSL、Linux/macOS shell。在官网仓库根运行
   `npm ci && npm run check && npm run build`。在本目录运行 `npm ci && npm test`。
2. `sh run.sh` 只监听回环，在终端打印本次预演入口。自签测试证书仅供本地。
   推荐使用下一步自动验收，不改系统信任库。
3. 用已安装 Python Playwright 的环境运行
   `CHROMIUM=/path/to/chromium sh verify.sh /tmp/account-preview`。
   Chromium 仅信任本次临时证书公钥指纹，外站请求被禁止。
   fixture 由构建后的官网 HTML 在本机替换导航目标并附加会话存在性脚本，
   未修改主站部署配置。测试实际走浏览器 303 跳转、授权码、S256、一次性 state/nonce、
   RS256 签名与 userinfo，一次登录后重进账号页无需重复授权。
4. 另可运行 `node fixture/export.mjs /tmp/openUrain-Account-Preview.html`，
   双击打开的单文件只演示交互，不测试身份服务。
   `CHROMIUM=/path/to/chromium python fixture/offline.py /tmp/openUrain-Account-Preview.html`
   验证外联、提交、凭据与存储边界。未启用脚本时预览不工作。

## 边界和下一步

- `oidc.mjs` 固定正式 issuer、端点、回调和机密客户端认证；只有本机夹具
  能提供不同的回环来源。不要将预演 server、fake issuer、私钥或账户样例放入生产包。
  当前代码在 userinfo 校验后丢弃令牌，**不能**据此为生产用户提供账号操作。
- 正式路线仅挂载 `/account`、`/account/` 和明确的登录、资料、安全、头像、
  会话、回调、静态资源处理器，拒绝其余路径；不要代理整个 IdP。官网和产品介绍页仍可匿名浏览。
  只让服务端鉴权后的同源应用读取主站会话，`/account/presence` 的布尔值仅用于导航展示，
  不能作为产品准入凭证。禁止部署未受信任的同源脚本；同源路径不是隔离边界。
- 用**独立**预发机密 Web 客户端和强一致单写会话存储复演。
  回调分别精确登记，不共用现有客户端或任何生产秘密。D1 按预发/生产独立配置，
  只存 Cookie 摘要；正式必须有清理、限流、错误收敛、日志去敏和密钥管理。
  `schema.sql` 与 D1 形状的接口在 Node SQLite 已测，不是 D1 上线证据。
- 上线前必须补齐受控私网令牌交换、公钥、userinfo 和在线注销检查。网关固定专用受众、
  client、issuer、sub，只接受服务端短期加密令牌，不用管理 PAT、不转发浏览器 Cookie。
  只有 scope、在线状态与撤销检查通过才允许读取和在用户锁内写入。启动或依赖故障必须拒绝。
  资料写入必须保留其他字段；不把昵称和邮箱当作身份。头像先验证格式、重新编码，
  使用原生 self-only 用户授权。移除头像仍禁用。
- `accounts.active/profile/edit/photo/upload` 目前只有隔离实现；真实浏览器密码修改、找回、
  登录后注销与全局撤销须在真实预发 Account 上验收。当前“退出其他设备”只撤销主站记录，
  不等于撤销身份服务和所有独立客户端。为主站实现清晰登录状态、原生注销回跳和失败回退。
- 新增入口为资料中心，账号头像、昵称编辑与已验证标记分别解决图像管理、名称更新和验证确认；
  安全页提供修改及找回，设备页列出主站会话并允许退出其他浏览器。
  生产变更须经独立 PR、预览、审查、Owner 合并及分阶段发布；回退时关闭主站入口，
  保留原 Account 登录路径和既有客户端。
