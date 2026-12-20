// Writes a Markdown coverage table for the CI job summary (visible on the pull request's checks page).
// Usage: node .github/scripts/coverage-summary.mjs <threshold> <name>=<coverage-summary.json> ...
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const [threshold, ...packages] = process.argv.slice(2);
const minimum = Number(threshold);
const metrics = ['statements', 'branches', 'functions', 'lines'];

const rows = packages.map((entry) => {
  const [name, file] = entry.split('=');
  if (!existsSync(file))
    return `| ${name} | ${metrics.map(() => 'n/a').join(' | ')} | ❌ no report |`;
  const total = JSON.parse(readFileSync(file, 'utf8')).total;
  const cells = metrics.map((metric) => {
    const pct = total[metric].pct;
    return `${pct >= minimum ? '' : '⚠️ '}${pct.toFixed(1)} %`;
  });
  const passed = metrics.every((metric) => total[metric].pct >= minimum);
  return `| ${name} | ${cells.join(' | ')} | ${passed ? '✅' : '❌'} |`;
});

const markdown = [
  `### Test coverage (minimum ${minimum} % per metric)`,
  '',
  '| Package | Statements | Branches | Functions | Lines | Gate |',
  '| --- | --- | --- | --- | --- | --- |',
  ...rows,
  '',
].join('\n');

process.stdout.write(markdown);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
