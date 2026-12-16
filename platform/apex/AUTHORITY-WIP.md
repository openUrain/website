# 主域认证入口：隔离接口候选（不接线）

新增的 Authority 转发器不被 Pages、账号设置 BFF 或现有构建引用，不生成公开路由。官网默认构建、按钮、产品、线上配置不变。设置 BFF 可由两跳显式选 `APEX_ACCOUNT_ISSUER_MODE=apex`，未设置仍旧；私网 ingress 和 OIDC handler 需要在独立测试栈选同一个固定 issuer。启动环境仍未接线，不能把本地 opt-in 当部署。

- 假设的专用 authority 目标 `https://apex-authority.openurain.internal:19553` (`APEX_AUTHORITY_ORIGIN`) 仅接浏览器登录、获准的 recovery/reset 及精确前端协议端点；Native token/revoke 只到另一目标 `https://apex-oidc.openurain.internal:19653` (`APEX_OIDC_MACHINE_ORIGIN`)，不回退到 19553。均需单独权限、固定 SNI/私网双向 TLS；已有 `APEX_BFF_ORIGIN` / 19453 只做设置。
- 审查表只含已在隔离轨迹看到的 GET discovery、keys、authorize、Login V2 login/callback/recovery/reset，以及 POST Login V2 login/recovery/reset 和 Native token/revoke。两个客户端须不同、精确配置，分别回调主站 /account/callback 与环回 18711 /callback。没有 OAuth/登录通配符、老外域 Avatar 回调、公开 UserInfo 或服务 introspection、console、Ops、管理、Assets、注册/邀请路径。仅使用隔离测试时的临时客户端 ID。
- 只有可信 Pages 入口可在任何 Worker 子请求前捕获 Cloudflare 管理的真实访客 IP。迟到的 CF-Connecting-IP、XFF 和客户端标记不可信。当前没有实现真实采集或生产验签接线；缺少可信短命标记拒绝带 IP 限额的表单。
- 传输标记名 `X-OpenUrain-Authority-Ingress`，值为 `base64url(payload).base64url(HMAC-SHA256(key, domain+"."+base64url(payload)))`，domain 固定 `openurain:apex-account-authority:ingress:v1`。payload 为紧凑 UTF-8 JSON 数组 `[1,domain,canonicalHost,canonicalIp,method,path,issuedAtUnixSec,encodedSHA256Body,encodedNonce16B]`。签名密钥必须独立 32 字节，限制 30 秒，未来偏差最多 3 秒，exact body 上限 16 KiB。只对本地定义三个浏览器 POST 生效（生产只接受 openurain.com，隔离可显式使用 .invalid）。禁止将标记、IP、JWT、cookie、URL 查询或表单录入日志。Account 端还必须在专用 mTLS 上验签并按策略原子检查 nonce，才可信任 IP；当前接收端、本机 Wrangler 合体以及真实原访客 IP 未验证，注册保持关闭。
- 尚需真实 Chrome 同源密码、元刷新交接和 callback，真实 Pages→独立两服务→mTLS、账户 IP 限额、查询无日志、Native 看不到浏览器 cookie，故障回退验收。不要代替这些验收发布。

本地测试：Node 24，`node --test platform/apex/authority.test.mjs`。默认 `npm run build` 无 _worker.js/_routes.json 且旧按钮不变。

The tracked OVH settings launcher uses the same issuer mode and requires
`APEX_IDP_EXPECTED_ISSUER=https://openurain.com` when selecting
`APEX_ACCOUNT_ISSUER_MODE=apex`. Absent mode keeps legacy configuration; a
contradictory expected issuer or unknown mode refuses startup before state or
credential reads. The fixed private IPv4:19473 backchannel uses its configured
CA and pins SNI, HTTP Host and OIDC issuer to the same canonical hostname.
This does not wire authority or native machine routes. Keep legacy and apex
session state isolated during cutover; roll back to legacy state and mode.
