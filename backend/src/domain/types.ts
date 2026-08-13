// All money amounts are integer cents throughout the domain layer --
// never floats -- so split math and settlement math can be exact.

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

export interface ExpenseSplitInput {
  userId: string;
  /** Required for "exact" (cents) or "percentage" (0-100, up to 2 decimal places). Ignored for "equal". */
  value?: number;
}

export interface ExpenseInput {
  groupId: string;
  paidBy: string;
  amountCents: number;
  description: string;
  expenseDate: string;
  splitType: SplitType;
  participants: ExpenseSplitInput[];
}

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

/** Net balance for one user in a group: positive = owed money, negative = owes money. */
export interface Balance {
  userId: string;
  netCents: number;
}

/** A suggested (or recorded) payment to close out balances. */
export interface SettlementTransaction {
  fromUser: string;
  toUser: string;
  amountCents: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}
