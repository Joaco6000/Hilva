// Stage the COMPLETE Windows build, then verify the same files after ZIP extraction.
// No npm packages are needed. This script deliberately accepts offline builds only.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST = 'package-manifest.json';
const REQUIRED = [
  'Hilva.exe',
  'Microsoft.Web.WebView2.Core.dll',
  'Microsoft.Web.WebView2.WinForms.dll',
  'runtimes/win-x64/native/WebView2Loader.dll',
  'appcontent/backend-origin.txt',
  'appcontent/assets/index.html',
  'appcontent/assets/cloud.js'
];
const FORBIDDEN_DIRECTORY = /^(?:\..*|secrets?|credentials?|private|backups?|exports?|local-data|user-data|webview2|ebwebview|node_modules|obj)$/i;
const FORBIDDEN_FILE = /^(?:\..*|session\.bin.*|(?:self-test|smoke-test|startup-error)\.txt|(?:credentials?|secrets?|sessions?|inventory|backup)\.(?:json|xml|txt))$|\.(?:pem|key|pfx|p12|snk|user|suo|sqlite3?|db(?:-wal|-shm)?|log|bak|tmp)$/i;
const TOKEN_PATTERNS = [
  ['Supabase key', /sb_(?:publishable|secret)_[A-Za-z0-9_-]{6,}/],
  ['JWT credential', /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
  ['GitHub token', /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ['OpenAI key', /sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/],
  ['private key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/]
];

function inventory(directory) {
  const files = [];
  const seen = new Set();
  function visit(current, prefix) {
    if (fs.lstatSync(current).isSymbolicLink()) throw Error(`Links are not allowed: ${prefix || '.'}`);
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = path.join(current, entry.name);
      const stat = fs.lstatSync(absolute);
      if (stat.isSymbolicLink()) throw Error(`Links are not allowed: ${relative}`);
      // Reject names that Windows would normalize, alias, or treat as streams.
      if (/[<>:"\\|?*\x00-\x1f]/.test(entry.name) || /[. ]$/.test(entry.name) ||
          /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(entry.name)) {
        throw Error(`Invalid Windows path: ${relative}`);
      }
      const key = relative.toLowerCase();
      if (seen.has(key)) throw Error(`Duplicate Windows path: ${relative}`);
      seen.add(key);
      if (stat.isDirectory()) {
        if (FORBIDDEN_DIRECTORY.test(entry.name)) throw Error(`Private directory is not allowed: ${relative}`);
        visit(absolute, relative);
      } else if (stat.isFile()) {
        if (FORBIDDEN_FILE.test(entry.name)) throw Error(`Private file is not allowed: ${relative}`);
        files.push(relative);
      } else {
        throw Error(`Unsupported file type: ${relative}`);
      }
    }
  }
  visit(directory, '');
  return files.sort();
}

function digest(filename) {
  return crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
}

function assertX64(filename, relative) {
  const bytes = fs.readFileSync(filename);
  const offset = bytes.length >= 64 ? bytes.readUInt32LE(0x3c) : 0;
  if (bytes.toString('ascii', 0, 2) !== 'MZ' || offset < 64 || offset + 6 > bytes.length ||
      bytes.toString('ascii', offset, offset + 4) !== 'PE\0\0' || bytes.readUInt16LE(offset + 4) !== 0x8664) {
    throw Error(`Expected an x64 Windows PE binary: ${relative}`);
  }
}

function assertOffline(directory, sourceRoot = ROOT) {
  const files = inventory(directory);
  for (const relative of REQUIRED) {
    if (!files.includes(relative)) throw Error(`Missing runtime dependency: ${relative}`);
    if (relative !== 'appcontent/backend-origin.txt' && fs.statSync(path.join(directory, relative)).size === 0) {
      throw Error(`Empty runtime dependency: ${relative}`);
    }
  }
  assertX64(path.join(directory, 'Hilva.exe'), 'Hilva.exe');
  assertX64(path.join(directory, REQUIRED[3]), REQUIRED[3]);
  if (fs.readFileSync(path.join(directory, 'appcontent/backend-origin.txt'), 'utf8') !== '') {
    throw Error('Public packages must have an empty backend-origin.txt. Rebuild with no backend configuration.');
  }
  const cloud = fs.readFileSync(path.join(directory, 'appcontent/assets/cloud.js'), 'utf8');
  const html = fs.readFileSync(path.join(directory, 'appcontent/assets/index.html'), 'utf8');
  if (!cloud.includes("url:'https://example.invalid',key:''") || !html.includes("connect-src 'none'")) {
    throw Error('Public package must use the offline frontend and CSP.');
  }
  // A token scan complements, rather than replaces, clean preparation and exact asset comparison.
  for (const relative of files) {
    const bytes = fs.readFileSync(path.join(directory, relative));
    for (const encoding of ['utf8', 'utf16le']) {
      const text = bytes.toString(encoding);
      for (const [category, pattern] of TOKEN_PATTERNS) {
        if (pattern.test(text)) throw Error(`Possible ${category} in ${relative}; value withheld.`);
      }
    }
  }
  const expectedAssets = inventory(path.join(sourceRoot, 'assets'));
  const actualAssets = inventory(path.join(directory, 'appcontent/assets'));
  if (JSON.stringify(expectedAssets) !== JSON.stringify(actualAssets)) throw Error('Packaged asset inventory differs from the offline source.');
  for (const relative of expectedAssets) {
    if (digest(path.join(sourceRoot, 'assets', relative)) !== digest(path.join(directory, 'appcontent/assets', relative))) {
      throw Error(`Packaged asset differs from the offline source: ${relative}`);
    }
  }
  return files;
}

function stage(buildDirectory, destination, commit, sourceRoot = ROOT) {
  if (!/^[0-9a-f]{40}$/i.test(commit || '')) throw Error('A full source commit SHA is required.');
  if (process.env.HILVA_SUPABASE_URL || process.env.HILVA_SUPABASE_KEY) {
    throw Error('Remove HILVA_SUPABASE_URL and HILVA_SUPABASE_KEY before public packaging.');
  }
  if (fs.existsSync(destination)) throw Error('Staging destination must not already exist.');
  const files = assertOffline(buildDirectory, sourceRoot);
  // Reserve names before copying so metadata can never overwrite a build dependency.
  for (const name of ['LICENSE', 'third_party', 'README-WINDOWS.md', 'SOURCE.txt', MANIFEST]) {
    if (fs.readdirSync(buildDirectory).some(entry => entry.toLowerCase() === name.toLowerCase())) {
      throw Error(`Build output collides with package metadata: ${name}`);
    }
  }
  fs.mkdirSync(destination, { recursive: true });
  for (const relative of files) {
    const target = path.join(destination, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(buildDirectory, relative), target, fs.constants.COPYFILE_EXCL);
  }
  fs.copyFileSync(path.join(sourceRoot, 'LICENSE'), path.join(destination, 'LICENSE'));
  // Audit third-party notices before following any filesystem links.
  inventory(path.join(sourceRoot, 'third_party'));
  fs.cpSync(path.join(sourceRoot, 'third_party'), path.join(destination, 'third_party'), { recursive: true });
  fs.copyFileSync(path.join(sourceRoot, 'docs/windows-package.md'), path.join(destination, 'README-WINDOWS.md'));
  fs.writeFileSync(path.join(destination, 'SOURCE.txt'),
    `Hilva source commit: ${commit}\nhttps://github.com/Joaco6000/Hilva/tree/${commit}\n` +
    `Source archive: https://github.com/Joaco6000/Hilva/archive/${commit}.zip\n` +
    'License: AGPL-3.0-only; see LICENSE and third_party/.\n');
  const packagedFiles = assertOffline(destination, sourceRoot);
  const manifest = {
    format: 1, platform: 'windows-x64', mode: 'offline', sourceCommit: commit,
    files: packagedFiles.map(relative => ({
      path: relative,
      size: fs.statSync(path.join(destination, relative)).size,
      sha256: digest(path.join(destination, relative))
    }))
  };
  fs.writeFileSync(path.join(destination, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
  verify(destination, sourceRoot);
  return manifest;
}

function verify(directory, sourceRoot = ROOT) {
  const files = assertOffline(directory, sourceRoot);
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, MANIFEST), 'utf8'));
  if (manifest.format !== 1 || manifest.platform !== 'windows-x64' || manifest.mode !== 'offline' ||
      !/^[0-9a-f]{40}$/i.test(manifest.sourceCommit || '') || !Array.isArray(manifest.files)) {
    throw Error('Invalid package manifest.');
  }
  const expected = manifest.files.map(file => file.path);
  const actual = files.filter(file => file !== MANIFEST);
  if (JSON.stringify(expected) !== JSON.stringify(actual)) throw Error('Package file inventory does not match its manifest.');
  for (const file of manifest.files) {
    if (fs.statSync(path.join(directory, file.path)).size !== file.size ||
        digest(path.join(directory, file.path)) !== file.sha256) throw Error(`Package integrity failed: ${file.path}`);
  }
  return manifest;
}

module.exports = { stage, verify, assertOffline };
if (require.main === module) {
  try {
    const [command, first, second, commit, ...extra] = process.argv.slice(2);
    if (command === 'stage' && first && second && commit && extra.length === 0) {
      const result = stage(path.resolve(first), path.resolve(second), commit);
      console.log(`Staged ${result.files.length} files for Windows x64 (offline).`);
    } else if (command === 'verify' && first && !second) {
      const result = verify(path.resolve(first));
      console.log(`Verified ${result.files.length} packaged files and their SHA-256 hashes.`);
    } else {
      throw Error('Usage: node scripts/package-windows.cjs stage BUILD_DIR DESTINATION COMMIT | verify PACKAGE_DIR');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
