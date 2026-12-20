// @ts-check
// Shared Prettier config. Import order: packages, then the `@/` alias, then relative paths, then CSS.
import sortImports from '@trivago/prettier-plugin-sort-imports';

/** @type {import('prettier').Config & import('@trivago/prettier-plugin-sort-imports').PluginConfig} */
export default {
  semi: true,
  singleQuote: true,
  tabWidth: 2,
  trailingComma: 'all',
  printWidth: 100,
  bracketSpacing: true,
  arrowParens: 'always',
  endOfLine: 'lf',
  plugins: [sortImports],
  importOrderParserPlugins: ['typescript', 'jsx', 'decorators-legacy', 'importAttributes'],
  importOrder: [
    '<THIRD_PARTY_MODULES>',
    '^@task-platform/(.*)$',
    '^@/(.*)$',
    '^@test/(.*)$',
    '^[./]',
    '^.*\\.css$',
  ],
  importOrderSeparation: true,
  importOrderSortSpecifiers: true,
};
