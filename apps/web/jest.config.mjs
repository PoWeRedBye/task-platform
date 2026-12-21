import nextJest from 'next/jest.js';

// next/jest wires SWC, CSS/asset mocks and .env loading the same way Next builds the app.
const createJestConfig = nextJest({ dir: import.meta.dirname });

/** @type {import('jest').Config} */
const config = {
  testEnvironment: 'jsdom',
  // In CI the log lists every test with its result, not only the files, and in GitHub Actions
  // each failed test is also an annotation on the run.
  verbose: Boolean(process.env.CI),
  reporters: process.env.GITHUB_ACTIONS ? ['default', 'github-actions'] : ['default'],
  setupFiles: ['<rootDir>/jest.env.ts'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1', '^@test/(.*)$': '<rootDir>/test/$1' },
  testMatch: ['<rootDir>/src/**/*.test.ts?(x)', '<rootDir>/scripts/**/*.test.mjs'],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.test.{ts,tsx}', '!src/app/layout.tsx'],
  coverageReporters: ['text', 'text-summary', 'json-summary', 'lcov'],
  // Same gate as the API: CI fails below 80 % on any metric.
  coverageThreshold: {
    global: { statements: 80, branches: 80, functions: 80, lines: 80 },
  },
};

export default createJestConfig(config);
