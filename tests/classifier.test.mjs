import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,eligible,displayName,cleanTitle} from '../extension/classifier.js';
const tab=(id,url,title)=>({id,url,title,windowId:1});
test('YouTube always stays together, regardless of topic, subdomain or legacy overrides',()=>{
 const g=classify([tab(1,'https://youtube.com/watch?v=1','React hooks'),tab(2,'https://m.youtube.com/watch?v=2','Balu Brigada - Backseat'),tab(3,'https://youtu.be/123','Cooking pasta')],{'youtube.com':'Music'},'smart',{'https://youtu.be/123':'Mad'});
 assert.equal(g.length,1);assert.equal(g[0].name,'YouTube');assert.equal(g[0].tabs.length,3);
});
test('OneDrive shares and academic tenants are one platform, not document topics',()=>{
 const g=classify([tab(1,'https://onedrive.live.com/123','Holiday photos'),tab(2,'https://erhvervsakademikbh-my.sharepoint.com/personal/user/docs/1','Opgave 5 - OneDrive'),tab(3,'https://1drv.ms/w/abc','SBI 253 styrke.pdf')]);
 assert.equal(g.length,1);assert.equal(g[0].name,'OneDrive');
});
test('Anvisninger main host, edu host, institutional proxy, PDF and duplicate LMS title merge',()=>{
 const g=classify([tab(1,'https://anvisninger.dk/pdf/253.pdf','SBI 253 Styrke.pdf'),tab(2,'https://edu.anvisninger.dk/titles/1','Småhuse'),tab(3,'https://edu-anvisninger-dk.ezproxy.example.dk/titles/2','Småhuse'),tab(4,'https://mit.ek.dk/resources/124','Småhuse'),tab(5,'https://example.org/files/123','SBi-anvisning 230')]);
 assert.equal(g.length,1);assert.equal(g[0].name,'Anvisninger');assert.equal(g[0].tabs.length,5);
});
test('screenshot construction websites and LMS titles form one timber source family',()=>{
 const g=classify([tab(1,'https://traeinfo.dk','Forside | Træinfo'),tab(2,'https://mit.ek.dk/course/resource/123','Træinfo'),tab(3,'https://traeindex-dk.ek.idm.oclc.org/books','TRÆbøger'),tab(4,'https://traeindex-dk.ek.idm.oclc.org/books/78','TRÆ 78 Træbyggeri i brandklasse 1')]);
 assert.equal(g.length,1);assert.equal(g[0].name,'Træ & konstruktion');
});
test('platforms do not absorb unrelated websites with similar titles',()=>{
 const g=classify([tab(1,'https://youtube.com/watch?v=1','Quantum entanglement experiments'),tab(2,'https://example.org/a','Quantum entanglement experiments')]);assert.equal(g.length,2);
});
test('unknown subjects cluster across websites by informative words',()=>{
 const g=classify([tab(1,'https://one.example/a','Quantum entanglement experiments'),tab(2,'https://two.example/b','Quantum entanglement discoveries')]);assert.equal(g.length,1);assert.match(g[0].name,/Quantum/);
});
test('page overrides precede custom domain rules; domain rules include subdomains',()=>{
 const ts=[tab(1,'https://blog.example.com/a','React'),tab(2,'https://blog.example.com/b','Python')];const g=classify(ts,{'example.com':'arbejde'},'smart',{'https://blog.example.com/a':'privat'});assert.deepEqual(new Set(g.map(x=>x.name)),new Set(['Arbejde','Privat']));
});
test('no group name is a raw URL or lowercase hostname',()=>{
 const g=classify([tab(1,'https://sub.example-site.dk','Unknown'),tab(2,'https://ditur.dk/a','Casio G-Shock GMC-2500'),tab(3,'https://m.youtube.com/watch?v=1','Video')]);
 for(const x of g){assert.doesNotMatch(x.name,/https?:|\.dk|\.com/);assert.equal(x.name[0],x.name[0].toUpperCase());}
 assert.equal(displayName('https://www.youtube.com'),'YouTube');assert.equal(displayName('some-domain.dk'),'Some domain');
});
test('exact host boundaries do not mistake impostor websites for platforms',()=>{
 assert.notEqual(classify([tab(1,'https://youtube.com.evil.example/a','Unrelated')])[0].name,'YouTube');
});
test('ignore internal, unsafe and private tabs; malformed unicode does not throw',()=>{
 assert.equal(eligible({url:'javascript:alert(1)'}),false);
 const g=classify([tab(1,'chrome://settings','Settings'),{...tab(2,'https://secret.example','Secret'),incognito:true},tab(3,'https://a.example/%E0%A4%A','<script>alert(1)</script>')]);assert.equal(g.flatMap(x=>x.tabs).length,1);
});

test('local dev servers and IP addresses get readable names, never raw addresses',()=>{
 const g=classify([tab(1,'http://127.0.0.1:5500/index.html','Unknown'),tab(2,'http://localhost:3000/','Unknown'),tab(3,'http://192.168.0.196/admin','Router')]);
 const names=g.map(x=>x.name).sort();assert.deepEqual(names,['Lokal udvikling','Lokalt netværk']);
 assert.equal(g.find(x=>x.name==='Lokal udvikling').tabs.length,2);
 for(const x of g)assert.doesNotMatch(x.name,/\d+\.\d+|localhost/);
});

test('site-name suffixes are ignored when comparing titles', () => {
 assert.equal(cleanTitle('Forside | Træinfo', 'traeinfo.dk'), 'Forside');
 assert.equal(cleanTitle('Småhuse | EK', 'mit.ek.dk'), 'Småhuse');
 assert.equal(cleanTitle('Promise.all() - JavaScript | MDN', 'developer.mozilla.org'), 'Promise.all() – JavaScript – MDN');
 assert.equal(cleanTitle('Just a title', 'x.dk'), 'Just a title');
 // The same document on an LMS with a site suffix still joins its source family.
 const g = classify([tab(1, 'https://edu.anvisninger.dk/titles/1', 'Småhuse'), tab(2, 'https://mit.ek.dk/resources/9', 'Småhuse | EK')]);
 assert.equal(g.length, 1); assert.equal(g[0].name, 'Anvisninger');
});

test('a page opened from a subject tab follows it instead of becoming a lone site group', () => {
 const ts = [tab(1, 'https://stackoverflow.com/q/1', 'javascript promise all order'), tab(2, 'https://developer.mozilla.org/x', 'Array.prototype.sort() JavaScript'),
  { ...tab(3, 'https://random-blog.example/post', 'Some post'), openerTabId: 1 }, { ...tab(4, 'https://youtube.com/watch?v=1', 'Video'), openerTabId: 1 }];
 const g = classify(ts), find = id => g.find(x => x.tabs.some(t => t.id === id)).name;
 assert.equal(find(3), find(1), 'blog follows its opener');
 assert.equal(find(4), 'YouTube', 'platforms keep their own group');
 assert.equal(g.find(x => x.tabs.some(t => t.id === 3)).tabs.find(t => t.id === 3).reason, 'Åbnet fra en fane i gruppen');
});

test('Danish news sites, study systems and cloud storage get the right groups', () => {
 const g = classify([tab(1, 'https://www.theverge.com/a', 'A gadget'), tab(2, 'https://politiken.dk/b', 'Noget'), tab(3, 'https://www.lectio.dk/lectio/1/opgaver', 'Opgaver'),
  tab(4, 'https://mega.nz/file/x', 'Fil'), tab(5, 'https://www.dropbox.com/home', 'Dropbox')]);
 const name = id => g.find(x => x.tabs.some(t => t.id === id)).name;
 assert.equal(name(1), 'Nyheder & samfund'); assert.equal(name(2), 'Nyheder & samfund');
 assert.equal(name(3), 'Studie & opgaver'); assert.equal(name(4), 'MEGA'); assert.equal(name(5), 'Dropbox');
});

test('screenshot regression: OneNote on SharePoint and on onenote.cloud.microsoft land in one "OneNote" group', () => {
 const g = classify([
  tab(1, 'https://erhvervsakademikbenhavn-my.sharepoint.com/personal/jujo1000_stud_ek_dk/_layouts/15/Doc.aspx?sourcedoc={74b855e2-77d9-4e59-a0b5-404ebbd5ce28}&action=edit&wd=target%28New%20Section%201.one%7C63cbc556-4674-41e5-a8f3-a00be1491bbf%2F%29', 'Opgave 5 Ændringer'),
  tab(2, 'https://onenote.cloud.microsoft/notebooks?wdOrigin=APPHOME-WEB.DIRECT%2CAPPHOME-WEB.UNAUTH%2CAPPHOME-WEB.SHELL.SIGNIN', 'OneNote'),
  tab(3, 'https://erhvervsakademikbenhavn-my.sharepoint.com/personal/x/Documents/Rapport.docx', 'Rapport.docx')]);
 const name = id => g.find(x => x.tabs.some(t => t.id === id)).name;
 assert.equal(name(1), 'OneNote'); assert.equal(name(2), 'OneNote');
 assert.equal(name(3), 'OneDrive', 'ordinary files stay in OneDrive');
 assert.ok(!g.some(x => x.name === 'Cloud'));
});

test('group names never come from generic host parts like cloud, app or my', () => {
 assert.equal(displayName('onenote.cloud.microsoft'), 'OneNote');
 assert.equal(displayName('timeedit.cloud.example'), 'Timeedit');
 assert.equal(displayName('schoolname.app'), 'Schoolname');
 assert.equal(displayName('kursus.my.example.dk'), 'Example');
 const g = classify([tab(1, 'https://word.cloud.microsoft/x', 'Doc'), tab(2, 'https://excel.cloud.microsoft/y', 'Ark')]);
 assert.deepEqual(g.map(x => x.name).sort(), ['Excel', 'Word']);
});

test('one address, several apps: the path decides (Jira vs Confluence, Google apps)', () => {
 const g = classify([tab(1, 'https://firma.atlassian.net/browse/ABC-12', 'ABC-12'), tab(2, 'https://firma.atlassian.net/wiki/spaces/X', 'Side'),
  tab(3, 'https://docs.google.com/forms/d/1/edit', 'Spørgeskema'), tab(4, 'https://docs.google.com/document/d/2', 'Noter'),
  tab(5, 'https://classroom.google.com/c/1', 'Klasse'), tab(6, 'https://meet.google.com/abc', 'Møde'), tab(7, 'https://translate.google.com/', 'Oversæt')]);
 const name = id => g.find(x => x.tabs.some(t => t.id === id)).name;
 assert.equal(name(1), 'Jira'); assert.equal(name(2), 'Confluence');
 assert.equal(name(3), 'Google Forms'); assert.equal(name(4), 'Google Drev');
 assert.equal(name(5), 'Google Classroom'); assert.equal(name(6), 'Google Meet'); assert.equal(name(7), 'Google Oversæt');
});

test('shared hosting: each project gets its own readable name instead of the host', () => {
 assert.equal(displayName('tabloom-app.pages.dev'), 'Tabloom app');
 assert.equal(displayName('jxfriis.github.io'), 'Jxfriis');
 assert.equal(displayName('my-shop.vercel.app'), 'My shop');
 const g = classify([tab(1, 'https://alpha-tool.vercel.app/', 'Home'), tab(2, 'https://beta-site.vercel.app/', 'Home')]);
 assert.deepEqual(g.map(x => x.name).sort(), ['Alpha tool', 'Beta site'], 'two vercel sites never merge into "Vercel"');
});
