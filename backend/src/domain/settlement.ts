/**
 * Reduces a group's balances to a minimal-ish set of "who pays whom"
 * transactions, instead of everyone paying back every individual
 * expense they were involved in. Greedy largest-creditor-vs-largest-debtor
 * matching: at each step, match whoever's owed the most against whoever
 * owes the most, settle the smaller of the two amounts, and repeat.
 *
 * This is the same approach real bill-splitting apps use. It isn't
 * always the mathematically optimal minimum number of transactions (that
 * variant is NP-hard in general -- it reduces to a bin-covering problem),
 * but it has a provable, useful bound: every step fully zeroes out at
 * least one participant, so for N people with a nonzero balance, it
 * never takes more than N-1 transactions to settle everyone -- tested
 * directly in settlement.test.ts.
 */
import { Balance, SettlementTransaction } from "./types.js";

export function computeSettlementTransactions(balances: Balance[]): SettlementTransaction[] {
  const creditors = balances
    .filter((b) => b.netCents > 0)
    .map((b) => ({ userId: b.userId, remaining: b.netCents }))
    .sort((a, b) => b.remaining - a.remaining);
  const debtors = balances
    .filter((b) => b.netCents < 0)
    .map((b) => ({ userId: b.userId, remaining: -b.netCents }))
    .sort((a, b) => b.remaining - a.remaining);

  const transactions: SettlementTransaction[] = [];
  let i = 0;
  let j = 0;

  while (i < creditors.length && j < debtors.length) {
    const creditor = creditors[i];
    const debtor = debtors[j];
    const amount = Math.min(creditor.remaining, debtor.remaining);

    if (amount > 0) {
      transactions.push({ fromUser: debtor.userId, toUser: creditor.userId, amountCents: amount });
    }

    creditor.remaining -= amount;
    debtor.remaining -= amount;

    if (creditor.remaining === 0) i++;
    if (debtor.remaining === 0) j++;
  }

  return transactions;
}
