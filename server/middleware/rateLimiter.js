import rateLimit from "express-rate-limit";

// Tier 1 fix: throttle login/register to blunt brute-force / credential-stuffing attempts.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 attempts per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please try again later." },
});

// AI route costs real money per call — rate-limit harder than plain CRUD routes.
export const aiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 AI calls per user/IP per minute
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "AI rate limit reached. Please slow down." },
});
