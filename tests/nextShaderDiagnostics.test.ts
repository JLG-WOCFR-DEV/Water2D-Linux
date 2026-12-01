import { expect, it } from 'vitest';
import { compilationIssues } from '../src/next/shaders/diagnostics';

it('rejects every error and every unlisted warning while accepting information', () => {
  const messages = (['info', 'warning', 'error'] as const).map((type) => ({
    type,
    message: 'same text',
    lineNum: 1,
    linePos: 1,
  }));
  expect(compilationIssues(messages).map((issue) => issue.type)).toEqual(['warning', 'error']);
  expect(compilationIssues(messages, ['same text']).map((issue) => issue.type)).toEqual(['error']);
});
