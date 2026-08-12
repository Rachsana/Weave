import { Server } from "socket.io";
import { createClient } from "redis";
import { createAdapter } from "@socket.io/redis-adapter";
import * as Y from "yjs";
import { verifyToken } from "../middleware/auth.js";
import Document from "../models/Document.js";
import { createYjsManager } from "./yjsHandler.js";
import {
  joinDocumentSchema,
  yjsUpdateSchema,
  awarenessUpdateSchema,
} from "../schemas/validation.js";

export async function setupSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_ORIGIN, credentials: true },
  });

  // --- Tier 3: Redis adapter -------------------------------------------------
  // Without this, socket.to(room).emit(...) only reaches sockets connected to
  // THIS process. With it, Socket.IO publishes the event to Redis and every
  // other server instance's adapter re-emits it to its own local sockets in
  // that room — this is what makes horizontal scaling actually work rather
  // than just being a diagram on a whiteboard.
  const pubClient = createClient({
    url: process.env.REDIS_URL,
    socket: {
      reconnectStrategy: (retries) => Math.min(retries * 100, 3000), // backoff, retry indefinitely
    },
  });
  const subClient = pubClient.duplicate();

  // IMPORTANT: Node.js crashes the whole process on any unhandled 'error' event
  // from a socket. Cloud Redis providers (Upstash, ElastiCache, etc.) can drop
  // idle TLS connections periodically — that's normal and expected, not fatal.
  // Without these handlers, a routine reconnect blip takes the entire server down.
  pubClient.on("error", (err) => console.error("[redis:pub] error:", err.message));
  subClient.on("error", (err) => console.error("[redis:sub] error:", err.message));

  await pubClient.connect();
  await subClient.connect();
  io.adapter(createAdapter(pubClient, subClient));

  // Separate pub/sub clients for propagating raw Yjs updates between instances'
  // in-memory merged docs (see socket/yjsHandler.js for why this is separate
  // from the Socket.IO adapter's own Redis usage).
  const yjsPub = pubClient.duplicate();
  const yjsSub = pubClient.duplicate();
  yjsPub.on("error", (err) => console.error("[redis:yjsPub] error:", err.message));
  yjsSub.on("error", (err) => console.error("[redis:yjsSub] error:", err.message));
  await yjsPub.connect();
  await yjsSub.connect();

  const wrappedSub = {
    subscribe: (channel, cb) => {
      yjsSub.subscribe(channel, (message) => cb(message, channel));
    },
  };
  const yjsManager = createYjsManager(yjsPub, wrappedSub);

  // --- JWT auth on the socket handshake --------------------------------------
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Missing auth token"));
      const payload = verifyToken(token);
      socket.userId = payload.sub;
      next();
    } catch (err) {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    let currentDocId = null;
    let currentRole = null;

    // --- Tier 1 fix: authorize the room join, not just the REST fetch --------
    // A client could otherwise open a socket and emit 'join-document' for ANY
    // doc ID, bypassing the GET /api/docs/:id authorization check entirely.
    // This re-runs the exact same access check against the database.
    socket.on("join-document", async (payload) => {
      const parsed = joinDocumentSchema.safeParse(payload);
      if (!parsed.success) return socket.emit("error", { error: "Invalid payload" });

      const { docId } = parsed.data;
      const doc = await Document.findById(docId).select("owner collaborators");
      if (!doc) return socket.emit("error", { error: "Document not found" });

      const role = doc.getAccessRole(socket.userId);
      if (!role) return socket.emit("error", { error: "Forbidden: no access to this document" });

      currentDocId = docId;
      currentRole = role;
      socket.join(docId);
      yjsManager.registerRoomEntry(docId, socket.userId);

      const yDoc = await yjsManager.getOrLoadDoc(docId);
      const state = Y.encodeStateAsUpdate(yDoc);

      socket.emit("sync-init", {
        docId,
        role,
        update: Array.from(state), // sent as plain array over the wire; client reconstructs Uint8Array
      });

      socket.to(docId).emit("presence-joined", { userId: socket.userId });
    });

    // --- Yjs update relay + persistence ---------------------------------------
    socket.on("yjs-update", async (payload) => {
      const parsed = yjsUpdateSchema.safeParse(payload);
      if (!parsed.success || parsed.data.docId !== currentDocId) return;

      if (currentRole === "viewer") {
        return socket.emit("error", { error: "Read-only access — cannot edit" });
      }

      const update = Uint8Array.from(parsed.data.update);
      const yDoc = await yjsManager.getOrLoadDoc(currentDocId);
      yjsManager.applyLocalUpdate(currentDocId, update, yDoc);

      // Broadcast to every OTHER client in the room (same instance + other
      // instances, via the Socket.IO Redis adapter registered above).
      socket.to(currentDocId).emit("yjs-update", { update: parsed.data.update });
    });

    // --- Live cursor / selection (Yjs awareness protocol) ----------------------
    socket.on("awareness-update", (payload) => {
      const parsed = awarenessUpdateSchema.safeParse(payload);
      if (!parsed.success || parsed.data.docId !== currentDocId) return;

      // Purely ephemeral — no persistence needed, just relay to the room.
      // Cross-instance delivery is handled by the Socket.IO Redis adapter.
      socket.to(currentDocId).emit("awareness-update", {
        userId: socket.userId,
        update: parsed.data.update,
      });
    });

    // --- Manual "save version" trigger (e.g. a toolbar button) -----------------
    socket.on("save-version", async ({ label } = {}) => {
      if (!currentDocId || currentRole === "viewer") return;
      await yjsManager.snapshotVersion(currentDocId, socket.userId, label || "manual");
      io.to(currentDocId).emit("version-saved", { by: socket.userId, label: label || "manual" });
    });

    // --- Rename document ---------------------------------------------------
    // Viewers can't rename; owner/editor can. Broadcasts to everyone currently
    // viewing the doc so the title updates live for all connected collaborators,
    // not just the person who renamed it.
    socket.on("rename-document", async ({ title } = {}) => {
      if (!currentDocId || currentRole === "viewer") return;
      const trimmed = (title || "").trim().slice(0, 200);
      if (!trimmed) return;

      await Document.findByIdAndUpdate(currentDocId, { title: trimmed });
      io.to(currentDocId).emit("title-updated", { title: trimmed });
    });

    socket.on("disconnect", () => {
      if (currentDocId) {
        socket.to(currentDocId).emit("presence-left", { userId: socket.userId });
        yjsManager.registerRoomExit(currentDocId);
      }
    });
  });

  return io;
}
