# SkinPilot Agent Guide

## 项目概览

- 这是一个纯前端 Minecraft 皮肤编辑器，支持 Java 旧版 64×32 导入，以及 64×64 / 128×128 人形皮肤编辑；技术栈为 React 19、TypeScript、Vite+（Vite / Vitest / Oxlint / Oxfmt）、Zustand、Three.js 与 Vercel AI SDK。
- 项目没有服务端 API、账号系统或云端存档；支持多项目切换，每个项目的完整工作区（皮肤、编辑器、撤销栈、AI 对话）保存在浏览器 IndexedDB，当前项目 ID 与 AI 密钥保存在 `localStorage`。
- 使用 Node.js 24 及以上版本、`pnpm@11.15.1`，以及 Vite+ 工具链（全局 `vp` + 本地 `vite-plus`）。

## 常用命令

优先使用 Vite+ 入口（`vp`）；`pnpm <script>` 会转发到同一套命令。

```bash
vp install
# 或
pnpm install

vp dev
vp dev --host 0.0.0.0

vp check          # format + lint + type-aware checks（推荐验证环）
vp lint
vp fmt
vp fmt --check
vp test run
vp test           # watch
vp build

pnpm typecheck    # tsc -b（构建前类型工程）
pnpm test:e2e     # Playwright（不在 Vite+ 核心链路内）
```

- 默认开发服务只供本机访问；需要局域网访问时使用 `vp dev --host 0.0.0.0` 或 `pnpm dev -- --host 0.0.0.0`。
- 启动开发服务前先确认是否已有本项目的 Vite 进程，避免重复占用端口。
- 涉及登录态或凭据的命令必须提权到沙盒外执行，不要在沙盒内读取或输出密钥。
- 测试 import 使用 `vite-plus/test`（由迁移统一改写，勿改回 `vitest`）。
- 工具链配置集中在根目录 `vite.config.ts`（含 `test` / `lint` / `fmt` 块）。

## 目录职责

- `src/skin/`：皮肤文档、RGBA PNG 编解码、标准 UV 映射和像素操作。
- `src/store/`：Zustand 状态、撤销重做、AI 事务以及导入导出入口。
- `src/components/editor/`：UV、部位展开和部位 3D 编辑器。
- `src/components/preview/` 与 `src/preview/`：Three.js 实时预览、截图和皮肤几何。
- `src/ai/`：浏览器内 AI agent、工具、连接配置和预览桥接。
- `src/persistence/`：IndexedDB 草稿保存与恢复。
- `src/project/`：完整项目导入导出。
- `tests/e2e/`：Playwright 端到端流程。

## 皮肤领域约束

- 文档始终是一张 64×64 或 128×128 RGBA 图集；64×32 旧版皮肤在导入时升级为 64×64。不要把基础层与外套层拆成不同图片或像素缓冲。
- 逻辑图层固定为 `inner` 和 `outer`。外套、帽层、袖子和裤腿使用 Minecraft 标准 outer UV，不支持任意第三层。
- UV 坐标以 `src/skin/uv.ts` 为唯一语义来源；编辑器与 3D 几何的映射必须保持一致。
- 同时支持 classic（4 像素手臂）和 slim（3 像素手臂），修改手臂映射时必须覆盖两种体型。
- 外层 3D 网格必须略大于基础网格，以避免共面闪烁；透明像素应露出基础层。
- PNG 导入导出必须保持精确 RGBA 数据，不能通过有缩放或平滑的 Canvas 路径重采样；128×128 的 UV 语义按标准 64×64 图集精确放大 2 倍。

## 改动原则

- 优先做范围最小、端到端完整的修改，不顺带重构无关代码。
- 手工绘制与 AI 绘制都应通过 store 的操作和事务边界，保持撤销、重做及 AI 回滚可用。
- 不要在静态前端中新增隐式后端依赖，也不要扩大当前的数据上传范围。
- 保持像素渲染无平滑；涉及 UV、透明度、图层或体型时补充针对性测试。
- 不修改 `node_modules/` 或生成的 `dist/` 内容。

## 验证要求

- 普通逻辑改动至少运行相关测试和 `pnpm typecheck`（或 `vp check`）。
- UV、PNG、状态事务或 3D 几何改动应运行完整 `vp test run` / `pnpm test`。
- UI 主流程、导入导出或浏览器兼容改动应补跑 `pnpm test:e2e`。
- 交付前按改动范围运行 `vp lint`（或 `vp check`）和 `vp build`，并如实说明未执行的检查。
