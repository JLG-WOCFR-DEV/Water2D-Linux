import type { LiquidRuntime } from './runtime';

let pending: Promise<typeof LiquidRuntime> | null = null;

/**
 * O3: the solver, the renderer and the runtime that drives them are a chunk of their own, the heaviest part of the
 * workshop's code. The page fetches it as soon as a workshop route opens, alongside the workshop's interface, so the
 * dock and the loading screen paint before the engine has arrived. The same promise for every caller; a failed fetch
 * is forgotten, so a retry fetches again.
 */
export function loadRuntime(): Promise<typeof LiquidRuntime> {
  return (pending ??= import('./runtime').then(
    (module) => module.LiquidRuntime,
    (error: unknown) => {
      pending = null;
      throw error;
    },
  ));
}
