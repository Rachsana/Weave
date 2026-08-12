import { Router } from "express";
import * as Y from "yjs";
import Document from "../models/Document.js";
import User from "../models/User.js";
import { requireAuth } from "../middleware/auth.js";
import { createDocSchema, inviteSchema } from "../schemas/validation.js";

const router = Router();
router.use(requireAuth);

// List documents the user owns or collaborates on
router.get("/", async (req, res) => {
  const docs = await Document.find({
    $or: [{ owner: req.userId }, { "collaborators.user": req.userId }],
  })
    .select("title owner collaborators updatedAt")
    .sort({ updatedAt: -1 });

  res.json(docs);
});

router.post("/", async (req, res) => {
  const parsed = createDocSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  // Seed with an empty Yjs document so the binary state field is never null.
  const yDoc = new Y.Doc();
  const yState = Buffer.from(Y.encodeStateAsUpdate(yDoc));

  const doc = await Document.create({
    title: parsed.data.title || "Untitled Document",
    owner: req.userId,
    collaborators: [],
    yState,
  });

  res.status(201).json({ id: doc._id, title: doc.title });
});

// Fetch a single document — this is the REST-layer authorization check.
// The SAME check is re-applied on the socket 'join-document' event (see socket/index.js) —
// that's the Tier 1 fix: don't rely on REST auth alone, since a client can open a
// socket connection and try to join a room directly, bypassing this route entirely.
router.get("/:id", async (req, res) => {
  const doc = await Document.findById(req.params.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });

  const role = doc.getAccessRole(req.userId);
  if (!role) return res.status(403).json({ error: "You do not have access to this document" });

  res.json({
    id: doc._id,
    title: doc.title,
    role,
    yState: doc.yState ? doc.yState.toString("base64") : null,
    collaborators: doc.collaborators,
  });
});

router.delete("/:id", async (req, res) => {
  const doc = await Document.findById(req.params.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });
  if (doc.owner.toString() !== req.userId) {
    return res.status(403).json({ error: "Only the owner can delete this document" });
  }
  await doc.deleteOne();
  res.status(204).send();
});

// Invite a collaborator by email
router.post("/:id/invite", async (req, res) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const doc = await Document.findById(req.params.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });
  if (doc.owner.toString() !== req.userId) {
    return res.status(403).json({ error: "Only the owner can invite collaborators" });
  }

  const invitee = await User.findOne({ email: parsed.data.email });
  if (!invitee) return res.status(404).json({ error: "No user with that email" });

  const already = doc.collaborators.some((c) => c.user.toString() === invitee._id.toString());
  if (!already) {
    doc.collaborators.push({ user: invitee._id, role: parsed.data.role });
    await doc.save();
  }

  await doc.populate("collaborators.user", "name email");
  const collaborators = doc.collaborators.map((c) => ({
    user: c.user.email,
    name: c.user.name,
    role: c.role,
    userId: c.user._id,
  }));

  res.json({ collaborators });
});

// Version history — list snapshots
router.get("/:id/versions", async (req, res) => {
  const doc = await Document.findById(req.params.id).select("versions owner collaborators");
  if (!doc) return res.status(404).json({ error: "Document not found" });
  if (!doc.getAccessRole(req.userId)) return res.status(403).json({ error: "Forbidden" });

  const list = doc.versions.map((v) => ({
    id: v._id,
    createdAt: v.createdAt,
    createdBy: v.createdBy,
    label: v.label,
  }));
  res.json(list);
});

// Restore a version — loads it back into yState; live clients pick it up via a
// 'version-restored' socket broadcast (handled in socket/index.js).
router.post("/:id/versions/:versionId/restore", async (req, res) => {
  const doc = await Document.findById(req.params.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });

  const role = doc.getAccessRole(req.userId);
  if (role !== "owner" && role !== "editor") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const version = doc.versions.id(req.params.versionId);
  if (!version) return res.status(404).json({ error: "Version not found" });

  doc.yState = version.yState;
  await doc.save();

  res.json({ restored: true, versionId: version._id });
});

// Remove a collaborator (owner only)
router.delete("/:id/collaborators/:userId", async (req, res) => {
  const doc = await Document.findById(req.params.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });
  if (doc.owner.toString() !== req.userId) {
    return res.status(403).json({ error: "Only the owner can remove collaborators" });
  }

  doc.collaborators = doc.collaborators.filter((c) => c.user.toString() !== req.params.userId);
  await doc.save();
  await doc.populate("collaborators.user", "name email");

  res.json({
    collaborators: doc.collaborators.map((c) => ({ user: c.user.email, name: c.user.name, role: c.role, userId: c.user._id })),
  });
});

// List collaborators (populated with name/email) — used to populate the Share
// modal on open, not just after a fresh invite.
router.get("/:id/collaborators", async (req, res) => {
  const doc = await Document.findById(req.params.id).populate("collaborators.user", "name email");
  if (!doc) return res.status(404).json({ error: "Document not found" });
  if (!doc.getAccessRole(req.userId)) return res.status(403).json({ error: "Forbidden" });

  res.json({
    collaborators: doc.collaborators.map((c) => ({ user: c.user.email, name: c.user.name, role: c.role, userId: c.user._id })),
  });
});

export default router;
