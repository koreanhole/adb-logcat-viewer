import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const releaseDir = resolve(root, 'release');
const distDir = resolve(root, 'dist');

mkdirSync(releaseDir, { recursive: true });

const archiveName = `adb-logcat-viewer-v${pkg.version}.zip`;
const archivePath = resolve(releaseDir, archiveName);

rmSync(archivePath, { force: true });

execFileSync('zip', ['-r', '-q', archivePath, '.'], {
  cwd: distDir,
  stdio: 'inherit'
});

console.log(`Packaged extension archive: ${archivePath}`);
