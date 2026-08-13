# tally-split

A Splitwise-style group expense splitter with live, real-time updates. Built as a generic fullstack portfolio project — not tied to any specific job posting — to demonstrate a relational database backed by real tested SQL, a real web frontend, non-trivial business/algorithmic logic, and a real-time feature (WebSockets), none of which coexist in any single project elsewhere in this portfolio.

## What it does

Users create groups, add expenses split equally, by exact amounts, or by percentage, and the app tracks who owes whom. Rather than showing every pairwise debt, it computes a minimal settlement plan (e.g., "Bob owes Alice $20") so a group of 5 people doesn't need 10 separate payments to settle up. Any member connected to a group sees balance and expense changes appear live, without refreshing, when another member adds an expense or settles up.

## Architecture

```
backend/
  src/domain/     pure functions: split math, balance math, settlement math (no I/O)
  src/db/         schema + Repository interface + Postgres implementation
  src/auth/       password hashing (bcrypt) + JWT signing/verification
  src/service/    GroupService: authorization, orchestration, calls into domain + db
  src/api/        Express HTTP routes
  src/ws/         WebSocket hub (subscribe/broadcast)
  src/server.ts   wires it all together
frontend/
  src/api/        typed fetch client
  src/context/    auth state (JWT + user, persisted to localStorage)
  src/ws/         useGroupSocket hook
  src/pages/      Login, Groups list, Group detail
  src/components/ ExpenseForm
```

Layering is strict: domain logic has no knowledge of HTTP, WebSockets, or SQL, so the split/balance/settlement algorithms are tested as plain functions, independent of the database or network.

### One repository implementation, two backends

`PostgresRepository` is the only implementation of the `Repository` interface. In "demo mode" (the default), it runs against [pg-mem](https://github.com/oguimbal/pg-mem), a real in-process SQL engine that speaks actual Postgres SQL — not a hand-written fake. In "real mode" (`DB_SOURCE=real`), the identical repository code runs against an actual Postgres instance via `DATABASE_URL`. This avoids maintaining a second, parallel in-memory repository that could silently drift from the real one's behavior — a risk in a naive mock-based approach.

### Real-time updates

A single `http.Server` carries both the Express app and a `WebSocketServer` (via the `ws` package), sharing one port. Clients connect to `/ws?token=<jwt>` and send `{type: "subscribe", groupId}` for each group they're viewing. When any group mutation happens (new expense, new settlement, new member), the server broadcasts a lightweight `{type: "group_updated", groupId}` signal — not the actual data — to subscribed clients, who then refetch over REST. This keeps the WebSocket layer simple (no serialization/versioning of domain objects over the socket) at the cost of one extra round-trip per update, a reasonable trade-off at this scale.

### Split calculation: largest-remainder method

Splitting $10.00 three ways equally gives $3.33, $3.33, $3.33 — which sums to $9.99, not $10.00. `computeSplits` avoids this by flooring every participant's share to whole cents, then handing out the leftover cents one at a time to whichever participants had the largest fractional remainder. This is used for both equal splits (equal weights) and percentage splits (weights from the given percentages), and guarantees the shares always sum to exactly the expense total. Percentage inputs are validated in basis points (percentage × 100, summed to exactly 10000) to sidestep floating-point comparison bugs.

### Settlement: greedy debt simplification

Given each member's net balance, `computeSettlementTransactions` repeatedly matches the largest creditor against the largest debtor, transfers the smaller of the two amounts, and removes whichever party is now at zero. This is a greedy heuristic, not a solver for the *true* minimum-transaction-count problem (which is NP-hard in general) — but it has a simple, provable bound: because every step fully zeroes out at least one of the two parties involved, a group of N people with nonzero balances is always settled in at most N-1 transactions. This is verified in `settlement.test.ts` with a 200-trial randomized test (seeded, reproducible) checking the bound and that every run ends at exactly zero for everyone.

## Testing

Backend: 43 tests (`npm test`), covering domain math with hand-computed fixtures, the pg-mem-backed repository, the service layer's authorization rules, HTTP integration tests (via `supertest`), and — the strongest verification in the suite — WebSocket tests that spin up a real listening HTTP server on a random port and connect an actual `ws` client over a real socket, rather than mocking the socket layer. All layers also pass `npm run typecheck`.

Frontend: type-checked (`npm run typecheck`) and verified to build cleanly for production (`npm run build`).

The full flow (register → create group → add member → add expense → check computed balances/suggested settlement → settle up → confirm balances return to exactly zero) has also been exercised live against a running server via curl, separately from the automated suite.

## Running it

**Backend** (from `backend/`):
```
npm install
npm run dev          # in-memory demo mode (pg-mem), no setup required, port 4300
# or
DATABASE_URL=postgres://... npm run dev:real   # real Postgres
```

**Frontend** (from `frontend/`):
```
npm install
cp .env.example .env   # VITE_API_URL=http://localhost:4300
npm run dev             # port 5174
```

Then open the frontend URL, register two accounts (e.g. in two browser tabs), create a group, add each other, add an expense, and watch the other tab update live when you settle up.

## Known limitations

- `JWT_SECRET` defaults to a dev placeholder — must be set to a real secret in any production deployment.
- No password reset flow.
- No way to remove a member or leave a group once added.
- No pagination on expense/settlement lists (fine at demo scale, would need it for a group with years of history).
- WebSocket reconnection on dropped connections is not implemented; the client simply loses live updates until the page is refreshed.

## Disclosure

Built with AI-assisted development (Claude).
