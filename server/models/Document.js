import mongoose from "mongoose";

const collaboratorSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: ["editor", "viewer"], default: "editor" },
  },
  { _id: false }
);

const versionSchema = new mongoose.Schema(
  {
    yState: { type: Buffer, required: true }, // full Yjs doc snapshot (Y.encodeStateAsUpdate)
    createdAt: { type: Date, default: Date.now },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    label: { type: String }, // optional, e.g. "auto" or "manual save"
  },
  { _id: true }
);

const documentSchema = new mongoose.Schema(
  {
    title: { type: String, default: "Untitled Document", trim: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    collaborators: [collaboratorSchema],

    // Latest Yjs binary state (Y.encodeStateAsUpdate) — replaces the old plain-text `content` field.
    // This is what gets loaded into a fresh Y.Doc when a client opens the document.
    yState: { type: Buffer },

    versions: [versionSchema],
  },
  { timestamps: true }
);

// Helper used by both the REST layer and the socket auth middleware —
// single source of truth for "can this user access this document".
documentSchema.methods.getAccessRole = function (userId) {
  if (this.owner.toString() === userId.toString()) return "owner";
  const collab = this.collaborators.find((c) => c.user.toString() === userId.toString());
  return collab ? collab.role : null; // "editor" | "viewer" | null (no access)
};

export default mongoose.model("Document", documentSchema);
