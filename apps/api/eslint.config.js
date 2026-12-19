import { config } from '@task-platform/eslint-config/base';

export default [
  ...config,
  // Plain Node scripts run against the compiled output; they are not part of the TS project.
  { ignores: ['scripts/**'] },
  { languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } } },
];
