// This file runs unchanged in a clean project that installed only packed SDKs.
const assert=require('node:assert/strict');
const server=require('@calling-internal/sdk-server'),core=require('@calling-internal/sdk-core');
const web=require('@calling-internal/sdk-web'),native=require('@calling-internal/sdk-react-native');
const protocol=require('@calling-internal/protocol'),ui=require('@calling-internal/ui-react'),nativeUi=require('@calling-internal/ui-react-native');
async function main(){
  if(process.env.CALLING_PACKED_TEST_API_URL){
    const {randomUUID}=require('node:crypto'),apiUrl=process.env.CALLING_PACKED_TEST_API_URL;
    const host=server.createCallingServerClient({apiUrl,apiKey:process.env.CALLING_PACKED_TEST_API_KEY}),clients=[];
    const wait=async predicate=>{for(let index=0;index<200;index++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,30));}throw new Error('Packed calling lifecycle did not complete');};
    try{
      for(const userId of ['inventory:employee:42','inventory:employee:77']){
        const deviceId=randomUUID();const mediaAdapter={uuid:randomUUID,capabilities:{audio:true},createPeer:()=>{throw new Error('Reject-before-media must not create a peer');},capture:async()=>{const track={id:randomUUID(),kind:'audio',enabled:true,stop(){this.stopped=true;}};return {getTracks:()=>[track],getAudioTracks:()=>[track],getVideoTracks:()=>[]};}};
        const client=core.createCallingClient({apiUrl,signalingUrl:apiUrl,directOnly:true,mediaAdapter,getAccessToken:()=>host.issueToken({userId,deviceId,platform:'other',scopes:['calls:read','calls:write','devices:write','signaling:write','ice:read']})});clients.push(client);await client.connect();
      }
      let rejected;clients[1].on('incomingCall',({call})=>{rejected=call.reject();});const call=await clients[0].startCall({peerIds:['inventory:employee:77'],kind:'audio',mode:'online'});await wait(()=>call.getState().state==='REJECTED');await rejected;
      assert.equal((await clients[0].getHistory()).calls[0].state,'REJECTED');console.log('Packed external SDK exchanges real user tokens, connects Socket.IO, invites/rejects and reads PostgreSQL history.');
    }finally{await Promise.all(clients.map(client=>client.dispose()));}
    return;
  }
  let input;
  const host=server.createCallingServerClient({apiUrl:'https://calling.example',apiKey:'server-only-fixture',fetch:async(url,options)=>{input={url,options};return {ok:true,json:async()=>({data:{accessToken:'short-lived-user-token'}})};}});
  const result=await host.issueToken({userId:'inventory:employee:42',deviceId:'00000000-0000-4000-8000-000000000042',platform:'web',scopes:['calls:read']});assert.equal(result.accessToken,'short-lived-user-token');assert.equal(JSON.parse(input.options.body).userId,'inventory:employee:42');
  assert.equal(typeof web.createCallingClient,'function');assert.equal(typeof native.createCallingClient,'function');assert.equal(typeof core.createLocalCallingClient,'function');assert.ok(protocol.CALL_STATES.includes('ACTIVE'));assert.equal(typeof ui.CallingControls,'function');assert.equal(typeof nativeUi.CallingControls,'function');
  const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
  const directory=fs.mkdtempSync(path.join(process.cwd(),'.calling-migration-smoke-'));let migrationStore;
  try{
    migrationStore=server.createSqliteMigrationStore({filename:path.join(directory,'migration.sqlite')});
    const options={tenantId:randomUUID(),applicationId:randomUUID(),identitySource:'packed-host',store:migrationStore,authorize:async()=>false};
    const mapper=server.createMigrationIdentityMapper(options);assert.equal(mapper.mapUser({source:'packed-host',externalUserId:'inventory:employee:42'}).callingUserId,'inventory:employee:42');
    assert.equal(server.createMigrationCoordinator({...options,providers:{}}).getPolicy().independentEnabled,false);
    assert.equal(typeof server.createHistoryMigration(options).rollbackBatch,'function');assert.equal(typeof server.createIndependentMigrationProvider,'function');
  }finally{migrationStore?.close();fs.rmSync(directory,{recursive:true,force:true});}
  console.log('Packed server/web/native/core/protocol/UI exports work in an unrelated host identity system.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
