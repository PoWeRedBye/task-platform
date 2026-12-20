// Shared ESLint flat config for Node/TypeScript packages (NestJS API, libraries).
// Usage in a package's eslint.config.js:
//   import { config } from '@task-platform/eslint-config/base';
//   export default [...config, { languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } } }];
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { conventionRules } from './conventions.js';

/** @type {import('eslint').Linter.Config[]} */
export const config = [
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/generated/**',
      '**/*.config.js',
      '**/*.config.mjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  // SonarSource's own rules, "Sonar way" profile: cognitive complexity (max 15), bugs,
  // code smells and security hotspots, without connecting SonarQube.
  sonarjs.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node, ...globals.jest },
      parserOptions: { projectService: true },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // NestJS modules and DTOs are classes with decorators and no methods by design.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      // DTOs are classes only to carry validation/OpenAPI decorators; object literals of the same
      // shape are the normal way to build them (Nest serialises plain objects either way).
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
      ...conventionRules,
    },
  },
  {
    files: ['**/*.spec.ts', '**/test/**/*.ts'],
    rules: {
      // Tests use structural test doubles (mocks, fakes, plain request objects) on purpose.
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  prettier,
];
