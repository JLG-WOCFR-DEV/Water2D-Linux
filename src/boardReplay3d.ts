export function boardReplayAngle(query: URLSearchParams): -25 | 0 | 25 | null {
  switch (query.get('boardReplay')) {
    case '-25': return -25;
    case '0': return 0;
    case '25': return 25;
    default: return null;
  }
}

// A fresh xorshift32 stream supplies just the bath's particle jitter.
export function boardReplayRandom(): () => number {
  let state = 3275483;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}
