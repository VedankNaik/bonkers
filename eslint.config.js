import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Globals that only exist in browsers (not in plain ECMAScript or Node).
// The sim must not touch any of them (ADR 0002).
// Recent Node also defines a few browser-style globals; forbid those explicitly.
const browserOnlyGlobals = [
  ...new Set([
    ...Object.keys(globals.browser).filter((name) => !(name in globals.node) && !(name in globals.es2021)),
    'navigator',
    'localStorage',
    'sessionStorage',
    'location',
  ]),
];

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/client/**/*.ts'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
  {
    name: 'sim-boundary (ADR 0002)',
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'three', message: 'The sim is headless (ADR 0002): rendering belongs in src/client.' },
          ],
          patterns: [
            { group: ['three/*'], message: 'The sim is headless (ADR 0002): rendering belongs in src/client.' },
            { group: ['**/client', '**/client/*'], message: 'The sim must not depend on the client (ADR 0002).' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...browserOnlyGlobals.map((name) => ({
          name,
          message: 'The sim is headless (ADR 0002): no DOM or browser globals.',
        })),
      ],
    },
  },
);
