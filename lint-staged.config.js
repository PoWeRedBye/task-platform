// Runs on `git commit` (via .husky/pre-commit) for staged files only.
export default {
  '*': 'prettier --write --ignore-unknown',
  // ESLint finds each package's eslint.config.js from the file's location.
  '{apps,libs}/**/*.{ts,tsx}': 'eslint --max-warnings=0 --no-warn-ignored',
};
