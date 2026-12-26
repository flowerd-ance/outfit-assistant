# 穿搭助手天气网关

天气请求链路：

`PWA → 天气网关 → 和风天气（主）→ Open-Meteo（备）→ 上次成功缓存 → 手动输入`

网关输出与现有推荐引擎相同的逐小时字段。它负责和风 JWT、来源转换、超时、跨域、缓存和故障切换；手机浏览器不需要接触任何和风私钥。

## 已实现的行为

- 和风使用新版 `/weather/v1/hourly/{lat}/{lon}` 接口与 Ed25519 JWT。
- 和风缺少请求时间窗内的过去小时时，以和风为预报主体、仅用 Open-Meteo 补齐缺少小时，并显示“和风天气（Open-Meteo 补齐）”。
- 和风失败、超时或未配置时自动使用 Open-Meteo。
- 成功结果在网关新鲜缓存 10 分钟，并保留 7 天作为供应商全部失败时的最后回退。
- 手机端已有 1 次本地缓存；网关或 Open-Meteo 都不可达时，网页会再直接请求 Open-Meteo。
- 响应始终带真实 `source`、`sourceLabel`、`attribution`、`fetchedAtMs` 和 `cached/stale` 状态。

## 本地验证（不需要账号）

在 `穿搭助手` 目录运行：

```powershell
node weather-gateway\test.mjs
node weather-gateway\server.mjs
```

没有配置和风变量时，网关会直接返回 Open-Meteo。请求示例：

```text
http://127.0.0.1:8787/weather?lat=30.2741&lon=120.1551&date=2026-12-26&depart=08%3A30&return=18%3A00
```

## 配置和风天气

在和风天气控制台完成：

1. 创建项目，添加一个 **JWT 凭据**；上传 Ed25519 公钥，私钥只留在本机或部署平台的 Secret 中。
2. 记下开发者 ID、项目 ID、凭据 ID（`kid`）和项目专属 API Host。
3. 若部署平台有访问限制设置，只允许网关部署环境的访问。

网关使用以下环境变量，缺任意一项时会跳过和风并使用 Open-Meteo：

```text
QWEATHER_API_HOST
QWEATHER_KEY_ID
QWEATHER_DEVELOPER_ID
QWEATHER_PROJECT_ID
QWEATHER_PRIVATE_KEY
```

`QWEATHER_PRIVATE_KEY` 使用 PKCS#8 PEM，即 `-----BEGIN PRIVATE KEY-----` 开头的内容。不要把真实值写入 `data.js`、`wrangler.toml`、`.dev.vars.example` 或聊天记录。

可选变量：

- `ALLOWED_ORIGINS`：逗号分隔的网页来源，例如 `https://你的用户名.github.io,http://127.0.0.1:8080`。
- `PROVIDER_TIMEOUT_MS`：单个供应商超时，默认 `4000`。
- `QWEATHER_TOKEN_TTL_SECONDS`：JWT 有效时间，默认 `900`，最大 `86400`。
- `OPEN_METEO_BASE_URL`：仅测试时替换 Open-Meteo 地址。

## 部署到 Cloudflare Worker

`wrangler.toml.example` 是配置样例。先改名为 `wrangler.toml`，把 `ALLOWED_ORIGINS` 改成实际 GitHub Pages 来源，然后在网关目录执行：

```powershell
npx wrangler login
npx wrangler secret put QWEATHER_API_HOST
npx wrangler secret put QWEATHER_KEY_ID
npx wrangler secret put QWEATHER_DEVELOPER_ID
npx wrangler secret put QWEATHER_PROJECT_ID
npx wrangler secret put QWEATHER_PRIVATE_KEY
npx wrangler deploy
```

部署后用真实的电脑和杭州手机网络访问 `/weather?...`，确认响应中 `source` 为 `qweather`。然后把这个 URL 填入 `data.js` 的 `meta.weatherGatewayUrl`，再发布 GitHub Pages。

如果 `workers.dev` 域名在手机网络不稳定，给 Worker 绑定一个可正常访问的自定义域名；域名不同不影响 PWA，网关通过 `ALLOWED_ORIGINS` 放行 GitHub Pages。

`.dev.vars`、`.wrangler/` 和真实凭据均不应提交到 GitHub。

## 未来部署到 Google Cloud Run

网关包含零依赖 `package.json`，Cloud Run 可直接使用 Node buildpack。先安装 Google Cloud CLI 并完成本机登录，配置 Secret，然后从网关目录部署：

```powershell
gcloud services enable run.googleapis.com secretmanager.googleapis.com
gcloud secrets create outfit-qweather-key-id --replication-policy=automatic
gcloud secrets create outfit-qweather-developer-id --replication-policy=automatic
gcloud secrets create outfit-qweather-project-id --replication-policy=automatic
gcloud secrets create outfit-qweather-private-key --replication-policy=automatic
# 在 Secret Manager 控制台分别添加最新版本；不要把真实值写进命令行或脚本。
gcloud run deploy outfit-weather-gateway --source . --region asia-east2 --allow-unauthenticated --set-env-vars "QWEATHER_API_HOST=你的Host,ALLOWED_ORIGINS=https://你的用户名.github.io" --set-secrets "QWEATHER_KEY_ID=outfit-qweather-key-id:latest,QWEATHER_DEVELOPER_ID=outfit-qweather-developer-id:latest,QWEATHER_PROJECT_ID=outfit-qweather-project-id:latest,QWEATHER_PRIVATE_KEY=outfit-qweather-private-key:latest"
```

上面的 Secret 创建示例用于说明结构；创建文本 Secret 时应通过标准输入或控制台，不要把真实值写进脚本。`.gcloudignore` 会排除 `.dev.vars`、公钥和测试文件，避免本机开发凭据进入上传源码。

Cloud Run 更适合作为以后可迁移的备选。由于杭州手机网络访问 Google 默认 `*.run.app` 域名可能不稳定，部署后必须用手机 Wi-Fi 和蜂窝网络分别实测；如不能稳定访问，不要把手机端切到该地址，可继续使用直连 Open-Meteo，或改用国内云函数。
