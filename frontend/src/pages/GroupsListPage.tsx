import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createGroup, listGroups, ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { Group } from "../types";

export function GroupsListPage() {
  const { token, user, logout } = useAuth();
  const [groups, setGroups] = useState<Group[]>([]);
  const [newGroupName, setNewGroupName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    if (!token) return;
    setLoading(true);
    try {
      const { groups } = await listGroups(token);
      setGroups(groups);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load groups");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!token || !newGroupName.trim()) return;
    try {
      await createGroup(token, newGroupName.trim());
      setNewGroupName("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create group");
    }
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Your groups</h1>
          <p className="subtitle">Signed in as {user?.name}</p>
        </div>
        <button className="secondary" onClick={logout}>
          Log out
        </button>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <form className="inline-form" onSubmit={handleCreate}>
        <input
          placeholder="New group name (e.g. Cabin trip)"
          value={newGroupName}
          onChange={(e) => setNewGroupName(e.target.value)}
        />
        <button type="submit" className="primary">
          Create group
        </button>
      </form>

      {loading ? (
        <p className="muted">Loading…</p>
      ) : groups.length === 0 ? (
        <p className="muted">No groups yet. Create one above to get started.</p>
      ) : (
        <ul className="group-list">
          {groups.map((g) => (
            <li key={g.id}>
              <Link to={`/groups/${g.id}`}>{g.name}</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
