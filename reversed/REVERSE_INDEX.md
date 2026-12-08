# A2UI Spatial Canvas 逆向说明

## 产物

| 文件 | 说明 |
| --- | --- |
| `reversed/app.jsx` | 从线上 `index-CLTogGk7.js` 逆向出的可读源码，81,277 行，2.0 MB，已通过 esbuild JSX 语法校验 |
| `REVERSE_INDEX.md` | 本文件，关键模块位置索引 |

来源：`https://a2ui-infinite-canvas.pages.dev/assets/index-CLTogGk7.js`（1,358,847 字节）
工具：`webcrack 2`（unminify + JSX 还原）+ `esbuild`（语法验证）

## 能还原什么，不能还原什么

**能还原：**

- 全部业务逻辑、React 组件树、JSX 结构、className、事件处理
- 所有中文字符串、接口地址、模型配置、权限目录、工具定义
- Pi Agent 的运行时类、消息循环、工具执行流程
- 保存/恢复快照的完整逻辑

**不能还原：**

- 原始 TypeScript 类型定义（编译后被擦除）
- 原始文件/模块边界（Vite 打包时已打平为单文件）
- 原始变量名和函数名（压缩后是 `a6`、`l2`、`wpe` 这类短名）
- 原始注释

所以它是“可读、可改、可重新构建”的源码，但不是原始工程目录。

## 结构分区

| 行号范围 | 内容 |
| --- | --- |
| 1 – 47,600 | 第三方库：React 运行时、@a2ui/react、@a2ui/web_core、Zod、Pi agent SDK |
| 47,696 起 | A2UI 官方 catalog 定义 |
| 47,862 – 47,905 | 权限能力目录（clipboard.write / navigation.openUrl / notification.send / agent.issueTurn / window.manage / sandbox.appBlock） |
| 48,184 – 48,300 | AppBlock 沙盒与 `__bindings` / `__effect` / `GenUI` 桥 |
| 48,930 起 | WebMCP 工具注册与调用 |
| 49,094 起 | 模型列表（Sage-S2.1-Flash、Atria-Dawn 等） |
| 77,149 – 77,330 | Pi Agent 运行时类（sessionId、steeringQueue、followUpQueue、beforeToolCall、toolExecution） |
| 79,595 起 | Pi 对话舱 UI 组件 |
| 79,821 起 | WebMCP 工具面板 |
| 80,441 起 | `spawn_a2ui_surface` 工具实现 |
| 80,616 起 | 临界阻尼弹簧相机、聚焦逻辑 |
| 81,015 – 81,030 | D1 快照保存函数（原 `Q$`） |
| 81,277 | 应用入口：`createRoot(...).render(<StrictMode><App /></StrictMode>)` |

## 关键函数索引

| 功能 | 位置 | 说明 |
| --- | --- | --- |
| 快照保存 | 81,015 | 读取 `surfaceMetaRef` 和 `edgesRef`，POST `/api/snapshots`，返回 `shareUrl` |
| 快照恢复 | 79,700 附近 boot 段 | 读 `?share=`，GET `/api/snapshots/:id`，逐个 `streamSurface` |
| Pi Agent 类 | 77,149 | 完整 agent loop：turn、toolCall、tool_execution、终止判断 |
| Pi 对话舱 | 79,595 | 消息流、工具调用卡片、模型切换、清空上下文 |
| A2UI 渲染器 | 43,204 | `A2uiSurface`，挂载官方 catalog |
| AppBlock | 48,184 | iframe `allow-scripts`，注入绑定桥 |
| 权限校验 | 47,862 | 能力清单与开关 |
| 相机引擎 | 80,616 | 临界阻尼弹簧，聚焦 surface 或对话舱 |

## 如何基于它修改和构建

1. 直接编辑 `reversed/app.jsx`。
2. 用 esbuild 重新打包：

```bash
npx esbuild reversed/app.jsx --format=esm --minify --outfile=dist/assets/app.js
```

3. 把 `dist/assets/app.js` 和原 `index.html`、CSS 一起部署到 Pages：

```bash
npx wrangler pages deploy dist --project-name=a2ui-infinite-canvas --branch=main
```

注意：

- 原包通过 `__vite__mapDeps` 动态加载 16 个 provider chunk（`assets/anthropic-*.js`、`assets/openai-completions-*.js` 等）。重新打包时如果保留动态 `import()`，这些 chunk 也要一起保留在 `assets/` 下，否则模型 provider 会加载失败。
- 入口文件末尾有 `export{...}`，说明它同时被当作模块导出；重新打包时要保留这些导出，或者确认没有外部引用。
- 不要把 `reversed/app.jsx` 当成最终工程长期维护。它适合做“精确修改 + 重新打包”，不适合大规模重构。

## 当前线上状态

- 线上跑的是 `index-CLTogGk7.js`（带 Pi）+ 我注入的 `persist.js` 旁路自动保存。
- 如果基于 `reversed/app.jsx` 做正式版持久化，可以直接改保存函数，替换掉 `persist.js` 的字符串补丁方式。