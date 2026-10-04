/** Keep the product's existing 3D frame lease until its diagnostic readbacks unmap. */
export function retainFrameForReadback(gate, measuring) {
  const original = gate.release;
  const acquire = gate.acquire;
  let requested;
  let retained;
  gate.acquire = function(kind, options) {
    const capture = measuring() && kind === 'frame';
    return acquire.call(this, kind, options).then(lease => {
      if (capture) requested = lease;
      return lease;
    });
  };
  gate.release = function(lease) {
    if (requested?.token === lease.token) {
      gate.check(lease);
      if (retained) throw new Error('baseline: a frame lease is already retained');
      retained = lease;
      return;
    }
    return original.call(this, lease);
  };
  const finish = () => {
    if (!retained) return;
    const lease = retained; retained = requested = undefined;
    original.call(gate, lease);
  };
  return { finish, active: () => !!requested, restore() { finish(); gate.release = original; gate.acquire = acquire; } };
}
