# Account 的独立 Worker Route

运行 `npm ci`、`npm run build:account-route` 和 `node --test platform/apex/*.test.mjs`。
默认 `npm run build` 使用相同的路由构建。登录成功且签发主站会话后回到官网首页。
Pages 只接收根目录下的 `dist/`，不含 Functions。账号资源仅来自
`platform/apex/dist/account/`，由 Worker 静态资源绑定提供。导航先读取同源的布尔登录状态，已登录时加载头像。点击注销时才从同源页面取得表单 CSRF，提交后复查登录状态。

## 发布边界

- 对照 `wrangler.route.example.jsonc` 做 `wrangler deploy --dry-run`。
  示例未挂载路由，开关默认为关闭。用单独的服务绑定连接已有账号桥，禁止公开预览和备用公网源。
- 验收后只分配 HTTPS 的 `openurain.com/account` 和 `openurain.com/account/*`。
  [Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/) 按含查询的 URL 匹配。
  裸路径只作无查询入口，结果通知使用 `/account/?message=…`，授权回调为 `/account/callback`。
  不使用 `/account*`，避免接管相邻路径。外部链接不得以 `/account?…` 携带事务。
- 此入口仅提供账号中心及 Web 授权发起与回调。继续由原 issuer 处理凭据、注册、找回和原生客户端。
  不重写 issuer、Discovery、JWKS 或原生回调。独立的 Login V2 同源候选仍需专用私网链路与来源验证。
  单凭 `CF-Connecting-IP` 不能证明直连，同区子请求可能改变该值。只在已限制入口的前提下使用，
  转发别名不能替代它。执行[来源检查](https://developers.cloudflare.com/fundamentals/reference/http-headers/)后仍需校验签名、时效和防重放。
- 账号请求不可缓存。上线前验证页面、资源、Cookie、回调、退出、限流、现有会话及旧客户端。
  保留旧 Pages、路由和 Worker 版本。发生认证或数据异常时先恢复旧导航，再撤回本次路由，核对旧登录和其他页面。
  不批量撤销会话，不恢复覆盖生产数据库。
