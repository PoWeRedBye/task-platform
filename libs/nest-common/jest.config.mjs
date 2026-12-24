/** @type {import('jest').Config} */
export default {
  testEnvironment: 'node',
  // In CI the log lists every test with its result, not only the files, and in GitHub Actions
  // each failed test is also an annotation on the run.
  verbose: Boolean(process.env.CI),
  reporters: process.env.GITHUB_ACTIONS ? ['default', 'github-actions'] : ['default'],
  rootDir: '.',
  testMatch: ['<rootDir>/src/**/*.spec.ts'],
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.ts$': ['ts-jest', { useESM: true, tsconfig: '<rootDir>/tsconfig.json' }],
  },
  setupFilesAfterEnv: ['<rootDir>/test/support/setup-after-env.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.spec.ts'],
  coverageReporters: ['text', 'text-summary', 'json-summary', 'lcov'],
  coverageThreshold: {
    global: { statements: 80, branches: 80, functions: 80, lines: 80 },
  },
};
