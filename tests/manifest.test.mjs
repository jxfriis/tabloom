import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';
test('only toolbar click opens UI; no startup, window or session APIs',()=>{
 const m=JSON.parse(fs.readFileSync(new URL('../extension/manifest.json',import.meta.url)));assert.equal(m.action.default_popup,'index.html');
 const s=fs.readFileSync(new URL('../extension/background.js',import.meta.url),'utf8');assert.doesNotMatch(s,/onStartup|chrome\.windows\.|tabs\.create|openPopup|action\.onClicked/);
 const html=fs.readFileSync(new URL('../extension/index.html',import.meta.url),'utf8');assert.doesNotMatch(html,/Sidste session|Afslut session|startup|restore/);
});

