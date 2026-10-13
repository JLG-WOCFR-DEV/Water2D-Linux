/** Admission and uniform packing for the bounded one-body MPM node GPU spike. */
export interface BodyNodeGpuFixture {
  readonly width: number;
  readonly height: number;
  readonly channel: 0 | 1;
  readonly origin: readonly [number, number];
  readonly dx: number;
  readonly massScale: number;
  readonly impulseScale: number;
  readonly maxContacts: number;
  readonly maxImpulse: number;
  readonly tangentialDrag: number;
  readonly contactBand: number;
  readonly body: {
    readonly center: readonly [number, number];
    readonly radius: number;
    readonly mass: number;
    readonly inertia: number;
    readonly velocity: readonly [number, number];
    readonly angularVelocity: number;
  };
}

const I32_MAX = 2_147_483_647;
const finite = (value: number, name: string): number => {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) {
    throw new RangeError(`${name} must be representable in f32`);
  }
  return value;
};

export function packBodyNodeGpuParams(fixture: BodyNodeGpuFixture): ArrayBuffer {
  const { width, height, channel, origin, dx, massScale, impulseScale, maxContacts,
    maxImpulse, tangentialDrag, contactBand, body } = fixture;
  if (![width, height].every(value => Number.isSafeInteger(value) && value >= 7 && value <= 257)
    || (channel !== 0 && channel !== 1)
    || !Number.isSafeInteger(maxContacts) || maxContacts < 1 || maxContacts > 256
    || origin.length !== 2 || body.center.length !== 2 || body.velocity.length !== 2) {
    throw new RangeError('Invalid body/node GPU dimensions or contact cap');
  }
  for (const [name, value] of Object.entries({ dx, massScale, impulseScale,
    maxImpulse, contactBand, radius: body.radius, mass: body.mass, inertia: body.inertia })) {
    if (finite(value, name) <= 0) throw new RangeError(`${name} must be positive`);
  }
  for (const value of [...origin, ...body.center, ...body.velocity, body.angularVelocity]) finite(value, 'body vector');
  if (contactBand > 2 * dx || finite(tangentialDrag, 'tangentialDrag') < 0 || tangentialDrag > 1
    || body.center[0] - body.radius - contactBand < origin[0]
    || body.center[1] - body.radius - contactBand < origin[1]
    || body.center[0] + body.radius + contactBand > origin[0] + (width - 1) * dx
    || body.center[1] + body.radius + contactBand > origin[1] + (height - 1) * dx) {
    throw new RangeError('Body/node GPU shell or drag outside admitted bounds');
  }
  if (!Number.isInteger(massScale) || !Number.isInteger(impulseScale)
    || maxImpulse * impulseScale + 1 >= 2 ** 23
    || 4 * maxContacts * (maxImpulse * impulseScale + 1) >= I32_MAX) {
    throw new RangeError('Body/node GPU i32 impulse capacity exceeded');
  }
  const params = new ArrayBuffer(80), view = new DataView(params);
  [width, height, channel, maxContacts].forEach((value, index) => view.setUint32(index * 4, value, true));
  [origin[0], origin[1], dx, body.radius,
    body.center[0], body.center[1], body.velocity[0], body.velocity[1],
    body.angularVelocity, body.mass, body.inertia, contactBand,
    massScale, impulseScale, tangentialDrag, maxImpulse]
    .forEach((value, index) => view.setFloat32(16 + index * 4, value, true));
  return params;
}
