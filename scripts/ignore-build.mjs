import { spawnSync } from 'node:child_process';

// Vercel treats exit 0 as skip and exit 1 as build.
const previous = process.env.VERCEL_GIT_PREVIOUS_SHA;
if (!previous || !/^[a-f0-9]{40}$/i.test(previous)) {
  console.log('No previous deployment SHA available. Building.');
  process.exit(1);
}

const diff = spawnSync('git', [
  'diff', '--quiet', previous, 'HEAD', '--', '.',
  ':(exclude)README.md', ':(exclude,glob)docs/**/*.md',
], { stdio: 'inherit' });

if (diff.status === 0) {
  console.log('Only documentation changed. Skipping build.');
  process.exit(0);
}

console.log('Application changes detected or comparison unavailable. Building.');
process.exit(1);
