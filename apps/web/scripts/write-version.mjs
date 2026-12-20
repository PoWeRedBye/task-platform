// Runs after `next build`: writes out/version.txt with the commit the site was built from
// (Cloudflare Pages sets CF_PAGES_COMMIT_SHA), so the post-deploy check can wait for this build.
import { writeFileSync } from 'node:fs';

writeFileSync(
  new URL('../out/version.txt', import.meta.url),
  `${process.env.CF_PAGES_COMMIT_SHA ?? 'local'}\n`,
);
