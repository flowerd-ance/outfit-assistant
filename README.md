# 穿搭助手（冬季 v0.7）· 使用与维护说明

## 文件结构
| 文件 | 作用 |
|---|---|
| `index.html` | 页面结构：穿什么 / 衣柜 / 说明 三个 Tab + 单品/手动天气/安装引导弹层 |
| `styles.css` | 样式（手机优先） |
| `app.js` | 界面、同源天气快照/Open-Meteo 请求与回退、快捷开关、换一套、实穿轮换记忆、PWA 安装引导、SW 更新 |
| `engine.js` | 推荐引擎（温度档、步行风寒 vs 骑行防风被分流、4 层抗风、不穿羽绒服兜底、3 套分散轮换、异外层备选、禁区） |
| `data.js` | **个人参数 `meta.profile` + 实穿种子 `rotationSeed` + 36 件单品 + 出门目的 + 49 套模板** |
| `sw.js` | Service Worker（离线缓存，放行 `/weather.json`；发布时把 `CACHE_VERSION` 末尾数字 +1） |
| `manifest.webmanifest` | PWA 清单（名称、图标、standalone） |
| `icons/` / `thumbs/` | 图标与 30 张单品缩略图（无照片的 6 件用占位图标） |
| `test.mjs` | 推荐引擎自测（Node）：`node test.mjs` |
| `weather-gateway/` | 天气管线：`core.mjs`（和风主通道 + Open-Meteo 补齐风速/体感）、`build-static.mjs`（生成 `weather.json`）、`test.mjs` |
| `.github/workflows/weather-refresh-v2.yml` | GitHub Actions 每小时定时更新同源 `weather.json` 快照（支持手机触发 `automation=phone`） |
| `serve.mjs` / `本地预览.bat` | 电脑本地预览服务器（http://localhost:8080/） |

## 冬季 v0.7 主要升级（2026-12-29）
- **风速与体感采集 + 骑行/步行风寒分流**：天气管线与前端同步采集 `wind_speed_10m` 与 `apparent_temperature / feelsLike`。上班骑行继续保留电瓶车防风被逻辑（不计骑行风寒）；约会/逛街等步行场景遇大风自动按体感温度定档、优先 **4 层抗风大衣组合**，并提示将围巾塞进渔夫大衣门襟内侧封风。
- **快捷微调与「换一套」**：新增 `💨 风大 / 步行多` 与 `🚫 不穿羽绒服` 快捷开关（寒潮关闭羽绒服自动兜底 4 层抗风大衣）；全场景支持 `↻ 换一套（X/N）` 轮换，同时完整保留约会/逛街 **3 套分散展示** 与 **「我穿了这套」** 避重记录。
- **首屏提效与修复**：移除结果区重复天气卡，顶部天气卡展示风速/体感与有风徽章；周末自动默认 `casual 10:00–18:00`，打开拿到天气即出搭配；修复一句话关键词优先级与 SW 提示条更新机制。
- **同步 2026-12-29 搭配审计规则**：冬季停用卡其泡泡纱领带（`acc01`）；焦糖半高领（`top14`）与铁锈棕拉绒裤（`bottom07`）拆开穿；灰绿羊毛裤（`bottom11`）锁定黑靴（`shoe03`）；新增干冷晴天老钱风（外套08 + 米白西裤）与梭织衬衫挡风 4 层模板。

## 电脑端怎么改与验证
- 改完后双击 `本地预览.bat` 用 Chrome（F12 手机模式）检查。
- 运行测试确认全绿：
  - `node test.mjs`
  - `node weather-gateway/test.mjs`
- 推送前注意递增 `sw.js` 的 `CACHE_VERSION`。
