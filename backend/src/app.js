import { existsSync } from "node:fs";
import { resolve } from "node:path";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { renderHealthPage } from "./controllers/health.controller.js";
import { apiNotFound, errorHandler } from "./middleware/error.middleware.js";
import { filesRouter } from "./routes/files.routes.js";
import { healthRouter } from "./routes/health.routes.js";
import { jobsRouter } from "./routes/jobs.routes.js";
import { publicRouter } from "./routes/public.routes.js";
import { recordingsRouter } from "./routes/recordings.routes.js";

const app = express();
const frontendDist = resolve(import.meta.dirname, "../../frontend/dist");
const allowedOrigins = process.env.CLIENT_URL?.split(",").map((origin) => origin.trim()) ?? [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: "20kb" }));

app.get("/healthz", renderHealthPage);
app.use("/api", healthRouter);
app.use("/api", jobsRouter);
app.use("/api", filesRouter);
app.use("/api", recordingsRouter);
app.use("/api", publicRouter);

if (process.env.NODE_ENV === "production" && existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.use((request, response, next) => {
    if (request.method === "GET" && !request.path.startsWith("/api")) {
      response.sendFile(resolve(frontendDist, "index.html"));
      return;
    }
    next();
  });
}

app.use("/api", apiNotFound);
app.use(errorHandler);

export default app;