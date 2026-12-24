// Signing-only recovery of the passwordless configuration recorded in release.ps1 since 8f051d8.
// No key content is read here: the established Tauri signer loads its configured key file.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const setup = path.join(root, 'src-tauri/target/release/bundle/nsis/LazyPoe2_0.3.29_x64-setup.exe');
const expected = '0f182e2f995c2a0f7b9f301f814681a389857056e8630b9323cc9cd2010e14f6';
const hash = () => crypto.createHash('sha256').update(fs.readFileSync(setup)).digest('hex');
if (hash() !== expected) throw Error('Installer hash changed');
// A JS string-array preserves the explicitly configured empty value, unlike legacy PS native argument passing.
const timer = setTimeout(() => { console.error('Signing timeout; no retry'); process.exit(1); }, 120000);
require('../node_modules/@tauri-apps/cli/main').run(['signer', 'sign', '--private-key-path', path.join(require('node:os').homedir(), '.tauri/lazypoe2-updater.key'), '--password', '', '--app-version', '0.3.29', setup], 'tauri').then(() => {
 clearTimeout(timer);
 if (hash() !== expected || !fs.existsSync(setup + '.sig')) throw Error('Signing result invalid');
 console.log('Existing installer signed; verification and manifest preparation still required.');
}).catch(() => { clearTimeout(timer); console.error('Signing failed; no retry and no key change.'); process.exitCode = 1; });
