import { config } from '@task-platform/eslint-config/base';

export default [
  ...config,
  // Plain Node scripts run against the compiled output; they are not part of the TS project.
  { ignores: ['scripts/**'] },
  { languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } } },
  {
    rules: {
      // Another layer folder is imported through its barrel: '../services/index.js', not
      // '../services/tasks.service.js'. Files in the same folder import each other directly.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '../**/*.js',
                '!../**/index.js',
                '!../*.js',
                '!../../*.js',
                '!../../../*.js',
                '!../**/generated/**',
                '!../**/src/*.js',
                '!../**/support/*.js',
              ],
              message:
                "Import another folder through its index.js barrel (e.g. '../services/index.js').",
            },
          ],
        },
      ],
    },
  },
];
