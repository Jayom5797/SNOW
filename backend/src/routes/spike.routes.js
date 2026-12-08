// TEMPORARY, spike 1.2 only. Remove after the measurement.
// Waits for the requested time without using the CPU, to see how Amplify counts a
// request that spends its time waiting on I/O. Only answers when the caller sends the
// token stored in the SPIKE_WAIT_TOKEN variable; with no variable set it is a 404.
import { timingSafeEqual } from "node:crypto";
import { Router } from "express";

export const spikeRouter = Router();

spikeRouter.get("/spike/wait", async (request, response) => {
  const token = process.env.SPIKE_WAIT_TOKEN;
  const sent = String(request.get("x-spike-token") ?? "");
  const same = token && sent.length === token.length && timingSafeEqual(Buffer.from(sent), Buffer.from(token));
  if (!same) {
    response.status(404).json({ error: "Not found" });
    return;
  }
  const ms = Math.min(Math.max(Number(request.query.ms) || 0, 0), 15000);
  await new Promise((resolve) => setTimeout(resolve, ms));
  response.json({ waitedMs: ms });
});
