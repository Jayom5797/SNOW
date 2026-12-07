import "dotenv/config";
import app from "./app.js";

const port = Number(process.env.PORT || 5000);
const host = process.env.HOST || "127.0.0.1";

const server = app.listen(port, host, () => {
  console.log(`CodeTrail API listening on http://${host}:${port}`);
  console.log(`Health page: http://${host}:${port}/healthz`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(() => process.exit(0));
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));