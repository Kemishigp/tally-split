// Mirrors backend/src/domain/types.ts. Kept in sync by hand since the
// two packages aren't in a shared workspace.

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface Group {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
}

export type SplitType = "equal" | "exact" | "percentage";

export interface ExpenseSplit {
  userId: string;
  shareCents: number;
}

export interface Expense {
  id: string;
  groupId: string;
  paidBy: string;
  amountCents: number;
  description: string;
  expenseDate: string;
  splitType: SplitType;
  splits: ExpenseSplit[];
  createdAt: string;
}

export interface Settlement {
  id: string;
  groupId: string;
  fromUser: string;
  toUser: string;
  amountCents: number;
  settledAt: string;
}

export interface Balance {
  userId: string;
  netCents: number;
}

export interface SettlementTransaction {
  fromUser: string;
  toUser: string;
  amountCents: number;
}

export interface GroupDetail {
  group: Group;
  members: User[];
  expenses: Expense[];
  settlements: Settlement[];
  balances: Balance[];
  suggestedTransactions: SettlementTransaction[];
}
