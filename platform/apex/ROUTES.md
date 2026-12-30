# 主域 Account 正式路由

官网由 Cloudflare Pages 提供静态资源。账户入口是 [openurain.com/account](https://openurain.com/account)。
生产 issuer 为 `https://openurain.com`。登录、注册、验证、找回、改密和退出均在该域名进行。

## 路由与构建

运行 `npm ci`、`npm run check`、`npm run build` 和 `node --test platform/apex/*.test.mjs`。
Pages 仅发布根目录的 `dist/`。以下 [Worker Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/) 使用 HTTPS，主机均为 `openurain.com`。

| Worker 与入口 | 路径 |
| --- | --- |
| `openurain-account-center-v2` · `account-route.mjs` | `/account`、`/account/*` |
| `openurain-account-identity` · `identity-route.mjs` | `/login`、`/ui/v2/login`、`/ui/v2/login/*`、`/.well-known/openid-configuration`、`/oauth/v2/authorize*`、`/oauth/v2/keys`、`/oauth/v2/token`、`/oauth/v2/revoke` |

- 裸路径 `/account` 用作无查询入口。通知使用 `/account/?message=…`，回调使用 `/account/callback`。禁止扩大为 `/account*`。
- 授权路由末尾的星号用于携带查询参数。Worker 只接受路径完全等于 `/oauth/v2/authorize` 的授权请求。只开放 `authority.mjs` 列明的路径、方法、参数、客户端及回调。管理、内省和内部转发接口保持私有。
- 公开 [Discovery](https://openid.net/specs/openid-connect-discovery-1_0.html) 仅发布已经核对的主域端点、授权码、S256、原生刷新及撤销方式。身份服务如改变签发者、密钥地址或必要能力，返回 503。用户资料和服务端内省保持私网访问。新客户端接入前同时核对 [元数据](https://www.rfc-editor.org/rfc/rfc8414.html)、客户端登记和实际路由。
- 账户 Worker 先校验路径，再从 `ASSETS` 读取 `platform/apex/dist/account/`。业务请求经 `APEX_BFF_ORIGIN` 访问私网服务，`APEX_ACCOUNT_ISSUER_MODE` 为 `apex`。身份 Worker 经 `APEX_AUTHORITY_ORIGIN` 和 `APEX_OIDC_MACHINE_ORIGIN` 分离浏览器与令牌请求。VPC Service 使用双向 TLS、完整证书和主机名校验。禁止公网回退。
- 两个 Worker 都关闭 workers.dev、预览 URL、调用日志和追踪。示例配置默认关闭，实际绑定和密钥由部署环境管理。部署前对照当前生效版本核对绑定并执行 `wrangler deploy --dry-run`。不要直接将历史候选配置发布到现网。

## 同源验证与回跳

沿用身份 Worker 的 `/ui/v2/login/*` 路由和绑定。私网代理和 Login V2 必须同步允许 `/ui/v2/login/altcha/` 下的四个精确 GET 文件 `widget.js`、`widget.css`、`zh-cn.js`、`pbkdf2.js` 以及签名的 `POST challenge`。均无查询。不要把目录作为开放代理。保留主域 CSP、CSRF、来源签名、Cookie 路径和原机器接口隔离。

登录、注册、重发、找回、挑战、第三方起止及登录回调统一到同一个 Login V2 写实例，避免跨进程丢失挑战签名、浏览器事务或回跳票据。保留原绑定、版本和发信账本。先准备私网目标和代理，再成对切换身份 Worker 与登录实例，回退时同时恢复。核对 `APEX_ENROLLMENT_UI_ENABLED` 与 Account 公开注册策略。账户服务已登录时直接回到官网，自动继续失败时才显示手动表单。应用回调保持原来的客户端、state 和 PKCE 校验。

## 第三方登录（独立开关，默认关闭）

公开模式使用正式 `identity-route.mjs`，由 Account 的 `ACCOUNT_SOCIAL_LOGIN_ENABLED` 明确启用，并关闭所有单账号试点开关。按原应用逐一核对客户端 ID 和回调。尚未独立验证的 Google 或 GitHub 配置保持关闭。首次需要本地密码时，仅签名的 `POST /ui/v2/login/login` 携带唯一合法的 `social_proof` 才能额外转发事务 Cookie，此响应仅允许清除该事务。身份绑定及账户授权继续由 Account 决定。

现有 `/ui/v2/login/*` 包含登录服务的 `POST /ui/v2/login/social/start` 与 `GET /ui/v2/login/social/callback`。启用时另将 `openurain.com/idps/callback*` 指向同一身份 Worker：星号仅为携带查询参数，Worker 严格接受 `GET /idps/callback`，交给私网身份代理而非登录 UI。不扩大至 `/idps/*`。

在隔离环境核对身份代理实际发出的 provider `redirect_uri`、两次回跳、浏览器事务 Cookie 和原应用回跳后，再考虑配置提供方。仅在本次验收所用的 Worker 和私网代理中将 `APEX_SOCIAL_LOGIN_ENABLED` 设为 `1`。不记录回跳查询、Cookie 或令牌。关闭开关即恢复既有登录行为，现有回调不变。

只保留用于隔离验收与回退的单账号试点由 `social-pilot.mjs` 的 `socialPilot(current)` 包装已核验的现网身份 Worker。保留原有绑定、限流、私网连接、兼容日期和既有处理程序。使用受限绑定 `APEX_SOCIAL_PILOT_IP` 和开关 `APEX_SOCIAL_LOGIN_ENABLED`，安全页还依赖 `APEX_SECURITY_UI_ENABLED`。验收 IP 必须来自边缘直连请求。首次登录从官网直接选择 Google 或 GitHub，Account 核实提供方身份和唯一已验证邮箱后继续登录同一用户 ID，无需先登录安全页。试点请求转发到私网前才添加 `X-OpenUrain-Social-Pilot`，不得从浏览器透传。普通回跳和密码提交始终交给原处理程序。回退时恢复原版本并撤销单独的回调路由。

## 认证与限流

官网 Log in 直达 /login。未登录时仅从同源账户表单获取 CSRF 字段，向固定的 /account/login 提交 POST，以 Code/S256 开始登录。整个过程不依赖浏览器存储。官网回调签发会话后回首页，头像菜单提供个人主页和注销。独立访问账户中心保留手动入口。
认证响应禁止缓存。敏感 Cookie 使用主机范围、Secure、HttpOnly 和 SameSite。注销成功后清理官网及当前浏览器登录凭据。不得把回调查询、表单、Cookie、令牌或原始来源写入日志。

[来源字段](https://developers.cloudflare.com/fundamentals/reference/http-headers/) 仅取自直接公网请求的 `CF-Connecting-IP`。
拒绝来源缺失、冲突、Worker 子请求和不明确的地址改写。客户端转发头不提供身份依据。
签名绑定请求、来源、时间和随机数，私网接收方验证签名、时效和重放。依赖来源的写入在证明失效时关闭。

[Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) 绑定 `ACCOUNT_FORM_LIMIT` 以有效来源为键，每 10 秒 60 次，仅计签名表单 POST，退出除外。
不计页面、资源、回调、令牌交换或续期。超限返回 429，绑定不可用时拒绝受保护写入。
分布式计数只做粗限流。OVH 继续执行账户、邮件、邀请和来源限制。WAF 规则需用具备读取权限的身份单独核对。

### 页面与接口的验收要点

- 只有官网 [个人主页](https://openurain.com/account) 可以修改 openUrain 昵称和头像。产品仅可读取登录者本人的账户资料。各产品自己的昵称和头像由产品管理。验证官网修改时，使用同源表单、有效的官网会话和 CSRF 校验值。昵称或图片只能提交一份，不能指定目标用户或产品。密码和设备管理继续走账号安全页。
- 个人主页侧栏只有「个人资料」和「账号安全」两项。登录设备只在账号安全页提供入口，进入设备页后侧栏仍选中账号安全。
- 头像菜单只在用户点击注销时同源 GET `/account/logout`。返回的校验值禁止缓存，不能包含个人资料。GET 不删除会话。POST 仍须同源且带唯一匹配的 CSRF 校验值。官网会话过期时可用当前浏览器的入口校验值清理本地凭据，有效会话仍只接受该会话的校验值。POST 成功回跳并确认已退出后才切换菜单。旧版个人主页中的退出表单仍可直接提交。
- 仅注册、重发验证邮件、找回密码的 POST 允许返回代表投递未确定的 HTTP 202。保持冷却提示与禁止缓存。核对邮箱验证、密码重置的通知可经 `/account/?message=…` 到达。回调缺少登录事务时提示重新登录，不进行换票。

## Console 登录

管理控制台使用单独登记的机密 Web 客户端。浏览器通过现有的 Account 登录页验证身份，授权完成后只能回到 `https://console.openurain.com/auth/callback`。Console 在服务端验证授权码、身份和角色。主站不授予管理员权限。

- 登录 Worker 同时设置 `APEX_AUTHORITY_CONSOLE_CLIENT_ID` 和 `APEX_AUTHORITY_CONSOLE_AUDIENCE` 后才接受该客户端。第二项是获批的 Gateway 项目编号。两者必须为不同的数字编号。客户端不得与官网、Stratide、Zibblu 桌面端重合。公开配置和代码中不写入实际值。
- 请求使用授权码、S256、state、nonce，范围固定为 openid 和该项目的受众声明。令牌交换、校验和撤销经私网完成。公开的原生客户端入口不接受 Console 凭据。
- 发布前先确认 Account 私网入口已登记相同的客户端、回调与项目。按当前线上版本核对绑定、签名和原有产品路由。测试登录和退出并检查没有账户信息进入日志。回退时先暂停新的 Console 登录，恢复之前的 Worker 版本和对应的私网配置，保留现有用户资料和账目。

## 发布、检查与回退

1. 记录 Pages、两项 Worker、路由、绑定、OVH 服务、组织策略和数据库备份的可恢复版本。核对专用服务健康、回退镜像和证书有效性。不要将含密钥的设置导出到仓库。
2. 先核对私网依赖与后端，再核对 Worker，最后核对 Pages。检查主页、两款产品、404、账户入口、真实登录回首页、菜单、头像、注销、注册验证与找回。按已登记客户端核对 Discovery、JWKS、S256、回调、交换、续期及撤销。页面可达和模拟身份均不能代替真实回执。
3. 旧域只为已知书签、元数据和受支持的 S256 发起请求转向主域。旧凭据 POST 返回 410，需在新域重开流程。旧 Cookie 不跨主机复制。确认客户端配置及遗留书签依赖后再退役旧域跳转。
4. 发生持续认证异常时，按故障范围恢复上一组兼容的 Pages、Worker 和私网版本，逐项复查。跨 issuer 回退须同步核对旧入口、实例登录基址、客户端和授权回调，先确认旧链路可用。避免仅撤路由导致账户 404。禁止清库、覆盖现有账本或批量吊销会话。

## 登录入口

为身份 Worker 单独登记精确的 /login 路由。直接访问经现有 /account 表单和 CSRF 校验发起网站登录，回调成功后返回 /。登录表单渲染时由 Login V2 将地址收短为 /login，刷新由当前历史项恢复原授权请求。旧链接和 POST 仍使用原路径，禁用 JavaScript 时保留原表单。先发布短入口再更新 Login V2，回退顺序相反。不要记录查询串。

仅在 Account 私网已为 Console 开通刷新授权后，将身份 Worker 与私网授权代理的 APEX_CONSOLE_PERSISTENT 同时设为 1。未启用时仅接受原授权范围。公开的令牌交换和撤销端点仍禁止 Console。

## Windows 登录和网页登录期限

Stratide 与 Zibblu 分别使用各自登记的客户端、PKCE S256 和本机回调端口 18711、18712。Stratide 请求产品与 Gateway 两个项目受众，Zibblu 增加 Gateway 授权。不得交换回调。Console 使用独立机密客户端和私网换票，公网换票路径拒绝 Console。

Stratide Web 和桌面使用同一公共客户端。Web 仅登记 `https://stratide.openurain.com/callback`，桌面保留 `http://127.0.0.1:18711/callback`。授权请求、登录返回及换票分别核对固定地址，不接受通配符、端口别名或其他产品的客户端。Web 会话由 Stratide 服务保管。上线前同步核对签发方登记、Account 私网入口、Login V2 和换票转发，最后切换身份 Worker。回退时先恢复 Worker，再恢复私网服务与新增登记，保留原桌面登记。

Account 和 Console 的访问令牌仍保持短期有效。刷新凭据由后端轮换并加密保存。新授权在签发方的绝对与闲置期限均为 3650 天。活跃时继续写入 Secure、HttpOnly 的 Cookie，最长 400 天。旧会话的上游截止时间可能更早。退出、撤销和账号停用仍有效。浏览器清理站点数据或设备长时间离线后可能需要重新登录。入口兼容旧的 30 天 Cookie，以允许先升级入口，再切换 BFF。
