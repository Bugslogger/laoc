const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {createSqliteMigrationStore,createMigrationCoordinator,createMigrationIdentityMapper,createHistoryMigration}=require('..');
const {createSimulatedProvider}=require('../../../examples/migration-host/simulated-provider');
const root=path.resolve(__dirname,'../../../.verification/c8');
function gates(){return Object.fromEntries(['independentAcceptance','integrationApproval','parityAcceptance'].map(name=>[name,{accepted:true,reference:'synthetic-fixture-only:'+name,reviewedAt:'2026-12-27T00:00:00Z'}]));}
function fixture(t){
  fs.mkdirSync(root,{recursive:true});const directory=fs.mkdtempSync(path.join(root,'test-')),filename=path.join(directory,'migration.sqlite');
  const tenantId=randomUUID(),applicationId=randomUUID(),identitySource='synthetic-host';
  let store=createSqliteMigrationStore({filename});const blocked=new Set();
  const authorize=async({actorId,request})=>['alice','bob'].includes(actorId)&&!blocked.has(actorId)&&(!request||request.peerIds.every(id=>['alice','bob'].includes(id)));
  const makeOptions=()=>({tenantId,applicationId,identitySource,store,authorize});
  function attach(){
    const options=makeOptions();result.mapper=createMigrationIdentityMapper(options);result.history=createHistoryMigration(options);
    result.providers=Object.fromEntries(['legacy','independent'].map(name=>[name,createSimulatedProvider({...options,name})]));result.coordinator=createMigrationCoordinator({...options,providers:result.providers});
  }
  const result={tenantId,applicationId,identitySource,blocked,filename,options:makeOptions,get store(){return store;},
    reopen(){store.close();store=createSqliteMigrationStore({filename});attach();},
    enable(extra={}){const current=this.coordinator.getPolicy();return this.coordinator.setPolicy({expectedRevision:current.revision,reason:'synthetic migration acceptance',independentEnabled:true,legacyAvailable:true,rolloutPercent:100,rolloutKey:'fixture',evidence:gates(),...extra});},
    request(extra={}){return {callKey:randomUUID(),actorId:'alice',peerIds:['bob'],kind:'audio',...extra};},
    record(extra={}){return {sourceCallId:randomUUID(),initiatorId:'alice',participantIds:['alice','bob'],kind:'audio',mode:'online',state:'ENDED',createdAt:'2026-12-01T00:00:00Z',answeredAt:'2026-12-01T00:00:02Z',endedAt:'2026-12-01T00:01:00Z',...extra};}
  };
  attach();for(const externalUserId of ['alice','bob'])result.mapper.mapUser({source:identitySource,externalUserId,callingUserId:'calling:'+externalUserId});
  t.after(()=>{store.close();if(!directory.startsWith(root+path.sep))throw new Error('Fixture path escaped workspace');fs.rmSync(directory,{recursive:true,force:true});});return result;
}
module.exports={fixture,gates};
