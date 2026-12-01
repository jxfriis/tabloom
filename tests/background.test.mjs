import test from'node:test';import assert from'node:assert/strict';
const event=()=>({listeners:[],addListener(fn){this.listeners.push(fn);}});
let syncStore={},store={},tabs=[],removed=[],grouped=[],chromeGroups=[],groupUpdates=[],badge=null,badgeColor=null;
globalThis.chrome={storage:{onChanged:event(),sync:{async get(){return structuredClone(syncStore);},async set(v){Object.assign(syncStore,structuredClone(v));},async remove(keys){for(const k of [keys].flat())delete syncStore[k];}},local:{async get(){return structuredClone(store);},async set(v){Object.assign(store,structuredClone(v));},async remove(keys){for(const k of keys)delete store[k];}}},tabs:{async query(){return structuredClone(tabs);},async remove(id){const list=[id].flat();if(list.some(x=>!tabs.some(t=>t.id===x)))throw Error('No tab with id');for(const x of list){removed.push(x);tabs=tabs.filter(t=>t.id!==x);}},async group(g){grouped.push(g);const id=g.groupId??100+grouped.length;for(const t of tabs)if(g.tabIds.includes(t.id))t.groupId=id;if(g.groupId==null)chromeGroups.push({id,windowId:tabs.find(t=>g.tabIds.includes(t.id))?.windowId??1,title:''});return id;},onCreated:event(),onUpdated:event(),onRemoved:event(),onActivated:event()},tabGroups:{TAB_GROUP_ID_NONE:-1,async update(id,p){groupUpdates.push([id,p]);const g=chromeGroups.find(x=>x.id===id);if(g&&p.title)g.title=p.title;},async query(){return structuredClone(chromeGroups);}},action:{async setBadgeText(o){badge=o.text;},async setBadgeBackgroundColor(o){badgeColor=o.color;},async setBadgeTextColor(){},async setTitle(){}},runtime:{onMessage:event(),onInstalled:event()},alarms:{create(){},async get(){},async clear(){},onAlarm:event()}};
const bg=await import('../extension/background.js');
const message=m=>new Promise(resolve=>chrome.runtime.onMessage.listeners[0](m,{},resolve));
const tab=(id,url,extra={})=>({id,url,title:'Test',windowId:1,...extra});
function reset(){syncStore={};store={};tabs=[];removed=[];grouped=[];chromeGroups=[];groupUpdates=[];}
test('close acts only on selected live web tabs; leaves every other tab alone',async()=>{
 reset();tabs=[tab(1,'https://youtube.com/1'),tab(2,'https://youtube.com/2'),tab(3,'https://example.com')];const r=await message({type:'CLOSE',ids:[2]});assert.equal(r.ok,true);assert.equal(r.data.closed,1);assert.deepEqual(removed,[2]);assert.deepEqual(tabs.map(t=>t.id),[1,3]);
});
test('close ignores duplicates, stale IDs, strings, internal and incognito tabs',async()=>{
 reset();tabs=[tab(1,'https://example.com'),tab(2,'chrome://settings'),tab(3,'https://private.example',{incognito:true})];const r=await message({type:'CLOSE',ids:[1,1,99,2,3,'1']});assert.equal(r.data.closed,1);assert.deepEqual(removed,[1]);
});
test('empty selection never closes anything',async()=>{reset();tabs=[tab(1,'https://example.com')];const r=await message({type:'CLOSE',ids:[]});assert.equal(r.data.closed,0);assert.deepEqual(removed,[]);});
test('pinned tab only closes when explicitly selected',async()=>{reset();tabs=[tab(1,'https://example.com',{pinned:true}),tab(2,'https://other.example')];await message({type:'CLOSE',ids:[2]});assert.ok(tabs.some(t=>t.id===1));await message({type:'CLOSE',ids:[1]});assert.deepEqual(removed,[2,1]);});
test('grouping preserves pinned tabs and uses current window IDs',async()=>{reset();tabs=[tab(1,'https://example.com',{pinned:true}),tab(2,'https://other.example',{windowId:2})];await message({type:'GROUP',groups:[{name:'Test',color:'blue',tabs:[{id:1,windowId:9},{id:2,windowId:9}]}]});assert.deepEqual(grouped,[{tabIds:[2]}]);});
test('update removes old session state while preserving classification rules',async()=>{reset();store={settings:{startup:true,auto:true,rules:{'example.com':'Test'}},session:{},previous:{},plan:{},awaitingWindow:true};await chrome.runtime.onInstalled.listeners[0]();assert.deepEqual(store,{settings:{mode:'smart',auto:true,autoMode:'now',suggest:true,rules:{'example.com':'Test'},urlRules:{},syncMode:'local'}});});
test('removed session actions cannot close windows or restore tabs',async()=>{reset();for(const type of ['FINISH','RESTORE','SAVE','DISMISS'])assert.equal((await message({type})).ok,false);assert.deepEqual(removed,[]);});


test('close removes all selected tabs in one call and reports snapshots for undo',async()=>{reset();tabs=[tab(1,'https://youtube.com/1',{index:0}),tab(2,'https://youtube.com/2',{index:1,active:true}),tab(3,'https://example.com',{index:2})];const r=await message({type:'CLOSE',ids:[2,1]});assert.equal(r.data.closed,2);assert.equal(r.data.failed,0);assert.deepEqual(removed,[1,2],'active tab is closed last');assert.deepEqual(r.data.tabs.map(t=>t.url),['https://youtube.com/1','https://youtube.com/2']);assert.equal(r.data.tabs[0].group,'YouTube');});
test('a tab vanishing mid-close does not stop the remaining tabs',async()=>{reset();tabs=[tab(1,'https://a.example'),tab(2,'https://b.example')];const orig=chrome.tabs.query;let first=true;chrome.tabs.query=async()=>{const r=structuredClone(tabs);if(first){first=false;tabs=tabs.filter(t=>t.id!==1);}return r;};try{const r=await message({type:'CLOSE',ids:[1,2]});assert.equal(r.ok,true);assert.ok(removed.includes(2));assert.equal(tabs.length,0);}finally{chrome.tabs.query=orig;}});
test('closing in Tabloom teaches the group; keep and undo teach the opposite',async()=>{reset();const old=Date.now()-5*3600e3;tabs=[tab(1,'https://youtube.com/1',{lastAccessed:old})];await message({type:'CLOSE',ids:[1],accepted:['YouTube']});let g=store.patterns.groups.YouTube;assert.equal(Math.round(g.closes),1);assert.equal(Math.round(g.accepted),1);assert.ok(Math.abs(g.idleAtClose-300)<2);await message({type:'UNDO',groups:['YouTube']});g=store.patterns.groups.YouTube;assert.equal(Math.round(g.closes),0);assert.equal(Math.round(g.kept),1);assert.ok(store.patterns.snooze['group:YouTube']>Date.now());await message({type:'KEEP',key:'dupes'});assert.ok(store.patterns.snooze.dupes>Date.now());await message({type:'FORGET'});assert.deepEqual(store.patterns.groups,{});});
test('GET counts every tab per window, including internal pages, but lists only web tabs',async()=>{reset();tabs=[tab(1,'https://a.example'),tab(2,'chrome://newtab',{}),tab(3,'https://b.example',{windowId:2})];const r=await message({type:'GET'});assert.deepEqual(r.data.windowTabs,{1:2,2:1});assert.deepEqual(r.data.tabs.map(t=>t.id),[1,3]);});
test('activating a tab records a use of its group',async()=>{reset();tabs=[tab(1,'https://github.com/x')];chrome.tabs.onActivated.listeners[0]({tabId:1,windowId:1});await message({type:'GET'});assert.equal(Math.round(store.patterns.groups.GitHub.uses),1);});
test('closing one tab of a larger group counts as a close but does not teach idle time',async()=>{reset();const old=Date.now()-2*3600e3;tabs=[tab(1,'https://github.com/a',{lastAccessed:old}),tab(2,'https://github.com/b',{lastAccessed:old})];await message({type:'CLOSE',ids:[1]});const g=store.patterns.groups.GitHub;assert.equal(Math.round(g.closes),1);assert.equal(g.idleAtClose,null);});
test('Behold then Fortryd restores the suggestion and unlearns it; Behold alone is learned',async()=>{reset();const old=Date.now()-30*3600e3;tabs=[tab(1,'https://shop.example/a',{lastAccessed:old,title:'shopping'})];
 await message({type:'GET'});const before=structuredClone(store.patterns?.model?.w||{});
 await message({type:'KEEP',key:'group:Shopping',group:'Shopping'});
 assert.ok(store.patterns.snooze['group:Shopping']>Date.now());assert.ok(store.patterns.groups.Shopping.kept>0);
 const r=await message({type:'UNKEEP',key:'group:Shopping'});assert.equal(r.data,true);
 assert.equal(store.patterns.snooze['group:Shopping'],undefined);assert.equal(store.patterns.groups.Shopping,undefined);
 for(const[k,v]of Object.entries(store.patterns.model.w))if(!k.startsWith('g:'))assert.ok(Math.abs(v-(before[k]??v))<1e-9,k);
 assert.ok(Math.abs(store.patterns.model.w['g:Shopping']||0)<1e-9);
 await message({type:'KEEP',key:'group:Shopping',group:'Shopping'});assert.ok(store.patterns.groups.Shopping.kept>0,'second Behold sticks');
 assert.equal((await message({type:'UNKEEP',key:'group:Other'})).data,'partial','wrong key only lifts that snooze');});
test('Fortryd after Behold restores the model exactly, including how much it has seen',async()=>{reset();const old=Date.now()-30*3600e3;tabs=[tab(1,'https://shop.example/a',{lastAccessed:old,title:'shopping'})];
 await message({type:'GET'});await message({type:'KEEP',key:'group:Shopping',group:'Shopping'});await message({type:'UNKEEP',key:'group:Shopping'});
 const before=structuredClone(store.patterns.model);
 await message({type:'KEEP',key:'group:Shopping',group:'Shopping'});assert.ok(Math.abs((store.patterns.model.w['g:Shopping']||0)-(before.w['g:Shopping']||0))>1e-6,'Behold teaches the group');assert.equal(store.patterns.model.n,before.n,'Behold is not general experience');
 assert.equal((await message({type:'UNKEEP',key:'group:Shopping'})).data,true);
 assert.equal(store.patterns.model.n,before.n);assert.equal(store.patterns.model.acc,before.acc);
 for(const[k,v]of Object.entries(before.w))assert.ok(Math.abs(store.patterns.model.w[k]-v)<1e-9,k);
 assert.equal(store.patterns.snooze['group:Shopping'],undefined);
 // Nothing recorded to undo: the suggestion still comes back.
 store.patterns.snooze['group:Other']=Date.now()+1e7;assert.equal((await message({type:'UNKEEP',key:'group:Other'})).data,'partial');assert.equal(store.patterns.snooze['group:Other'],undefined);});

const T=(id,url,title,extra={})=>({id,url,title,windowId:1,groupId:-1,status:'complete',...extra});
test('auto-grouping is off by default and never runs then',async()=>{reset();tabs=[T(1,'https://youtube.com/1','a'),T(2,'https://youtube.com/2','b')];assert.equal(await bg.autoGroup(),0);assert.deepEqual(grouped,[]);});
test('auto-grouping only groups new ungrouped tabs; existing groups, pinned and the active tab are left alone',async()=>{reset();store={settings:{autoMode:'30'}};
 chromeGroups=[{id:7,windowId:1,title:'Mine ting'}];
 tabs=[T(1,'https://youtube.com/1','a',{groupId:7}),T(2,'https://youtube.com/2','b'),T(3,'https://youtube.com/3','c'),T(4,'https://youtube.com/4','d',{pinned:true}),T(5,'https://youtube.com/5','e',{active:true}),T(6,'https://youtube.com/6','f',{status:'loading'})];
 const n=await bg.autoGroup();assert.equal(n,2);assert.deepEqual(grouped,[{tabIds:[2,3]}],'tab 1 stays in the user group, 4/5/6 untouched');
 assert.equal(tabs.find(t=>t.id===1).groupId,7);assert.equal(groupUpdates[0][1].title,'YouTube');assert.equal(groupUpdates[0][1].collapsed,false);});
test('a new tab joins a matching group the user already has (by title or by its tabs)',async()=>{reset();store={settings:{autoMode:'now'}};
 chromeGroups=[{id:9,windowId:1,title:'YouTube'},{id:12,windowId:1,title:'Ting jeg koder'}];
 tabs=[T(1,'https://youtube.com/1','a',{groupId:9}),T(2,'https://github.com/a','x',{groupId:12}),T(3,'https://github.com/b','y',{groupId:12}),T(4,'https://youtube.com/2','b'),T(5,'https://github.com/c','z')];
 await bg.autoGroup();assert.deepEqual(grouped,[{groupId:9,tabIds:[4]},{groupId:12,tabIds:[5]}]);assert.equal(groupUpdates.length,0,'user group names and colours untouched');});
test('a single new tab with no matching group is not put in a group of one',async()=>{reset();store={settings:{autoMode:'now'}};tabs=[T(1,'https://github.com/a','x')];assert.equal(await bg.autoGroup(),0);});
test('a tab you pull out of an auto-made group is never regrouped',async()=>{reset();store={settings:{autoMode:'now'}};tabs=[T(1,'https://youtube.com/1','a'),T(2,'https://youtube.com/2','b')];
 await bg.autoGroup();assert.equal(grouped.length,1);
 tabs[0].groupId=-1;tabs.push(T(3,'https://youtube.com/3','c'));await bg.autoGroup();
 assert.ok(!grouped.slice(1).some(g=>g.tabIds.includes(1)),'tab 1 left alone');assert.ok(grouped.slice(1).some(g=>g.tabIds.includes(3)),'new tab 3 joins');});
test('choosing an interval saves it and groups new tabs right away',async()=>{reset();tabs=[T(1,'https://youtube.com/1','a'),T(2,'https://youtube.com/2','b')];
 await message({type:'SETTINGS',patch:{autoMode:'60'}});assert.equal(store.settings.autoMode,'60');assert.equal(store.settings.auto,true);assert.equal(grouped.length,1);
 await message({type:'SETTINGS',patch:{autoMode:'nonsense'}});assert.equal(store.settings.autoMode,'off');});
test('your examples: one new SBI anvisning joins "Anvisninger", a new YouTube tab you are watching joins "YouTube"',async()=>{reset();store={settings:{autoMode:'now'}};
 chromeGroups=[{id:21,windowId:1,title:'Anvisninger'},{id:22,windowId:1,title:'YouTube'}];
 tabs=[T(1,'https://anvisninger.dk/pdf/253.pdf','SBI 253',{groupId:21}),T(2,'https://youtube.com/watch?v=1','a',{groupId:22}),
  T(3,'https://edu.anvisninger.dk/titles/9','SBI-anvisning 271'),T(4,'https://youtube.com/watch?v=2','ny video',{active:true})];
 await bg.autoGroup();assert.deepEqual(grouped,[{groupId:21,tabIds:[3]},{groupId:22,tabIds:[4]}]);
 // …but the active tab alone never starts a new group.
 reset();store={settings:{autoMode:'now'}};tabs=[T(1,'https://github.com/a','x',{active:true}),T(2,'https://github.com/b','y')];
 await bg.autoGroup();assert.deepEqual(grouped,[]);});
test('Fortryd removes the undone close from the guess log; Behold+Fortryd restores the log',async()=>{reset();const old=Date.now()-30*3600e3;tabs=[tab(1,'https://shop.example/a',{lastAccessed:old,title:'shopping'})];
 await message({type:'CLOSE',ids:[1],accepted:['Shopping']});assert.equal(store.patterns.model.log.length,1);
 await message({type:'UNDO',groups:['Shopping']});assert.equal(store.patterns.model.log.length,0);
 tabs=[tab(2,'https://shop.example/b',{lastAccessed:old,title:'shopping'})];
 await message({type:'KEEP',key:'group:Shopping',group:'Shopping'});assert.equal(store.patterns.model.log.length,1);
 await message({type:'UNKEEP',key:'group:Shopping'});assert.equal(store.patterns.model.log.length,0);});
test('repair: tabs Tabloom itself filed wrongly (OneNote under "Cloud") move to the right group; your own groups stay',async()=>{reset();store={settings:{autoMode:'now'},autoGrouped:[1,2,4],autoTitles:{31:'Cloud',32:'OneDrive',34:'YouTube'}};
 chromeGroups=[{id:31,windowId:1,title:'Cloud'},{id:32,windowId:1,title:'OneDrive'},{id:33,windowId:1,title:'Mine noter'}];
 tabs=[T(1,'https://onenote.cloud.microsoft/notebooks','OneNote',{groupId:31}),T(2,'https://x-my.sharepoint.com/_layouts/15/Doc.aspx?wd=target%28New%20Section%201.one%7Cabc%29','Opgave 5',{groupId:32}),
  T(3,'https://onenote.cloud.microsoft/n/2','OneNote 2',{groupId:33}),T(4,'https://youtube.com/watch?v=9','v',{groupId:35})];chromeGroups.push({id:35,windowId:1,title:'Musik'});
 await bg.autoGroup();
 assert.deepEqual(grouped,[{tabIds:[1,2]}],'both OneNote tabs Tabloom made are regrouped; tab 3 in your own group is not');
 assert.equal(groupUpdates[0][1].title,'OneNote');});
test('green badge shows the number of suggestions, and disappears when there are none or suggestions are off',async()=>{reset();const H=3600e3;
 tabs=[T(1,'https://amazon.de/x','USB-C hub - shopping',{lastAccessed:Date.now()-30*H}),T(2,'https://booking.com/h','Hotel i Rom',{lastAccessed:Date.now()-40*H})];
 assert.equal(await bg.updateBadge(),2);assert.equal(badge,'2');assert.equal(badgeColor,'#5fb37d');
 tabs=[T(1,'https://github.com/a','x',{lastAccessed:Date.now()-60e3})];assert.equal(await bg.updateBadge(),0);assert.equal(badge,'');
 tabs=[T(1,'https://amazon.de/x','USB-C hub - shopping',{lastAccessed:Date.now()-30*H})];store={settings:{suggest:false}};assert.equal(await bg.updateBadge(),0);assert.equal(badge,'');});
test('sync: choosing "Synkroniseret" shares this PC\x27s learning and merges what the other PC shared',async()=>{reset();
 const {buildSnapshot}=await import('../extension/sync.js');const {emptyPatterns,recordClose}=await import('../extension/patterns.js');
 const other=emptyPatterns();recordClose(other,'Shopping',{now:Date.now(),idleMin:60});other.model.hits=5;
 syncStore=buildSnapshot(other,{suggest:true,autoMode:'60',rules:{},urlRules:{}},'laptop');
 store={patterns:{groups:{GitHub:{uses:3,closes:0,accepted:0,kept:1,updated:Date.now(),lastUse:Date.now()}},snooze:{}}};
 await message({type:'SETTINGS',patch:{syncMode:'sync'}});
 assert.equal(store.settings.syncMode,'sync');assert.ok(store.patterns.groups.Shopping,'got the laptop\x27s group');assert.ok(store.patterns.groups.GitHub,'kept our own group');
 assert.equal(store.settings.autoMode,'60','laptop settings arrive');assert.equal(store.patterns.model.hits,5);
 assert.notEqual(syncStore.tb_meta.deviceId,'laptop','we pushed the merged state back');
 assert.ok(syncStore.tb_g0.some(row=>row[0]==='GitHub'));
 // Separate mode never touches sync.
 syncStore={};await message({type:'SETTINGS',patch:{syncMode:'local'}});await bg.pushSync();assert.deepEqual(syncStore,{});});
