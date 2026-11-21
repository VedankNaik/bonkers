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

const HEADLESS_SIM = 'The sim is headless (ADR 0002): rendering belongs in src/client.';

/** A no-restricted-globals rule forbidding every browser-only global, with the given message. */
const noBrowserGlobals = (message) => ['error', ...browserOnlyGlobals.map((name) => ({ name, message }))];
const HEADLESS_NPC = 'NPCs are headless, like the sim (ADR 0002), so a Host can run them: rendering belongs in src/client.';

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
    name: 'npc-boundary (ADR 0002; NPCs know only what a player could see)',
    files: ['src/npc/**/*.ts'],
    ignores: ['src/npc/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'three', message: HEADLESS_NPC }],
          patterns: [
            { group: ['three/*'], message: HEADLESS_NPC },
            { group: ['**/client', '**/client/*'], message: 'NPCs must not depend on the client (ADR 0002).' },
            {
              group: ['**/sim/*'],
              message: 'NPCs see only the public sim interface (snapshots and input commands): import from ../sim.',
            },
          ],
        },
      ],
      'no-restricted-globals': noBrowserGlobals(HEADLESS_NPC),
    },
  },
  {
    name: 'sim-boundary (ADR 0002)',
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'three', message: HEADLESS_SIM },
          ],
          patterns: [
            { group: ['three/*'], message: HEADLESS_SIM },
            { group: ['**/client', '**/client/*'], message: 'The sim must not depend on the client (ADR 0002).' },
          ],
        },
      ],
      'no-restricted-globals': noBrowserGlobals('The sim is headless (ADR 0002): no DOM or browser globals.'),
    },
  },
);
