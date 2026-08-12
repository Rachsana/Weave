import jwt from "jsonwebtoken";

// REST middleware: verifies the Authorization: Bearer <token> header
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) return res.status(401).json({ error: "Missing auth token" });

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = payload.sub;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

// Shared helper used by both REST routes and the socket handshake,
// so token verification logic lives in exactly one place.
export function verifyToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET); // throws if invalid
}
