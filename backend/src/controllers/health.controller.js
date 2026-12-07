export function getHealth(request, response) {
  response.status(200).json({
    status: "ok",
    service: "codetrail-api",
    version: "0.1.0",
    environment: process.env.NODE_ENV || "development",
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}

export function renderHealthPage(request, response) {
  response.type("html").send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>CodeTrail API health</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #10100f; color: #efe9de; font: 15px/1.6 system-ui, sans-serif; }
      main { width: min(680px, calc(100% - 40px)); padding: 32px; border: 1px solid #ece4d414; border-radius: 20px; background: #1c1b19; }
      pre { overflow: auto; padding: 18px; border-radius: 12px; background: #10100f; color: #ffb470; }
      a { color: #ffb470; }
    </style>
  </head>
  <body>
    <main>
      <h1>API health</h1>
      <p>Live status from <a href="/api/health">/api/health</a>.</p>
      <pre id="health">Loading…</pre>
    </main>
    <script>
      async function refresh() {
        const response = await fetch("/api/health", { cache: "no-store" });
        document.querySelector("#health").textContent = JSON.stringify(await response.json(), null, 2);
      }
      refresh();
      setInterval(refresh, 10000);
    </script>
  </body>
</html>`);
}