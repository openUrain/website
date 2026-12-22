# 主域 Account 正式路由

官网由 Cloudflare Pages 提供静态资源。账户入口是 [openurain.com/account](https://openurain.com/account)。
生产 issuer 为 `https://openurain.com`。登录、邀请注册、验证、找回、改密和退出均在该域名进行。

## 路由与构建

运行 `npm ci`、`npm run check`、`npm run build` 和 `node --test platform/apex/*.test.mjs`。
Pages 仅发布根目录的 `dist/`。以下 [Worker Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/) 使用 HTTPS，主机均为 `openurain.com`。

| Worker 与入口 | 路径 |
| --- | --- |
| `openurain-account-center-v2` · `account-route.mjs` | `/account`、`/account/*` |
| `openurain-account-identity` · `identity-route.mjs` | `/ui/v2/login`、`/ui/v2/login/*`、`/.well-known/openid-configuration`、`/oauth/v2/authorize*`、`/oauth/v2/keys`、`/oauth/v2/token`、`/oauth/v2/revoke` |

- 裸路径 `/account` 用作无查询入口。通知使用 `/account/?message=…`，回调使用 `/account/callback`。禁止扩大为 `/account*`。
- 授权路由末尾的星号用于携带查询参数。Worker 只接受路径完全等于 `/oauth/v2/authorize` 的授权请求。只开放 `authority.mjs` 列明的路径、方法、参数、客户端及回调。管理、内省和内部转发接口保持私有。
- 公开 [Discovery](https://openid.net/specs/openid-connect-discovery-1_0.html) 仅发布已经核对的主域端点、授权码、S256、原生刷新及撤销方式。身份服务如改变签发者、密钥地址或必要能力，返回 503。用户资料和服务端内省保持私网访问。新客户端接入前同时核对 [元数据](https://www.rfc-editor.org/rfc/rfc8414.html)、客户端登记和实际路由。
- 账户 Worker 先校验路径，再从 `ASSETS` 读取 `platform/apex/dist/account/`。业务请求经 `APEX_BFF_ORIGIN` 访问私网服务，`APEX_ACCOUNT_ISSUER_MODE` 为 `apex`。身份 Worker 经 `APEX_AUTHORITY_ORIGIN` 和 `APEX_OIDC_MACHINE_ORIGIN` 分离浏览器与令牌请求。VPC Service 使用双向 TLS、完整证书和主机名校验。禁止公网回退。
- 两个 Worker 都关闭 workers.dev、预览 URL、调用日志和追踪。示例配置默认关闭，实际绑定和密钥由部署环境管理。部署前对照当前生效版本核对绑定并执行 `wrangler deploy --dry-run`。不要直接将历史候选配置发布到现网。

## 第三方登录（候选，默认关闭）

现有 `/ui/v2/login/*` 包含登录服务的 `POST /ui/v2/login/social/start` 与 `GET /ui/v2/login/social/callback`。候选需另将 `openurain.com/idps/callback*` 指向同一身份 Worker：星号仅为携带查询参数，Worker 严格接受 `GET /idps/callback`，交给私网身份代理而非登录 UI。不扩大至 `/idps/*`。

在隔离环境核对身份代理实际发出的 provider `redirect_uri`、两次回跳、浏览器事务 Cookie 和原应用回跳后，再考虑配置提供方。仅在本次验收所用的 Worker 和私网代理中将 `APEX_SOCIAL_LOGIN_ENABLED` 设为 `1`。不记录回跳查询、Cookie 或令牌。关闭开关即恢复既有登录行为，现有回调不变。

单账号试点由 `social-pilot.mjs` 的 `socialPilot(current)` 包装已核验的现网身份 Worker。保留原有绑定、限流、私网连接、兼容日期和既有处理程序。使用受限绑定 `APEX_SOCIAL_PILOT_IP` 和开关 `APEX_SOCIAL_LOGIN_ENABLED`，安全页还依赖 `APEX_SECURITY_UI_ENABLED`。验收 IP 必须来自边缘直连请求。首次登录从官网直接选择 Google 或 GitHub，Account 核实提供方身份和唯一已验证邮箱后继续登录同一用户 ID，无需先登录安全页。试点请求转发到私网前才添加 `X-OpenUrain-Social-Pilot`，不得从浏览器透传。普通回跳和密码提交始终交给原处理程序。回退时恢复原版本并撤销单独的回调路由。

## 认证与限流

官网点击 Log in 后，同标签页只消耗一次短时点击标记。登录仍通过带 CSRF 的 POST 和 Code/S256 完成。官网回调签发会话后回首页，头像菜单提供个人主页和注销。独立访问账户中心保留手动入口。
认证响应禁止缓存。敏感 Cookie 使用主机范围、Secure、HttpOnly 和 SameSite。注销成功后清理官网及当前浏览器登录凭据。不得把回调查询、表单、Cookie、令牌或原始来源写入日志。

[来源字段](https://developers.cloudflare.com/fundamentals/reference/http-headers/) 仅取自直接公网请求的 `CF-Connecting-IP`。
拒绝来源缺失、冲突、Worker 子请求和不明确的地址改写。客户端转发头不提供身份依据。
签名绑定请求、来源、时间和随机数，私网接收方验证签名、时效和重放。依赖来源的写入在证明失效时关闭。

[Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) 绑定 `ACCOUNT_FORM_LIMIT` 以有效来源为键，每 10 秒 60 次，仅计签名表单 POST，退出除外。
不计页面、资源、回调、令牌交换或续期。超限返回 429，绑定不可用时拒绝受保护写入。
分布式计数只做粗限流。OVH 继续执行账户、邮件、邀请和来源限制。WAF 规则需用具备读取权限的身份单独核对。

### 页面与接口的验收要点

- 个人主页侧栏只有「个人资料」和「账号安全」两项。登录设备只在账号安全页提供入口，进入设备页后侧栏仍选中账号安全。
- 头像菜单只在用户点击注销时同源 GET `/account/logout`。返回的校验值禁止缓存，不能包含个人资料。GET 不删除会话。POST 仍须同源且带唯一匹配的 CSRF 校验值。官网会话过期时可用当前浏览器的入口校验值清理本地凭据，有效会话仍只接受该会话的校验值。POST 成功回跳并确认已退出后才切换菜单。旧版个人主页中的退出表单仍可直接提交。
- 仅注册、重发验证邮件、找回密码的 POST 允许返回代表投递未确定的 HTTP 202。保持冷却提示与禁止缓存。核对邮箱验证、密码重置的通知可经 `/account/?message=…` 到达。回调缺少登录事务时提示重新登录，不进行换票。

## 发布、检查与回退

1. 记录 Pages、两项 Worker、路由、绑定、OVH 服务、组织策略和数据库备份的可恢复版本。核对专用服务健康、回退镜像和证书有效性。不要将含密钥的设置导出到仓库。
2. 先核对私网依赖与后端，再核对 Worker，最后核对 Pages。检查主页、两款产品、404、账户入口、真实登录回首页、菜单、头像、注销、注册验证与找回。按已登记客户端核对 Discovery、JWKS、S256、回调、交换、续期及撤销。页面可达和模拟身份均不能代替真实回执。
3. 旧域只为已知书签、元数据和受支持的 S256 发起请求转向主域。旧凭据 POST 返回 410，需在新域重开流程。旧 Cookie 不跨主机复制。确认客户端配置及遗留书签依赖后再退役旧域跳转。
4. 发生持续认证异常时，按故障范围恢复上一组兼容的 Pages、Worker 和私网版本，逐项复查。跨 issuer 回退须同步核对旧入口、实例登录基址、客户端和授权回调，先确认旧链路可用。避免仅撤路由导致账户 404。禁止清库、覆盖现有账本或批量吊销会话。
