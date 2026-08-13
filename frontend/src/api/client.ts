import { Group, GroupDetail, SplitType, User } from "../types";

export const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4300";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, token: string | null, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = body.errors?.join(", ") ?? body.error ?? res.statusText;
    throw new ApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export function register(name: string, email: string, password: string) {
  return request<{ user: User; token: string }>("/api/auth/register", null, {
    method: "POST",
    body: JSON.stringify({ name, email, password }),
  });
}

export function login(email: string, password: string) {
  return request<{ user: User; token: string }>("/api/auth/login", null, {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function listGroups(token: string) {
  return request<{ groups: Group[] }>("/api/groups", token);
}

export function createGroup(token: string, name: string) {
  return request<Group>("/api/groups", token, { method: "POST", body: JSON.stringify({ name }) });
}

export function getGroupDetail(token: string, groupId: string) {
  return request<GroupDetail>(`/api/groups/${groupId}`, token);
}

export function addMember(token: string, groupId: string, email: string) {
  return request<User>(`/api/groups/${groupId}/members`, token, {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export interface AddExpenseInput {
  paidBy: string;
  amountCents: number;
  description: string;
  expenseDate: string;
  splitType: SplitType;
  participants: { userId: string; value?: number }[];
}

export function addExpense(token: string, groupId: string, input: AddExpenseInput) {
  return request(`/api/groups/${groupId}/expenses`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteExpense(token: string, groupId: string, expenseId: string) {
  return request<void>(`/api/groups/${groupId}/expenses/${expenseId}`, token, { method: "DELETE" });
}

export function recordSettlement(token: string, groupId: string, fromUser: string, toUser: string, amountCents: number) {
  return request(`/api/groups/${groupId}/settlements`, token, {
    method: "POST",
    body: JSON.stringify({ fromUser, toUser, amountCents }),
  });
}
