const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'build', 'appcontent');
const url = process.env.HILVA_SUPABASE_URL || '';
const key = process.env.HILVA_SUPABASE_KEY || '';
if (!!url !== !!key) throw Error('Supply both backend URL and publishable key, or neither.');
if (url && !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) throw Error('Expected HTTPS Supabase project URL without trailing slash.');
if (key && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) throw Error('Only a Supabase publishable key is accepted. Never use a secret or service_role key.');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
if (url) {
 const js = path.join(out, 'assets', 'cloud.js');
 fs.writeFileSync(js, fs.readFileSync(js, 'utf8').replace("url:'https://example.invalid',key:''", `url:'${url}',key:'${key}'`));
 const html = path.join(out, 'assets', 'index.html');
 fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace("connect-src 'none'", `connect-src ${url}`));
}
fs.writeFileSync(path.join(out, 'backend-origin.txt'), url);
console.log(url ? 'Assets prepared for authorized backend.' : 'Offline-only assets prepared.');
