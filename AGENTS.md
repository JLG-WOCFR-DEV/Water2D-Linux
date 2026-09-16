## Development servers

- Always use Portly (`portly ...`) to start, stop, restart, inspect, or keep local development servers running.
- Start with `portly status`. Reuse a healthy managed server. Never stop another project's process.
- For builds, tests, code generation, previews, demos, and other bounded work, use `portly temp '<command>' --path <folder> --timeout 30m`, then `portly wait <job-id>` to obtain the real exit status.
- Never launch persistent development servers directly, in the background, or through another supervisor.

## Current execution

- UX lot of 12 September is recorded: G16–G21, G15 and C8 in `docs/reviews/2026-09-12-c8/README.md`. Remaining Codex gates: isolated p95, historical G14 reds, other GPU families — not a replay of G16. Lundin visual lots O1–O3 are delivered (`docs/reviews/2026-09-15-lundin-optics/`). **R2 library/capture abort after mode change is delivered** (`docs/reviews/2026-09-15-library-abort/`). **C7 headed picking (occlusion, inspector, pause) is delivered** (`docs/reviews/2026-09-16-c7-headed/`). Do not import FFT ocean, Hillaire sky, or cinematic DOF. Do not enable GitHub Actions. The September 8 C/G plan, older R tickets and `AI-WORKFLOW.md` retain their contracts and historical context.
- H1 for Grok G0–G6 was explicitly authorized by the user on 2026-09-08. Follow `HANDOFF-GROK-2026-09-08.md` and its hashed checkpoint. Performance qualification on an otherwise available Mac is deferred by that decision; do not use concurrent-load timings to block or optimize this UI lot.
- H2 was authorized by the user on 2026-09-09 (`commit, push, continue`) after C4–C7. **G7–G14 are delivered within their recorded scope.** On September 12 Codex prepared D0–D2; Grok then executed **G16 → G17 → G18 → G19 → G20 → G21 → G15** and recorded **C8**. Do not replay that sequence. Open gates are listed in `docs/reviews/2026-09-12-c8/README.md`.
- Codex retains numerical/GPU contracts and the library/capture backend in `docs/contracts/library-capture-2026-09-12.md`. Grok owns the bounded UI tasks described in the new plan.
- Run one GPU campaign at a time. Preserve numerical assertions and distinguish software checks, hardware execution, and visual acceptance.
- Run CPU validation and GPU campaigns sequentially on this shared machine. Vitest 5 uses `--maxWorkers=1` with `fileParallelism: false` in `vitest.config.ts`; `minWorkers` is obsolete. Do not raise assertion timeouts to compensate for concurrent load.
