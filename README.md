# 穿搭助手（冬季 v0.6）· 使用与维护说明

## 文件结构
| 文件 | 作用 |
|---|---|
| `index.html` | 页面结构：穿什么 / 衣柜 / 说明 三个 Tab + 弹层 |
| `styles.css` | 样式（手机优先） |
| `app.js` | 界面、天气网关/Open-Meteo 请求与回退、推荐调用、Service Worker 注册 |
| `engine.js` | 推荐引擎（温度档、时间窗天气统计、模板挑选、禁区、理由/提醒） |
| `data.js` | **衣柜单品（36 件）+ 出门目的 + 搭配模板 + 禁区基础数据**（电脑端主要改这个） |
| `sw.js` | Service Worker（离线缓存；发布时把 `CACHE_VERSION` 末尾数字 +1） |
| `manifest.webmanifest` | PWA 清单（名称、图标、standalone） |
| `icons/` | 192 / 512 / apple-touch 图标 |
| `thumbs/` | 30 张缩略图（长边 420px JPEG）；无照片的 6 件用占位图标 |
| `test.mjs` | 推荐引擎自测（Node）：`node test.mjs` |
| `weather-gateway/` | 天气网关：和风主通道、Open-Meteo 回退、缓存；见目录内 README |
| `serve.mjs` / `本地预览.bat` | 电脑本地预览服务器（http://localhost:8080/） |

## 电脑端怎么改
- **单品状态/备注/限制**：编辑 `data.js` 的 `items[]`：`status` 改为 `bought` / `original` / `pending` / `retired`（retired 不推荐）；改 `wear`、`avoid`、`feedback`。
- **搭配模板**：`outfits[]` 每条的 `purposes` 是各目的分数（越高越优先），`bands` 适用温度档 `W/C/S/K/F`，`items` 是单品 id，`notes` 是单品旁的一句穿法。
- **改完必做**：双击 `本地预览.bat` 用 Chrome（F12 手机模式）检查；再运行 `node test.mjs` 确认 50 项通过。
- **改天气通道后必做**：再运行 `node weather-gateway\test.mjs` 确认网关 8 项通过。
- **同步到手机**：对我说「同步」即可。我会更新 `sw.js` 的 `CACHE_VERSION`、上传 GitHub Pages；手机下次打开自动更新（说明页有版本号）。
- **新增照片**：放进 `D:\work\daily use\冬季男士服饰穿搭\`（按 `编号 空格 规范名.png` 命名），告诉我重新生成缩略图并加上 `items[]`。

## 数据版本
- 当前：`meta.version = 2026-12-26`，`appVersion = 冬季 v0.6`
- 天气：GitHub Actions 每小时以和风天气为主通道生成同源 `weather.json`，缺少过去小时时由 Open-Meteo 补齐；手机读取快照失败或快照超过 75 分钟未更新时会直接请求 Open-Meteo。`meta.weatherGatewayUrl` 当前为 `./weather.json`。
- 失败顺序：网关/Open-Meteo 都失败 → 手机上次成功缓存（标注「上次缓存」）→ 手动改天气（标注「手动输入」）。
- 不计算骑行风寒（防风被已配置）。

## 和风天气查询频率

- `.github/workflows/weather-refresh-v2.yml` 每 10 分钟探测一次，以排除稀疏小时级 cron 的注册/投递问题。每次定时运行先检查 `weather.json` 是否已在当前 UTC 小时生成，已刷新则跳过；`build-static.mjs` 每次关闭缓存并生成一份快照，`core.mjs` 在配置完整时最多向和风 `/weather/v1/hourly/...` 查询 1 次。因此和风查询仍是 **最多 24 次/日**，只是定时探测更密；若 GitHub 调度器仍不投递，客户端会在快照超过 75 分钟时直接使用 Open-Meteo 实时数据。
- 按 30 天月份估算为 **720 次/月**；28–31 天自然月对应约 **672–744 次/月**。`workflow_dispatch` 手动运行，以及天气管线文件更新触发的运行，每次会再增加最多 1 次查询；GitHub 的定时任务可能延迟或跳过，所以实际次数也可能略低。
- 手机端通常只读取 GitHub Pages 上的 `weather.json` 快照，不会直接向和风发起查询；和风凭据只由 GitHub Actions 使用。
- Android 常开手机可用 MacroDroid 或 Tasker 每小时调用 `workflow_dispatch` 并传入 `automation=phone`，作为独立于 GitHub `schedule` 的可靠触发器；服务端按当前 UTC 小时去重，重复请求不会额外查询和风。完整配置见 [`手机自动刷新天气.md`](手机自动刷新天气.md)，手机只需仓库级窄权限 Token，不保存和风私钥。

## 保暖层次与出门轮换

- 约会、逛街等休闲出门在 0–14°C 按外套内至少两层校验；最冷及寒潮档（0–6°C、0°C 以下）提高到外套内三层。C/S 档原模板若只有「外套 + 单件内搭」，引擎会自动补一套薄保暖内衣。
- 渔夫大衣（外套03）属于羊毛呢、防风较弱；冷档约会/逛街可选择时，主推优先羽绒外层，渔夫大衣作为三层内搭的其它外套备选，并明确提示大风或久待时优先防风外层。
- 约会/逛街固定给 3 套：主推 + 备选1 + 备选2；三套尽量分散外套和下装，黑色羽绒服最多出现一套。两项共用最近一次出门记录，点对应卡片底部「我穿了这套」即可确认实际穿的那套；同一天重复查询锁定当前方案，下次出门的主推会同时更换外套与下装。记录只保存在手机本地 `localStorage`，不上传。
- `data.js` 的 `rotationSeed` 保存了 2026-12-26 的实际选择（D-K-01：渔夫大衣 + 下装07 拉绒裤），使升级后的第一次推荐就避开当天已穿的组合。
