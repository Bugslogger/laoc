const {createLocalIdentity,historyRecord,CallingError}=require('@calling-internal/sdk-core');

/** IndexedDB stores non-extractable CryptoKeys, trust and metadata under an explicit scope. */
async function createBrowserLocalStore({namespace,userId,environment=globalThis}={}) {
  if(!namespace||!userId||!environment.indexedDB)throw new CallingError('UNSUPPORTED','Persistent local calling requires IndexedDB and an explicit identity scope');
  const name='calling-local:'+namespace+':'+userId;
  const database=await new Promise((resolve,reject)=>{const request=environment.indexedDB.open(name,1);request.onupgradeneeded=()=>{for(const store of ['identity','trust','history'])request.result.createObjectStore(store);};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  function transaction(store,mode,operation) {
    return new Promise((resolve,reject)=>{const tx=database.transaction(store,mode);let result;const request=operation(tx.objectStore(store));request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Local storage transaction aborted'));});
  }
  const get=(store,key)=>transaction(store,'readonly',value=>value.get(key));
  const put=(store,key,value)=>transaction(store,'readwrite',object=>object.put(value,key));
  let record=await get('identity','device');
  if(!record){
    const identity=await createLocalIdentity({crypto:environment.crypto}),candidate={deviceId:environment.crypto.randomUUID(),keyPair:identity.keyPair};
    record=await new Promise((resolve,reject)=>{const tx=database.transaction('identity','readwrite'),object=tx.objectStore('identity');const request=object.get('device');let selected;request.onsuccess=()=>{selected=request.result||candidate;if(!request.result)object.put(candidate,'device');};tx.oncomplete=()=>resolve(selected);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
  }
  const identity=await createLocalIdentity({crypto:environment.crypto,keyPair:record.keyPair});
  return {identity,deviceId:record.deviceId,
    trustStore:{getPeer:peerId=>get('trust',peerId),
      async verifyPeer({peerId,deviceId,fingerprint,expiresAt}) {
        if(!peerId||peerId===userId||!deviceId||!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i.test(fingerprint)||!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.now()||Date.parse(expiresAt)>Date.now()+30*86400000)throw new CallingError('LOCAL_TRUST_REQUIRED','Explicit peer verification requires a device, key fingerprint and expiry within 30 days');
        await put('trust',peerId,{peerId,deviceId,fingerprint:fingerprint.toUpperCase(),expiresAt,verified:true,blocked:false});
      },async blockPeer(peerId){const record=await get('trust',peerId);if(record)await put('trust',peerId,{...record,blocked:true});}},
    history:{async put(snapshot){await put('history',snapshot.id,historyRecord(snapshot));const records=await transaction('history','readonly',value=>value.getAll());const old=records.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(500);if(old.length)await new Promise((resolve,reject)=>{const tx=database.transaction('history','readwrite');for(const record of old)tx.objectStore('history').delete(record.id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});},async list(){return (await transaction('history','readonly',value=>value.getAll())).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,500).map(historyRecord);},async clear(){await transaction('history','readwrite',value=>value.clear());}},
    close(){database.close();}};
}
module.exports={createBrowserLocalStore};
