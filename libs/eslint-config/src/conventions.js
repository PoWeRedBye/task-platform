// House rules shared by every package (API, web, libraries). Several come from rs20's config.
/** @type {import('eslint').Linter.RulesRecord} */
export const conventionRules = {
  // Types are imported on their own line: `import type { X } from 'm'` next to `import { y } from 'm'`.
  '@typescript-eslint/consistent-type-imports': [
    'error',
    { prefer: 'type-imports', disallowTypeAnnotations: false, fixStyle: 'separate-type-imports' },
  ],
  '@typescript-eslint/consistent-type-exports': 'error',
  // consistent-type-imports accepts `import { type X, y }`; this forbids the inline form.
  'no-restricted-syntax': [
    'error',
    {
      selector: "ImportSpecifier[importKind='type']",
      message: "Import types on a separate line: `import type { X } from '…'`.",
    },
    {
      selector: "ExportSpecifier[exportKind='type']",
      message: "Export types on a separate line: `export type { X } from '…'`.",
    },
    // A test that does not run must never look like a pass. sonarjs already rejects .skip, x… and
    // .only; these are the remaining ways (Jest it.todo, Playwright test.fixme and test.describe.*).
    {
      selector:
        'MemberExpression[object.name=/^(it|test|describe)$/][property.name=/^(todo|fixme)$/]',
      message: 'Do not commit tests that do not run (todo/fixme): write the test or remove it.',
    },
    {
      selector:
        "MemberExpression[object.object.name='test'][object.property.name='describe'][property.name=/^(skip|fixme|only)$/]",
      message: 'Do not commit skipped or focused Playwright suites.',
    },
  ],
  // `_name` marks a parameter or binding that is unused on purpose.
  '@typescript-eslint/no-unused-vars': [
    'error',
    {
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
      caughtErrorsIgnorePattern: '^_',
      destructuredArrayIgnorePattern: '^_',
    },
  ],
};
