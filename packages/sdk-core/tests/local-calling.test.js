const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createCallingClient,createLocalIdentity,createMemoryLocalHistory,createLanSignalingAdapter}=require('..');
const {localSdp}=require('../local-client');
const wait=async predicate=>{for(let attempt=0;attempt<200;attempt++){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,10));}assert.fail('Timed out waiting for local state');};
const sdp='v=0\r\na=fingerprint:sha-256 '+Array(32).fill('AA').join(':')+'\r\n';
class Peer {
  constructor(configuration){this.configuration=configuration;this.connectionState='new';this.signalingState='stable';this.senders=[];}
  addTrack(track){const sender={track,replaceTrack:async value=>{sender.track=value;}};this.senders.push(sender);return sender;}
  getSenders(){return this.senders;}
  async createOffer(){return {type:'offer',sdp};}async createAnswer(){return {type:'answer',sdp};}
  async setLocalDescription(value){this.localDescription=value;}
  async setRemoteDescription(value){this.remoteDescription=value;}
  async addIceCandidate(){}async getStats(){return new Map();}setConfiguration(value){this.configuration=value;}
  close(){this.closed=true;}connect(){this.connectionState='connected';this.onconnectionstatechange?.();}
}
async function fixture(overrides={}) {
  const endpoints=[],traffic=[],media=[],errors=[],records={};
  const names=['alice','bob'];const signers=await Promise.all(names.map(()=>createLocalIdentity()));
  const transports=names.map(()=>{const listeners=new Map();const transport={on(event,listener){listeners.set(event,listener);return()=>listeners.delete(event);},async connect(){listeners.get('connection')?.({connected:true});},async send(envelope){traffic.push(envelope);for(const endpoint of endpoints)if(endpoint!==transport)endpoint.receive(globalThis.structuredClone(envelope));},receive(envelope){listeners.get('message')?.(envelope);},disconnect(){},setConnected(value){listeners.get('connection')?.({connected:value});}};endpoints.push(transport);return transport;});
  const clients=names.map((user,index)=>{
    const peerIndex=1-index,peer=names[peerIndex];records[user]={};
    const history=createMemoryLocalHistory();
    const client=createCallingClient({mode:'local',namespace:'test-app',identity:{userId:user,deviceId:user+'-device'},localIdentity:signers[index],localTrustStore:{getPeer:async id=>records[user][id]},localHistory:history,localSignalingAdapter:transports[index],
      mediaAdapter:{uuid:randomUUID,capabilities:{audio:true,video:true},createPeer:config=>new Peer(config),description:value=>value,iceCandidate:value=>value,
        async capture(){const tracks=['audio','video'].map(kind=>({kind,id:randomUUID(),enabled:true,stop(){this.stopped=true;}}));const stream={getTracks:()=>tracks,getAudioTracks:()=>tracks.filter(track=>track.kind==='audio'),getVideoTracks:()=>tracks.filter(track=>track.kind==='video')};media.push(stream);return stream;}},
      getAccessToken:()=>assert.fail('Offline must not request a token'),fetch:()=>assert.fail('Offline must not fetch'),...overrides});
    client.on('error',value=>errors.push(value.error));return {client,history,peer,peerIndex};
  });
  for(let index=0;index<2;index++){const user=names[index],peer=names[1-index];records[user][peer]={peerId:peer,deviceId:peer+'-device',verified:true,blocked:false,expiresAt:new Date(Date.now()+3600000).toISOString(),fingerprint:await signers[index].fingerprint(signers[1-index].publicKey)};}
  await Promise.all(clients.map(value=>value.client.connect()));await wait(()=>clients.every(value=>value.client.discoverPeers().length===1));
  return {a:clients[0].client,b:clients[1].client,clients,signers,transports,traffic,media,errors,records,close:()=>Promise.all(clients.map(value=>value.client.dispose()))};
}
test('offline signed invite/accept negotiates host-only media, reaches ACTIVE and saves isolated terminal history',async()=>{
  const f=await fixture();try {
    let incoming=0;f.b.on('incomingCall',()=>incoming++);
    const call=await f.a.startCall({peerIds:['bob'],kind:'video',mode:'local'});assert.equal(incoming,1);
    const remote=f.b.getCalls()[0];await remote.accept();await wait(()=>call.pc?.remoteDescription&&remote.pc?.remoteDescription);
    assert.deepEqual(call.pc.configuration.iceServers,[]);assert.deepEqual(remote.pc.configuration.iceServers,[]);
    call.pc.connect();remote.pc.connect();await wait(()=>call.snapshot.state==='ACTIVE'&&remote.snapshot.state==='ACTIVE');
    await remote.setMicrophoneEnabled(false);assert.equal(remote.localStream.getAudioTracks()[0].enabled,false);
    await remote.end();await wait(()=>call.closed&&remote.closed);
    for(const client of [f.a,f.b]){const {calls}=await client.getHistory();assert.equal(calls.length,1);assert.equal(calls[0].mode,'local');assert.equal(calls[0].state,'ENDED');assert.ok(!JSON.stringify(calls).includes('fingerprint'));}
    assert.ok(f.media.every(stream=>stream.getTracks().every(track=>track.stopped)));assert.equal(f.errors.length,0);
  }finally{await f.close();}
});
test('blocked/unknown peers, online mode and canceled capture fail closed without online fallback',async()=>{
  const f=await fixture();try{
    f.records.alice.bob.blocked=true;
    await assert.rejects(f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'}),{code:'LOCAL_TRUST_REQUIRED'});
    await assert.rejects(f.a.startCall({peerIds:['unknown'],kind:'audio',mode:'local'}),{code:'LOCAL_TRUST_REQUIRED'});
    await assert.rejects(f.a.startCall({peerIds:['bob'],kind:'audio',mode:'online'}),{code:'UNSUPPORTED'});
    const controller=new AbortController();controller.abort();await assert.rejects(f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'},{signal:controller.signal}),{code:'CANCELED'});
    assert.equal(f.media.length,0);
  }finally{await f.close();}
});
test('forged, cross-scope and replayed invitations cannot ring; rejection and cancellation are terminal',async()=>{
  const f=await fixture();try{
    let rings=0;f.b.on('incomingCall',()=>rings++);
    const call=await f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'});
    const invite=f.traffic.find(envelope=>envelope.body.type==='invite');
    f.transports[1].receive(invite);
    const forged=globalThis.structuredClone(invite);forged.body.id=randomUUID();forged.body.payload.call.id=randomUUID();f.transports[1].receive(forged);
    const foreign=globalThis.structuredClone(invite);foreign.body.namespace='other';f.transports[1].receive(foreign);
    await f.b.getCalls()[0].reject();await wait(()=>call.closed);assert.equal(call.snapshot.state,'REJECTED');assert.equal(rings,1);
    const next=await f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'});await next.cancel();await wait(()=>f.b.getCalls()[1].closed);assert.equal(next.snapshot.state,'CANCELED');
    assert.ok(f.errors.some(error=>error.code==='LOCAL_AUTH_FAILED'));
  }finally{await f.close();}
});
test('local ring timeout cleans capture',async()=>{
  const f=await fixture({ringTimeoutMs:150});try{
    const call=await f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'});await wait(()=>call.closed);assert.equal(call.snapshot.state,'MISSED');
    assert.ok(f.media[0].getTracks().every(track=>track.stopped));
  }finally{await f.close();}
});

test('relay loss leaves established local media independent',async()=>{
  const f=await fixture();try{
    const next=await f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'});await f.b.getCalls()[0].accept();await wait(()=>next.pc?.remoteDescription);next.pc.connect();f.b.getCalls()[0].pc.connect();await wait(()=>next.snapshot.state==='ACTIVE');
    f.transports[0].setConnected(false);assert.equal(next.closed,false);assert.equal(next.pc.connectionState,'connected');
    f.transports[0].setConnected(true);await wait(()=>f.a.connected);assert.equal(next.closed,false);
  }finally{await f.close();}
});
test('local transport rejects public relay addresses and SDP removes non-host candidates',()=>{
  for(const url of ['wss://example.com/local','ws://10.attacker.example/local','ws://192.168.attacker.example/local','ws://8.8.8.8/local','ws://user:secret@192.168.1.2/local'])assert.throws(()=>createLanSignalingAdapter({url}),{code:'INVALID_CONFIGURATION'});
  const description=sdp+'a=candidate:1 1 udp 1 192.168.1.2 5000 typ host\r\na=candidate:2 1 udp 1 8.8.8.8 5001 typ srflx\r\n';
  assert.match(localSdp(description),/typ host/);assert.doesNotMatch(localSdp(description),/srflx|8\.8\.8\.8/);
});
test('local history export requires explicit consent and does not perform synchronization',async()=>{
  const f=await fixture();try{await assert.rejects(f.a.exportLocalHistory(),{code:'LOCAL_CONSENT_REQUIRED'});const call=await f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'});await call.cancel();const exported=await f.a.exportLocalHistory({consent:true});assert.equal(exported.calls[0].mode,'local');assert.equal(exported.namespace,'test-app');assert.ok(Object.isFrozen(exported.calls));}finally{await f.close();}
});
test('simultaneous local invitations select one caller and release the losing capture',async()=>{
  const f=await fixture();try{
    const results=await Promise.allSettled([f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'}),f.b.startCall({peerIds:['alice'],kind:'audio',mode:'local'})]);
    assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'rejected');
    const live=f.b.getCalls().filter(call=>!call.closed);assert.equal(live.length,1);assert.equal(live[0].snapshot.initiatorId,'alice');assert.ok(f.media[1].getTracks().every(track=>track.stopped));
  }finally{await f.close();}
});
test('expired keys, mismatched devices and substituted signing identities cannot invite',async()=>{
  const f=await fixture();try{
    const original={...f.records.alice.bob};f.records.alice.bob.expiresAt=new Date(Date.now()-1000).toISOString();await assert.rejects(f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'}),{code:'LOCAL_TRUST_REQUIRED'});
    f.records.alice.bob={...original};const fresh=await createLocalIdentity();
    const invite={v:1,namespace:'test-app',from:'alice',deviceId:'alice-device',to:'bob',toDeviceId:'bob-device',toKey:await fresh.fingerprint(f.signers[1].publicKey),session:randomUUID(),toSession:randomUUID(),id:randomUUID(),seq:0,at:Date.now(),type:'hello',payload:{}};
    f.transports[1].receive({body:invite,key:fresh.publicKey,signature:await fresh.sign(invite)});
    await new Promise(resolve=>setTimeout(resolve,30));assert.equal(f.b.getCalls().length,0);assert.equal(f.media.length,0);
  }finally{await f.close();}
});
test('disposing during local capture releases late media and never sends an invite',async()=>{
  const f=await fixture();try{
    let complete,started;const capturing=new Promise(resolve=>{started=resolve;});const original=f.a.options.mediaAdapter.capture;
    f.a.options.mediaAdapter.capture=()=>{started();return new Promise(resolve=>{complete=resolve;});};
    const operation=f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'});await capturing;await f.a.dispose();const media=await original();complete(media);
    await assert.rejects(operation,{code:'CANCELED'});assert.ok(media.getTracks().every(track=>track.stopped));assert.equal(f.traffic.filter(envelope=>envelope.body.type==='invite').length,0);
  }finally{await f.close();}
});
test('permission denial is normalized and cannot create a local invitation',async()=>{
  const f=await fixture();try{f.a.options.mediaAdapter.capture=async()=>{throw Object.assign(new Error('denied'),{name:'NotAllowedError'});};await assert.rejects(f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'}),{code:'PERMISSION_DENIED'});assert.equal(f.b.getCalls().length,0);assert.equal(f.media.length,0);}finally{await f.close();}
});
test('a user can end and release local capture immediately after trust revocation',async()=>{
  const f=await fixture();try{const call=await f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'});await f.b.getCalls()[0].accept();await wait(()=>call.pc?.remoteDescription);f.records.alice.bob.blocked=true;await call.end();assert.equal(call.snapshot.state,'ENDED');assert.ok(f.media[0].getTracks().every(track=>track.stopped));}finally{await f.close();}
});
test('authenticated SDP fingerprint substitution and non-host ICE terminate local media',async()=>{
  for(const type of ['rtc:offer','rtc:ice']){
    const f=await fixture();try{
      const call=await f.a.startCall({peerIds:['bob'],kind:'audio',mode:'local'});const remote=f.b.getCalls()[0];await remote.accept();await wait(()=>call.pc?.remoteDescription&&remote.pc?.remoteDescription);
      await f.a.command(call.id,type,type==='rtc:offer'?{sdp:sdp.replaceAll('AA','BB'),negotiationId:randomUUID()}:{negotiationId:call.negotiationId,candidate:{candidate:'candidate:1 1 udp 1 8.8.8.8 5000 typ srflx',sdpMid:'0',sdpMLineIndex:0}});
      await wait(()=>remote.closed&&call.closed);assert.equal(remote.snapshot.state,'FAILED');assert.ok(f.media.every(stream=>stream.getTracks().every(track=>track.stopped)));
    }finally{await f.close();}
  }
});

