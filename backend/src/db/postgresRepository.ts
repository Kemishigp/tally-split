import type { Pool } from "pg";
import { Expense, Group, Settlement, User } from "../domain/types.js";
import { NewExpense, NewSettlement, Repository, UserRecord } from "./repository.js";

/**
 * The one and only Repository implementation. It's called
 * "PostgresRepository" because it speaks real SQL against a real
 * node-postgres `Pool` -- but see db/connection.ts: that Pool can be
 * either an actual Postgres connection or a pg-mem in-process fake that
 * implements the same interface, so this same class (and the same SQL)
 * is what's exercised in both "real" and "demo/test" mode.
 */
export class PostgresRepository implements Repository {
  constructor(private pool: Pool) {}

  async createUser(id: string, name: string, email: string, passwordHash: string): Promise<User> {
    await this.pool.query("INSERT INTO users (id, name, email, password_hash) VALUES ($1, $2, $3, $4)", [
      id,
      name,
      email,
      passwordHash,
    ]);
    return { id, name, email };
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query("SELECT id, name, email, password_hash FROM users WHERE email = $1", [email]);
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return { id: row.id, name: row.name, email: row.email, passwordHash: row.password_hash };
  }

  async getUserById(id: string): Promise<User | null> {
    const res = await this.pool.query("SELECT id, name, email FROM users WHERE id = $1", [id]);
    if (res.rows.length === 0) return null;
    return res.rows[0];
  }

  async findUserByEmailForInvite(email: string): Promise<User | null> {
    const res = await this.pool.query("SELECT id, name, email FROM users WHERE email = $1", [email]);
    if (res.rows.length === 0) return null;
    return res.rows[0];
  }

  async createGroup(id: string, name: string, createdBy: string): Promise<Group> {
    const res = await this.pool.query(
      "INSERT INTO groups (id, name, created_by) VALUES ($1, $2, $3) RETURNING id, name, created_by, created_at",
      [id, name, createdBy]
    );
    return mapGroup(res.rows[0]);
  }

  async addGroupMember(groupId: string, userId: string): Promise<void> {
    await this.pool.query(
      "INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [groupId, userId]
    );
  }

  async isGroupMember(groupId: string, userId: string): Promise<boolean> {
    const res = await this.pool.query("SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2", [
      groupId,
      userId,
    ]);
    return res.rows.length > 0;
  }

  async getGroup(groupId: string): Promise<Group | null> {
    const res = await this.pool.query("SELECT id, name, created_by, created_at FROM groups WHERE id = $1", [
      groupId,
    ]);
    if (res.rows.length === 0) return null;
    return mapGroup(res.rows[0]);
  }

  async getGroupsForUser(userId: string): Promise<Group[]> {
    const res = await this.pool.query(
      `SELECT g.id, g.name, g.created_by, g.created_at
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = $1
       ORDER BY g.created_at DESC`,
      [userId]
    );
    return res.rows.map(mapGroup);
  }

  async getGroupMembers(groupId: string): Promise<User[]> {
    const res = await this.pool.query(
      `SELECT u.id, u.name, u.email
       FROM users u
       JOIN group_members gm ON gm.user_id = u.id
       WHERE gm.group_id = $1
       ORDER BY u.name`,
      [groupId]
    );
    return res.rows;
  }

  async createExpense(expense: NewExpense): Promise<Expense> {
    const res = await this.pool.query(
      `INSERT INTO expenses (id, group_id, paid_by, amount_cents, description, expense_date, split_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, group_id, paid_by, amount_cents, description, expense_date, split_type, created_at`,
      [
        expense.id,
        expense.groupId,
        expense.paidBy,
        expense.amountCents,
        expense.description,
        expense.expenseDate,
        expense.splitType,
      ]
    );

    for (const split of expense.splits) {
      await this.pool.query("INSERT INTO expense_splits (expense_id, user_id, share_cents) VALUES ($1, $2, $3)", [
        expense.id,
        split.userId,
        split.shareCents,
      ]);
    }

    return { ...mapExpense(res.rows[0]), splits: expense.splits };
  }

  async getExpensesForGroup(groupId: string): Promise<Expense[]> {
    const expenseRes = await this.pool.query(
      `SELECT id, group_id, paid_by, amount_cents, description, expense_date, split_type, created_at
       FROM expenses WHERE group_id = $1 ORDER BY expense_date DESC, created_at DESC`,
      [groupId]
    );
    const splitRes = await this.pool.query(
      `SELECT es.expense_id, es.user_id, es.share_cents
       FROM expense_splits es
       JOIN expenses e ON e.id = es.expense_id
       WHERE e.group_id = $1`,
      [groupId]
    );

    const splitsByExpense = new Map<string, { userId: string; shareCents: number }[]>();
    for (const row of splitRes.rows) {
      const list = splitsByExpense.get(row.expense_id) ?? [];
      list.push({ userId: row.user_id, shareCents: row.share_cents });
      splitsByExpense.set(row.expense_id, list);
    }

    return expenseRes.rows.map((row) => ({
      ...mapExpense(row),
      splits: splitsByExpense.get(row.id) ?? [],
    }));
  }

  async deleteExpense(expenseId: string, groupId: string): Promise<boolean> {
    const res = await this.pool.query("DELETE FROM expenses WHERE id = $1 AND group_id = $2", [expenseId, groupId]);
    return (res.rowCount ?? 0) > 0;
  }

  async createSettlement(settlement: NewSettlement): Promise<Settlement> {
    const res = await this.pool.query(
      `INSERT INTO settlements (id, group_id, from_user, to_user, amount_cents)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, group_id, from_user, to_user, amount_cents, settled_at`,
      [settlement.id, settlement.groupId, settlement.fromUser, settlement.toUser, settlement.amountCents]
    );
    return mapSettlement(res.rows[0]);
  }

  async getSettlementsForGroup(groupId: string): Promise<Settlement[]> {
    const res = await this.pool.query(
      `SELECT id, group_id, from_user, to_user, amount_cents, settled_at
       FROM settlements WHERE group_id = $1 ORDER BY settled_at DESC`,
      [groupId]
    );
    return res.rows.map(mapSettlement);
  }
}

function mapGroup(row: any): Group {
  return {
    id: row.id,
    name: row.name,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
  };
}

function mapExpense(row: any): Omit<Expense, "splits"> {
  return {
    id: row.id,
    groupId: row.group_id,
    paidBy: row.paid_by,
    amountCents: row.amount_cents,
    description: row.description,
    expenseDate: toIso(row.expense_date),
    splitType: row.split_type,
    createdAt: toIso(row.created_at),
  };
}

function mapSettlement(row: any): Settlement {
  return {
    id: row.id,
    groupId: row.group_id,
    fromUser: row.from_user,
    toUser: row.to_user,
    amountCents: row.amount_cents,
    settledAt: toIso(row.settled_at),
  };
}

function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}
