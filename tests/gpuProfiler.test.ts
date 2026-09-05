import { describe, expect, it } from 'vitest';
import { decodeGpuTimestamps } from '../src/gpuProfiler';

describe('decodeGpuTimestamps', () => {
  it('convertit les nanosecondes en millisecondes par passe', () => {
    expect(decodeGpuTimestamps(
      ['grid', 'solve'],
      new BigUint64Array([1_000_000n, 2_500_000n, 4_000_000n, 7_250_000n]),
    )).toEqual([
      { name: 'grid', ms: 1.5 },
      { name: 'solve', ms: 3.25 },
    ]);
  });

  it('ignore une paire inversée et borne les noms aux données disponibles', () => {
    expect(decodeGpuTimestamps(
      ['bad', 'missing'],
      new BigUint64Array([5n, 4n]),
    )).toEqual([]);
  });
});
