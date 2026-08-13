/**
 * Net balance for a user in a group = (what they paid for) - (what they
 * owe) + (settlements they paid out) - (settlements they received).
 * Positive means the group owes them money; negative means they owe the
 * group. The sum of every member's balance in a group is always exactly
 * zero -- money doesn't appear or disappear, it just moves between
 * members -- which is the core invariant tested in balances.test.ts.
 */
import { Balance, Expense, Settlement } from "./types.js";

export function computeBalances(members: string[], expenses: Expense[], settlements: Settlement[]): Balance[] {
  const net = new Map<string, number>(members.map((m) => [m, 0]));

  for (const expense of expenses) {
    net.set(expense.paidBy, (net.get(expense.paidBy) ?? 0) + expense.amountCents);
    for (const split of expense.splits) {
      net.set(split.userId, (net.get(split.userId) ?? 0) - split.shareCents);
    }
  }

  for (const s of settlements) {
    net.set(s.fromUser, (net.get(s.fromUser) ?? 0) + s.amountCents);
    net.set(s.toUser, (net.get(s.toUser) ?? 0) - s.amountCents);
  }

  return [...net.entries()].map(([userId, netCents]) => ({ userId, netCents }));
}
