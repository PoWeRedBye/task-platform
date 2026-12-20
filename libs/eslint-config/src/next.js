// Shared ESLint flat config for Next.js apps (core web vitals + TypeScript rules).
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';

/** @type {import('eslint').Linter.Config[]} */
export const config = [
  ...nextVitals,
  ...nextTs,
  // SonarSource "Sonar way" rules (cognitive complexity, bugs, code smells), no SonarQube needed.
  sonarjs.configs.recommended,
  prettier,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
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
