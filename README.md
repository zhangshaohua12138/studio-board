# 实时数据大屏

把现场数据投到一块屏上：指标卡、参与排行、人次趋势曲线。纯前端、零依赖，数据默认存在浏览器本地，需要多台设备共享时接自带的服务端。

- 官网入口：<https://studio.jevious.top/>
- 在线使用：<https://zhangshaohua12138.github.io/studio-board/>

## 功能清单

- **指标卡**：默认 5 个（参与人数、答题人次、平均正确率、奖品发放、覆盖站点），支持 4-6 个，名称 / 数值 / 单位都能改，可增删。
- **参与排行**：按数值自动排序，列表滚动展示，名次变化带 ↑↓ 箭头和底色高亮。
- **人次趋势**：canvas 手绘的迷你折线，记录最近 40 次刷新的人次，不引任何图表库。
- **两种模式**：「演示模式」每 2.2 秒自动跳动；「真实录入」只有手动输入才变。
- **暂停**：同时停住演示跳动和排行滚动，方便定格讲解。
- **全屏 / 导出快照**：全屏铺满显示器；导出走浏览器打印，可存 PDF 或直接打印成干净的结果页。
- **本地持久化**：所有修改经由数据层存到服务器（连不上时退回本机 `studio-board-*`），刷新、关掉再开、换台电脑都还在；另有「恢复演示数据」「清空数值」。
- **可接服务端**：默认就连工作室的统一后端，多台设备共用同一份数据；界面右上角小字标出「已连接 / 本地模式（离线）」。
- **离线可用**：`sw.js` 缓存页面与资源，装过一次后断网也能打开。

## 使用场景

- 培训、宣讲、知识竞赛现场，大屏滚动展示进度。
- 报到处用平板循环播放报名人数等信息。
- 内部汇报时当一页数据墙，边讲边手动改数。
- 没有网络的会场：提前打开一次，之后离线可用。

## 技术说明

- 零依赖：没有框架、没有 CDN、没有外链字体，所有逻辑在 `assets/board.js`。
- 纯前端：没有后端接口，没有埋点，数据不出浏览器。
- 样式分层：公共排版在共享的 `style.css` / `tool.css`，本工具的样式全部在 `assets/tool-board.css`，互不干扰。
- 视觉：暖白底 `#FAF9F5`、墨色 `#141413`、陶土橙 `#CC785C`，衬线标题 + 等宽小标签，方角细边框。
- 手机 / 平板：窄屏自动单列，不横向溢出。

## 数据存储

业务代码不直接读 `localStorage`，统一走 `assets/store-board.js` 暴露的 `window.BoardStore`：

```js
BoardStore.get("state")                  // -> Promise
BoardStore.set("state", {...})           // -> Promise
BoardStore.list("history")               // -> Promise<item[]>
BoardStore.push("history", { value: 1 })  // -> Promise<item>
BoardStore.remove("history", id)          // -> Promise<bool>
BoardStore.clear()                        // -> Promise
BoardStore.status()                       // { mode, connected, sessionId, label }
BoardStore.onStatus(fn)                   // 订阅存储状态变化，用于界面提示
```

**两种模式**

| 模式 | 触发方式 | 数据位置 |
| --- | --- | --- |
| local（离线兜底） | 不设置或 `window.STUDIO_STORE_MODE = 'local'` | 本机 `localStorage`，key 为 `studio-board-<场次>:<key>` |
| remote | `window.STUDIO_STORE_MODE = 'remote'`，可选 `window.STUDIO_API = '/api'` | 服务端 REST 接口 |

现场多台设备直接发同一个带参数的链接即可对齐场次：`?store=remote&api=http://192.168.1.10:8787/api&session=s20261214`。

remote 请求失败会立刻回落到 local，徽标显示「本地模式（离线）」，页面不中断；恢复网络后刷新即继续共享。

**场次（session）**：key 里带场次号，默认是当天日期（`s20261214`）。`BoardStore.setSession('sxxx')` 可切场次，多场活动互不干扰，也为服务端按场次汇总留好位置。

**服务端接口约定**（`<base>` 默认 `/api`，工具名 `board`）

```
GET    <base>/board/state?session=<sid>                  -> { "state": { "<key>": <value> } }
PUT    <base>/board/state                                <- { session, key, value }
DELETE <base>/board/state?session=<sid>                  -> 清空该场次状态
GET    <base>/board/items?collection=<c>&session=<sid>   -> { "items": [ ... ] }
POST   <base>/board/items                                <- { session, collection, item } -> { "item": {...} }
DELETE <base>/board/items/<id>?collection=<c>&session=   -> 删除单项
DELETE <base>/board/items?session=<sid>                  -> 清空该场次全部集合
```

大屏是最适合接服务端的一环：多台现场设备写同一场次，大屏这边只读汇总即可。

## 本地运行

直接双击 `index.html` 可用（local 模式）；想完整测 Service Worker，起一个静态服务：

```bash
cd studio-board
python -m http.server 8000
```

要跑 remote 模式、让多台设备共用同一份数据，用自带的零依赖服务端（Node 18+）：

```bash
node server.mjs            # 默认 8787 端口
```

- 本机：<http://localhost:8787/>
- 大屏 / 手机：`http://<本机 IP>:8787/?store=remote&api=http://<本机 IP>:8787/api&session=s20261214`
- 数据文件：`.data/board.json`，删掉即清空

地址参数优先级高于全局变量：`?store=remote`、`?api=...`、`?session=...`。

## 部署

GitHub Pages：`main` 分支根目录，推送即自动更新。仓库已带 `.nojekyll`，静态资源不会被 Jekyll 处理。

Service Worker 有缓存，更新资源时记得改两处版本号：

1. `index.html` 里所有 `?v=YYYYMMDDx`
2. `sw.js` 里的 `VERSION`

## 更新日志

### 2026-12-15

- 修演示模式下「覆盖类」数量指标（覆盖站点等）越界不封顶：上限改为固定常量 14（下限 1），编辑、载入旧数据与每一轮跳动都会夹紧，不再以当前值当上限。

### 2026-12-14

- 新增数据层适配器 `assets/store-board.js`，业务代码不再直接读写 `localStorage`；remote 模式失败自动回落本地并提示。
- 指标卡改为可编辑（4-6 个，名称 / 数值 / 单位），支持手动改数。
- 排行榜加入滚动、名次变化高亮、暂停。
- 新增 canvas 人次趋势曲线。
- 新增「演示模式 / 真实录入」切换、全屏、导出快照。
- 数据存 `localStorage`，新增「恢复演示数据」「清空数值」。
- 新增使用说明区、打印样式、响应式适配、`manifest.json` 补全、`sw.js` 离线缓存。
- 新增零依赖 `server.mjs`：静态托管 + remote 接口，支持局域网多设备读写同一场次。

### 2026-12-09

- 独立成站，去掉说明性文案，只保留系统本体。
