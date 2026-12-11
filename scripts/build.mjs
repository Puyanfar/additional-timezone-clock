import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const srcDir = resolve(rootDir, 'src');
const buildDir = resolve(rootDir, 'build');

rmSync(buildDir, { recursive: true, force: true });
mkdirSync(buildDir, { recursive: true });

const tscBin = resolve(rootDir, 'node_modules/.bin/tsc');
execFileSync(existsSync(tscBin) ? tscBin : 'tsc', ['-p', resolve(rootDir, 'tsconfig.json')], {
    cwd: rootDir,
    stdio: 'inherit',
});

cpSync(resolve(srcDir, 'metadata.json'), resolve(buildDir, 'metadata.json'));
cpSync(resolve(srcDir, 'stylesheet.css'), resolve(buildDir, 'stylesheet.css'));
cpSync(resolve(srcDir, 'schemas'), resolve(buildDir, 'schemas'), { recursive: true });
cpSync(resolve(rootDir, 'LICENSE'), resolve(buildDir, 'LICENSE'));

execFileSync('glib-compile-schemas', ['--strict', resolve(buildDir, 'schemas')], {
    cwd: rootDir,
    stdio: 'inherit',
});

console.log('Build completed in build/');
