# openUrain 官网

[openurain.com](https://openurain.com) · [GitHub 组织](https://github.com/openUrain)

Building software for real needs. 让需求有回应，让开源更好用。

## 本地开发

使用 Node.js 22.23.4 或更新版本。仓库通过 `.node-version` 固定 Node.js 22.23.5。

```sh
npm ci
npm run dev
npm run check
npm run build
npm run preview
```

Astro 将品牌首页 `/`、产品目录 `/products`、产品详情 `/products/zibblu`、`/products/stratide`、`/products/lock`，以及 404 和 sitemap 静态生成到 `dist/`。预览命令在构建后运行。默认构建同时生成带脚本哈希的 Pages 响应头。主站使用 [Account Worker Route](platform/apex/ROUTES.md) 处理认证，静态预览不提供真实登录。

首页和产品页共用 `src/data/products.ts` 中的 Zibblu 和 Lock 账本发行版本和下载地址。

## Cloudflare Pages

合并前，在 Cloudflare 控制台进入 **Workers & Pages → openurain-site → Settings → Builds & deployments → Build configurations**，编辑现有项目的构建配置。

| 配置项 | 值 |
| --- | --- |
| Framework preset | Astro |
| Production branch | `main` |
| Build command | `npm run build`，替换 `exit 0` |
| Build output directory | `dist`，替换 `public` |
| Root directory | 留空，使用仓库根目录 |
| Node.js | 由仓库的 `.node-version` 指定为 22.23.5。如已有 `NODE_VERSION` 覆盖项，将其设为相同版本。 |

保存后，可从功能分支重新构建预览，检查首页、`/products`、`/products/zibblu`、`/products/stratide`、`/products/lock`、`/sitemap.xml` 和任意不存在的路径。合并后，Pages 会从新的 `main` 构建 [openurain.com](https://openurain.com)。产品路由输出为静态 HTML，Pages 提供无扩展名的路径并用 `404.html` 处理缺失路径。详见 [Cloudflare Pages 构建配置](https://developers.cloudflare.com/pages/configuration/build-configuration/)和[静态路径规则](https://developers.cloudflare.com/pages/configuration/serving-pages/)。

## Zibblu 旧链接迁移

主站产品页为 [openurain.com/products/zibblu](https://openurain.com/products/zibblu)。保留旧 Pages 项目 `zibblu-site` 的输出目录 `sites/zibblu/public`。其中的 [301 规则](sites/zibblu/public/_redirects) 仅用于 Zibblu 旧子域名，切勿复制到主站。旧站仅有一个内容页。根路径与 `/index.html` 指向产品页，旧图片与 sitemap 分别指向主站资源。

两个 Pages 项目都跟随 `main`，构建完成顺序不可控。为避免旧站先发布永久跳转，按以下顺序迁移。

1. **合并前，Owner 暂停旧站的自动生产部署**。在 `zibblu-site` 的 [Settings → Build → Branch control](https://developers.cloudflare.com/pages/configuration/branch-build-controls/) 关闭自动生产部署并保存。保留预览和主站构建，确认没有排队中的旧站生产发布，记下两站上次成功的生产部署。若无法确认旧站已暂停，先不合并。
2. 在两个预览环境分别核对主站产品页和旧站 301 目标。检查四端下载、校验文件与 `#experience`、`#private`、`#ai`、`#self-host`、`#download`。确认没有 Pages Functions 接管跳转路径，参见 [Pages 重定向规则](https://developers.cloudflare.com/pages/configuration/redirects/)。
3. **主站上线并通过生产验收后，Owner 再手动发布旧站跳转**。先确认主站产品页和旧图片均返回 200，产品页不再链接旧域名，下载与校验可用。主站构建或验收失败时，旧站保持原版本。验收通过后，从同一已验收提交发布 `sites/zibblu/public` 到现有 `zibblu-site` 项目。
4. 用 `curl.exe -I https://zibblu.openurain.com/` 核对 301 和 Location，跟随一次跳转应得到 200。浏览器复测锚点、旧 OG 图片与 sitemap。验收通过后再决定是否恢复旧站自动生产部署。如有异常，先[回滚旧站至上次成功的生产部署](https://developers.cloudflare.com/pages/configuration/rollbacks/)，保留主站兼容路由，已缓存的 301 可能继续生效。无需更改 DNS、API 或删除项目。

## Lock 账本下载入口

主站使用 [产品页](https://openurain.com/products/lock)。先在主站预览核对版本、下载链接与校验值。主站生产页返回 200 且安装包与校验文件可匿名下载后，再启用 [独立站点的跳转](sites/lock/public/_redirects)。

在 Pages 新建或复用 `lock-site`，连接 `openUrain/website`，生产分支 `main`，根目录为仓库根，框架选择 None，构建命令留空，输出目录 `sites/lock/public`。在独立项目绑定 `lock.openurain.com`。核对根路径与 `/index.html` 均以 301 指向主站产品页。独立项目不需要环境密钥。不要把这些规则复制到主站输出。

## 品牌与产品资料

- 官网标志和字标裁自组织的[原始 Logo](https://github.com/openUrain/.github/blob/main/profile/openUrain.png)。首页将原标志的两部分制成立体图，与水纹分层显示。系统开启减少动态效果或关闭脚本时，首页显示静态图。
- Zibblu 使用 [v0.1.16 客户端图标](https://github.com/openUrain/Zibblu/blob/v0.1.16/apps/desktop/src-tauri/icons/icon.png)和[界面截图](https://github.com/openUrain/Zibblu/tree/main/assets/showcase)。聊天、文件、视频和助手回复均为示例。更新时对照 [GitHub Releases](https://github.com/openUrain/Zibblu/releases) 核对文件名、签名状态、校验文件与社交分享图。
- Stratide 使用现有 Windows 应用图标。界面取自 Dashboard 主线提交 `18e6cb4`。使用本地 `synthetic` 数据展示研究草稿、委托、成交和每日账本，另用 `missing-nav` 展示缺失估值。窄屏展示账本详情，原表链接指向桌面图。数据仅供说明，未接入市场、券商或生产服务。
- 产品资料、安装包和页面路径在 `src/data/products.ts` 维护。产品目录、详情页和 sitemap 共用这份清单。`src/pages/products/[id].astro` 加载相应的产品组件，通用排版和配色见 `src/styles/site.css`。更新标志或标题时，同步检查 `public/images/` 下三张 `*-social.png` 分享图与对应替代文本。分享图使用官网标志和产品插画，尺寸均为 1200 × 630。
