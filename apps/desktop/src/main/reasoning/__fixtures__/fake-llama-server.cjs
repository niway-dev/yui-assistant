// A stand-in for llama-server used only by tests: same flags we pass the real
// binary (--host, --port, -m, -t, -c, --no-webui), /health 503 for
// FAKE_LOADING_MS then 200. Never reads any model file.
//
// Two distinct "not ready" shapes, both exercised by llama-process.test.ts:
//
// - FAKE_LOADING_MS (default): the port opens immediately and /health
//   answers 503 until it elapses. This is whisper-server's own fake's
//   shape, kept here because it is what exercises the response-body-release
//   regression test below (a 503 has a body to release; a refused
//   connection does not).
// - FAKE_DELAY_LISTEN_MS: `server.listen()` itself is deferred, so the port
//   is not open at all until it elapses — this is the real binary's own
//   behaviour (Homebrew llama.cpp 0.4.0 / build 10809, verified locally on
//   2026-09-08): given `-m` it does not bind the port until the model has
//   finished loading, so "not ready" shows up as a connection refused, not
//   a 503 on an already-open port.
const http = require("node:http");

const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]);
const host = args[args.indexOf("--host") + 1] || "127.0.0.1";
const loadingMs = Number(process.env.FAKE_LOADING_MS || "300");
const delayListenMs = Number(process.env.FAKE_DELAY_LISTEN_MS || "0");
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
  // Echoes back the argv this process was spawned with, so a test can
  // assert on the exact flags startLlamaServer() builds (e.g. `--reasoning
  // off`) without parsing stderr or reimplementing the real binary's CLI.
  if (req.url === "/argv") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(args));
    return;
  }
  res.writeHead(404);
  res.end();
});

if (delayListenMs > 0) {
  setTimeout(() => server.listen(port, host), delayListenMs);
} else {
  server.listen(port, host);
}

process.on("SIGTERM", () => {
  server.close();
  process.exit(0);
});
