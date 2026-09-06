export interface Bisect3DHost {
  computePasses: number;
  renderPasses: number;
  clearErrors(): void;
  lastError(): string | null;
  frameOnce(maxPass: number, rmax: number): void | Promise<void>;
  runFrameAndWait(run: () => void | Promise<void>, timeoutMs: number): Promise<void>;
  dbg: (t: string) => void;
  setHud: (text: string) => void;
  /** Pause entre passes pour laisser Tint afficher l'erreur. Défaut 120 ms. */
  pauseMs?: number;
}

export interface Bisect3DResult {
  ok: boolean;
  culprit: { phase: string; err: string } | null;
  computePasses: number;
  renderPasses: number;
}

/**
 * Isole la passe compute ou rendu qui invalide le command buffer (`?bisect`).
 */
export async function runBisect3D(host: Bisect3DHost): Promise<Bisect3DResult> {
  const computePasses = host.computePasses || 22;
  const renderPasses = host.renderPasses || 6;
  const pause = Number.isFinite(host.pauseMs) ? Math.max(0, host.pauseMs as number) : 120;
  const wait = () => pause > 0 ? new Promise(r => setTimeout(r, pause)) : Promise.resolve();
  let culprit: { phase: string; err: string } | null = null;
  for (let k = 1; k <= computePasses && !culprit; k++){
    host.clearErrors();
    try {
      await host.runFrameAndWait(() => host.frameOnce(k, 0), 10000);
      await wait();
    } catch (e){
      const err = e instanceof Error ? e.message : String(e);
      culprit = { phase: 'compute #' + k, err };
      host.dbg('compute k=' + k + ' → abandon (' + err + ')');
      break;
    }
    const err = host.lastError();
    host.dbg('compute k=' + k + (err ? ' → ERREUR' : ' ok'));
    if (err) culprit = { phase: 'compute #' + k, err };
  }
  for (let k = 1; k <= renderPasses && !culprit; k++){
    host.clearErrors();
    try {
      await host.runFrameAndWait(() => host.frameOnce(0, k), 10000);
      await wait();
    } catch (e){
      const err = e instanceof Error ? e.message : String(e);
      culprit = { phase: 'rendu #' + k, err };
      host.dbg('rendu k=' + k + ' → abandon (' + err + ')');
      break;
    }
    const err = host.lastError();
    host.dbg('rendu k=' + k + (err ? ' → ERREUR' : ' ok'));
    if (err) culprit = { phase: 'rendu #' + k, err };
  }
  if (culprit){
    host.setHud('⚠ Passe fautive — ' + culprit.phase + ' : ' + culprit.err);
    host.dbg('CULPRIT ' + culprit.phase + ' :: ' + culprit.err);
  } else {
    host.setHud('Bissecteur : aucune erreur détectée (' + computePasses + ' passes compute + ' + renderPasses + ' rendu)');
    host.dbg('BISECT clean');
  }
  return { ok: !culprit, culprit, computePasses, renderPasses };
}
