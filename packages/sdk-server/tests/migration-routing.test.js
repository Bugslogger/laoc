const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createMigrationCoordinator,createMigrationIdentityMapper}=require('..');
const {fixture,gates}=require('./migration-fixture');

test('a separate Node process recovers provider bindings and rollout policy from disk',async t=>{
  const f=fixture(t);f.enable();const input=f.request(),route=await f.coordinator.startCall(input);
  const code=`const sdk=require('@calling-internal/sdk-server');
    const [filename,tenantId,applicationId,callKey]=process.argv.slice(1);
    const store=sdk.createSqliteMigrationStore({filename});
    const router=sdk.createMigrationCoordinator({tenantId,applicationId,identitySource:'synthetic-host',store,authorize:async()=>true,providers:{}});
    router.getRoute({callKey,actorId:'alice'}).then(route=>{process.stdout.write(JSON.stringify({provider:route.provider,providerCallId:route.providerCallId,revision:router.getPolicy().revision}));store.close();}).catch(()=>{store.close();process.exitCode=1;});`;
  const child=require('node:child_process').spawnSync(process.execPath,['-e',code,f.filename,f.tenantId,f.applicationId,input.callKey],{cwd:require('node:path').resolve(__dirname,'../../..'),encoding:'utf8',timeout:10000});
  assert.equal(child.status,0);assert.deepEqual(JSON.parse(child.stdout),{provider:'independent',providerCallId:route.providerCallId,revision:1});
});

test('durable identity/device mappings preserve opaque IDs and reject remapping/collisions',t=>{
  const f=fixture(t),input={source:f.identitySource,externalUserId:'alice',externalDeviceId:'laptop'};
  const device=f.mapper.mapDevice(input);f.reopen();assert.deepEqual(f.mapper.mapDevice(input),device);
  assert.equal(f.mapper.getUser({source:f.identitySource,externalUserId:'alice'}).callingUserId,'calling:alice');
  assert.throws(()=>f.mapper.mapUser({source:f.identitySource,externalUserId:'alice',callingUserId:'replacement'}),{code:'IDENTITY_CONFLICT'});
  assert.throws(()=>f.mapper.mapUser({source:f.identitySource,externalUserId:'other',callingUserId:'calling:alice'}),{code:'IDENTITY_CONFLICT'});
  assert.throws(()=>f.mapper.mapDevice({...input,deviceId:randomUUID()}),{code:'IDENTITY_CONFLICT'});
  assert.throws(()=>f.mapper.mapDevice({...input,externalUserId:'bob',deviceId:device.deviceId}),{code:'IDENTITY_CONFLICT'});
  assert.throws(()=>f.mapper.getUser({source:'other-host',externalUserId:'alice'}),{code:'IDENTITY_NOT_MAPPED'});
});
test('identity mappings and routes are isolated by both tenant and application',async t=>{
  const f=fixture(t),input=f.request();await f.coordinator.startCall(input);
  for(const override of [{tenantId:randomUUID()},{applicationId:randomUUID()}]){
    const options={...f.options(),...override};const mapper=createMigrationIdentityMapper(options);
    assert.throws(()=>mapper.getUser({source:f.identitySource,externalUserId:'alice'}),{code:'IDENTITY_NOT_MAPPED'});
    const router=createMigrationCoordinator({...options,providers:f.providers});await assert.rejects(router.getRoute(input),{code:'NOT_FOUND'});
    assert.equal(router.getPolicy().revision,0);
  }
});
test('default denial, explicit evidence and optimistic policy revisions gate rollout',async t=>{
  const f=fixture(t);assert.equal((await f.coordinator.reserve(f.request())).provider,'legacy');
  assert.throws(()=>f.enable({evidence:{}}),{code:'MIGRATION_GATE_BLOCKED'});
  assert.throws(()=>f.enable({evidence:{...gates(),integrationApproval:{accepted:true,reference:'',reviewedAt:'invalid'}}}),{code:'MIGRATION_GATE_BLOCKED'});
  f.enable();assert.throws(()=>f.coordinator.setPolicy({expectedRevision:0,reason:'stale',independentEnabled:false,legacyAvailable:true,rolloutPercent:0,rolloutKey:'fixture'}),{code:'POLICY_CONFLICT'});
  f.blocked.add('alice');await assert.rejects(f.coordinator.startCall(f.request()),{code:'FORBIDDEN'});
  assert.throws(()=>createMigrationCoordinator({...f.options(),authorize:undefined}),TypeError);
});
test('zero-percent cohort stays legacy and stable partial cohorts survive restart',async t=>{
  const f=fixture(t);f.enable({rolloutPercent:0});assert.equal((await f.coordinator.reserve(f.request())).provider,'legacy');
  f.enable({rolloutPercent:50});const first=await f.coordinator.reserve(f.request());f.reopen();
  const next=await f.coordinator.reserve(f.request());assert.equal(first.provider,next.provider);
});
test('rollback flags affect only new calls, including across coordinator/store restart',async t=>{
  const f=fixture(t);f.enable();const input=f.request(),route=await f.coordinator.startCall(input);assert.equal(route.provider,'independent');
  f.enable({independentEnabled:false,rolloutPercent:0});f.reopen();assert.equal((await f.coordinator.startCall(input)).provider,'independent');
  assert.equal((await f.coordinator.startCall(f.request())).provider,'legacy');
  assert.equal((await f.coordinator.action({...input,actorId:'bob',action:'reject',requestId:randomUUID()})).state,'REJECTED');
  assert.equal(f.coordinator.getDrainState().independentPendingOrActive,0);
  await assert.rejects(f.coordinator.startCall(input),{code:'CALL_TERMINAL'});
});
test('concurrent retries retain one provider request/call and reject changed input',async t=>{
  const f=fixture(t);f.enable();const input=f.request();const routes=await Promise.all(Array.from({length:12},()=>f.coordinator.startCall(input)));
  assert.equal(new Set(routes.map(route=>route.providerCallId)).size,1);assert.equal(new Set(routes.map(route=>route.providerRequestId)).size,1);
  await assert.rejects(f.coordinator.startCall({...input,kind:'video'}),{code:'IDEMPOTENCY_CONFLICT'});
  f.blocked.add('alice');await assert.rejects(f.coordinator.startCall(input),{code:'FORBIDDEN'});
});
test('uncertain provider creation never fails over; retry reconciles the same idempotency key',async t=>{
  const f=fixture(t);f.enable();const original=f.providers.independent;let first=true,key;
  const independent={...original,start:async context=>{key??=context.idempotencyKey;assert.equal(context.idempotencyKey,key);const call=await original.start(context);if(first){first=false;throw new Error('simulated lost acknowledgement');}return call;}};
  const router=createMigrationCoordinator({...f.options(),providers:{...f.providers,independent}}),input=f.request();
  await assert.rejects(router.startCall(input),/lost acknowledgement/);assert.equal((await router.getRoute(input)).provider,'independent');
  f.enable({independentEnabled:false});const route=await router.startCall(input);assert.equal(route.providerRequestId,key);assert.equal(route.provider,'independent');
  const offline=createMigrationCoordinator({...f.options(),providers:{legacy:f.providers.legacy}});await assert.rejects(offline.getCall(input),{code:'PROVIDER_UNAVAILABLE'});
});
test('unsupported groups stay unavailable and local mode cannot silently use online routing',async t=>{
  const f=fixture(t);f.enable({legacyAvailable:false});
  await assert.rejects(f.coordinator.reserve(f.request({peerIds:['bob','third']})),{code:'FORBIDDEN'});
  const router=createMigrationCoordinator({...f.options(),authorize:async()=>true,providers:f.providers});
  await assert.rejects(router.reserve(f.request({peerIds:['bob','third']})),{code:'CALLING_UNAVAILABLE'});
  await assert.rejects(router.reserve(f.request({mode:'local'})),{code:'LOCAL_ROUTING_UNSUPPORTED'});
});
test('participants are checked before host authorization; blocked users cannot control pinned calls',async t=>{
  const f=fixture(t),input=f.request();await f.coordinator.startCall(input);
  await assert.rejects(f.coordinator.getRoute({...input,actorId:'outsider'}),{code:'NOT_FOUND'});
  f.blocked.add('bob');await assert.rejects(f.coordinator.action({...input,actorId:'bob',action:'reject',requestId:randomUUID()}),{code:'FORBIDDEN'});
});
test('action retries are pinned and cannot reuse a request ID for another action',async t=>{
  const f=fixture(t),input=f.request();await f.coordinator.startCall(input);const action={...input,actorId:'bob',action:'reject',requestId:randomUUID()};
  assert.equal((await f.coordinator.action(action)).state,'REJECTED');f.reopen();assert.equal((await f.coordinator.action(action)).state,'REJECTED');
  await assert.rejects(f.coordinator.action({...action,action:'accept'}),{code:'IDEMPOTENCY_CONFLICT'});
  await assert.rejects(f.coordinator.action({...action,action:'accept',requestId:randomUUID()}),{code:'CALL_TERMINAL'});
});
test('client-created calls bind only after provider membership/request verification',async t=>{
  const f=fixture(t);f.enable();const input=f.request(),reserved=await f.coordinator.reserve(input);
  const created=await f.providers.independent.start({idempotencyKey:reserved.providerRequestId,request:reserved.request,identities:reserved.identities});
  await assert.rejects(f.coordinator.bindCall({...input,actorId:'bob',providerCallId:created.callId}),{code:'FORBIDDEN'});
  const bound=await f.coordinator.bindCall({...input,providerCallId:created.callId});assert.equal(bound.providerCallId,created.callId);
  assert.equal((await f.coordinator.getRouteByProviderCall({provider:'independent',providerCallId:created.callId,actorId:'bob'})).callKey,input.callKey);
  await assert.rejects(f.coordinator.getRouteByProviderCall({provider:'legacy',providerCallId:created.callId,actorId:'bob'}),{code:'NOT_FOUND'});
  const unrelated=await f.coordinator.reserve(f.request({kind:'video'}));
  await assert.rejects(f.coordinator.bindCall({...input,callKey:unrelated.callKey,providerCallId:created.callId}),{code:'PROVIDER_CONTRACT_ERROR'});
  const same=await f.coordinator.reserve(f.request());await assert.rejects(f.coordinator.bindCall({...input,callKey:same.callKey,providerCallId:created.callId}),{code:'ROUTE_CONFLICT'});
});
test('retirement stays blocked without complete rollout, approval and drained legacy routes',async t=>{
  const f=fixture(t),input=f.request();await f.coordinator.startCall(input);f.enable({legacyAvailable:false,evidence:{...gates(),legacyRetirementApproval:{accepted:true,reference:'synthetic-only',reviewedAt:'2026-12-27T00:00:00Z'}}});
  assert.deepEqual(f.coordinator.getLegacyRetirementReadiness().blockers,['legacy-calls-not-drained']);
  await f.coordinator.action({...input,actorId:'bob',action:'reject',requestId:randomUUID()});assert.equal(f.coordinator.getLegacyRetirementReadiness().canRetireLegacy,true);
  f.enable({independentEnabled:false});assert.equal(f.coordinator.getLegacyRetirementReadiness().canRetireLegacy,false);
});
