import { describe, expect, it } from 'vitest';
import {
  RUNTIME_STOPPED_TITLE, classifyRuntimeError, isResumeMislabel, runtimeUserMessage,
} from '../src/runtimeCopy';

describe('erreurs G6', () => {
  it('classe timeout, asset, GPU et annulation', () => {
    expect(classifyRuntimeError('GPU timeout')).toBe('gpu');
    expect(classifyRuntimeError('device lost: unknown')).toBe('gpu');
    expect(classifyRuntimeError('Failed to fetch duck.glb')).toBe('asset');
    expect(classifyRuntimeError('AbortError: scène annulée')).toBe('cancel');
    expect(classifyRuntimeError('Timeout waiting for adapter')).toBe('timeout');
  });

  it('parle français sans Reprendre comme réparation', () => {
    expect(RUNTIME_STOPPED_TITLE).toBe("La simulation s'est arrêtée.");
    expect(runtimeUserMessage('gpu')).toMatch(/Réessayer/);
    expect(runtimeUserMessage('gpu')).not.toMatch(/Reprendre/);
    expect(isResumeMislabel('Réessayer')).toBe(false);
    expect(isResumeMislabel('Reprendre')).toBe(true);
  });
});
