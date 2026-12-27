const {randomUUID}=require('node:crypto');
const terminal=new Set(['ENDED','REJECTED','CANCELED','MISSED','FAILED']);
function fail(code,message){throw Object.assign(new Error(message),{code});}
function text(value,name,max=256){if(typeof value!=='string'||!value.length||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw new TypeError('Invalid '+name);return value;}
function uuid(value,name='UUID'){if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw new TypeError('Invalid '+name);return value;}
function scopeOf({tenantId,applicationId,store}){uuid(tenantId,'tenantId');uuid(applicationId,'applicationId');if(typeof store?.transaction!=='function')throw new TypeError('Transactional migration store is required');return JSON.stringify([tenantId,applicationId]);}
function identityKey(source,id){return JSON.stringify([text(source,'identity source',64),text(id,'external user ID')]);}
function userMapping(tx,source,id){const found=tx.get('users',identityKey(source,id));if(!found)fail('IDENTITY_NOT_MAPPED','Host user has no calling identity mapping');return found;}
function createMigrationIdentityMapper(options={}){
  const scope=scopeOf(options),{store}=options;
  return Object.freeze({
    mapUser({source,externalUserId,callingUserId=externalUserId}={}){
      const key=identityKey(source,externalUserId);text(callingUserId,'calling user ID');
      return store.transaction(scope,tx=>{
        const existing=tx.get('users',key);if(existing){if(existing.callingUserId!==callingUserId)fail('IDENTITY_CONFLICT','Identity mappings are immutable');return existing;}
        const reverse=tx.get('userTargets',callingUserId);if(reverse&&reverse.key!==key)fail('IDENTITY_CONFLICT','Calling identity already belongs to another host identity');
        const record={source,externalUserId,callingUserId};tx.put('users',key,record);tx.put('userTargets',callingUserId,{key});return record;
      });
    },
    getUser({source,externalUserId}={}){return store.transaction(scope,tx=>userMapping(tx,source,externalUserId));},
    mapDevice({source,externalUserId,externalDeviceId,deviceId}={}){
      identityKey(source,externalUserId);text(externalDeviceId,'host device ID');if(deviceId!==undefined)uuid(deviceId,'calling device ID');
      const key=JSON.stringify([source,externalUserId,externalDeviceId]);
      return store.transaction(scope,tx=>{
        const user=userMapping(tx,source,externalUserId),existing=tx.get('devices',key);
        if(existing){if(deviceId&&deviceId!==existing.deviceId)fail('IDENTITY_CONFLICT','Device mappings are immutable');return existing;}
        const mapped=deviceId||randomUUID();if(tx.get('deviceTargets',mapped))fail('IDENTITY_CONFLICT','Calling device already belongs to another host device');
        const record={source,externalUserId,externalDeviceId,callingUserId:user.callingUserId,deviceId:mapped};tx.put('devices',key,record);tx.put('deviceTargets',mapped,{key});return record;
      });
    }
  });
}
module.exports={terminal,fail,text,uuid,scopeOf,identityKey,userMapping,createMigrationIdentityMapper};
