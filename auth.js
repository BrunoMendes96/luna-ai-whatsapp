import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import crypto from "crypto";

const secret = () => process.env.JWT_SECRET;

export const signSession = ({ email, name, role, company_id }) =>
  jwt.sign({ email, name, role, company_id, use: "api" }, secret(), { expiresIn: "12h" });

// Token separado para <img>/<audio>, que não enviam cabeçalhos: só abre /api/media.
export const signMedia = ({ email, company_id }) =>
  jwt.sign({ email, company_id, use: "media" }, secret(), { expiresIn: "12h" });

export function verifyToken(token, use = "api") {
  try {
    const data = jwt.verify(token || "", secret(), { algorithms: ["HS256"] });
    return data.use === use ? data : null;
  } catch {
    return null;
  }
}

export function requireAuth(req, res, next) {
  const isMedia = req.method === "GET" && req.path.startsWith("/media/");
  const user = isMedia
    ? verifyToken(req.query.token, "media")
    : verifyToken(req.headers.authorization?.replace(/^Bearer /, ""));

  if (!user) return res.status(401).json({ error: "Sessão inválida ou expirada" });

  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ error: "Apenas admin" });
  }
  next();
}

export const isHash = (stored) => /^\$2[aby]\$/.test(stored || "");

export async function checkPassword(password, stored) {
  if (!password || !stored) return false;
  if (isHash(stored)) return bcrypt.compare(password, stored);
  // Senhas antigas em texto: aceites uma vez e convertidas no login.
  return password === stored;
}

// A senha inicial antiga e senhas curtas têm de ser trocadas no login.
export const isWeak = (password) =>
  typeof password !== "string" || password.length < 8 || password === "12345678";

export const hashPassword = (password) => bcrypt.hash(password, 12);

export const withoutPassword = ({ password, ...agent }) => agent;

export function validSignature(rawBody, header, appSecret) {
  if (!rawBody || !header || !appSecret) return false;

  const expected = Buffer.from(
    "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex")
  );
  const received = Buffer.from(header);

  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}
