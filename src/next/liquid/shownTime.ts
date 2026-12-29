/**
 * Slow motion without stutter. The solver advances by whole quanta: at a tenth of the speed it gives six new states of the
 * water a second, and a 144 Hz screen shows some pictures twice even at full speed. Between two states the picture is
 * drawn at its own instant, up to a quantum before the last one: everything the solver moves is drawn moved back along its
 * velocity. Back, not ahead: the velocity of a state is the one that led to it, so the picture meets the state before
 * without a jump, and nothing is drawn past a wall it is about to hit. The solver never knows (idea of Intertidal by
 * jeantimex, MIT, web/src/core/pace.ts, which draws ahead; written anew).
 *
 * What is only drawn (spray, foam, drops on the panes) steps when a new state arrives, and is carried ahead until the next.
 */
export interface ShownInstant {
  /** How long before the solver's state the picture is (s). */
  readonly behind: number;
  /** Simulated time since the previous picture (s). */
  readonly elapsed: number;
  /** What the drawn-only particles and fields advance by in this picture (s); 0 between two states. */
  readonly step: number;
  /** How long ago they last did (s). */
  readonly ahead: number;
}

/** Quanta owed per picture under which pictures are drawn between the states, and over which they no longer are. */
const GLIDES_UNDER = 0.85;
const GLIDES_UNTIL = 0.93;

export class ShownTime {
  private behind = 0;
  private sinceStep = 0;
  private gliding = false;

  /** Whether this display asks for more pictures than there are states of the water. */
  glides(quantaPerPicture: number): boolean {
    this.gliding = quantaPerPicture < (this.gliding ? GLIDES_UNTIL : GLIDES_UNDER);
    return this.gliding;
  }
  /**
   * One more picture, `quanta` states further. `owed`: seconds played and not computed yet, or null to show the last state
   * itself; `still`: the time is stopped, a state stepped by hand moves the picture by as much.
   */
  picture(quanta: number, quantum: number, owed: number | null, still = false): ShownInstant {
    const reached = this.behind + quanta * quantum, // of the last state, for a picture that would not move
      behind = still ? this.behind : owed === null ? 0 : Math.min(reached, Math.max(0, quantum - owed)),
      elapsed = reached - behind;
    this.behind = behind;
    this.sinceStep += elapsed;
    const step = quanta > 0 ? this.sinceStep : 0;
    if (quanta > 0) this.sinceStep = 0;
    return { behind, elapsed, step, ahead: this.sinceStep };
  }
  /** The time jumped: the next picture is the state itself. */
  restart(): void {
    this.behind = this.sinceStep = 0;
  }
}
