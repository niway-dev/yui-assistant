// A stand-in for llama-server used only by tests: same flags we pass the real
// binary (--host, --port, -m, -t, -c, --no-webui), /health 503 for
// FAKE_LOADING_MS then 200. Never reads any model file.
//
// The real binary (Homebrew llama.cpp 0.4.0 / build 10809, verified locally
// on 2026-09-08) does not behave quite like this: given -m it does not open
// the port at all until the model has finished loading, so "not ready" shows
// up as a connection refused rather than a 503 on an already-open port. This
// fixture keeps the 503-while-loading shape whisper-server's fake uses
// instead, because the readiness loop treats both the same way — a caught
// fetch error and a non-200 status both mean "keep polling" — and the 503
// shape is what exercises the response-body-release regression test below.
const http = require("node:http");

const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]);
const host = args[args.indexOf("--host") + 1] || "127.0.0.1";
const loadingMs = Number(process.env.FAKE_LOADING_MS || "300");
const startedAt = Date.now();

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    // Imitates a child that binds the port but never answers.
    if (process.env.FAKE_HEALTH_HANG === "1") return;
    const ready = Date.now() - startedAt >= loadingMs;
    res.writeHead(ready ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify(ready ? { status: "ok" } : { status: "loading model" }));
    return;
  }
  res.writeHead(404);
  res.end();
});

server.listen(port, host);

process.on("SIGTERM", () => {
  server.close();
  process.exit(0);
});
