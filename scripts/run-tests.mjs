import { rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const buildTestsDir = resolve(rootDir, 'build-tests');

execFileSync('node', [resolve(rootDir, 'scripts/build.mjs')], {
    cwd: rootDir,
    stdio: 'inherit',
});

rmSync(buildTestsDir, { recursive: true, force: true });

const tscBin = resolve(rootDir, 'node_modules/.bin/tsc');
execFileSync(existsSync(tscBin) ? tscBin : 'tsc', ['-p', resolve(rootDir, 'tsconfig.tests.json')], {
    cwd: rootDir,
    stdio: 'inherit',
});

const testFiles = [
    resolve(buildTestsDir, 'tests/test_timezones.js'),
    resolve(buildTestsDir, 'tests/test_clock_formatter.js'),
];

for (const testFile of testFiles) {
    console.log(`\nRunning ${testFile}...`);
    execFileSync('gjs', ['-m', testFile], {
        cwd: rootDir,
        stdio: 'inherit',
    });
}

console.log('\nAll GJS unit tests passed.');
