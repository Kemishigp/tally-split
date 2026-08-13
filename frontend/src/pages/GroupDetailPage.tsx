import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  addExpense,
  addMember,
  ApiError,
  deleteExpense,
  getGroupDetail,
  recordSettlement,
  AddExpenseInput,
} from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useGroupSocket } from "../ws/useGroupSocket";
import { GroupDetail } from "../types";
import { ExpenseForm } from "../components/ExpenseForm";

function formatCents(cents: number): string {
  return (cents / 100).toLocaleString(undefined, { style: "currency", currency: "USD" });
}

export function GroupDetailPage() {
  const { groupId } = useParams<{ groupId: string }>();
  const { token, user } = useAuth();
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [expenseError, setExpenseError] = useState<string | null>(null);
  const [submittingExpense, setSubmittingExpense] = useState(false);
  const [memberEmail, setMemberEmail] = useState("");
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [liveFlash, setLiveFlash] = useState(false);

  const refresh = useCallback(async () => {
    if (!token || !groupId) return;
    try {
      const data = await getGroupDetail(token, groupId);
      setDetail(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load group");
    }
  }, [token, groupId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useGroupSocket(token, groupId ?? null, useCallback(() => {
    refresh();
    setLiveFlash(true);
    setTimeout(() => setLiveFlash(false), 1500);
  }, [refresh]));

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (!token || !groupId || !memberEmail.trim()) return;
    try {
      await addMember(token, groupId, memberEmail.trim());
      setMemberEmail("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add member");
    }
  }

  async function handleAddExpense(input: AddExpenseInput) {
    if (!token || !groupId) return;
    setSubmittingExpense(true);
    setExpenseError(null);
    try {
      await addExpense(token, groupId, input);
      setShowExpenseForm(false);
      await refresh();
    } catch (err) {
      setExpenseError(err instanceof ApiError ? err.message : "Failed to add expense");
    } finally {
      setSubmittingExpense(false);
    }
  }

  async function handleDeleteExpense(expenseId: string) {
    if (!token || !groupId) return;
    await deleteExpense(token, groupId, expenseId);
    await refresh();
  }

  async function handleSettle(fromUser: string, toUser: string, amountCents: number) {
    if (!token || !groupId) return;
    setSettlingId(`${fromUser}-${toUser}`);
    try {
      await recordSettlement(token, groupId, fromUser, toUser, amountCents);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to record settlement");
    } finally {
      setSettlingId(null);
    }
  }

  if (error) {
    return (
      <div className="page">
        <div className="error-banner">{error}</div>
        <Link to="/groups">&larr; Back to groups</Link>
      </div>
    );
  }

  if (!detail) return <div className="page muted">Loading…</div>;

  const membersById = Object.fromEntries(detail.members.map((m) => [m.id, m]));

  return (
    <div className="page">
      <Link to="/groups" className="back-link">
        &larr; Groups
      </Link>
      <header className="page-header">
        <div>
          <h1>{detail.group.name}</h1>
          <p className="subtitle">{detail.members.map((m) => m.name).join(", ")}</p>
        </div>
        {liveFlash && <span className="live-badge">Live update</span>}
      </header>

      <section className="card">
        <h2>Balances</h2>
        <ul className="balance-list">
          {detail.balances.map((b) => (
            <li key={b.userId} className={b.netCents >= 0 ? "positive" : "negative"}>
              <span>{membersById[b.userId]?.name ?? b.userId}</span>
              <span>
                {b.netCents === 0 ? "settled up" : b.netCents > 0 ? `is owed ${formatCents(b.netCents)}` : `owes ${formatCents(-b.netCents)}`}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Settle up</h2>
        {detail.suggestedTransactions.length === 0 ? (
          <p className="muted">Everyone's settled up.</p>
        ) : (
          <ul className="settlement-list">
            {detail.suggestedTransactions.map((t) => {
              const key = `${t.fromUser}-${t.toUser}`;
              const canSettle = user?.id === t.fromUser || user?.id === t.toUser;
              return (
                <li key={key}>
                  <span>
                    {membersById[t.fromUser]?.name} owes {membersById[t.toUser]?.name} {formatCents(t.amountCents)}
                  </span>
                  <button
                    className="secondary"
                    disabled={!canSettle || settlingId === key}
                    title={canSettle ? undefined : "Only the two people involved can record this"}
                    onClick={() => handleSettle(t.fromUser, t.toUser, t.amountCents)}
                  >
                    {settlingId === key ? "Recording…" : "Mark as paid"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="card-header-row">
          <h2>Expenses</h2>
          <button className="primary" onClick={() => setShowExpenseForm((s) => !s)}>
            {showExpenseForm ? "Close" : "Add expense"}
          </button>
        </div>

        {showExpenseForm && (
          <ExpenseForm
            members={detail.members}
            currentUserId={user!.id}
            onSubmit={handleAddExpense}
            onCancel={() => setShowExpenseForm(false)}
            submitting={submittingExpense}
            error={expenseError}
          />
        )}

        {detail.expenses.length === 0 ? (
          <p className="muted">No expenses yet.</p>
        ) : (
          <ul className="expense-list">
            {detail.expenses.map((exp) => (
              <li key={exp.id}>
                <div>
                  <strong>{exp.description}</strong>
                  <div className="muted small">
                    {membersById[exp.paidBy]?.name} paid {formatCents(exp.amountCents)} on {exp.expenseDate}
                  </div>
                </div>
                <button className="link-button" onClick={() => handleDeleteExpense(exp.id)}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Add a member</h2>
        <form className="inline-form" onSubmit={handleAddMember}>
          <input
            type="email"
            placeholder="Existing user's email"
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
          />
          <button type="submit" className="secondary">
            Add
          </button>
        </form>
      </section>
    </div>
  );
}
