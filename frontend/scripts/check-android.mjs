import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { loadEnv } from 'vite';
import { apiOrigin } from '../src/api/origin.js';

const origin = apiOrigin(loadEnv('android', process.cwd(), 'VITE_').VITE_API_ORIGIN, true);
// Keep generated settings portable across npm and pnpm workspaces.
const gradle = 'android/capacitor.settings.gradle';
const source = readFileSync(gradle, 'utf8');
const portable = source.replace(/new File\('[^']*node_modules\/@capacitor\/android\/capacitor'\)/,
  "new File('../node_modules/@capacitor/android/capacitor')");
if (source !== portable) writeFileSync(gradle, portable);
const dir = 'android/app/src/main/assets';
const config = JSON.parse(readFileSync(dir + '/capacitor.config.json', 'utf8'));
assert.equal(config.appId, 'com.sadichha.ganpatibooking');
assert.equal(config.server.cleartext, false);
assert.equal(config.server.androidScheme, 'https');
assert.equal(config.server.url, undefined);
assert.equal(readFileSync(dir + '/public/index.html', 'utf8'), readFileSync('dist-android/index.html', 'utf8'));
const assets = dir + '/public/assets/';
const scripts = readdirSync(assets).filter(name => name.endsWith('.js'));
assert.ok(scripts.some(name => readFileSync(assets + name, 'utf8').includes(origin)));
console.log('Capacitor package, bundled frontend and HTTPS API origin verified');
