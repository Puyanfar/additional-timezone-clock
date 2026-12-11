import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const zipPath = resolve(
    rootDir,
    'dist/additional-timezone-clock@puyanfar.github.io.shell-extension.zip',
);

execFileSync('node', [resolve(rootDir, 'scripts/pack.mjs')], {
    cwd: rootDir,
    stdio: 'inherit',
});

execFileSync('gnome-extensions', ['install', '--force', zipPath], {
    cwd: rootDir,
    stdio: 'inherit',
});

console.log('Installed extension locally.');
