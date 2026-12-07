# Lumina Spatial Canvas — 官方 `@a2ui/react` v1.0 + WebMCP + Cloudflare 全栈无限画布

结合 Google 官方 [`@a2ui/react`](https://www.npmjs.com/package/@a2ui/react) + [`@a2ui/web_core`](https://www.npmjs.com/package/@a2ui/web_core)（v1.0）、Chrome [WebMCP `document.modelContext`](https://developer.chrome.com/docs/ai/webmcp/updates)、临界阻尼弹簧自动运镜、Cloudflare Workers 大模型生成后端以及 Cloudflare D1 云端快照分享的完整全栈项目。

## 线上运行地址

- **前端（Cloudflare Pages）**: https://a2ui-infinite-canvas.pages.dev/
- **后端（Cloudflare Workers）**: https://a2ui-canvas-api.zhouyunsheng31.workers.dev/api/health
- **数据库（Cloudflare D1）**: `a2ui-canvas-db`（UUID: `510ba9e2-5a26-4be0-bb9b-33cfd5306223`）

## 目录结构

```text
.
├── src/                        # 前端 React + TypeScript + 官方 @a2ui/react v1.0
│   ├── App.tsx                 # 无限画布、60fps 弹簧运镜、D1 分享、AI 模型配置与 WebMCP 台
│   ├── catalog.tsx             # 官方 basicCatalog (18 组件) + SpatialMetric 扩展
│   ├── scenarios.ts            # 官方 v1.0 A2UI 流式剧本蓝图
│   └── webmcp.ts               # document.modelContext 标准桥接与 Polyfill
├── worker/                     # Cloudflare Worker 后端（AI 生成 + D1 快照持久化）
│   ├── src/index.js
│   └── wrangler.toml
└── .github/workflows/deploy.yml # GitHub Actions 推代码自动部署 Pages & Worker
```

## 本地开发

```bash
npm install
npm run dev
```

## 配置服务端真大模型 Secret（Cloudflare Workers）

```bash
cd worker
npx wrangler secret put LLM_API_KEY
# 可选：自定义模型或 OpenAI 兼容接口
npx wrangler secret put LLM_PROVIDER   # gemini 或 openai
npx wrangler secret put LLM_MODEL      # 如 gemini-2.5-flash 或 gpt-4o-mini
npx wrangler secret put LLM_BASE_URL   # 仅 OpenAI 兼容中转需要
```

## GitHub Actions 自动部署

在 GitHub 仓库 `Settings -> Secrets and variables -> Actions` 中配置：
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`（`c7a2b43363c210fbc0001afa68a0f6e3`）

## Persistence

- 画布编辑后 2 秒自动保存（防抖），同一快照后续更新走 `PUT /api/snapshots/:id`
- `localStorage` 草稿兜底，刷新或断网后自动恢复
- 保存成功后地址栏同步 `?share=<id>`，可直接分享
- 只有用户实际操作过画布才会创建服务端快照，避免访客产生垃圾数据
