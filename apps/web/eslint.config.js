import { config } from '@task-platform/eslint-config/next-js';

export default [
  ...config,
  { languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } } },
];
