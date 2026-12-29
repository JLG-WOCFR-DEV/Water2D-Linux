import { describe, expect, it } from 'vitest';
import { compileTogether } from '../src/next/liquid/apic/compileTogether';

const descriptors = ['one', 'two', 'three'].map(
  (label) =>
    ({ label, layout: 'auto', compute: { module: null } }) as unknown as GPUComputePipelineDescriptor,
);
const moduleWith = (messages: unknown[]) =>
  ({ getCompilationInfo: async () => ({ messages }) }) as unknown as GPUShaderModule;

describe('compileTogether', () => {
  it('requests every pipeline before any is done, and keeps their order', async () => {
    const asked: string[] = [],
      finish: (() => void)[] = [],
      device = {
        createComputePipelineAsync: ({ label }: { label: string }) => {
          asked.push(label);
          return new Promise((done) => finish.push(() => done(label)));
        },
      } as unknown as GPUDevice;
    const made = compileTogether(device, moduleWith([]), descriptors);
    expect(asked).toEqual(['one', 'two', 'three']);
    finish.reverse().forEach((done) => done());
    expect(await made).toEqual(['one', 'two', 'three']);
  });
  it('tells the fault of the source, not the pipelines it brings down', async () => {
    const device = {
      createComputePipelineAsync: async () => {
        throw new Error('invalid pipeline');
      },
    } as unknown as GPUDevice;
    await expect(
      compileTogether(
        device,
        moduleWith([{ type: 'error', lineNum: 12, message: 'unknown name' }]),
        descriptors,
      ),
    ).rejects.toThrow('12: unknown name');
    await expect(compileTogether(device, moduleWith([]), descriptors)).rejects.toThrow('invalid pipeline');
  });
});
