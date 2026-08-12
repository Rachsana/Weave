import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { aiLimiter } from "../middleware/rateLimiter.js";
import { aiRewriteSchema } from "../schemas/validation.js";
import { streamRewrite } from "../utils/gemini.js";

const router = Router();
router.use(requireAuth, aiLimiter);

// POST /api/ai/rewrite
// Body: { text, instruction }
// Streams the rewritten text back as Server-Sent Events so the client can render
// it token-by-token in the floating toolbar before the user accepts/rejects it.
// IMPORTANT: this route never touches the document directly — it only returns text.
// The client is responsible for applying the accepted result as a Yjs transaction
// (see client/src/components/AiToolbar.jsx), which is what makes it safe to use
// while other collaborators are editing concurrently.
router.post("/rewrite", async (req, res) => {
  const parsed = aiRewriteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { text, instruction } = parsed.data;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  try {
    for await (const chunk of streamRewrite(text, instruction)) {
      res.write(`data: ${JSON.stringify({ chunk })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  } catch (err) {
    console.error("[ai/rewrite] error:", err.message, err.status || "", err.error || "");
    res.write(`data: ${JSON.stringify({ error: "AI rewrite failed" })}\n\n`);
  } finally {
    res.end();
  }
});

export default router;
