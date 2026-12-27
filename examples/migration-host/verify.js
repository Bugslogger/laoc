const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createSqliteMigrationStore,createMigrationIdentityMapper,createMigrationCoordinator,createHistoryMigration}=require('@calling-internal/sdk-server');
const {createSimulatedProvider}=require('./simulated-provider');

async function verify(){
  const root=path.resolve(__dirname,'../../.verification/c8');fs.mkdirSync(root,{recursive:true});const directory=fs.mkdtempSync(path.join(root,'sample-')),filename=path.join(directory,'migration.sqlite');
  const tenantId=randomUUID(),applicationId=randomUUID(),identitySource='unrelated-host';let store=createSqliteMigrationStore({filename}),coordinator,history;
  function attach(){
    const options={tenantId,applicationId,identitySource,store,authorize:async({actorId,request})=>['employee:42','employee:77'].includes(actorId)&&(!request||request.peerIds.every(id=>['employee:42','employee:77'].includes(id)))};
    const mapper=createMigrationIdentityMapper(options);for(const externalUserId of ['employee:42','employee:77'])mapper.mapUser({source:identitySource,externalUserId});
    coordinator=createMigrationCoordinator({...options,providers:Object.fromEntries(['legacy','independent'].map(name=>[name,createSimulatedProvider({...options,name})]))});history=createHistoryMigration(options);
  }
  try{
    attach();const input={callKey:randomUUID(),actorId:'employee:42',peerIds:['employee:77'],kind:'audio'};
    assert.equal((await coordinator.startCall(input)).provider,'legacy');
    const evidence=Object.fromEntries(['independentAcceptance','integrationApproval','parityAcceptance'].map(gate=>[gate,{accepted:true,reference:'SIMULATED-ONLY:'+gate,reviewedAt:new Date().toISOString()}]));
    coordinator.setPolicy({expectedRevision:0,reason:'simulated cohort enablement',independentEnabled:true,legacyAvailable:true,rolloutPercent:100,rolloutKey:'sample',evidence});
    const migrated={...input,callKey:randomUUID()},route=await coordinator.startCall(migrated);assert.equal(route.provider,'independent');
    store.close();store=createSqliteMigrationStore({filename});attach();assert.equal((await coordinator.startCall(migrated)).providerCallId,route.providerCallId);
    coordinator.setPolicy({...coordinator.getPolicy(),expectedRevision:1,reason:'simulated rollback',independentEnabled:false,rolloutPercent:0});
    assert.equal((await coordinator.startCall({...input,callKey:randomUUID()})).provider,'legacy');
    const terminal=await coordinator.action({...migrated,actorId:'employee:77',action:'reject',requestId:randomUUID()});assert.equal(terminal.state,'REJECTED');assert.equal(coordinator.getDrainState().independentPendingOrActive,0);
    const batch={source:'synthetic-old-history',batchId:randomUUID(),records:[{sourceCallId:'old-42',initiatorId:'employee:42',participantIds:['employee:42','employee:77'],kind:'audio',mode:'online',state:'ENDED',createdAt:'2026-12-01T00:00:00Z',endedAt:'2026-12-01T00:01:00Z'}]};
    assert.equal(history.importBatch(batch).dryRun,true);history.importBatch({...batch,dryRun:false});assert.equal((await history.getHistory({actorId:'employee:42'})).items.length,1);
    history.rollbackBatch({batchId:batch.batchId,dryRun:false});assert.equal((await history.getHistory({actorId:'employee:42'})).items.length,0);
    const report={verifiedAt:new Date().toISOString(),simulation:true,persistedProviderRouting:true,restartRecovery:true,newCallRollback:true,existingCallPinned:true,historyImportAndRollback:true,legacyRetirementBlocked:!coordinator.getLegacyRetirementReadiness().canRetireLegacy,messagingPlatformAccessed:false,mediaParityVerified:false};
    fs.writeFileSync(path.join(root,'sample-acceptance.json'),JSON.stringify(report,null,2)+'\n');console.log('C8 standalone simulation passed: durable routing, restart, rollback and history. No messaging or media parity claim.');return report;
  }finally{store.close();if(!directory.startsWith(root+path.sep))throw new Error('Fixture path escaped workspace');fs.rmSync(directory,{recursive:true,force:true});}
}
if(require.main===module)verify().catch(()=>{console.error('C8 standalone simulation failed');process.exitCode=1;});
module.exports={verify};
