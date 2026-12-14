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

Astro 将品牌首页 `/`、产品目录 `/products`、产品详情 `/products/zibblu`、`/products/stratide`，以及 404 和 sitemap 静态生成到 `dist/`。预览命令在构建后运行。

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

保存后，可从功能分支重新构建预览，检查首页、`/products`、`/products/zibblu`、`/products/stratide`、`/sitemap.xml` 和任意不存在的路径。合并后，Pages 会从新的 `main` 构建 [openurain.com](https://openurain.com)。产品路由输出为静态 HTML，Pages 提供无扩展名的路径并用 `404.html` 处理缺失路径。详见 [Cloudflare Pages 构建配置](https://developers.cloudflare.com/pages/configuration/build-configuration/)和[静态路径规则](https://developers.cloudflare.com/pages/configuration/serving-pages/)。

## Zibblu 旧链接迁移

主站产品页为 [openurain.com/products/zibblu](https://openurain.com/products/zibblu)。保留旧 Pages 项目 `zibblu-site` 的输出目录 `sites/zibblu/public`。其中的 [301 规则](sites/zibblu/public/_redirects) 仅用于 Zibblu 旧子域名，切勿复制到主站。旧站仅有一个内容页。根路径与 `/index.html` 指向产品页，旧图片与 sitemap 分别指向主站资源。

两个 Pages 项目都跟随 `main`，构建完成顺序不可控。为避免旧站先发布永久跳转，按以下顺序迁移。

1. **合并前，Owner 暂停旧站的自动生产部署**。在 `zibblu-site` 的 [Settings → Build → Branch control](https://developers.cloudflare.com/pages/configuration/branch-build-controls/) 关闭自动生产部署并保存。保留预览和主站构建，确认没有排队中的旧站生产发布，记下两站上次成功的生产部署。若无法确认旧站已暂停，先不合并。
2. 在两个预览环境分别核对主站产品页和旧站 301 目标。检查四端下载、校验文件与 `#experience`、`#private`、`#ai`、`#self-host`、`#download`。确认没有 Pages Functions 接管跳转路径，参见 [Pages 重定向规则](https://developers.cloudflare.com/pages/configuration/redirects/)。
3. **主站上线并通过生产验收后，Owner 再手动发布旧站跳转**。先确认主站产品页和旧图片均返回 200，产品页不再链接旧域名，下载与校验可用。主站构建或验收失败时，旧站保持原版本。验收通过后，从同一已验收提交发布 `sites/zibblu/public` 到现有 `zibblu-site` 项目。
4. 用 `curl.exe -I https://zibblu.openurain.com/` 核对 301 和 Location，跟随一次跳转应得到 200。浏览器复测锚点、旧 OG 图片与 sitemap。验收通过后再决定是否恢复旧站自动生产部署。如有异常，先[回滚旧站至上次成功的生产部署](https://developers.cloudflare.com/pages/configuration/rollbacks/)，保留主站兼容路由，已缓存的 301 可能继续生效。无需更改 DNS、API 或删除项目。

## 品牌与产品资料

- 官网标志和字标裁自组织的[原始 Logo](https://github.com/openUrain/.github/blob/main/profile/openUrain.png)。组织介绍见 [GitHub 组织首页](https://github.com/openUrain)。
- Zibblu 使用其[桌面应用图标](https://github.com/openUrain/Zibblu/blob/main/apps/desktop/src-tauri/icons/icon.png)，功能描述依据[项目 README](https://github.com/openUrain/Zibblu#readme)和[安全说明](https://github.com/openUrain/Zibblu/blob/main/docs/SECURITY.md)。展示图来自 [v0.1.15 对应桌面前端](https://github.com/openUrain/Zibblu/tree/fdc5ee0/apps/desktop)，在 Windows Edge 以合成对话渲染宽屏和紧凑两种布局。旧 showcase 原图仅供兼容。更新版本时对照 [Releases](https://github.com/openUrain/Zibblu/releases) 核实每个文件名、签名状态和校验文件。
- Stratide 使用现有 Windows 应用图标。宽屏和紧凑展示图取自 Windows Dashboard 的隔离模拟环境，不代表投资表现。个人部署暂无公开托管注册入口。
- 在 `src/data/products.ts` 添加产品，Astro 会生成目录、详情页和 sitemap 条目。产品配色定义在 `src/styles/site.css`。
