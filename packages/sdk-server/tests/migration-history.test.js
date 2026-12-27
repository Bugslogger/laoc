const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createHistoryMigration}=require('..');
const {fixture}=require('./migration-fixture');

test('history import is dry-run by default, terminal-only and strips unrecognized data',async t=>{
  const f=fixture(t),record=f.record({sdp:'never retained',accessToken:'never retained'}),batch={source:'old-calls',batchId:randomUUID(),records:[record]};
  assert.equal(f.history.importBatch(batch).dryRun,true);assert.equal((await f.history.getHistory({actorId:'alice'})).items.length,0);
  assert.throws(()=>f.history.importBatch({...batch,records:[f.record({state:'ACTIVE'})]}),TypeError);
  assert.throws(()=>f.history.importBatch({...batch,records:[f.record({mode:'local'})]}),TypeError);
  f.history.importBatch({...batch,dryRun:false});const history=await f.history.getHistory({actorId:'alice'});assert.equal(history.items.length,1);
  assert.equal(history.items[0].readOnly,true);assert.equal(history.items[0].metadata.sdp,undefined);assert.equal(history.items[0].metadata.accessToken,undefined);
  assert.deepEqual(f.coordinator.getDrainState(),{legacyPendingOrActive:0,independentPendingOrActive:0});
});
test('history batches deduplicate across restart, preserve provenance and rollback only their inserted rows',async t=>{
  const f=fixture(t),record=f.record(),batch={source:'old-calls',batchId:randomUUID(),records:[record],dryRun:false};
  assert.equal(f.history.plan(batch).insert,1);f.history.importBatch(batch);f.reopen();assert.equal(f.history.importBatch(batch).alreadyApplied,true);
  const duplicate={...batch,batchId:randomUUID()};assert.equal(f.history.importBatch(duplicate).unchanged,1);
  assert.equal(f.history.rollbackBatch({batchId:duplicate.batchId,dryRun:false}).remove,0);
  assert.equal((await f.history.getHistory({actorId:'bob'})).items[0].batchId,batch.batchId);
  assert.equal(f.history.rollbackBatch({batchId:batch.batchId}).remove,1);assert.equal((await f.history.getHistory({actorId:'alice'})).items.length,1);
  f.history.rollbackBatch({batchId:batch.batchId,dryRun:false});f.reopen();assert.equal((await f.history.getHistory({actorId:'alice'})).items.length,0);
  assert.equal(f.history.rollbackBatch({batchId:batch.batchId,dryRun:false}).alreadyRolledBack,true);assert.throws(()=>f.history.importBatch(batch),{code:'BATCH_ROLLED_BACK'});
});
test('history conflicts rollback the entire transaction and reject changed batch IDs',async t=>{
  const f=fixture(t),record=f.record(),batch={source:'old-calls',batchId:randomUUID(),records:[record],dryRun:false};f.history.importBatch(batch);
  assert.throws(()=>f.history.importBatch({...batch,records:[{...record,state:'FAILED'}]}),{code:'IDEMPOTENCY_CONFLICT'});
  assert.throws(()=>f.history.importBatch({...batch,batchId:randomUUID(),records:[f.record(),{...record,state:'FAILED'}]}),{code:'HISTORY_CONFLICT'});
  assert.equal((await f.history.getHistory({actorId:'alice'})).items.length,1);
  assert.throws(()=>f.history.importBatch({...batch,batchId:randomUUID(),records:[record,record]}),{code:'HISTORY_CONFLICT'});
});
test('rollback refuses edited history atomically and never deletes other tenant/application records',async t=>{
  const f=fixture(t),records=[f.record(),f.record()],batch={source:'old-calls',batchId:randomUUID(),records,dryRun:false};f.history.importBatch(batch);
  f.store.transaction(JSON.stringify([f.tenantId,f.applicationId]),tx=>{const key=JSON.stringify([batch.source,records[1].sourceCallId]),row=tx.get('history',key);tx.put('history',key,{...row,hostAnnotation:'edited since import'});});
  assert.throws(()=>f.history.rollbackBatch({batchId:batch.batchId,dryRun:false}),{code:'ROLLBACK_CONFLICT'});assert.equal((await f.history.getHistory({actorId:'alice'})).items.length,2);
  for(const override of [{tenantId:randomUUID()},{applicationId:randomUUID()}]){
    const other=createHistoryMigration({...f.options(),...override});assert.equal((await other.getHistory({actorId:'alice'})).items.length,0);assert.throws(()=>other.rollbackBatch({batchId:batch.batchId,dryRun:false}),{code:'NOT_FOUND'});
  }
});
test('history pages enforce membership, authorization and timezone ordering',async t=>{
  const f=fixture(t),batch={source:'old-calls',batchId:randomUUID(),records:Array.from({length:3},()=>f.record()),dryRun:false};f.history.importBatch(batch);
  const first=await f.history.getHistory({actorId:'alice',limit:2}),last=await f.history.getHistory({actorId:'alice',limit:2,cursor:first.nextCursor});assert.equal(first.items.length,2);assert.equal(last.items.length,1);assert.equal(last.nextCursor,null);
  const outsider=createHistoryMigration({...f.options(),authorize:async()=>true});assert.equal((await outsider.getHistory({actorId:'outsider'})).items.length,0);
  await assert.rejects(outsider.getHistory({actorId:'outsider',cursor:first.nextCursor}),{code:'INVALID_CURSOR'});
  f.blocked.add('bob');await assert.rejects(f.history.getHistory({actorId:'bob'}),{code:'FORBIDDEN'});
  assert.throws(()=>f.history.importBatch({...batch,batchId:randomUUID(),records:[f.record({endedAt:'2026-11-30T00:00:00Z'})]}),TypeError);
  assert.throws(()=>f.history.importBatch({...batch,batchId:randomUUID(),records:[f.record({createdAt:'2026-12-01T00:00:00'})]}),TypeError);
});
test('store transactions are atomic and transaction handles cannot escape their lifetime',t=>{
  const f=fixture(t);let escaped;
  assert.throws(()=>f.store.transaction('fixture',tx=>{tx.put('test','key',{value:1});throw new Error('rollback');}),/rollback/);
  assert.equal(f.store.transaction('fixture',tx=>{escaped=tx;return tx.get('test','key');}),null);
  assert.throws(()=>escaped.put('test','key',{value:2}),/ended/);
  assert.throws(()=>f.store.transaction('fixture',()=>Promise.resolve()),/synchronous/);
  assert.equal(f.store.transaction('fixture',tx=>tx.get('test','key')),null);
});
