# 主域认证入口：隔离接口候选（不接线）

本目录新增候选转发器，不被 Pages、现有账号设置 BFF 或任一构建入口引用，也不生成新路由。默认构建、官网按钮、静态产品和现网不变。请勿把这里的 mock 通过当作 Cloudflare、OVH 或正式登录验收。

- 假设的独立 Authority VPC 目标为 `https://apex-authority.openurain.internal:19553`，尚未注册或证书验收。需要 `APEX_AUTHORITY_ORIGIN` 专用服务与固定端口、独立 CA 和双向 TLS。已有 `APEX_BFF_ORIGIN` / 19453 只用于账号设置，两个传输入口不可混用。
- 精确候选依据已观察的隔离轨迹：GET discovery、keys、authorize、Login V2 login 和 callback；POST Login V2 login、Native token／revoke。Native Web 两个客户端须要求不同、精确注册的回调（主站 /account/callback、环回 18711 /callback）。Native grant 支持认证码和 refresh；回调参数、请求表单、响应 Location 与 cookie 均限定。UserInfo 和服务 introspection 保持私网；不开放 console、Ops、管理、通用 Assets，也未接线注册、恢复或 Login V2 基路径。
- 唯有真实 Pages 入口可在建立任何子请求前捕获 Cloudflare 提供的原访客 IP；晚到的 CF-Connecting-IP、XFF 和任一客户端自带内链头均不作来源。当前代码不捕获真实 IP，也不信任任何请求内签名标记。
- 测试契约通过独立 32-byte key、HMAC-SHA-256 验证专用途境、规范 IP、准确 method/path、毫秒钟之外的 30 秒窗口、16-byte nonce、精确表单字节 SHA-256。Wire 值不作日志/指标标签；用 Envelope 前须证明 Pages→专用 Worker→私网 Authority 的独立授权，并在 Account 按同一格式重新验签、按策略原子消耗 nonce/防重放，才将规范 IP 用于限流和 Turnstile。当前 receiver nonce 状态未实现，不能启用。注册依旧关闭。
- 新路由需要单独验收真实 Cloudflare 入口、19553 mTLS/凭据轮换、主域 Chromium 密码、元刷新交接、旧客户端兼容，及 Pages/Worker/Tunnel/OVH 去日志。此处的开关与两个 client_id 只是 fixture 接口，暂无部署参数。

本地测试：Node 24，`node --test platform/apex/authority.test.mjs`。正常 `npm run build` 仍应无 _worker.js 和 _routes.json。
