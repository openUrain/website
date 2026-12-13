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

1. 合并前核对两个项目的自动构建顺序。先在主站预览验证下载、校验文件与 `#experience`、`#private`、`#ai`、`#self-host`、`#download`。记录两站最后一次正常部署。
2. 待 Owner 批准且主站就绪后，旧站仍以 `sites/zibblu` 为根、`public` 为输出，仅发布静态跳转。核查无 Pages Functions 接管对应路径，参见 [Pages 重定向规则](https://developers.cloudflare.com/pages/configuration/redirects/)。
3. 用 `curl.exe -I https://zibblu.openurain.com/` 核对 301 和 Location，跟随一次跳转应得到 200。浏览器复测以上片段、旧 OG 图片与 sitemap。异常时先恢复旧站上一部署，保留主站兼容路由，已缓存的 301 可能继续生效。无需更改 DNS、API 或删除项目。

## 品牌与产品资料

- 官网标志和字标裁自组织的[原始 Logo](https://github.com/openUrain/.github/blob/main/profile/openUrain.png)。组织介绍见 [GitHub 组织首页](https://github.com/openUrain)。
- Zibblu 使用其[桌面应用图标](https://github.com/openUrain/Zibblu/blob/main/apps/desktop/src-tauri/icons/icon.png)，功能描述依据[项目 README](https://github.com/openUrain/Zibblu#readme)和[安全说明](https://github.com/openUrain/Zibblu/blob/main/docs/SECURITY.md)。展示图来自 [v0.1.15 对应桌面前端](https://github.com/openUrain/Zibblu/tree/fdc5ee0/apps/desktop)，在 Windows Edge 以合成对话渲染宽屏和紧凑两种布局。旧 showcase 原图仅供兼容。更新版本时对照 [Releases](https://github.com/openUrain/Zibblu/releases) 核实每个文件名、签名状态和校验文件。
- Stratide 使用现有 Windows 应用图标。宽屏和紧凑展示图取自 Windows Dashboard 的隔离模拟环境，不代表投资表现。个人部署暂无公开托管注册入口。
- 在 `src/data/products.ts` 添加产品，Astro 会生成目录、详情页和 sitemap 条目。产品配色定义在 `src/styles/site.css`。
