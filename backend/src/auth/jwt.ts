import jwt from "jsonwebtoken";

export interface TokenPayload {
  userId: string;
}

const EXPIRES_IN = "7d";

export function signToken(payload: TokenPayload, secret: string): string {
  return jwt.sign(payload, secret, { expiresIn: EXPIRES_IN });
}

export function verifyToken(token: string, secret: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, secret);
    if (typeof decoded === "object" && decoded !== null && "userId" in decoded) {
      return { userId: (decoded as jwt.JwtPayload & TokenPayload).userId };
    }
    return null;
  } catch {
    return null;
  }
}
