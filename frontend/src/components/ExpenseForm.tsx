import { FormEvent, useState } from "react";
import { AddExpenseInput } from "../api/client";
import { SplitType, User } from "../types";

interface Props {
  members: User[];
  currentUserId: string;
  onSubmit: (input: AddExpenseInput) => Promise<void>;
  onCancel: () => void;
  submitting: boolean;
  error: string | null;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ExpenseForm({ members, currentUserId, onSubmit, onCancel, submitting, error }: Props) {
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paidBy, setPaidBy] = useState(currentUserId);
  const [expenseDate, setExpenseDate] = useState(todayIsoDate());
  const [splitType, setSplitType] = useState<SplitType>("equal");
  const [participantIds, setParticipantIds] = useState<Set<string>>(new Set(members.map((m) => m.id)));
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  function toggleParticipant(userId: string) {
    setParticipantIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const amountCents = Math.round(parseFloat(amount || "0") * 100);
    const participants = [...participantIds].map((userId) => ({
      userId,
      value: splitType === "equal" ? undefined : parseFloat(customValues[userId] || "0") * (splitType === "exact" ? 100 : 1),
    }));

    await onSubmit({
      paidBy,
      amountCents,
      description,
      expenseDate,
      splitType,
      participants,
    });
  }

  return (
    <form className="expense-form" onSubmit={handleSubmit}>
      <h3>Add expense</h3>
      <label>
        Description
        <input value={description} onChange={(e) => setDescription(e.target.value)} required placeholder="Groceries" />
      </label>
      <div className="form-row">
        <label>
          Amount ($)
          <input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <label>
          Date
          <input type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} required />
        </label>
      </div>
      <label>
        Paid by
        <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>

      <label>
        Split
        <select value={splitType} onChange={(e) => setSplitType(e.target.value as SplitType)}>
          <option value="equal">Equally</option>
          <option value="exact">Exact amounts</option>
          <option value="percentage">Percentages</option>
        </select>
      </label>

      <div className="participants">
        {members.map((m) => (
          <div key={m.id} className="participant-row">
            <label className="checkbox-label">
              <input type="checkbox" checked={participantIds.has(m.id)} onChange={() => toggleParticipant(m.id)} />
              {m.name}
            </label>
            {splitType !== "equal" && participantIds.has(m.id) && (
              <input
                className="participant-value"
                type="number"
                step="0.01"
                placeholder={splitType === "exact" ? "$" : "%"}
                value={customValues[m.id] ?? ""}
                onChange={(e) => setCustomValues((prev) => ({ ...prev, [m.id]: e.target.value }))}
              />
            )}
          </div>
        ))}
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="form-actions">
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={submitting || participantIds.size === 0}>
          {submitting ? "Adding…" : "Add expense"}
        </button>
      </div>
    </form>
  );
}
