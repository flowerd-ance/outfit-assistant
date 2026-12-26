import { handleWeatherRequest } from "./core.mjs";
import { loadDevVars } from "./load-dev-vars.mjs";

loadDevVars();

const timezone = process.env.WEATHER_TIMEZONE || "Asia/Shanghai";
const lat = Number(process.env.WEATHER_LAT || 30.2741);
const lon = Number(process.env.WEATHER_LON || 120.1551);
if (timezone !== "Asia/Shanghai") throw new Error("Static builder currently expects Asia/Shanghai");

const nowMs = Date.now();
const date = new Date(nowMs + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
const url = "https://weather-static.local/weather?lat=" + encodeURIComponent(lat) +
  "&lon=" + encodeURIComponent(lon) + "&date=" + date + "&depart=00%3A00&return=23%3A59";

const response = await handleWeatherRequest(
  new Request(url),
  Object.assign({}, process.env, { CACHE_DISABLED: "1" }),
  { now: () => nowMs }
);
const body = await response.json();
if (!response.ok || body.error) throw new Error("Weather snapshot failed: " + JSON.stringify(body.attempts || body));

body.generatedBy = "github-actions";
body.generatedAtMs = nowMs;
process.stdout.write(JSON.stringify(body) + "\n");
