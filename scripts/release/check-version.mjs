// Checks that a release tag matches the version in all three files.
// Usage: node scripts/release/check-version.mjs <tag>  (defaults to GITHUB_REF_NAME)
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;
if (!tag) {
	console.error('No tag given. Pass one, or set GITHUB_REF_NAME.');
	process.exit(1);
}

function cargoVersion() {
	const text = read('src-tauri/Cargo.toml');
	const afterPackage = text.slice(text.indexOf('[package]'));
	return afterPackage.match(/^version\s*=\s*"([^"]*)"/m)?.[1];
}

const versions = {
	'package.json': JSON.parse(read('package.json')).version,
	'src-tauri/tauri.conf.json': JSON.parse(read('src-tauri/tauri.conf.json')).version,
	'src-tauri/Cargo.toml': cargoVersion()
};

const mismatched = Object.entries(versions).filter(([, version]) => tag !== `v${version}`);
for (const [file, version] of mismatched) {
	console.error(`${file} has version ${version}, but the tag is ${tag}`);
}
process.exit(mismatched.length > 0 ? 1 : 0);
