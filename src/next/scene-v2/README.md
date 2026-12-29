# Preparatory scene document v4 / contract v2

`SceneDoc4` adds a world domain and persistent radial gravity fields. It uses
`water2d.scene`, document version **4**, contract version **2** and SI units.
The frozen `SceneDoc3`, `SimBackend`, `ToolContext` and snapshots v1 stay intact.
`SCENE_DOCUMENT_GPU_SUPPORT` is `not-connected` for the product backend: these
documents cannot yet initialize `SimBackendV2`, preserve overflow water in the
app or drive its forces. The product APIC backend (`src/next/liquid/`) reads `SceneDoc4` directly.

`waveMaker?: { amplitudeMetres, frequencyHz }` starts the API 9 sinusoidal piston
at tick zero in APIC `create()`. The codec calls `checkWaveMaker` (0–0.03 m,
0.2–3 Hz), rejects null/extra properties, and preserves absence without defaults.
Optional `pushSeconds` (0.2 s to half the period) shortens the inward stroke; the rest
of the period draws the piston back.
Amplitude is half the stroke; the wet face starts against the left wall.
This is continuous forcing: no duration, held final stroke or single-shot control
is implied. Up to four enabled scene emitters already start in document order
(runtime `pour` admission applies); their nonzero velocities direct the nozzle.
Sphere bodies already receive their prescribed `velocityMPerSecond` at creation.
Other body geometries and initial angular velocities are not connected by APIC
`create()`. V1 projection refuses a scene containing `waveMaker`, including a
zero-amplitude piston whose wall transport still selects a different pipeline.

`backend.ts` now defines a separate `SimBackendV2` with `contractVersion: 2`.
It retains the v1 time and command shapes but takes `SceneDoc4` for init/reset
and `SimSnapshotV2` for snapshot/restore. Its transaction prepares an exact
shared GPU ticket. A detached physical candidate rejected after a successful
fence can leave source, revision and time debt intact; queue, fence and readback
faults remain terminal. This is an explicit v2 publication rule, not a change
to the frozen v1 contract. `readSceneForBackendV2`
accepts v3 by lossless default-world migration and v4 without projection;
v0/v1 still need RF-14's explicit SI migration. The v2 checkpoint keeps the
complete v4 scene, so an exterior domain or disabled radial field survives a
save. `validateSnapshotV2` validates that scene and reuses the v1 full-capacity
particle/body/emitter checks through an internal v3-shaped view used only for
validation. It never returns a downgraded scene. A backend-specific state
profile and actual GPU restore remain necessary before this is a save path.

V4 also admits an `orthographic-xy` camera for 2D scenes, with a center and
vertical span in SI. It does not change the frozen v1 perspective camera. The
codec rejects XY optics in 3D and a center outside the XY plane. V1 projection
refuses any orthographic camera even if all world and gravity fields are v1
compatible; a v2 checkpoint retains it.

`world.bounds` includes `tank.bounds`; both use XY/z=0 in 2D, XYZ in 3D.
The world has an intended closed outer boundary, independent of the tank lid.
`tankTopBoundary: 'open'` explicitly describes an open tank within that domain;
`'closed'` describes a lid. The world boundary does not put a lid on the tank.
`exteriorColliderIds` references existing SI `colliders` for exterior floor, rim
and platform geometry. References must resolve uniquely to colliders; those
transforms/shapes remain intact. This classification is metadata, not a
geometrical containment/contact proof. The tank is separate geometry:
an expanded world alone does not remove a tank wall or implement a spill.
Geometry/asset imports and their collider payloads still need backend admission.

Each field has a center in the world, range in metres, softening in metres,
acceleration bound in m/s², explicit attraction/repulsion, enabled state and
fluid/body categories. `affectOutsideTank` declares whether its influence extends
into the world outside the tank. Its prescribed force on mass `m` is `m*a` in N;
impulse and work must be accounted as **external** contributions. Global gravity
and all applicable fields are intended to add. The bound is per field, not a cap
on the sum, and is not a stability qualification for a solver timestep.

The versioned profile `softened-quadratic-v1` uses displacement `d` from center,
`r=|d|`, range `R`, softening `s` and acceleration bound `A`:

`a = sign * A * min(r/s, 1) * (1-r/R)² * d/r`, for `0 < r < R`.

Sign is −1 for attraction, +1 for repulsion. Acceleration is zero at the center
and outside/at range, continuous across softening and range, with magnitude ≤ A.
The center has no singularity. `referenceGravityFieldAcceleration` is a CPU
semantic reference only, with no tick integration, backend or GPU side effect.
Queries outside the world produce zero; tank-only fields produce zero outside
the tank. Tank-only fields fade to zero over the softening distance inside the
tank, so a particle crossing the rim sees no force discontinuity. Disabled
fields and excluded target categories also produce zero.

An optional `initialFluidRegions` array now records physical initial volumes
without selecting a particle count. Each nonoverlapping box references a fluid
material and stores an initial velocity and dye state. Old v4 files omit it and
remain unchanged. The APIC seed (`liquid/apic/layout.ts`)
uses backend-selected spacing and preserves the prescribed volume and mass
within an explicit f32 admission tolerance; it refuses capacity truncation.
This is a continuum initial condition, not an initialized GPU backend, an
attachment decoder or an oil/water interface solver.

The codec requires a `ParamRegistry`. It validates every inherited v3 member,
physical finite values, bounds/dimension, quaternion/frustum, references,
globally unique entity/material IDs, trajectory order, parameter IDs and already
normalized values. It refuses unknown members, future versions, non-JSON data,
cycles, sparse arrays and accessors. Limits are explicit in
`SCENE_DOCUMENT_LIMITS`: 512 KiB JSON, 4096 items per collection, 8192 keys per
trajectory, range ≤ 10⁶ m, acceleration ≤ 10⁴ m/s², softening ≥ 10⁻⁶ m and ≤ range.
These are defensive admission limits, not calibrated physical/material defaults.
The attachment remains approximate, reference-only, with declared bytes ≤ 64 MiB;
no attachment is fetched, hash-verified, decoded or restored by this codec.

`validateSceneDoc4`, `parseSceneDoc4`, `serializeSceneDoc4` and
`migrateSceneDoc3` return `Result`, fail atomically and never write storage.
Accepted values are detached and deeply frozen. The explicit migration validates
v3 and preserves its member values, including provenance/parameters/attachment,
changing only version/contractVersion and adding world/empty gravityFields.
JSON serialization uses the standard JSON number representation (signed zero
serializes as zero); migration itself preserves signed zero and leaves input intact.
The default world equals the tank, has an open tank top (the existing free
surface) and no exterior classification, preserving prior bounded spatial scope
without inventing a lid. Expanded bounds, a lid and exterior collider
classification require an explicit `world` argument. There is
no downgrade that could silently discard exterior/fields.

`projectSceneDoc4ToV3` supplies a detached v3 copy only when the world exactly
equals the tank, its top is open, and exterior collider IDs and gravity fields
are empty; otherwise the v4 scene is never silently truncated. The historical
readers and adapters for v0/v1 files (`transition.ts`, `legacySpatial.ts`,
`legacyWaterSeed.ts`) were removed with the historical engine on 17 October 2026;
they remain at tag `legacy-final`.
