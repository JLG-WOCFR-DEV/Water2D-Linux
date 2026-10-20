import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['node_modules/', 'dist/', '.tmp/', '.claude/', 'output/'] },
  ...tseslint.configs.recommended.map(c => ({
    ...c,
    files: ['src/**/*.ts', 'tests/**/*.ts']
  })),
  {
    files: ['src/**/*.ts', 'tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // le codebase utilise des `any` pragmatiques aux frontières WebGPU/DOM
      '@typescript-eslint/no-explicit-any': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  }
);
