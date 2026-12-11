import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const buildDir = resolve(rootDir, 'build');
const distDir = resolve(rootDir, 'dist');

execFileSync('node', [resolve(rootDir, 'scripts/build.mjs')], {
    cwd: rootDir,
    stdio: 'inherit',
});

mkdirSync(distDir, { recursive: true });

execFileSync(
    'gnome-extensions',
    [
        'pack',
        buildDir,
        '--schema=schemas/org.gnome.shell.extensions.additional-timezone-clock.gschema.xml',
        '--extra-source=lib',
        '--extra-source=LICENSE',
        '--force',
        '-o',
        distDir,
    ],
    {
        cwd: rootDir,
        stdio: 'inherit',
    },
);

console.log('Packed extension bundle in dist/');
