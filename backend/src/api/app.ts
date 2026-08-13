import express, { Express, NextFunction, Request, Response } from "express";
import { verifyToken } from "../auth/jwt.js";
import { ExpenseInput, SplitType } from "../domain/types.js";
import { GroupService } from "../service/groupService.js";

declare module "express-serve-static-core" {
  interface Request {
    userId?: string;
  }
}

function requireAuth(secret: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      res.status(401).json({ error: "Missing or malformed Authorization header" });
      return;
    }
    const payload = verifyToken(header.slice("Bearer ".length), secret);
    if (!payload) {
      res.status(401).json({ error: "Invalid or expired token" });
      return;
    }
    req.userId = payload.userId;
    next();
  };
}

function respond<T>(res: Response, result: { ok: true; value: T } | { ok: false; errors: string[]; status?: number }, successStatus = 200) {
  if (result.ok) {
    res.status(successStatus).json(result.value);
  } else {
    res.status(result.status ?? 400).json({ errors: result.errors });
  }
}

export function createApp(service: GroupService, jwtSecret: string): Express {
  const app = express();
  app.use(express.json());

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

  app.post("/api/auth/register", async (req, res) => {
    const { name, email, password } = req.body as { name?: string; email?: string; password?: string };
    const result = await service.register(name ?? "", email ?? "", password ?? "");
    respond(res, result, 201);
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const result = await service.login(email ?? "", password ?? "");
    respond(res, result);
  });

  const auth = requireAuth(jwtSecret);

  app.get("/api/groups", auth, async (req, res) => {
    const groups = await service.getGroupsForUser(req.userId!);
    res.json({ groups });
  });

  app.post("/api/groups", auth, async (req, res) => {
    const { name } = req.body as { name?: string };
    const result = await service.createGroup(name ?? "", req.userId!);
    respond(res, result, 201);
  });

  app.get("/api/groups/:groupId", auth, async (req, res) => {
    const result = await service.getGroupDetail(req.params.groupId, req.userId!);
    respond(res, result);
  });

  app.post("/api/groups/:groupId/members", auth, async (req, res) => {
    const { email } = req.body as { email?: string };
    const result = await service.addMemberByEmail(req.params.groupId, req.userId!, email ?? "");
    respond(res, result, 201);
  });

  app.post("/api/groups/:groupId/expenses", auth, async (req, res) => {
    const body = req.body as Partial<ExpenseInput>;
    if (
      typeof body.amountCents !== "number" ||
      typeof body.description !== "string" ||
      typeof body.expenseDate !== "string" ||
      typeof body.paidBy !== "string" ||
      !body.splitType ||
      !Array.isArray(body.participants)
    ) {
      res.status(400).json({ errors: ["amountCents, description, expenseDate, paidBy, splitType, and participants are required"] });
      return;
    }
    const input: ExpenseInput = {
      groupId: req.params.groupId,
      paidBy: body.paidBy,
      amountCents: body.amountCents,
      description: body.description,
      expenseDate: body.expenseDate,
      splitType: body.splitType as SplitType,
      participants: body.participants,
    };
    const result = await service.addExpense(req.params.groupId, req.userId!, input);
    respond(res, result, 201);
  });

  app.delete("/api/groups/:groupId/expenses/:expenseId", auth, async (req, res) => {
    const result = await service.deleteExpense(req.params.groupId, req.userId!, req.params.expenseId);
    respond(res, result);
  });

  app.post("/api/groups/:groupId/settlements", auth, async (req, res) => {
    const { fromUser, toUser, amountCents } = req.body as { fromUser?: string; toUser?: string; amountCents?: number };
    if (!fromUser || !toUser || typeof amountCents !== "number") {
      res.status(400).json({ errors: ["fromUser, toUser, and amountCents are required"] });
      return;
    }
    const result = await service.recordSettlement(req.params.groupId, req.userId!, fromUser, toUser, amountCents);
    respond(res, result, 201);
  });

  return app;
}
