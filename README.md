# SkinPilot

纯前端 Minecraft 皮肤编辑器，兼容 Java 旧版 64×32、Java/基岩版 64×64 与基岩版 128×128 人形皮肤，包含像素绘制、实时 3D 预览，以及可自主观察和修改皮肤的浏览器内 AI 工具循环。

- 在线使用：[skinpilot.amatsuka.net](https://skinpilot.amatsuka.net/)
- 源代码：[tsukastore/SkinPilot](https://github.com/tsukastore/SkinPilot)

## 工具链

本项目使用 [Vite+](https://viteplus.dev/)（`vp`）统一开发、测试、检查与构建。需已安装全局 `vp`（`curl -fsSL https://vite.plus | bash`），包管理仍为 pnpm。

## 本地开发

```bash
vp install   # 或 pnpm install
vp dev       # 或 pnpm dev
```

常用检查：

```bash
vp check           # format + lint + type-aware（推荐）
vp lint
vp fmt --check
pnpm typecheck
vp test run
vp build
pnpm test:e2e      # Playwright
```

## 数据与隐私

- 工程是严格静态 SPA，没有 API Route、账号、数据库服务或云端存档。
- 支持多项目切换（顶栏项目菜单）；每个项目的完整工作区自动保存在 IndexedDB（`projects`，兼容旧草稿）。
- AI 使用用户自己的 Responses API 或 OpenAI-compatible API Key，密钥写入本机 `localStorage`（全局，不随项目切换丢失），直到用户清除连接。
- Responses API 默认连接 OpenAI 官方 Base URL，也可改为兼容端点，并显式设置 `store: false`；另一种连接方式使用 OpenAI-compatible Chat Completions。
- AI 检查时会把多角度皮肤联系表发送到所选模型服务；手工编辑本身不会上传数据。
- PNG 导入覆盖 64×32、64×64、128×128，支持 Classic/Slim 与基础层/外层；导出保持原始 RGBA 尺寸，也可生成带体型元数据的基岩版 `.mcpack`。
- 通过 Java 玩家名或 UUID 导入时，公开玩家标识会发送给 PlayerDB 查询，皮肤 PNG 仅从 Minecraft 官方纹理域名下载。
- 支持导出/导入完整项目包（皮肤、编辑器状态、撤销栈、对话历史；不含 API Key）。

生产构建产物位于 `dist/`，官网以纯静态资源托管在 Cloudflare Pages。
