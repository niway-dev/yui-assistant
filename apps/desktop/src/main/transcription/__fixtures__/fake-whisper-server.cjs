// A stand-in for whisper-server used only by tests: same flags we pass the
// real binary, /health 503 for FAKE_LOADING_MS then 200, /inference echoes
// a scripted verbose_json. Never reads any model file.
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
  if (req.url === "/inference" && req.method === "POST") {
    const body = [];
    req.on("data", (chunk) => body.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(body).toString("latin1");
      const language = /name="language"\r\n\r\n([^\r]+)/.exec(raw)?.[1] ?? null;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          text: process.env.FAKE_TEXT || "hello from fake",
          language: language === "auto" ? "en" : language,
          segments: [
            {
              id: 0,
              text: process.env.FAKE_TEXT || "hello from fake",
              no_speech_prob: Number(process.env.FAKE_NO_SPEECH || "0.05"),
            },
          ],
          received: { language, bytes: raw.length },
        }),
      );
    });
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
