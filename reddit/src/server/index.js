import {
  context,
  createServer,
  getServerPort,
  redis,
  reddit,
} from "@devvit/web/server";
import express from "express";
import { api, internal } from "./api.js";
const app = express();
app.use(express.json({ limit: "24kb" }));
app.post("/api/:action", async (req, res) => {
  try {
    res.json(await api(redis, reddit, context, req.params.action, req.body));
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});
app.post("/internal/:action", async (req, res) => {
  try {
    res.json(
      await internal(redis, reddit, context.subredditName, req.params.action),
    );
  } catch (e) {
    console.error(e);
    if (["schedule", "install"].includes(req.params.action))
      res.status(500).json({});
    else
      res.json({
        showToast: {
          text: "Could not complete this action. " + e.message,
          appearance: "neutral",
        },
      });
  }
});
createServer(app).listen(getServerPort());
