const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { stage, verify, assertOffline } = require('../scripts/package-windows.cjs');

const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const LOADER = 'runtimes/win-x64/native/WebView2Loader.dll';
const MANIFEST = 'package-manifest.json';
const environment = Object.fromEntries(
  ['HILVA_SUPABASE_URL', 'HILVA_SUPABASE_KEY'].map(name => [name, process.env[name]])
);

test.beforeEach(() => {
  process.env.HILVA_SUPABASE_URL = '';
  process.env.HILVA_SUPABASE_KEY = '';
});
test.afterEach(() => {
  for (const [name, value] of Object.entries(environment)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function write(root, relative, content) {
  const filename = path.join(root, relative);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, content);
}

// Minimal PE headers exercise packaging checks; they are not runnable binaries.
function pe(machine = 0x8664) {
  const bytes = Buffer.alloc(128);
  bytes.write('MZ', 0, 'ascii');
  bytes.writeUInt32LE(0x40, 0x3c);
  bytes.write('PE\0\0', 0x40, 'ascii');
  bytes.writeUInt16LE(machine, 0x44);
  return bytes;
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hilva package test '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }));
  const source = path.join(root, 'source checkout');
  const build = path.join(root, 'complete build');
  const destination = path.join(root, 'staged package');
  write(source, 'assets/index.html', '<title>Hilva</title><meta content="connect-src \'none\'">');
  write(source, 'assets/cloud.js', "const Cloud={url:'https://example.invalid',key:''};\n");
  write(source, 'assets/ui.js', 'globalThis.fixtureLoaded = true;\n');
  write(source, 'assets/fonts/OFL.txt', 'Fixture font license.\n');
  write(source, 'LICENSE', 'Fixture project license.\n');
  write(source, 'third_party/NOTICE.txt', 'Fixture dependency notice.\n');
  write(source, 'third_party/LICENSE.txt', 'Fixture dependency license.\n');
  write(source, 'docs/windows-package.md', '# Fixture Windows package guide\n');
  write(build, 'Hilva.exe', pe());
  write(build, 'Microsoft.Web.WebView2.Core.dll', 'fixture managed core');
  write(build, 'Microsoft.Web.WebView2.WinForms.dll', 'fixture managed WinForms');
  write(build, LOADER, pe());
  write(build, 'appcontent/backend-origin.txt', '');
  fs.cpSync(path.join(source, 'assets'), path.join(build, 'appcontent/assets'), { recursive: true });
  // These are intentionally outside the minimum-dependency checks: keep all output.
  write(build, 'Hilva.exe.config', '<configuration>original</configuration>');
  write(build, 'Microsoft.Web.WebView2.Wpf.dll', 'fixture additional managed dependency');
  write(build, 'runtimes/vendor/native/additional.dll', 'fixture additional native dependency');
  return { root, source, build, destination };
}

function stageFixture(f) {
  return stage(f.build, f.destination, COMMIT, f.source);
}

test('stages the complete output in paths with spaces and verifies every manifest hash', t => {
  const f = fixture(t);
  const originalFiles = assertOffline(f.build, f.source);
  const manifest = stageFixture(f);
  assert.equal(manifest.sourceCommit, COMMIT);
  assert.equal(manifest.platform, 'windows-x64');
  assert.equal(manifest.mode, 'offline');
  assert.deepEqual(verify(f.destination, f.source), manifest);
  for (const relative of originalFiles) {
    assert.deepEqual(fs.readFileSync(path.join(f.destination, relative)), fs.readFileSync(path.join(f.build, relative)));
  }
  assert.deepEqual(
    fs.readFileSync(path.join(f.destination, 'README-WINDOWS.md')),
    fs.readFileSync(path.join(f.source, 'docs/windows-package.md'))
  );
  assert.match(fs.readFileSync(path.join(f.destination, 'SOURCE.txt'), 'utf8'), new RegExp(`/tree/${COMMIT}`));
  for (const required of ['LICENSE', 'third_party/NOTICE.txt', 'third_party/LICENSE.txt', 'README-WINDOWS.md', 'SOURCE.txt']) {
    assert.ok(manifest.files.some(file => file.path === required), required);
  }
  assert.ok(!manifest.files.some(file => file.path === MANIFEST));
  for (const file of manifest.files) {
    const bytes = fs.readFileSync(path.join(f.destination, file.path));
    assert.equal(file.size, bytes.length, file.path);
    assert.equal(file.sha256, crypto.createHash('sha256').update(bytes).digest('hex'), file.path);
  }
});

test('refuses missing native and managed dependencies before creating a package', t => {
  for (const relative of [LOADER, 'Microsoft.Web.WebView2.Core.dll']) {
    const f = fixture(t);
    fs.unlinkSync(path.join(f.build, relative));
    assert.throws(() => stageFixture(f), /Missing runtime dependency/);
    assert.equal(fs.existsSync(f.destination), false);
  }
});

test('refuses x86 PE binaries and empty runtime assemblies', t => {
  for (const relative of ['Hilva.exe', LOADER]) {
    const f = fixture(t);
    write(f.build, relative, pe(0x14c));
    assert.throws(() => stageFixture(f), /Expected an x64 Windows PE binary/);
  }
  const f = fixture(t);
  write(f.build, 'Microsoft.Web.WebView2.WinForms.dll', '');
  assert.throws(() => stageFixture(f), /Empty runtime dependency/);
});

test('refuses configured backend origins or a frontend without the offline CSP', t => {
  const backend = fixture(t);
  const url = 'https://fixture-private-project.supabase.co';
  write(backend.build, 'appcontent/backend-origin.txt', url);
  assert.throws(() => stageFixture(backend), error => {
    assert.match(error.message, /empty backend-origin/);
    assert.ok(!error.message.includes(url));
    return true;
  });
  const csp = fixture(t);
  write(csp.build, 'appcontent/assets/index.html', '<title>Hilva</title>');
  assert.throws(() => stageFixture(csp), /offline frontend and CSP/);
});

test('refuses modified, missing or extra frontend assets', t => {
  const changes = [
    f => write(f.build, 'appcontent/assets/ui.js', 'globalThis.fixtureLoaded = false;\n'),
    f => fs.unlinkSync(path.join(f.build, 'appcontent/assets/fonts/OFL.txt')),
    f => write(f.build, 'appcontent/assets/unexpected.js', 'void 0;')
  ];
  for (const change of changes) {
    const f = fixture(t);
    change(f);
    assert.throws(() => stageFixture(f), /(?:asset differs|asset inventory differs)/);
  }
});

test('refuses private files, browser profiles, databases and stale test reports', t => {
  for (const relative of [
    '.env', 'settings.key', 'WebView2/Preferences', 'credentials/service.json',
    'session.bin', 'inventory.db', 'self-test.txt', 'smoke-test.txt'
  ]) {
    const f = fixture(t);
    write(f.build, relative, 'fixture private content');
    assert.throws(() => stageFixture(f), /Private (?:file|directory) is not allowed/, relative);
    assert.equal(fs.existsSync(f.destination), false);
  }
});

test('detects embedded credential values without revealing them in errors', t => {
  const samples = [
    ['sb_publishable_FAKE_PACKAGE_TEST_TOKEN', 'utf8', 'Supabase key'],
    ['sb_secret_FAKE_PACKAGE_TEST_TOKEN', 'utf8', 'Supabase key'],
    ['ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456', 'utf8', 'GitHub token'],
    ['github_pat_FAKE_PACKAGE_TEST_TOKEN_1234567890', 'utf8', 'GitHub token'],
    ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmaXh0dXJlIn0.ZmFrZV9zaWduYXR1cmU', 'utf8', 'JWT credential'],
    ['sk-proj-FAKE_PACKAGE_TEST_TOKEN_1234567890', 'utf8', 'OpenAI key'],
    ['-----BEGIN PRIVATE KEY-----', 'utf8', 'private key'],
    ['sb_secret_FAKE_UTF16_PACKAGE_TEST_TOKEN', 'utf16le', 'Supabase key']
  ];
  for (const [value, encoding, category] of samples) {
    const f = fixture(t);
    write(f.build, 'embedded.dll', Buffer.from(`prefix ${value} suffix`, encoding));
    assert.throws(() => stageFixture(f), error => {
      assert.ok(error.message.includes(category), error.message);
      assert.match(error.message, /embedded\.dll; value withheld/);
      assert.ok(!error.message.includes(value));
      return true;
    });
  }
});

test('rejects directory links in build output and third-party notices', t => {
  for (const location of ['build', 'third_party']) {
    const f = fixture(t);
    const external = path.join(f.root, 'external files');
    write(external, 'payload.txt', 'outside the package source');
    const parent = location === 'build' ? f.build : path.join(f.source, 'third_party');
    // Directory junctions do not require symlink elevation on Windows CI.
    fs.symlinkSync(external, path.join(parent, 'linked-files'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => stageFixture(f), /Links are not allowed/);
  }
});

test('manifest verification catches a same-size modified dependency', t => {
  const f = fixture(t);
  stageFixture(f);
  const filename = path.join(f.destination, 'Hilva.exe.config');
  const original = fs.readFileSync(filename, 'utf8');
  fs.writeFileSync(filename, original.replace('original', 'tampered'));
  assert.equal(fs.statSync(filename).size, Buffer.byteLength(original));
  assert.throws(() => verify(f.destination, f.source), /Package integrity failed: Hilva\.exe\.config/);
});

test('manifest verification rejects added and removed packaged files', t => {
  for (const mode of ['extra', 'missing']) {
    const f = fixture(t);
    stageFixture(f);
    if (mode === 'extra') write(f.destination, 'unlisted.dll', 'unexpected dependency');
    else fs.unlinkSync(path.join(f.destination, 'third_party/NOTICE.txt'));
    assert.throws(() => verify(f.destination, f.source), /file inventory does not match its manifest/);
  }
});

test('manifest verification rejects unsupported metadata and altered hashes', t => {
  for (const mode of ['format', 'hash']) {
    const f = fixture(t);
    stageFixture(f);
    const filename = path.join(f.destination, MANIFEST);
    const manifest = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (mode === 'format') manifest.format = 99;
    else manifest.files.find(file => file.path === 'Hilva.exe.config').sha256 = '0'.repeat(64);
    fs.writeFileSync(filename, JSON.stringify(manifest));
    assert.throws(() => verify(f.destination, f.source), mode === 'format' ? /Invalid package manifest/ : /Package integrity failed/);
  }
});

test('CLI rejects backend environment variables without printing their values', t => {
  const cli = path.resolve(__dirname, '../scripts/package-windows.cjs');
  for (const [name, value] of [
    ['HILVA_SUPABASE_URL', 'https://fixture-private-project.supabase.co'],
    ['HILVA_SUPABASE_KEY', 'sb_publishable_FAKE_ENVIRONMENT_TEST_TOKEN']
  ]) {
    const f = fixture(t);
    const result = spawnSync(process.execPath, [cli, 'stage', f.build, f.destination, COMMIT], {
      env: { ...process.env, HILVA_SUPABASE_URL: '', HILVA_SUPABASE_KEY: '', [name]: value },
      encoding: 'utf8'
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Remove HILVA_SUPABASE_URL and HILVA_SUPABASE_KEY/);
    assert.ok(!(result.stdout + result.stderr).includes(value));
    assert.equal(fs.existsSync(f.destination), false);
  }
});

test('an existing staging destination is never overwritten', t => {
  const f = fixture(t);
  write(f.destination, 'keep.txt', 'existing work must survive');
  assert.throws(() => stageFixture(f), /destination must not already exist/);
  assert.deepEqual(fs.readdirSync(f.destination), ['keep.txt']);
  assert.equal(fs.readFileSync(path.join(f.destination, 'keep.txt'), 'utf8'), 'existing work must survive');
});

test('package metadata cannot overwrite an identically named build file', t => {
  const f = fixture(t);
  write(f.build, 'LICENSE', 'build output with reserved name');
  assert.throws(() => stageFixture(f), /collides with package metadata: LICENSE/);
  assert.equal(fs.existsSync(f.destination), false);
  assert.equal(fs.readFileSync(path.join(f.build, 'LICENSE'), 'utf8'), 'build output with reserved name');
});
