import "dotenv/config";
import express from "express";
import cors from "cors";
import http from "http";
import { connectDB } from "./config/db.js";
import { setupSocket } from "./socket/index.js";
import authRoutes from "./routes/auth.js";
import docsRoutes from "./routes/docs.js";
import aiRoutes from "./routes/ai.js";

// Safety net: cloud Redis providers on a free/shared tier (Upstash, etc.) drop
// idle connections periodically as normal behavior, not a real failure. A
// command in flight at that exact moment can reject its promise from deep
// inside a dependency (e.g. the Socket.IO Redis adapter's internals), which we
// can't wrap in a try/catch ourselves. Without this handler, Node's default
// behavior is to crash the entire process on any unhandled rejection — which
// took the whole app down repeatedly during testing. Log it and keep running;
// the Redis client's own reconnectStrategy (see socket/index.js) handles
// getting the connection back.
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason?.message || reason);
});
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err.message);
});

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN, credentials: true }));
app.use(express.json());

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRoutes);
app.use("/api/docs", docsRoutes);
app.use("/api/ai", aiRoutes);

const httpServer = http.createServer(app);

async function start() {
  await connectDB();
  await setupSocket(httpServer);

  const port = process.env.PORT || 5000;
  httpServer.listen(port, () => console.log(`[server] listening on :${port}`));
}

start();
