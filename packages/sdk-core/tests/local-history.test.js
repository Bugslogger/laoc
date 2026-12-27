const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createSqliteLocalHistory,createMemoryLocalHistory}=require('..');
const sample={id:'local-call',mode:'local',topology:'p2p',kind:'audio',state:'ENDED',revision:3,initiatorId:'alice',createdAt:new Date().toISOString(),endedAt:new Date().toISOString(),participants:[{userId:'alice',deviceId:'a',role:'initiator',state:'left'},{userId:'bob',deviceId:'b',role:'member',state:'left'}],sdp:'do not store',accessToken:'do not store'};
test('SQLite local metadata persists, isolates tenant/user namespaces and supports scoped deletion',async()=>{
  const sqlite=new DatabaseSync(':memory:');
  const database={async execute(sql,parameters){sqlite.prepare(sql).run(...parameters);},async query(sql,parameters){return sqlite.prepare(sql).all(...parameters);}};
  try{
    const a=await createSqliteLocalHistory({database,namespace:'tenant-a',userId:'alice'}),b=await createSqliteLocalHistory({database,namespace:'tenant-b',userId:'alice'}),other=await createSqliteLocalHistory({database,namespace:'tenant-a',userId:'other'});
    await a.put(sample);await b.put({...sample,kind:'video'});assert.equal((await a.list())[0].kind,'audio');assert.equal((await b.list())[0].kind,'video');assert.deepEqual(await other.list(),[]);
    const reopened=await createSqliteLocalHistory({database,namespace:'tenant-a',userId:'alice'});assert.equal((await reopened.list()).length,1);assert.ok(!JSON.stringify(await reopened.list()).includes('do not store'));
    await a.clear();assert.deepEqual(await a.list(),[]);assert.equal((await b.list()).length,1);
  }finally{sqlite.close();}
});
test('in-memory local history is bounded and whitelists metadata',async()=>{
  const history=createMemoryLocalHistory({maxRecords:1});await history.put(sample);await history.put({...sample,id:'second'});assert.equal((await history.list()).length,1);assert.equal((await history.list())[0].id,'second');assert.ok(!JSON.stringify(await history.list()).includes('accessToken'));await history.clear();assert.deepEqual(await history.list(),[]);
  assert.throws(()=>createMemoryLocalHistory({maxRecords:-1}),{code:'INVALID_CONFIGURATION'});
});
