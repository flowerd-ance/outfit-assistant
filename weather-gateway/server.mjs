import http from "node:http";
import { handleWeatherRequest } from "./core.mjs";
import { loadDevVars } from "./load-dev-vars.mjs";

loadDevVars();

const cloudRun = process.env.PORT != null;
const port = Number(process.env.PORT || process.env.GATEWAY_PORT || 8787);
const host = process.env.GATEWAY_HOST || (cloudRun ? "0.0.0.0" : "127.0.0.1");

const server = http.createServer(async (req, res) => {
  const startedAt = Date.now();
  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value != null) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
    const url = "http://" + (req.headers.host || host + ":" + port) + (req.url || "/");
    const request = new Request(url, { method: req.method, headers });
    const response = await handleWeatherRequest(request, process.env);
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    res.end(Buffer.from(await response.arrayBuffer()));
    console.log((req.method || "GET") + " " + new URL(url).pathname + " → " + response.status + " (" + (Date.now() - startedAt) + "ms)");
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "gateway_error", message: err && err.message ? err.message : "unknown" }));
  }
});

server.listen(port, host, () => {
  console.log("穿搭助手天气网关：http://" + host + ":" + port + "/weather");
});
