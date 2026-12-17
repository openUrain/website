# openUrain 主域账户

现行入口为 [账户中心](https://openurain.com/account)。发布、验收与回退请看 [正式路由](ROUTES.md)。
默认构建只将静态官网交给 Pages。账户中心与身份服务各使用一个独立的 Worker。

## 历史候选与回退参考

下文仅记录早期 Pages Functions 和 Service Binding 方案，便于查阅历史实现。不要依据此节配置现网。

仅 `npm run build:account-candidate` 生成待批准的 Pages 产物。它保留品牌、产品与 404 静态资源，
只将导航的账号入口改为 `/account`，并用布尔登录状态调整入口文字。未登录访问不影响产品内容。

## 入口与私有连接

1. `dist/_routes.json` 只列出 11 个账号路径，不用通配符。Pages 保留 `ASSETS` 静态回退；
   只转发账户页已知结果提示和授权回调必需参数，不转发浏览器直接给出的其他查询字段。
   `APEX_ACCOUNT_BRIDGE` Service Binding 只绑到同一 Cloudflare 账户的独立 Worker。
   用 `wrangler.example.jsonc` 创建正式配置前须填写批准的 VPC Service ID。Worker 无路由、没有 workers.dev
   或预览网址；只有一个 VPC Service，无 VPC Network、通配跳转或公共来源回退。
2. 专用 connector 只连接一个批准的 OVH 私有 IPv4 和 19453 端口，不开放公网入站。
   `apex-bff.openurain.internal` 只作为固定 Host/SNI 和证书名称，不增公共 DNS。VPC Service 使用
   HTTPS、`verify_full`、专用服务器 CA 和客户端证书。
   BFF 验证客户端链及批准指纹，允许两份指纹无中断轮换。
3. BFF 到私有 IdP 正向入口只读固定端点（token/JWKS/userinfo）和本机配置的私有 IPv4:19473。
   TLS SNI、HTTP Host 和令牌 issuer 始终是 `account.openurain.com`。另用独立 mTLS 到私有 Account 网关
   `apex-settings.openurain.internal:19463`，只访问自身资料和头像；不在 Cloudflare 上绑定网关或 IdP。
   需先部署已验收的 Account 网关候选并配置本地私有入口，不能把已有公共 Caddy vhost 当私有网关复用。
4. 现有 issuer/客户端全部不改。在专用生产项目新登记一个机密 Code/S256 客户端，精确回调
   `https://openurain.com/account/callback`、ClientSecretBasic、签发 RS256 JWT、唯一项目受众、
   禁止 refresh/offline access。由 Account 网关再验当前授权、已核实邮箱、同一不可变主体和撤销状态。
   密码管理仍打开原认证页面，可能需要再次验证；退出只影响主站，不做统一认证全局注销。

Cloudflare 参考：[Pages 路由](https://developers.cloudflare.com/pages/functions/routing/)、
[Service Binding](https://developers.cloudflare.com/pages/functions/bindings/)、
[VPC Service 与 mTLS](https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/)。
[Workers VPC 费用](https://developers.cloudflare.com/workers-vpc/platform/pricing/)目前为 beta 免费，
标准 Workers 配额/费用仍适用。先确认同账户 Pages/Worker 权限、Connectivity Directory Admin/Bind、
账户 SSL 证书写权限、每日请求配额和没有自动超额采购。任何证书或凭据只能交给批准的密码存储/部署端。

## OVH 的运行和轮换

运行 Node 24 的锁定发行版，使用独立非 root 服务、仅私有/loopback bind、不可写发布目录；
安装 `experiments/apex` 锁定依赖。示例单元不自动安装或启动。独立 EnvironmentFile 只设置
`APEX_ACCOUNT_ENABLE=1`、`APEX_PRIVATE_BIND`、`APEX_IDP_PRIVATE_IP`、`APEX_GATEWAY_PRIVATE_IP`。
systemd drop-in 只给这些必要的私有 IP 及 connector 源地址 `IPAddressAllow`，保留 `IPAddressDeny=any`。
为服务提供单元内命名的加密凭据，不要用环境变量传密钥。证书指纹文件是一至两条小写 SHA-256 十六进制行。

`session-keys` 格式为 `{"active":"当前版本","keys":{"当前版本":"32 字节随机密钥的无填充 base64url"}}`，
版本标识用 ASCII 字母/数字/下划线/连字符。换密钥时先让所有进程读到新旧两份但仍写旧版，
再将所有进程切换为写新版；等待超过 30 分钟并完成清理后移除旧密钥。会话和一次性登录事务在一台
OVH 主机的独立本地 SQLite 文件中用 WAL/事务同步，不放 NFS，不搭建独立副本，也不迁移历史数据。
访问令牌和临时授权材料分域加密；数据库不存原始浏览器 cookie，不持久化 refresh token。
登录事务最多 5 分钟，网站会话不超过 30 分钟且不晚于身份令牌和访问令牌过期。
最多 8192 会话、每账号 16 个、2048 正在进行的登录；每分钟清理。若整机恢复或丢失密钥，让用户重登，
不恢复密钥和历史会话快照。不记录 URL 查询、Referer、访问令牌、Cookie 或资料；上线前验证 Cloudflare
与 OVH 的现行日志和观测也不会留存这些字段。源码中的最小转发不等于边缘已关闭访问日志；
需在实际 Pages、Worker、Tunnel、OVH 和审计导出设置中单独核对登录回调查询不会落盘。

## 启用与回退门禁

1. 运行 `npm run check`、`npm run build`、`npm run build:account-candidate` 与
   `(cd experiments/apex && npm test)`。本机可使用隔离安装的 Wrangler 4.173.1 中的 Miniflare：
   `node platform/apex/worker-smoke.mjs /安装目录/node_modules/miniflare/dist/src/index.js`。
   然后独立验收 Cloudflare 重放实际 Cookie/Location、
   确认仅账户路径触发 Functions、TLS 握手/私有可达及无公共端口。
2. 合成预发使用另开的 IdP、证书、注册和本地磁盘。真实 Cloudflare VPC 连通、账号权限、账户邀请、
   生产 WAF 限流及负载停机均需单独核对，不能用本地合成凭据或普通代理证明。生产前确认未登录首页、
   产品、404 和缓存响应；仅批准后一名自愿用户验证自己的登录和设置。
3. 先准备 OVH 和私有 Worker，最后切换现有 Pages 构建与正式 Service Binding。不改根域 DNS、
   邮件、其他产品和旧 issuer。若失败，回退到最近健康的 Pages 版本或正常静态构建并撤回专用绑定；
   暂停专用客户端发新会话，由值班人停新 BFF，独立 Account 登录和其他客户端继续使用原链路。
