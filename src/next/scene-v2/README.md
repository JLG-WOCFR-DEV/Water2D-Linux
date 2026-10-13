# Preparatory scene document v4 / contract v2

`SceneDoc4` adds a world domain and persistent radial gravity fields. It uses
`water2d.scene`, document version **4**, contract version **2** and SI units.
The frozen `SceneDoc3`, `SimBackend`, `ToolContext` and snapshots v1 stay intact.
`SCENE_DOCUMENT_GPU_SUPPORT` is `not-connected` for the product backend: these
documents cannot yet initialize `SimBackendV2`, preserve overflow water in the
app or drive its forces. The bounded [MPM session pilot](../mpm/exteriorSession3d.ts)
can start from explicit initial fluid regions or a v2 checkpoint on GPU.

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
compatible; a v2 checkpoint retains it. Legacy canvas size and zoom determine
the exact SI center/span through `legacySpatial.ts`.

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
remain unchanged. The [deterministic 3D seed](../mpm/initialFluidSeed3d.ts)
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

The transitional reader `readSceneDuringMigration` opens v0/v1 files with the
historical parser **read-only**, retaining the exact source text and keeping
them assigned to the historical engine. V3 files are admitted for backend v1;
v4 files retain their complete v4 document. `projectSceneDoc4ToV3` supplies a
detached v3 copy only when the world exactly equals the tank, its top is open,
and exterior collider IDs and gravity fields are empty. A disabled field still
prevents projection because saving it as v3 would lose that future setting.
Otherwise the v4 scene stays readable with `backendScene: null`; it is never
silently truncated. This is a read/compatibility API, not a UI import or a
simulation backend. Tests cover the three historical example files and v3/v4
transitions. Earlier versions are not converted to SI: their explicit scale,
materials/body semantics, full library migration, compressed sharing and
storage integration remain RF-14 work.

The [legacy spatial adapter](../../../docs/refonte-2026-10/rf14-legacy-spatial-calibration.md)
requires an explicit historical canvas size in 2D and scale in all modes. It
converts geometry and saved 2D/3D cameras only; it never publishes a complete v4
document or guesses fluid initialization, mass, gravity or photometry.
`legacyWaterSeed.ts` separately reproduces the historical initial particle
count **when these settings are passed directly to the historical spawn**
using explicit runtime count/fill,
device capacity and (for 2D) canvas
dimensions. The count can be clipped by the tank lattice; it is not an SI
volume, surface height or reconstructable particle snapshot. The historical UI
range may normalize imported values separately.
