const {randomUUID,createHash}=require('node:crypto');
const {terminal,fail,text,uuid,scopeOf,userMapping}=require('./migration-common');
function timestamp(value,name){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(Date.parse(value)))throw new TypeError('Invalid '+name+'; an explicit timezone is required');return new Date(value).toISOString();}
function normalize(record){
  const sourceCallId=text(record.sourceCallId,'source call ID'),initiatorId=text(record.initiatorId,'initiator ID');
  if(!Array.isArray(record.participantIds)||record.participantIds.length<2||record.participantIds.length>8||new Set(record.participantIds).size!==record.participantIds.length||!record.participantIds.includes(initiatorId))throw new TypeError('History requires two to eight distinct participants including the initiator');
  const participantIds=record.participantIds.map(id=>text(id,'participant ID')).sort();
  if(!terminal.has(record.state)||!['audio','video'].includes(record.kind)||!['online','local'].includes(record.mode))throw new TypeError('Only canonical terminal call metadata can be imported');
  const createdAt=timestamp(record.createdAt,'createdAt'),endedAt=timestamp(record.endedAt,'endedAt'),answeredAt=record.answeredAt==null?null:timestamp(record.answeredAt,'answeredAt');
  if(endedAt<createdAt||(answeredAt&&(answeredAt<createdAt||answeredAt>endedAt)))throw new TypeError('History timestamps are out of order');
  const endReason=record.endReason==null?null:text(record.endReason,'end reason',128);
  const localHistoryConsentReference=record.mode==='local'?text(record.localHistoryConsentReference,'explicit local history consent reference',512):null;
  return {sourceCallId,initiatorId,participantIds,kind:record.kind,mode:record.mode,state:record.state,createdAt,answeredAt,endedAt,endReason,localHistoryConsentReference};
}
/** Imports a read-only archive, never live calls, events, invites or an online history replay. */
function createHistoryMigration(options={}){
  const scope=scopeOf(options),{tenantId,applicationId,store,identitySource,authorize}=options;
  text(identitySource,'identity source',64);if(typeof authorize!=='function')throw new TypeError('Host history authorization is required');
  const source=sourceName=>text(sourceName,'history source',64);
  return Object.freeze({
    plan({source:sourceName,records}={}){
      source(sourceName);if(!Array.isArray(records)||records.length>500)throw new TypeError('A batch contains at most 500 records');
      const normalized=records.map(normalize),seen=new Set();
      return store.transaction(scope,tx=>{
        let insert=0,unchanged=0;for(const record of normalized){const key=JSON.stringify([sourceName,record.sourceCallId]);if(seen.has(key))fail('HISTORY_CONFLICT','Duplicate source call in batch');seen.add(key);
          record.participantIds.forEach(id=>userMapping(tx,identitySource,id));const existing=tx.get('history',key);
          if(existing){if(JSON.stringify(existing.metadata)!==JSON.stringify(record))fail('HISTORY_CONFLICT','Imported source call changed; resolve explicitly before continuing');unchanged++;}else insert++;
        }
        return {insert,unchanged,total:normalized.length};
      });
    },
    importBatch({source:sourceName,batchId,records,dryRun=true}={}){
      source(sourceName);uuid(batchId,'history batch ID');if(typeof dryRun!=='boolean')throw new TypeError('dryRun must be boolean');
      if(!Array.isArray(records)||records.length>500)throw new TypeError('A batch contains at most 500 records');
      const normalized=records.map(normalize),seen=new Set(),inputDigest=createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
      return store.transaction(scope,tx=>{
        const existingBatch=tx.get('historyBatches',batchId);
        if(existingBatch){if(existingBatch.source!==sourceName||existingBatch.inputDigest!==inputDigest)fail('IDEMPOTENCY_CONFLICT','History batch ID was reused with a different input');if(existingBatch.rolledBack)fail('BATCH_ROLLED_BACK','Use a new batch ID for an intentional re-import');return {batchId,insert:existingBatch.keys.length,unchanged:existingBatch.total-existingBatch.keys.length,dryRun,alreadyApplied:true};}
        const insert=[];let unchanged=0;
        for(const metadata of normalized){
          const key=JSON.stringify([sourceName,metadata.sourceCallId]);if(seen.has(key))fail('HISTORY_CONFLICT','Duplicate source call in batch');seen.add(key);
          const identities=metadata.participantIds.map(id=>userMapping(tx,identitySource,id));const prior=tx.get('history',key);
          if(prior){if(JSON.stringify(prior.metadata)!==JSON.stringify(metadata))fail('HISTORY_CONFLICT','Imported source call changed; migration is atomic');unchanged++;continue;}
          insert.push({key,value:{id:randomUUID(),source:sourceName,batchId,provider:'legacy',readOnly:true,metadata,identities,importedAt:new Date().toISOString()}});
        }
        if(!dryRun){
          for(const {key,value} of insert)tx.put('history',key,value);
          // The manifest captures the exact inserted records. Rollback never deletes another batch's or a subsequently edited record.
          const manifest={source:sourceName,inputDigest,total:normalized.length,keys:insert.map(({key})=>key),records:insert.map(({value})=>value),rolledBack:false};
          // Keep manifests within the per-record store bound by splitting large batches into individually checked entries.
          const {records:inserted,...header}=manifest;tx.put('historyBatches',batchId,header);
          inserted.forEach((value,index)=>tx.put('historyManifest',JSON.stringify([batchId,index]),value));
        }
        return {batchId,insert:insert.length,unchanged,dryRun,alreadyApplied:false};
      });
    },
    rollbackBatch({batchId,dryRun=true}={}){
      uuid(batchId,'history batch ID');if(typeof dryRun!=='boolean')throw new TypeError('dryRun must be boolean');
      return store.transaction(scope,tx=>{
        const batch=tx.get('historyBatches',batchId);if(!batch)fail('NOT_FOUND','History batch not found');if(batch.rolledBack)return {batchId,remove:0,dryRun,alreadyRolledBack:true};
        for(const [index,key] of batch.keys.entries())if(JSON.stringify(tx.get('history',key))!==JSON.stringify(tx.get('historyManifest',JSON.stringify([batchId,index]))))fail('ROLLBACK_CONFLICT','Imported history changed; rollback refused without deleting anything');
        if(!dryRun){for(const [index,key] of batch.keys.entries()){tx.delete('history',key);tx.delete('historyManifest',JSON.stringify([batchId,index]));}tx.put('historyBatches',batchId,{...batch,rolledBack:true,rolledBackAt:new Date().toISOString()});}
        return {batchId,remove:batch.keys.length,dryRun,alreadyRolledBack:false};
      });
    },
    async getHistory({actorId,cursor,limit=20}={}){
      text(actorId,'authenticated actor');if(!Number.isInteger(limit)||limit<1||limit>100)throw new TypeError('History limit must be 1..100');if(cursor!==undefined)uuid(cursor,'history cursor');
      if(await authorize({tenantId,applicationId,actorId,operation:'history'})!==true)fail('FORBIDDEN','Host history access denied');
      return store.transaction(scope,tx=>{
        const records=tx.list('history').map(row=>row.value).filter(row=>row.metadata.participantIds.includes(actorId)).sort((a,b)=>b.metadata.createdAt.localeCompare(a.metadata.createdAt)||a.id.localeCompare(b.id));
        const offset=cursor===undefined?0:records.findIndex(row=>row.id===cursor)+1;if(cursor!==undefined&&offset===0)fail('INVALID_CURSOR','History cursor is unavailable');
        const items=records.slice(offset,offset+limit);return {items,nextCursor:offset+limit<records.length?items.at(-1).id:null};
      });
    }
  });
}
module.exports={createHistoryMigration};
