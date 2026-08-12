import { z } from "zod";

export const registerSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(200),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const createDocSchema = z.object({
  title: z.string().min(1).max(200).optional(),
});

export const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(["editor", "viewer"]).default("editor"),
});

// Tier 1 fix: validate socket payloads the same way REST bodies are validated,
// instead of letting raw client input flow straight into Yjs/Mongoose.
export const joinDocumentSchema = z.object({
  docId: z.string().min(1),
});

export const yjsUpdateSchema = z.object({
  docId: z.string().min(1),
  update: z.instanceof(Uint8Array).or(z.array(z.number())), // binary Yjs update
});

export const awarenessUpdateSchema = z.object({
  docId: z.string().min(1),
  update: z.instanceof(Uint8Array).or(z.array(z.number())),
});

export const aiRewriteSchema = z.object({
  text: z.string().min(1).max(8000), // cap input size to control cost/latency
  instruction: z.enum(["improve", "shorten", "fix_grammar", "change_tone_formal", "change_tone_casual"]),
});
