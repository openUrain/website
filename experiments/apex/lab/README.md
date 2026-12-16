# 隔离网关联调：不部署在主站

Node 24 Linux，仅限独立的合成测试项目。不将此目录放入 Pages 发布目录。
构建层联网安装依赖后，在完全隔离、未映射端口的 Docker 网络中启动测试。
不挂载用户账号、生产密钥或真实数据库。新容器和进程退出后，其内存中的主站会话及授权即丢弃。
用户授权必须由一个独立的合成受邀账号完成，不能把模拟签名当作真实身份服务验收。

1. 在 `experiments/apex` 执行 `npm ci --ignore-scripts --no-audit --no-fund`，保留 Linux 对应的 optional dependencies。
   `npm test` 是不使用现场凭据的 10 项测试（含合成合约），不是在线成功证据。
2. 仅在隔离项目中建立机密客户端，授权码 + S256，精确回调
   `https://openurain-apex.invalid:19453/account/callback`。OIDC issuer 固定
   `https://acct-avatar.invalid:19473`，私网网关固定 `https://apex-gateway.invalid:19463`。
   客户端须签发 RS256 JWT 访问令牌，包含专用项目受众、client_id、sub、jti、iat、exp；
   OIDC 资料须有已验证邮箱。
3. 单独只读挂载 `/run/apex-lab/`：数字 project-id、client-id、client-secret、
   独立 transport-proof（至少 32 个随机字节生成的 43–128 字符无填充 base64url）、
   server.crt、server.key、idp-ca.pem、gateway-ca.pem、gateway-client.crt、gateway-client.key。
   私网客户端证书及 CA 绝不用于浏览器或 OIDC 请求。
4. 容器网络必须 internal-only、无 published ports、无宿主网络。设置 `APEX_LAB_INTERNAL=1`
   和 `NODE_EXTRA_CA_CERTS=/run/apex-lab/idp-ca.pem`，执行 `node lab/serve.mjs`。
   20 分钟自动停止。可选择从独立可信官网构建中只读挂载品牌图，归档不包含站点图片。
5. 访问 `/account` 并在隔离的真实登录入口完成正式协议；同一浏览器的主站资料、安全与会话页面
   不应再次登录。检查昵称写回、源资料其他字段、头像更新、其他会话撤销、过期、退出和后端不可用。
   修改及找回密码始终在独立的 issuer，可能需要再次验证。退出或撤销其他会话仅适用于主站，
   不结束统一认证或其他产品的登录。移除头像始终不支持。

后端只有 GET/PATCH /internal/apex-settings/v1/me 和 GET/PUT .../me/avatar。
授权令牌仅在服务器端短时加密保留；在线撤销、锁内自有主体写入和最小范围由网关再验。
当前测试仅证明单进程内存实现；不能据此批准生产路由、签发客户端、全局注销、费用或数据变更。
