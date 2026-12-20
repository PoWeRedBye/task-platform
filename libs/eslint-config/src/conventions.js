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
