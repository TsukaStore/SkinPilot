# SkinPilot

纯前端 Minecraft 64×64 皮肤编辑器，包含像素绘制、实时 3D 预览，以及可自主观察和修改皮肤的浏览器内 AI 工具循环。

## 本地开发

```bash
pnpm install
pnpm dev
```

常用检查：

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

## 数据与隐私

- 工程是严格静态 SPA，没有 API Route、账号、数据库服务或云端存档。
- 皮肤草稿只保存在浏览器 IndexedDB 的 `draft-v1`。
- AI 使用用户自己的 Responses API 或 OpenAI-compatible API Key，密钥只写入当前标签页的 `sessionStorage`。
- Responses API 默认连接 OpenAI 官方 Base URL，也可改为兼容端点，并显式设置 `store: false`；另一种连接方式使用 OpenAI-compatible Chat Completions。
- AI 检查时会把多角度皮肤联系表发送到所选模型服务；手工编辑本身不会上传数据。

生产构建产物位于 `dist/`，可部署到任意静态托管服务。
