export const COLORS=['blue','purple','cyan','green','yellow','orange','pink','red','grey'];
export function host(url){try{return new URL(url).hostname.replace(/^www\./,'');}catch{return '';}}
export function eligible(t){return /^https?:\/\//i.test(t.url||'')&&!t.incognito;}
const STOP=new Set('the and for with from this that your are how what en et og til med fra som den det der på af at om din dine min mine new tab google search søgning youtube www com org net dk html https home forside side page pdf document untitled welcome official video watch index'.split(' '));
const words=s=>(String(s).toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{2,}/gu)||[]).filter(w=>!STOP.has(w));
function pathOf(t){try{const u=new URL(t.url);return decodeURIComponent(u.pathname)+' '+(u.searchParams.get('q')||'');}catch{return '';}}
const contains=(s,k)=>k.includes(' ')?s.includes(k):words(s).some(w=>w===k||(k.length>=5&&w.startsWith(k)));
const domainIs=(h,d)=>h===d||h.endsWith('.'+d);
const cap=s=>s?s[0].toLocaleUpperCase('da-DK')+s.slice(1):s;
// Titles often end in " | Site", " - YouTube", " – Wikipedia". Those site-name segments
// say nothing about the subject, so they are dropped before comparing documents.
const fold=s=>String(s).toLowerCase().replace(/æ/g,'ae').replace(/ø/g,'oe').replace(/å/g,'aa').replace(/[^a-z0-9]/g,'');
export function cleanTitle(title,domain){
 const t=String(title||'').trim(),parts=t.split(/\s+[|–—·•»:-]\s+/);
 if(parts.length<2)return t;
 const labels=String(domain||'').split('.').slice(0,-1).map(fold).filter(l=>l.length>=2&&l!=='www');
 // Short labels ("ek", "dr") must match exactly; longer ones may be contained ("Træinfo" ~ traeinfo).
 const isSite=p=>{const f=fold(p);return f.length>=2&&f.length<=24&&labels.some(l=>f===l||(f.length>=3&&l.length>=3&&(l.includes(f)||f.includes(l))));};
 const kept=parts.filter(p=>!isSite(p));
 return kept.length?kept.join(' – '):t;
}
const GENERIC=new Set(['cloud','app','apps','web','www','my','m','mobile','online','portal','login','live','office','co','com','net','org','site','pages','home']);
// Domains where every subdomain is someone else's project.
const HOSTED=['github.io','gitlab.io','vercel.app','netlify.app','pages.dev','workers.dev','web.app','firebaseapp.com','herokuapp.com','onrender.com','fly.dev','railway.app','surge.sh','glitch.me','repl.co','replit.app','wordpress.com','blogspot.com','substack.com','medium.com','wixsite.com','squarespace.com','webflow.io','framer.website','gitbook.io','readthedocs.io','carrd.co','super.site'];
const BRANDS={'onenote.cloud.microsoft':'OneNote','onenote.com':'OneNote','github.com':'GitHub','youtube.com':'YouTube','youtu.be':'YouTube','stackoverflow.com':'Stack Overflow','google.com':'Google','notion.so':'Notion','figma.com':'Figma','linkedin.com':'LinkedIn','reddit.com':'Reddit','dr.dk':'DR','tv2.dk':'TV 2','ditur.dk':'Ditur','traeinfo.dk':'TRÆinfo','anvisninger.dk':'Anvisninger','onedrive.live.com':'OneDrive'};
export function displayName(value){
 let s=String(value||'').trim().replace(/^https?:\/\//i,'').replace(/^www\./i,'');
 // Local dev servers and bare IPs never become raw group names.
 if(/^(?:localhost|[\w-]+\.localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\]|::1)(?::\d+)?(?:\/.*)?$/i.test(s))return 'Lokal udvikling';
 if(/^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/.*)?$/.test(s))return 'Lokalt netværk';
 if(/^[\w.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(s)){
  const h=s.split('/')[0].toLowerCase();for(const[d,name]of Object.entries(BRANDS))if(domainIs(h,d))return name;
  // Shared hosting: "tabloom-app.pages.dev" is the project "Tabloom app", not "Pages";
  // two different vercel.app sites must never merge into one "Vercel" group.
  const hosted=HOSTED.find(d=>h.endsWith('.'+d));
  if(hosted){const sub=h.slice(0,-hosted.length-1).split('.').filter(b=>!GENERIC.has(b));if(sub.length)return cap(sub[sub.length-1].replace(/[-_]+/g,' ').slice(0,60));}
  // Use the most specific meaningful label: "onenote.cloud.microsoft" → "Onenote",
  // never generic parts like "cloud", "app", "web" or "my".
  const bits=h.split('.').slice(0,-1).filter(b=>b&&b!=='www');
  let pick=bits[bits.length-1]||h;
  for(let i=bits.length-1;i>=0&&GENERIC.has(bits[i]);i--)pick=bits[i-1]||pick;
  if(GENERIC.has(pick))pick=bits.find(b=>!GENERIC.has(b))||pick;
  s=pick.replace(/[-_]+/g,' ');
 }
 return cap(s.slice(0,60))||'Andre faner';
}
// OneNote notebooks live on SharePoint/OneDrive as Doc.aspx?…wd=target(Section.one|…)
// or …/Notebooks/…; recognise them by the .one file or "OneNote" in the address/title.
const OFFICE_HOSTS=['sharepoint.com','onedrive.live.com','1drv.ms','officeapps.live.com','onedrive.com'];
function isOneNoteDoc(domain,url,title){
 if(!OFFICE_HOSTS.some(d=>domainIs(domain,d)))return false;
 let u=String(url||'');try{u=decodeURIComponent(u);}catch{}
 return /\.one(?![a-z0-9])/i.test(u)||/onenote|\/notebooks\//i.test(u)||/\bonenote\b/i.test(String(title||''));
}
// One address, several apps: the app is decided by the path (or file type), not the
// host alone – the same mistake as OneNote-on-SharePoint, generalised.
const APPS=[
 ['OneNote','purple',(d,u,p,t)=>isOneNoteDoc(d,u,t)],
 ['Jira','blue',(d,u,p)=>domainIs(d,'atlassian.net')&&/^\/(browse|jira|projects|issues|secure)\b/i.test(p)],
 ['Confluence','blue',(d,u,p)=>domainIs(d,'atlassian.net')&&/^\/wiki\b/i.test(p)],
 ['Google Forms','purple',(d,u,p)=>(domainIs(d,'docs.google.com')&&/^\/forms\b/.test(p))||domainIs(d,'forms.gle')],
 ['Google Classroom','green',d=>domainIs(d,'classroom.google.com')],
 ['Google Meet','green',d=>domainIs(d,'meet.google.com')],
 ['Google Keep','yellow',d=>domainIs(d,'keep.google.com')],
 ['Google Fotos','yellow',d=>domainIs(d,'photos.google.com')],
 ['Google Oversæt','blue',d=>domainIs(d,'translate.google.com')||domainIs(d,'translate.google.dk')],
 ['Google Scholar','blue',d=>domainIs(d,'scholar.google.com')||domainIs(d,'scholar.google.dk')],
 ['iCloud','grey',d=>domainIs(d,'icloud.com')]
];
export function ownHost(domain){const d=HOSTED.find(x=>domain.endsWith('.'+x));return d?domain.slice(0,-d.length-1):domain;}
function appOf(domain,url,title){
 let path='';try{path=new URL(url).pathname;}catch{}
 return APPS.find(([, ,test])=>test(domain,url,path,title))||null;
}
// Stable platform identities outrank document subject and manual page overrides.
const PLATFORMS=[
 ['YouTube','red',['youtube.com','youtu.be','youtube-nocookie.com']],
 // Microsoft 365 apps get their own groups; plain files on SharePoint/OneDrive stay "OneDrive".
 ['OneNote','purple',['onenote.cloud.microsoft','onenote.com','onenote.officeapps.live.com']],
 ['Word','blue',['word.cloud.microsoft']],['Excel','green',['excel.cloud.microsoft']],['PowerPoint','orange',['powerpoint.cloud.microsoft']],
 ['Microsoft 365','blue',['m365.cloud.microsoft','microsoft365.com','office.com']],
 ['OneDrive','blue',['onedrive.com','onedrive.live.com','1drv.ms','sharepoint.com']],
 ['Google Drev','blue',['drive.google.com','docs.google.com','sheets.google.com','slides.google.com']],
 ['Gmail','red',['mail.google.com']],['Outlook','blue',['outlook.live.com','outlook.office.com','outlook.office365.com','outlook.cloud.microsoft']],
 ['Notion','grey',['notion.so','notion.site']],['GitHub','purple',['github.com']],['Figma','purple',['figma.com']],
 ['ChatGPT','green',['chatgpt.com','chat.openai.com']],['Netflix','red',['netflix.com']],['Spotify','green',['spotify.com']],
 ['LinkedIn','blue',['linkedin.com']],['Reddit','orange',['reddit.com']],['Facebook','blue',['facebook.com']],
 ['Instagram','pink',['instagram.com']],['Discord','purple',['discord.com']],['Twitch','purple',['twitch.tv']],
 // Tools and apps you keep returning to (AI assistants, chat, calendars, design).
 ['Gemini','blue',['gemini.google.com','aistudio.google.com']],['Claude','orange',['claude.ai']],['Perplexity','cyan',['perplexity.ai']],
 ['Copilot','blue',['copilot.microsoft.com']],['Telegram','cyan',['web.telegram.org','telegram.org']],['WhatsApp','green',['web.whatsapp.com','whatsapp.com']],
 ['Messenger','blue',['messenger.com']],['X','grey',['x.com','twitter.com']],['Slack','purple',['slack.com']],['Microsoft Teams','purple',['teams.microsoft.com','teams.live.com','teams.cloud.microsoft']],
 ['Canva','cyan',['canva.com']],['Google Kalender','blue',['calendar.google.com']],['Google Maps','green',['maps.google.com']],
 ['MEGA','red',['mega.nz','mega.io']],['Dropbox','blue',['dropbox.com']]
];
const SOURCES=[
 ['Anvisninger','purple',['anvisninger.dk','sbi.dk'], /\b(?:sbi|sbi-anvisning|sbi anvisning|build anvisning|anvisning(?:er)?)\b/i],
 ['Træ & konstruktion','orange',['traeinfo.dk','trae.dk'],/\b(?:træinfo|træbøger|træbog|træ\s*\d{2,3}\b|traeinfo|traebog)/i],
 ['Ure & accessories','yellow',['ditur.dk','chrono24.dk','chrono24.com'],null],
 ['Økonomi','green',['nordnet.dk','saxobank.com'],null],
 ['Nyheder & samfund','red',['dr.dk','tv2.dk','reuters.com','theverge.com','politiken.dk','berlingske.dk','jp.dk','information.dk','zetland.dk','bt.dk','ekstrabladet.dk','ing.dk','version2.dk','bbc.com','bbc.co.uk','nytimes.com','theguardian.com','altinget.dk','finans.dk','borsen.dk'],null],
 // School/study systems: assignments, schedules, course pages.
 ['Studie & opgaver','cyan',['lectio.dk','itslearning.com','studienet.dk','eksamen.dk','instructure.com','brightspace.com','studieportal.dk'],null]
];
export const TOPICS=[
 ['Træ & konstruktion','orange',['træbyggeri','trækonstruktion','træbøger','træbog','traebog','traeinfo','træinfo','timber','limtræ','spær','bindingsværk']],
 ['Byggeri & arkitektur','orange',['byggeri','byggeteknik','bygnings','bygningsreglement','br18','småhuse','bæreevne','beton','isolering','konstruktion','architecture','arkitektur']],
 ['Ure & accessories','yellow',['casio','g-shock','rolex','seiko','armbåndsur','wristwatch','watches']],
 ['Kode & teknologi','blue',['stackoverflow','developer','programming','javascript','typescript','python','react','nextjs','npm','coding','api','database','software','docker','vercel']],
 ['Design & inspiration','pink',['dribbble','behance','pinterest','typography','ux','ui','indretning','interior','branding','graphic design']],
 ['Studie & opgaver','cyan',['opgave','assignment','aflevering','undervisning','eksamen','semester','pensum','moodle','itslearning','studie','lecture']],
 ['Arbejde & projekter','blue',['asana','trello','linear','slack','teams','project','projekt','workspace','meeting','møde','jira']],
 ['Shopping','yellow',['amazon','zalando','ebay','etsy','pricerunner','shopping','kurv','elgiganten']],
 ['Rejser & steder','cyan',['booking','airbnb','tripadvisor','skyscanner','flight','hotel','rejse','ferie','travel','destination']],
 ['Økonomi','green',['finance','invest','aktier','stock','økonomi','budget','bank','pension','boliglån']],
 ['Nyheder & samfund','red',['nyheder','news','politics','politik','bbc','nytimes','theguardian','politiken','berlingske']],
 ['Læring & research','cyan',['wikipedia','arxiv','scholar','research','study','course','kursus','learn','tutorial','uddannelse','videnskab']],
 ['Mad & hverdag','green',['recipe','opskrift','cooking','fitness','træning','sundhed','health']]
];
function matchingRule(domain,rules){return Object.entries(rules).filter(([d])=>domainIs(domain,host(d.includes('://')?d:'https://'+d))).sort((a,b)=>b[0].length-a[0].length)[0]?.[1];}
function colorFor(name){return COLORS[[...name].reduce((n,c)=>n+c.codePointAt(0),0)%COLORS.length];}
export function classify(tabs,rules={},mode='smart',urlRules={}){
 const usable=tabs.filter(eligible),docs=usable.map(t=>words(`${cleanTitle(t.title,host(t.url))} ${pathOf(t)}`)),df=new Map();
 for(const ws of docs)for(const w of new Set(ws))df.set(w,(df.get(w)||0)+1);
 const assigned=usable.map(t=>{
  const domain=host(t.url),title=t.title||'',path=pathOf(t),body=`${title} ${path}`.toLowerCase();
  // A OneNote notebook opened through SharePoint/OneDrive is OneNote, not a file in OneDrive.
  const platform=appOf(domain,t.url,title)||PLATFORMS.find(([, ,domains])=>domains.some(d=>domainIs(domain,d)));
  if(platform)return {t,name:platform[0],color:platform[1],why:'Samme platform',fixed:true};
  const source=SOURCES.find(([, ,domains,pattern])=>domains.some(d=>domainIs(domain,d)||domain.includes(d.replaceAll('.','-')+'.'))||pattern?.test(body));
  if(source)return {t,name:source[0],color:source[1],why:source[0]==='Anvisninger'?'Anvisninger · web og PDF':'Faglig kilde eller dokumenttitel',fixed:true};
  const manual=urlRules[t.url]||matchingRule(domain,rules);
  if(manual)return {t,name:displayName(manual),color:colorFor(manual),why:'Dit valg',fixed:true};
  if(mode==='domain')return {t,name:displayName(domain),color:colorFor(domain),why:'Samme website',fixed:true};
  // A shared hosting suffix ('vercel.app', 'github.io') says nothing about the subject.
  const hostWords=ownHost(domain);
  const scored=TOPICS.map(([name,color,keys])=>({name,color,score:keys.reduce((n,k)=>n+(contains(title.toLowerCase(),k)?4:0)+(contains(path.toLowerCase(),k)?1.5:0)+(contains(hostWords,k)?2:0),0)})).sort((a,b)=>b.score-a.score);
  if(scored[0].score>=2)return {t,...scored[0],why:'Sidens titel og emne',fixed:false};
  return {t,name:null,color:'grey',why:'',fixed:false};
 });
 // An LMS or a downloaded document can carry the same title as its original source.
 // Exact informative titles inherit the source family, even if the host is unrelated.
 for(const a of assigned)if(!a.fixed){
  const same=t=>words(cleanTitle(t.title,host(t.url))).join(' ');
  const title=same(a.t);
  const original=title.length>=6&&assigned.find(b=>b!==a&&b.fixed&&b.why!=='Samme platform'&&b.why!=='Dit valg'&&same(b.t)===title);
  if(original)Object.assign(a,{name:original.name,color:original.color,why:'Samme dokument som den faglige kilde',fixed:true});
 }
 const vector=ws=>{const m=new Map();for(const w of ws)m.set(w,(m.get(w)||0)+1);for(const[w,n]of m)m.set(w,(1+Math.log(n))*(1+Math.log((usable.length+1)/((df.get(w)||0)+1))));return m;};
 const vectors=docs.map(vector),similar=(i,j)=>{let dot=0,a=0,b=0;for(const[w,n]of vectors[i]){a+=n*n;dot+=n*(vectors[j].get(w)||0);}for(const n of vectors[j].values())b+=n*n;return dot/Math.sqrt(a*b||1);};
 // Unknown pages may join an inferred subject, never a platform or source family.
 for(let i=0;i<assigned.length;i++){
  if(assigned[i].name)continue;let best=-1,score=0;
  for(let j=0;j<assigned.length;j++)if(j!==i&&assigned[j].name&&!assigned[j].fixed){const shared=[...new Set(docs[i])].filter(w=>docs[j].includes(w));const s=similar(i,j);if(shared.length>=2&&s>=.34&&s>score){best=j;score=s;}}
  if(best>=0)Object.assign(assigned[i],{name:assigned[best].name,color:assigned[best].color,why:'Fælles dokumentemne'});
 }
 const unknown=[];
 for(let i=0;i<assigned.length;i++)if(!assigned[i].name){const cluster=unknown.find(c=>c.every(j=>similar(i,j)>=.30&&[...new Set(docs[i])].filter(w=>docs[j].includes(w)).length>=2));if(cluster)cluster.push(i);else unknown.push([i]);}
 for(const c of unknown)if(c.length>1){const common=[...new Set(docs[c[0]])].filter(w=>c.every(i=>docs[i].includes(w))).sort((a,b)=>(df.get(a)||0)-(df.get(b)||0));if(common.length>=2){const name=common.slice(0,2).map(cap).join(' · ');for(const i of c)Object.assign(assigned[i],{name,color:colorFor(name),why:'Fælles ord i dokumenttitler'});}}
 // A page you opened from a tab in a subject/source group belongs to that task –
 // unless the page itself is a known platform or has its own clear subject.
 const byId=new Map(assigned.map(a=>[a.t.id,a]));
 for(let pass=0;pass<3;pass++)for(const a of assigned){
  if(a.name||!Number.isInteger(a.t.openerTabId))continue;
  const parent=byId.get(a.t.openerTabId);
  if(parent?.name&&parent.why!=='Samme platform'&&parent.why!=='Samme website'&&parent.why!=='Dit valg')Object.assign(a,{name:parent.name,color:parent.color,why:'Åbnet fra en fane i gruppen'});
 }
 for(const a of assigned)if(!a.name){const domain=host(a.t.url),name=displayName(domain);for(const x of assigned.filter(x=>!x.name&&host(x.t.url)===domain))Object.assign(x,{name,color:colorFor(name),why:'Samme website'});}
 const groups=new Map();
 for(const a of assigned){if(!groups.has(a.name))groups.set(a.name,{id:a.name,name:a.name,color:a.color,tabs:[],reason:a.why});groups.get(a.name).tabs.push({...a.t,reason:a.why});}
 return [...groups.values()].sort((a,b)=>b.tabs.length-a.tabs.length||a.name.localeCompare(b.name,'da'));
}
