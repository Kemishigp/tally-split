import { randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { signToken } from "../auth/jwt.js";
import { computeBalances } from "../domain/balances.js";
import { computeSettlementTransactions } from "../domain/settlement.js";
import { computeSplits } from "../domain/splits.js";
import { Balance, Expense, ExpenseInput, Group, Settlement, SettlementTransaction, User } from "../domain/types.js";
import { Repository } from "../db/repository.js";

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; errors: string[]; status?: number };

function ok<T>(value: T): ServiceResult<T> {
  return { ok: true, value };
}
function fail<T>(errors: string[], status = 400): ServiceResult<T> {
  return { ok: false, errors, status };
}

export interface GroupDetail {
  group: Group;
  members: User[];
  expenses: Expense[];
  settlements: Settlement[];
  balances: Balance[];
  suggestedTransactions: SettlementTransaction[];
}

export class GroupService {
  constructor(
    private repo: Repository,
    private jwtSecret: string,
    private onGroupChanged: (groupId: string) => void = () => {}
  ) {}

  async register(name: string, email: string, password: string): Promise<ServiceResult<{ user: User; token: string }>> {
    if (!name.trim()) return fail(["Name is required"]);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(["A valid email is required"]);
    if (password.length < 8) return fail(["Password must be at least 8 characters"]);

    const existing = await this.repo.getUserByEmail(email);
    if (existing) return fail(["An account with this email already exists"], 409);

    const passwordHash = await hashPassword(password);
    const user = await this.repo.createUser(randomUUID(), name.trim(), email.toLowerCase(), passwordHash);
    const token = signToken({ userId: user.id }, this.jwtSecret);
    return ok({ user, token });
  }

  async login(email: string, password: string): Promise<ServiceResult<{ user: User; token: string }>> {
    const record = await this.repo.getUserByEmail(email.toLowerCase());
    if (!record) return fail(["Invalid email or password"], 401);
    const valid = await verifyPassword(password, record.passwordHash);
    if (!valid) return fail(["Invalid email or password"], 401);
    const token = signToken({ userId: record.id }, this.jwtSecret);
    return ok({ user: { id: record.id, name: record.name, email: record.email }, token });
  }

  async createGroup(name: string, creatorId: string): Promise<ServiceResult<Group>> {
    if (!name.trim()) return fail(["Group name is required"]);
    const group = await this.repo.createGroup(randomUUID(), name.trim(), creatorId);
    await this.repo.addGroupMember(group.id, creatorId);
    return ok(group);
  }

  async getGroupsForUser(userId: string): Promise<Group[]> {
    return this.repo.getGroupsForUser(userId);
  }

  async addMemberByEmail(groupId: string, requesterId: string, email: string): Promise<ServiceResult<User>> {
    const isMember = await this.repo.isGroupMember(groupId, requesterId);
    if (!isMember) return fail(["You are not a member of this group"], 403);

    const invitee = await this.repo.findUserByEmailForInvite(email.toLowerCase());
    if (!invitee) return fail(["No user found with that email -- they need to register first"], 404);

    const alreadyMember = await this.repo.isGroupMember(groupId, invitee.id);
    if (alreadyMember) return fail(["That user is already in the group"], 409);

    await this.repo.addGroupMember(groupId, invitee.id);
    this.onGroupChanged(groupId);
    return ok(invitee);
  }

  async getGroupDetail(groupId: string, requesterId: string): Promise<ServiceResult<GroupDetail>> {
    const group = await this.repo.getGroup(groupId);
    if (!group) return fail(["Group not found"], 404);

    const isMember = await this.repo.isGroupMember(groupId, requesterId);
    if (!isMember) return fail(["You are not a member of this group"], 403);

    const [members, expenses, settlements] = await Promise.all([
      this.repo.getGroupMembers(groupId),
      this.repo.getExpensesForGroup(groupId),
      this.repo.getSettlementsForGroup(groupId),
    ]);

    const balances = computeBalances(
      members.map((m) => m.id),
      expenses,
      settlements
    );
    const suggestedTransactions = computeSettlementTransactions(balances);

    return ok({ group, members, expenses, settlements, balances, suggestedTransactions });
  }

  async addExpense(groupId: string, requesterId: string, input: ExpenseInput): Promise<ServiceResult<Expense>> {
    const isMember = await this.repo.isGroupMember(groupId, requesterId);
    if (!isMember) return fail(["You are not a member of this group"], 403);

    if (!input.description.trim()) return fail(["A description is required"]);

    const payerIsMember = await this.repo.isGroupMember(groupId, input.paidBy);
    if (!payerIsMember) return fail(["The payer must be a member of this group"]);

    for (const p of input.participants) {
      const participantIsMember = await this.repo.isGroupMember(groupId, p.userId);
      if (!participantIsMember) return fail([`Participant ${p.userId} is not a member of this group`]);
    }

    const splitResult = computeSplits(input.amountCents, input.splitType, input.participants);
    if (!splitResult.valid) return fail(splitResult.errors);

    const expense = await this.repo.createExpense({
      id: randomUUID(),
      groupId,
      paidBy: input.paidBy,
      amountCents: input.amountCents,
      description: input.description.trim(),
      expenseDate: input.expenseDate,
      splitType: input.splitType,
      splits: splitResult.splits,
    });

    this.onGroupChanged(groupId);
    return ok(expense);
  }

  async deleteExpense(groupId: string, requesterId: string, expenseId: string): Promise<ServiceResult<null>> {
    const isMember = await this.repo.isGroupMember(groupId, requesterId);
    if (!isMember) return fail(["You are not a member of this group"], 403);

    const deleted = await this.repo.deleteExpense(expenseId, groupId);
    if (!deleted) return fail(["Expense not found"], 404);

    this.onGroupChanged(groupId);
    return ok(null);
  }

  async recordSettlement(
    groupId: string,
    requesterId: string,
    fromUser: string,
    toUser: string,
    amountCents: number
  ): Promise<ServiceResult<Settlement>> {
    const isMember = await this.repo.isGroupMember(groupId, requesterId);
    if (!isMember) return fail(["You are not a member of this group"], 403);
    if (requesterId !== fromUser && requesterId !== toUser) {
      return fail(["You can only record a settlement you're a party to"], 403);
    }
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      return fail(["Settlement amount must be a positive integer number of cents"]);
    }
    const [fromIsMember, toIsMember] = await Promise.all([
      this.repo.isGroupMember(groupId, fromUser),
      this.repo.isGroupMember(groupId, toUser),
    ]);
    if (!fromIsMember || !toIsMember) return fail(["Both parties must be members of this group"]);

    const settlement = await this.repo.createSettlement({
      id: randomUUID(),
      groupId,
      fromUser,
      toUser,
      amountCents,
    });

    this.onGroupChanged(groupId);
    return ok(settlement);
  }
}
