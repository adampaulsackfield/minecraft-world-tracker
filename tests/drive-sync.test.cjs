const test = require('node:test');
const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
globalThis.crypto ||= webcrypto;
const {decide,digest,DriveApi,clientPattern} = require('../drive-sync.js');
const core = readFileSync(path.join(__dirname,'../index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const syncCode = readFileSync(path.join(__dirname,'../drive-sync.js'),'utf8');
test('reconciliation protects conflicting edits', () => {
  assert.equal(decide('a','a','','seed'),'equal');
  assert.equal(decide('seed','cloud','','seed'),'pull');
  assert.equal(decide('local','cloud','','seed'),'conflict');
  assert.equal(decide('old','new','old','seed'),'pull');
  assert.equal(decide('new','old','old','seed'),'push');
  assert.equal(decide('new-local','new-cloud','old','seed'),'conflict');
  assert.ok(clientPattern.test('123456-abc123.apps.googleusercontent.com'));
  assert.ok(!clientPattern.test('not a client id'));
});
test('stable digest and API request shapes', async () => {
  assert.equal(await digest({a:1}),await digest({a:1}));
  assert.notEqual(await digest({a:1}),await digest({a:2}));
  const calls=[];
  const api = new DriveApi('mock-token',async (url,opts)=>{
    calls.push({url,opts}); return new Response(JSON.stringify({files:[],id:'test'}),{status:200,headers:{etag:'"revision"'}});
  });
  await api.list(); await api.read('file id'); await api.create({version:1,projects:[]}); await api.update('file id',{version:1,projects:[]},'"revision"');
  assert.match(calls[0].url,/appProperties/);
  assert.match(calls[1].url,/file%20id\?alt=media/);
  assert.match(calls[2].opts.body,/world-ledger.json/);
  assert.match(calls[2].opts.body,/application\/json/);
  assert.equal(calls[3].opts.method,'PATCH');
  assert.equal(calls[3].opts.headers['If-Match'],'"revision"');
  assert.equal(calls[3].opts.headers.Authorization,'Bearer mock-token');
});
function device(shared, state={}) {
  const nodes=new Map();
  const make=()=>({innerHTML:'',textContent:'',hidden:true,style:{},value:'',open:false,disabled:false,
    addEventListener(){},querySelectorAll(){return []},setAttribute(){},append(){},showModal(){this.open=true},close(){this.open=false}});
  const document={getElementById(id){if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)},addEventListener(){},createElement:make,body:make(),head:make(),hidden:false};
  const localStorage={getItem:k=>state[k]??null,setItem:(k,v)=>state[k]=String(v)};
  const fetch=async(url,opts)=>{
    const u=new URL(url);
    if(u.pathname==='/drive/v3/files')return new Response(JSON.stringify({files:shared.data?[{id:'file',name:'world-ledger.json'}]:[]}));
    if(u.pathname==='/upload/drive/v3/files'){
      const content=opts.body.match(/Content-Type: application\/json; charset=UTF-8\r\n\r\n(\{"version"[\s\S]*?\})\r\n--/)[1];
      shared.data=JSON.parse(content);shared.revision++;
      return new Response(JSON.stringify({id:'file',name:'world-ledger.json'}));
    }
    if(u.pathname==='/drive/v3/files/file')return new Response(JSON.stringify(shared.data),{headers:{etag:'"'+shared.revision+'"'}});
    if(u.pathname==='/upload/drive/v3/files/file'){
      assert.equal(opts.headers['If-Match'],'"'+shared.revision+'"');
      shared.data=JSON.parse(opts.body); shared.revision++;
      return new Response(JSON.stringify({id:'file'}));
    }
    throw Error('Unexpected URL '+url);
  };
  const ctx=vm.createContext({document,localStorage,console,crypto:webcrypto,fetch,URL,URLSearchParams,TextEncoder,AbortController,Date,Math,Response,Blob,confirm:()=>true,
    setTimeout:(fn,ms)=>({fn,ms}),clearTimeout(){},setInterval(){},addEventListener(){},
    google:{accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:opts=>({requestAccessToken:()=>opts.callback({access_token:'fake',expires_in:3600})})}}}});
  ctx.window=ctx;vm.runInContext(core,ctx);vm.runInContext(syncCode,ctx);
  const run=code=>vm.runInContext(code,ctx);
  const wait=async()=>{for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,5));if(!document.getElementById('driveSyncNow').disabled || /conflict|overwritten|paused/i.test(document.getElementById('driveStatus').textContent))return}throw Error('sync did not finish: '+document.getElementById('driveStatus').textContent)};
  return {state,run,document,wait,async connect(){document.getElementById('driveClient').value='123-abc.apps.googleusercontent.com';document.getElementById('driveConnect').onclick();await wait()},async sync(){document.getElementById('driveSyncNow').onclick();await wait()}};
}
test('mocked two-device sync, offline changes, conflict and recovery',async()=>{
  const shared={data:null,revision:0};
  const a=device(shared);
  a.run("projects[0].notes='phone note';projects[0].boxes.push({id:'red-1',name:'Parts',colour:'Red',location:'Bay 4',contents:'64 hoppers'});save()");
  await a.connect();
  assert.equal(shared.data.projects[0].notes,'phone note');
  assert.equal(shared.data.projects[0].boxes[0].id,'red-1');
  const b=device(shared);
  await b.connect();
  assert.equal(b.run('projects[0].notes'),'phone note');
  assert.equal(b.run('projects[0].boxes[0].location'),'Bay 4');
  b.run("projects[0].notes='desktop note';save()");
  await b.sync();
  assert.equal(shared.data.projects[0].notes,'desktop note');
  await a.sync();
  assert.equal(a.run('projects[0].notes'),'desktop note');
  a.run("projects[0].notes='phone offline change';save()");
  b.run("projects[0].notes='desktop offline change';save()");
  await b.sync();
  await a.sync();
  assert.match(a.document.getElementById('driveStatus').textContent,/Both copies/);
  assert.equal(shared.data.projects[0].notes,'desktop offline change');
  assert.equal(a.run('projects[0].notes'),'phone offline change');
  a.document.getElementById('driveUseCloud').onclick();
  await a.wait();
  assert.equal(a.run('projects[0].notes'),'desktop offline change');
  assert.equal(JSON.parse(a.state['world-ledger-drive-recovery-v1']).projects[0].notes,'phone offline change');
  // Reload preserves shulker identifiers and existing backups.
  const reloaded=device(shared,a.state);
  assert.equal(reloaded.run('projects[0].boxes[0].id'),'red-1');
});
