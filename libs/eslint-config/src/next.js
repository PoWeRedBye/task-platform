// Shared ESLint flat config for Next.js apps: core web vitals, React, and the same
// type-aware TypeScript rules as the API (strictTypeChecked).
// Usage in an app's eslint.config.js:
//   import { config } from '@task-platform/eslint-config/next-js';
//   export default [...config, { languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } } }];
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import tseslint from 'typescript-eslint';

import { conventionRules } from './conventions.js';

const typeScriptFiles = ['**/*.ts', '**/*.tsx'];

/** @type {import('eslint').Linter.Config[]} */
export const config = [
  ...nextVitals,
  ...nextTs,
  ...tseslint.configs.strictTypeChecked.map((entry) => ({ ...entry, files: typeScriptFiles })),
  // SonarSource "Sonar way" rules (cognitive complexity, bugs, code smells), no SonarQube needed.
  sonarjs.configs.recommended,
  {
    files: typeScriptFiles,
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Async event handlers are fine as long as they handle their own errors:
      // `onClick={handleDelete}` instead of `onClick={() => void handleDelete()}`.
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
      // One component per file.
      'react/no-multi-comp': 'error',
      ...conventionRules,
    },
  },
  {
    files: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      // Tests use structural test doubles (jest.fn() methods, partial objects) on purpose.
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  prettier,
  {
    ignores: [
      '.next/**',
      'out/**',
      'coverage/**',
      'next-env.d.ts',
      '**/*.config.js',
      '**/*.config.mjs',
    ],
  },
];
