import { Expense, ExpenseSplit, Group, Settlement, User } from "../domain/types.js";

export interface UserRecord extends User {
  passwordHash: string;
}

export interface NewExpense {
  id: string;
  groupId: string;
  paidBy: string;
  amountCents: number;
  description: string;
  expenseDate: string;
  splitType: Expense["splitType"];
  splits: ExpenseSplit[];
}

export interface NewSettlement {
  id: string;
  groupId: string;
  fromUser: string;
  toUser: string;
  amountCents: number;
}

/**
 * Everything above the database line (routes, WebSocket broadcast,
 * domain logic) talks only to this interface. There's exactly one real
 * implementation (PostgresRepository), backed by either a real Postgres
 * connection or a pg-mem fake one -- see db/connection.ts -- so "demo
 * mode" and "tested against a real SQL engine" are the same code path,
 * not two separate implementations to keep in sync.
 */
export interface Repository {
  createUser(id: string, name: string, email: string, passwordHash: string): Promise<User>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(id: string): Promise<User | null>;

  createGroup(id: string, name: string, createdBy: string): Promise<Group>;
  addGroupMember(groupId: string, userId: string): Promise<void>;
  isGroupMember(groupId: string, userId: string): Promise<boolean>;
  getGroup(groupId: string): Promise<Group | null>;
  getGroupsForUser(userId: string): Promise<Group[]>;
  getGroupMembers(groupId: string): Promise<User[]>;
  findUserByEmailForInvite(email: string): Promise<User | null>;

  createExpense(expense: NewExpense): Promise<Expense>;
  getExpensesForGroup(groupId: string): Promise<Expense[]>;
  deleteExpense(expenseId: string, groupId: string): Promise<boolean>;

  createSettlement(settlement: NewSettlement): Promise<Settlement>;
  getSettlementsForGroup(groupId: string): Promise<Settlement[]>;
}
