# Swiggy Quad agent instructions

Read [context.md](context.md), [design.md](design.md), [implementation-plan.md](implementation-plan.md) and [work-plan.md](work-plan.md) before changing the product. The work plan specifies the active assignment. The roadmap describes future scope.

## Responsibilities

- **Codex, lead** owns planning, shared contracts, scope decisions, integration review and acceptance. Keep the roadmap and work plan aligned. Verify worker reports against the actual diff and tests.
- **Claude A** owns the application shell, student-facing flows, accessibility and browser tests.
- **Claude B** owns domain logic, data access, provider adapters, database policies and unit tests.

The current round narrows these responsibilities. Respect the file boundaries in the work plan. If an interface needs to change, send the lead the proposed signature, reason and affected consumers. Continue independent work. Preserve other contributors' edits. Avoid broad formatting, staging unrelated files or resetting the checkout.

## Engineering rules

- Use pnpm and TypeScript. Work at this checkout's root. Keep one app, lockfile and dependency owner per round.
- Build usable flows with loading, empty, failure and recovery states. Hide unfinished actions. Follow the design guide and test keyboard and mobile behavior.
- Use **Food Guide** and `/food-guide`. Ground results in verified or explicitly simulated records. Discover provider capabilities before use.
- Keep credentials server-side. Never commit local environment files. Scope reads and writes to the authorized account and campus. Review RLS before storing real user data.
- Use integer paise, deterministic calculations and server revalidation. Protect retries and require explicit confirmation for consequential actions.
- Keep demo and live state separate. No real charges, orders or dispatch in the prototype.
- Before handoff, inspect the diff and run relevant checks. Report failures, skipped checks and dependencies accurately. Do not claim completion from screenshots alone.
