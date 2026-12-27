const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {Pool}=require('pg'),{createClient}=require('redis');
const {createApp}=require('../app'),{createRuntime}=require('../config/runtime');
const {createSqliteMigrationStore,createMigrationIdentityMapper,createMigrationCoordinator,createIndependentMigrationProvider,createHistoryMigration}=require('../../packages/sdk-server');
const {createSimulatedProvider}=require('../../examples/migration-host/simulated-provider');

test('C8 durable routing exercises real independent REST identity, retry, rollback and scoped history',{
  skip:!process.env.CALLING_TEST_DATABASE_URL||!process.env.CALLING_TEST_REDIS_URL,timeout:60000
},async()=>{
  const pool=new Pool({connectionString:process.env.CALLING_TEST_DATABASE_URL}),redis=createClient({url:process.env.CALLING_TEST_REDIS_URL});redis.on('error',()=>{});await redis.connect();
  const tenantId=randomUUID(),applicationId=randomUUID(),root=path.resolve('.verification/c8');fs.mkdirSync(root,{recursive:true});const directory=fs.mkdtempSync(path.join(root,'rest-')),filename=path.join(directory,'routes.sqlite');
  const runtime=createRuntime(pool,redis,{signingKey:randomBytes(48),namespace:'c8:'+randomUUID(),logging:false}),server=http.createServer(createApp(pool,runtime));
  let store=createSqliteMigrationStore({filename}),mapper,coordinator,history,legacy,independent;
  const identitySource='synthetic-host',devices=new Map(),blocked=new Set();
  const scope={tenantId,applicationId},options=()=>({...scope,identitySource,store,authorize:async({actorId})=>['host:alice','host:bob'].includes(actorId)&&!blocked.has(actorId)});
  function attach(){
    mapper=createMigrationIdentityMapper(options());history=createHistoryMigration(options());legacy=createSimulatedProvider({...scope,store,name:'legacy'});
    independent=createIndependentMigrationProvider({apiUrl:'http://127.0.0.1:'+server.address().port,getAccessToken:async({actorId,identity,...context})=>{
      assert.equal(context.tenantId,tenantId);assert.equal(context.applicationId,applicationId);assert.equal(identity.externalUserId,actorId);
      return runtime.tokens.issue(scope,{userId:identity.callingUserId,deviceId:devices.get(actorId),platform:'other',scopes:['calls:read','calls:write'],ttlSeconds:300});
    }});coordinator=createMigrationCoordinator({...options(),providers:{legacy,independent}});
  }
  try{
    await pool.query("INSERT INTO tenants(id,status,policy) VALUES($1,'active',$2)",[tenantId,{allowedPairs:[['mapped:alice','mapped:bob']]}]);
    await pool.query("INSERT INTO applications(id,tenant_id,credential_hash) VALUES($1,$2,'c8-fixture')",[applicationId,tenantId]);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));attach();
    for(const [name,mapped] of [['host:alice','mapped:alice'],['host:bob','mapped:bob']]){mapper.mapUser({source:identitySource,externalUserId:name,callingUserId:mapped});devices.set(name,mapper.mapDevice({source:identitySource,externalUserId:name,externalDeviceId:'fixture-device'}).deviceId);}
    const evidence=Object.fromEntries(['independentAcceptance','integrationApproval','parityAcceptance'].map(name=>[name,{accepted:true,reference:'SYNTHETIC-TEST-ONLY:'+name,reviewedAt:new Date().toISOString()}]));
    coordinator.setPolicy({expectedRevision:0,reason:'isolated C8 REST fixture only',independentEnabled:true,legacyAvailable:true,rolloutPercent:100,rolloutKey:'rest-fixture',evidence});
    const input={callKey:randomUUID(),actorId:'host:alice',peerIds:['host:bob'],kind:'audio'},route=await coordinator.startCall(input);
    assert.equal(route.provider,'independent');assert.equal((await coordinator.getCall(input)).state,'RINGING');
    assert.equal((await pool.query('SELECT count(*) FROM calls WHERE tenant_id=$1',[tenantId])).rows[0].count,'1');
    store.close();store=createSqliteMigrationStore({filename});attach();assert.equal((await coordinator.startCall(input)).providerCallId,route.providerCallId);
    coordinator.setPolicy({...coordinator.getPolicy(),expectedRevision:1,reason:'exercise rollout rollback',independentEnabled:false,rolloutPercent:0});
    assert.equal((await coordinator.startCall({ ...input,callKey:randomUUID()})).provider,'legacy');
    blocked.add('host:bob');await assert.rejects(coordinator.action({...input,actorId:'host:bob',action:'reject',requestId:randomUUID()}),{code:'FORBIDDEN'});blocked.delete('host:bob');
    const rejection={...input,actorId:'host:bob',action:'reject',requestId:randomUUID()};assert.equal((await coordinator.action(rejection)).state,'REJECTED');assert.equal((await coordinator.action(rejection)).state,'REJECTED');
    const bindingInput={...input,callKey:randomUUID(),kind:'video'};
    coordinator.setPolicy({...coordinator.getPolicy(),expectedRevision:2,reason:'isolated binding fixture',independentEnabled:true,rolloutPercent:100});
    const reserved=await coordinator.reserve(bindingInput),created=await independent.start({...scope,idempotencyKey:reserved.providerRequestId,request:reserved.request,identities:reserved.identities});
    assert.equal((await coordinator.bindCall({...bindingInput,providerCallId:created.callId})).providerCallId,created.callId);
    await coordinator.action({...bindingInput,action:'cancel',requestId:randomUUID()});
    const batchId=randomUUID(),record={sourceCallId:'old-call-42',initiatorId:'host:alice',participantIds:['host:alice','host:bob'],kind:'audio',mode:'online',state:'ENDED',createdAt:'2026-12-01T00:00:00Z',endedAt:'2026-12-01T00:01:00Z'};
    history.importBatch({source:'synthetic-legacy-history',batchId,records:[record],dryRun:false});assert.equal((await history.getHistory({actorId:'host:bob'})).items.length,1);
    history.rollbackBatch({batchId,dryRun:false});assert.equal((await history.getHistory({actorId:'host:bob'})).items.length,0);
    assert.equal((await pool.query('SELECT count(*) FROM calls WHERE tenant_id=$1',[tenantId])).rows[0].count,'2');
    fs.writeFileSync(path.join(root,'rest-acceptance.json'),JSON.stringify({verifiedAt:new Date().toISOString(),independentRest:true,legacy:'synthetic provider only',durableRestart:true,idempotentCreation:true,pinnedRollback:true,hostAuthorization:true,verifiedBinding:true,historyArchiveRollback:true,messagingIntegration:false,mediaParity:false},null,2)+'\n');
  }finally{
    store.close();if(server.listening)await new Promise(resolve=>server.close(resolve));
    for(const table of ['webhook_deliveries','calling_sessions','idempotency_keys','outbox','call_events','call_participants','calls','application_api_keys','devices','webhook_subscriptions','applications','tenants'])await pool.query(`DELETE FROM ${table} WHERE ${table==='tenants'?'id':'tenant_id'}=$1`,[tenantId]);
    await redis.quit();await pool.end();if(!directory.startsWith(root+path.sep))throw new Error('Fixture path escaped workspace');fs.rmSync(directory,{recursive:true,force:true});
  }
});
