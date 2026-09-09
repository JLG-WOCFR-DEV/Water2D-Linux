## Development servers

- Always use Portly (`portly ...`) to start, stop, restart, inspect, or keep local development servers running.
- Start with `portly status`. Reuse a healthy managed server. Never stop another project's process.
- For builds, tests, code generation, previews, demos, and other bounded work, use `portly temp '<command>' --path <folder> --timeout 30m`, then `portly wait <job-id>` to obtain the real exit status.
- Never launch persistent development servers directly, in the background, or through another supervisor.

## Current execution

- Follow `PLAN-CODEX-GROK-2026-09-08.md` for the active C/G sequence and ownership. The older R tickets and `AI-WORKFLOW.md` retain historical context.
- H1 for Grok G0–G6 was explicitly authorized by the user on 2026-09-08. Follow `HANDOFF-GROK-2026-09-08.md` and its hashed checkpoint. Performance qualification on an otherwise available Mac is deferred by that decision; do not use concurrent-load timings to block or optimize this UI lot.
- H2 was authorized by the user on 2026-09-09 (`commit, push, continue`) after C4–C7. **G7, G8 and G9 are delivered.** Next ticket: **G10**. Do not start G10 until the user asks to continue.
- C0–C7 stay with Codex for numerical/GPU contracts. G11–G15 wait until G10 is closed.
- Run one GPU campaign at a time. Preserve numerical assertions and distinguish software checks, hardware execution, and visual acceptance.
- Run CPU validation and GPU campaigns sequentially on this shared machine. A full serial run (`--maxWorkers=1 --minWorkers=1`) is qualified; do not raise assertion timeouts to compensate for concurrent load.
