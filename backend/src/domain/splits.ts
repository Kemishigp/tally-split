/**
 * Turns an expense + a split strategy into per-user shares, in integer
 * cents that always sum to *exactly* the expense total -- no floating
 * point, and no "we're a cent short because rounding" bugs.
 *
 * Equal and percentage splits use the largest-remainder method: divide
 * as evenly as the split allows, then hand out the leftover cents one at
 * a time to whoever's true share got rounded down the most. That's the
 * same method real-world apportionment (e.g. seat allocation) uses for
 * exactly this reason -- it's the fairest way to distribute an
 * indivisible remainder.
 */
import { ExpenseSplit, ExpenseSplitInput, SplitType, ValidationResult } from "./types.js";

export interface SplitResult {
  valid: boolean;
  errors: string[];
  splits: ExpenseSplit[];
}

function invalid(errors: string[]): SplitResult {
  return { valid: false, errors, splits: [] };
}

/** Distributes `totalCents` across `weights` (proportional shares) using largest-remainder rounding. */
function apportion(totalCents: number, weights: { userId: string; weight: number }[]): ExpenseSplit[] {
  const weightSum = weights.reduce((s, w) => s + w.weight, 0);
  const raw = weights.map((w) => ({
    userId: w.userId,
    exact: (totalCents * w.weight) / weightSum,
  }));
  const floored = raw.map((r) => ({ userId: r.userId, base: Math.floor(r.exact), remainder: r.exact - Math.floor(r.exact) }));

  let allocated = floored.reduce((s, f) => s + f.base, 0);
  let leftover = totalCents - allocated;

  // Largest remainder first; stable tie-break on input order.
  const order = [...floored].sort((a, b) => b.remainder - a.remainder);
  const bonus = new Map<string, number>();
  for (let i = 0; i < order.length && leftover > 0; i++, leftover--) {
    bonus.set(order[i].userId, (bonus.get(order[i].userId) ?? 0) + 1);
  }

  return floored.map((f) => ({ userId: f.userId, shareCents: f.base + (bonus.get(f.userId) ?? 0) }));
}

export function computeSplits(
  amountCents: number,
  splitType: SplitType,
  participants: ExpenseSplitInput[]
): SplitResult {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    return invalid([`Expense amount must be a positive integer number of cents, got ${amountCents}`]);
  }
  if (participants.length === 0) {
    return invalid(["An expense needs at least one participant"]);
  }
  const userIds = participants.map((p) => p.userId);
  if (new Set(userIds).size !== userIds.length) {
    return invalid(["A participant appears more than once in the split"]);
  }

  switch (splitType) {
    case "equal": {
      const splits = apportion(
        amountCents,
        participants.map((p) => ({ userId: p.userId, weight: 1 }))
      );
      return { valid: true, errors: [], splits };
    }

    case "exact": {
      const errors: string[] = [];
      for (const p of participants) {
        if (!Number.isInteger(p.value) || (p.value as number) < 0) {
          errors.push(`Exact split amount for ${p.userId} must be a non-negative integer number of cents`);
        }
      }
      if (errors.length > 0) return invalid(errors);

      const sum = participants.reduce((s, p) => s + (p.value as number), 0);
      if (sum !== amountCents) {
        return invalid([`Exact split amounts sum to ${sum} cents but the expense total is ${amountCents} cents`]);
      }
      return {
        valid: true,
        errors: [],
        splits: participants.map((p) => ({ userId: p.userId, shareCents: p.value as number })),
      };
    }

    case "percentage": {
      const errors: string[] = [];
      for (const p of participants) {
        if (typeof p.value !== "number" || p.value < 0 || p.value > 100) {
          errors.push(`Percentage for ${p.userId} must be between 0 and 100`);
        }
      }
      if (errors.length > 0) return invalid(errors);

      // Percentages are entered to 2 decimal places; work in basis points
      // (hundredths of a percent) so the tolerance check below is exact
      // integer math, not float comparison.
      const basisPoints = participants.map((p) => Math.round((p.value as number) * 100));
      const totalBasisPoints = basisPoints.reduce((s, v) => s + v, 0);
      if (totalBasisPoints !== 10000) {
        return invalid([`Percentages sum to ${totalBasisPoints / 100}% but must sum to 100%`]);
      }

      const splits = apportion(
        amountCents,
        participants.map((p, i) => ({ userId: p.userId, weight: basisPoints[i] }))
      );
      return { valid: true, errors: [], splits };
    }
  }
}

export function validateExpenseParticipants(participants: ExpenseSplitInput[]): ValidationResult {
  if (participants.length === 0) {
    return { valid: false, errors: ["An expense needs at least one participant"] };
  }
  return { valid: true, errors: [] };
}
