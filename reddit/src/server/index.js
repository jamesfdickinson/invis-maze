import {
  context,
  createServer,
  getServerPort,
  redis,
  scheduler,
  reddit,
} from "@devvit/web/server";
import { api, internal } from "./api.js";
import { archiveDay, queueWeek } from "./posts.js";
import express from "express";
import { telemetryRouter } from "@devvit/analytics/server/reddit";

const journeys = express();
journeys.use(telemetryRouter);

// Await the body inside Devvit's request scope. Stream callbacks can run
// outside that scope and lose the current installation and user metadata.
async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 24576) throw Error("Request too large");
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString() || "{}");
}
createServer(async (req, res) => {
  const send = (status, value) => {
    const payload = JSON.stringify(value);
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(payload),
    });
    res.end(payload);
  };
  if (req.method === "POST" && req.url?.startsWith("/api/telemetry/")) {
    try {
      req.body = await body(req);
    } catch {
      return send(400, { error: "Invalid telemetry payload" });
    }
    return journeys(req, res);
  }
  const route = req.url?.split("?")[0].match(/^\/(api|internal)\/([a-z]+)$/);
  if (req.method !== "POST" || !route)
    return send(404, { error: "Unknown route" });
  const [, group, action] = route;
  try {
    if (group === "internal" && action === "week")
      return send(200, await queueWeek(redis, scheduler));
    if (group === "internal" && action === "archive") {
      const { data } = await body(req);
      return send(
        200,
        await archiveDay(redis, reddit, context.subredditName, data?.date),
      );
    }
    const result =
      group === "api"
        ? await api(redis, reddit, context, action, await body(req))
        : await internal(redis, reddit, context.subredditName, action);
    send(200, result);
  } catch (e) {
    console.error(e);
    if (group === "api") return send(400, { error: e.message });
    if (["schedule", "install", "archive"].includes(action))
      return send(500, { error: String(e.message).slice(0, 350) });
    send(200, {
      showToast: {
        text: "Could not complete this action. " + e.message,
        appearance: "neutral",
      },
    });
  }
}).listen(getServerPort());
