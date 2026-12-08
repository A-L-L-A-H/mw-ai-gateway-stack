# ADR-001 — CALO V8 Identity Release Integrity

## Status

accepted

## Context

V8 seals identity hardening (I01, I02), the OAuth2 PKCE handoff contract (I03), UI/CSS hygiene in
`mw-web-avatar` (S01, S02), CI hygiene (S03), release tooling (P01, P02), and a keyless Playwright
harness (P03). It must not flip production environment keys or deploy.

One session executes every task in sequence, across two repositories, while the plan bundle and
evidence live inside `mw-ai-gateway-stack/.plan/`. TaskOS `require_clean_scope` compares the whole
dirty worktree against the current task's `owner_files`; with several task artifacts co-resident
(plan bundle, other tasks' evidence, other tasks' scripts) the gate reports `SCOPE_VIOLATION` for
files that belong to other, already-authorized tasks in the same plan.

## Decision

- Set `require_clean_scope: false` for this plan.
- Ownership is still enforced by `owner_files` / `owner_globs`, and every commit stages files
  explicitly (no `git add .`, no `git add -A`).
- `identity.ts` module-load dummy hash (`hashSync` at line ~84) stays out of scope; I01 covers only
  request-path hashing in `security.ts`.
- No production env flip, no SSH deploy, no `--apply` for P02 in V8.

## Consequences

- Scope violations no longer block sealing, so the operator must keep staging explicit and review
  `git diff --staged` before every commit.
- The dirty-scope invariant is documented as intentionally relaxed for this plan; other plans keep
  the stricter default.
