const {CallingError,asError,immutable}=require('./errors');
const {PeerCall,TERMINAL,fingerprints}=require('./peer-call');
const {authorizeLocalPeer}=require('./local-trust');
const {createStreamReleaser}=require('./media-resources');
const {historyRecord}=require('./local-history');
const {isLocalAddress}=require('./local-transport');

const IDENTIFIER=/^[A-Za-z0-9_.:@-]{1,160}$/;
const validId=value=>typeof value==='string'&&IDENTIFIER.test(value);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>new CallingError(code,message);
function hostCandidate(candidate) {
  if(candidate===null)return true;
  if(typeof candidate?.candidate!=='string'||candidate.candidate.length>2048)return false;
  const parts=candidate.candidate.trim().split(/\s+/);
  return /^candidate:/.test(parts[0])&&parts[6]==='typ'&&parts[7]==='host'&&(isLocalAddress(parts[4]||'')||/^[a-z0-9-]{1,100}\.local$/i.test(parts[4]||''));
}
function localSdp(sdp) {
  if(typeof sdp!=='string'||sdp.length>65536)throw fail('INVALID_SDP','Invalid local description');
  return sdp.split(/\r?\n/).filter(line=>!line.startsWith('a=candidate:')||hostCandidate({candidate:line.slice(2)})).join('\r\n');
}
class LocalPeerCall extends PeerCall {
  async receive(message) {
    const payload=message.payload;
    if(message.type==='rtc:ice'&&!hostCandidate(payload.candidate))throw fail('LOCAL_CANDIDATE_FORBIDDEN','Only host candidates are allowed');
    if(message.type==='rtc:offer'||message.type==='rtc:answer') {
      fingerprints(payload.sdp);
      if(localSdp(payload.sdp)!==payload.sdp.replace(/\r?\n/g,'\r\n'))throw fail('LOCAL_CANDIDATE_FORBIDDEN','Local descriptions cannot contain relay or server-reflexive candidates');
    }
    await super.receive(message);
    if(!this.closed&&['rtc:offer','rtc:answer'].includes(message.type)&&this.pc&&['connected','completed'].includes(this.pc.connectionState||this.pc.iceConnectionState)) {
      this.reported=false;await this.reportConnected();
    }
  }
  async signal(type,payload,requestId) {
    if(type==='rtc:ice'&&!hostCandidate(payload.candidate))return;
    if(payload.sdp)payload={...payload,sdp:localSdp(payload.sdp)};
    return super.signal(type,payload,requestId);
  }
  async fail(error) {
    if(this.closed)return;this.emit('error',{error:asError(error)});
    if(['LOCAL_SIGNALING_OFFLINE','LOCAL_PEER_UNREACHABLE'].includes(error.code)&&this.pc) {
      this.timer(()=>{if(!this.closed&&!['connected','completed'].includes(this.pc?.connectionState||this.pc?.iceConnectionState))this.client.failLocal(this,'LOCAL_RECOVERY_TIMEOUT');},this.client.options.reconnectTimeoutMs??30000);
      return;
    }
    await this.client.failLocal(this,error.code||'MEDIA_ERROR');
  }
}

/** Offline-only foreground 1:1. No HTTP, token provider, STUN, TURN or cloud fallback. */
function createLocalCallingClient(options={}) {
  const {mediaAdapter:adapter,localSignalingAdapter:transport,localIdentity:signer,localTrustStore:trustStore,localHistory:history}=options;
  const identity=options.identity,namespace=options.namespace;
  if(!adapter?.uuid||!adapter?.createPeer||!transport?.on||!transport?.send||!signer?.sign||!signer?.verify||!signer?.fingerprint||!signer.publicKey||!history?.put||!history?.list||!trustStore?.getPeer||!validId(namespace)||!validId(identity?.userId)||!validId(identity?.deviceId))throw fail('INVALID_CONFIGURATION','Local mode requires scoped identity, signer, trust, history, media and local signaling adapters');
  if(options.iceTransportPolicy==='relay'||options.getIceServers)throw fail('INVALID_CONFIGURATION','Local mode forbids TURN/STUN providers');
  const ringMs=options.ringTimeoutMs??30000,setupMs=options.setupTimeoutMs??20000,reconnectMs=options.reconnectTimeoutMs??30000;
  for(const timeout of [ringMs,setupMs,reconnectMs])if(!Number.isInteger(timeout)||timeout<100||timeout>120000)throw fail('INVALID_CONFIGURATION','Local deadlines must be between 100 and 120000 milliseconds');
  const listeners=new Map(),calls=new Map(),peers=new Map(),seen=new Map(),pending=new Map(),tombstones=new Set();
  let disposed=false,connected=false,session=adapter.uuid(),heartbeat,connectPromise,capturing=false,queue=Promise.resolve(),saving=Promise.resolve(),seq=0;
  const releaseStream=createStreamReleaser(adapter);
  const client={options:{...options,directOnly:true,iceTransportPolicy:'all'},identity:Object.freeze({...identity}),uuid:()=>adapter.uuid(),releaseStream,
    // Override caller-supplied ICE options at the final platform boundary as well.
    adapter:{...adapter,createPeer:()=>adapter.createPeer({iceServers:[],iceTransportPolicy:'all',iceCandidatePoolSize:0})},
    get connected(){return connected;},
    on(event,listener){if(typeof listener!=='function')throw new TypeError('Listener required');if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(listener);return()=>listeners.get(event)?.delete(listener);},
    emit(event,data){for(const listener of listeners.get(event)||[]){try{listener(data);}catch{/* Host callbacks cannot change protocol state. */}}},
    getCapabilities(){return Object.freeze({...Object.fromEntries(Object.entries(adapter.capabilities).map(([name,supported])=>[name,!!supported&&options.capabilities?.[name]!==false])),online:false,localCalling:true,groupCalling:false,discovery:true,wifiDirect:false});},
    getCalls(){return Object.freeze([...calls.values()]);},
    discoverPeers(){return immutable([...peers.entries()].filter(([,peer])=>Date.now()-peer.lastSeen<10000).map(([userId,peer])=>({userId,deviceId:peer.deviceId,verified:true})));},
    async iceServers(){return [];},
    async snapshot(id){return lookup(id).snapshot;},
    async getHistory(){await saving;return {calls:await history.list(),nextCursor:null};},
    async exportLocalHistory({consent=false}={}){if(consent!==true)throw fail('LOCAL_CONSENT_REQUIRED','Explicit consent is required to export local history');await saving;return immutable({namespace,mode:'local',calls:(await history.list()).map(historyRecord)});},
    async clearHistory(){if(!history.clear)throw fail('UNSUPPORTED','History deletion is unavailable');await saving;await history.clear();},
    async connect(){
      if(disposed)throw fail('DISPOSED','Local client is disposed');
      if(connected)return client;if(connectPromise)return connectPromise;
      connectPromise=(async()=>{
        for(const record of await history.list()) {
          tombstones.add(record.id);
          if(!TERMINAL.has(record.state))await history.put({...record,state:'FAILED',revision:record.revision+1,endedAt:new Date().toISOString(),endReason:'LOCAL_SESSION_RESTARTED'});
        }
        await transport.connect();
        if(disposed){transport.disconnect();throw fail('DISPOSED','Local client is disposed');}
        connected=true;await announce();
        heartbeat=setInterval(()=>tick().catch(error=>emitError(error)),2000);
        return client;
      })().finally(()=>{connectPromise=null;});return connectPromise;
    },
    async startCall(input,{signal,...captureOptions}={}) {
      ready();idle();checkCanceled(signal);
      if(input?.mode!=='local'||!Array.isArray(input.peerIds)||input.peerIds.length!==1||!['audio','video'].includes(input.kind))throw fail('UNSUPPORTED','Local mode supports explicit local 1:1 audio/video only');
      const peerId=input.peerIds[0];await trusted(peerId);const peer=peers.get(peerId);
      if(!peer||Date.now()-peer.lastSeen>10000)throw fail('LOCAL_PEER_UNREACHABLE','Peer is not reachable on this LAN; verify address, permissions and AP isolation');
      mediaCapability(input.kind);capturing=true;let stream,call;
      try {
        stream=await adapter.capture({kind:input.kind,...captureOptions});checkCanceled(signal);idle(true);
        const now=new Date().toISOString();
        call=store({id:adapter.uuid(),kind:input.kind,mode:'local',topology:'p2p',state:'RINGING',revision:1,initiatorId:identity.userId,createdAt:now,answeredAt:null,endedAt:null,endReason:null,deadlineAt:new Date(Date.now()+ringMs).toISOString(),participants:[{userId:identity.userId,deviceId:identity.deviceId,role:'initiator',state:'ringing'},{userId:peerId,deviceId:peer.deviceId,role:'member',state:'ringing'}]});
        call.attach(stream);stream=null;await request(peerId,'invite',{call:call.snapshot});checkCanceled(signal);return call;
      }catch(error){releaseStream(stream);const failure=asError(error);if(call&&!call.closed)await client.failLocal(call,failure.code);throw failure;}finally{capturing=false;}
    },
    async accept(id,{signal,...captureOptions}={}) {
      ready();idle(false,id);checkCanceled(signal);const call=lookup(id);
      if(call.closed||call.initiator()||call.snapshot.state!=='RINGING')throw fail('INVALID_STATE','Only an incoming ringing local call can be accepted');
      await trusted(call.peer().userId);mediaCapability(call.snapshot.kind);capturing=true;let stream;
      try {
        stream=await adapter.capture({kind:call.snapshot.kind,...captureOptions});checkCanceled(signal);
        if(call.closed)throw fail('CALL_CLOSED','Local invitation expired during permission request');
        call.attach(stream);stream=null;await client.action(call,'accept');checkCanceled(signal);await call.ensurePeer();return call;
      }catch(error){releaseStream(stream);const failure=asError(error);if(!call.closed)await client.failLocal(call,failure.code);throw failure;}finally{capturing=false;}
    },
    async reject(id){return client.action(lookup(id),'reject');},async cancel(id){return client.action(lookup(id),'cancel');},async end(id){return client.action(lookup(id),'end');},
    async action(call,action) {
      if(call.closed)return call;
      const terminal=['reject','cancel','end','leave'].includes(action);
      if(terminal){
        if(action==='reject'&&(call.initiator()||call.snapshot.state!=='RINGING')||action==='cancel'&&(!call.initiator()||call.snapshot.state!=='RINGING')||['end','leave'].includes(action)&&call.snapshot.state==='RINGING')throw fail('INVALID_STATE','Invalid local terminal action');
        call.cleanup();
      }
      try{await trusted(call.peer().userId);}catch(error){if(!terminal)throw error;await finish(call,action==='reject'?'REJECTED':action==='cancel'?'CANCELED':'ENDED','LOCAL_TRUST_REVOKED');return call;}
      if(call.initiator()){try{await applyAction(call,action,identity.userId);}catch(error){if(!terminal)throw error;}}
      else {
        try{const snapshot=await request(call.peer().userId,'action',{callId:call.id,action});applyRemote(call,snapshot);}
        catch(error){if(!terminal)throw error;await finish(call,action==='reject'?'REJECTED':'ENDED','LOCAL_PEER_UNREACHABLE');}
      }
      return call;
    },
    async command(id,type,payload={}) {
      const call=lookup(id);if(call.closed)throw fail('CALL_CLOSED','Local call is closed');
      if(type==='call:state') {
        if(call.initiator())await applyAction(call,payload.state==='ACTIVE'?'connected':'reconnecting',identity.userId);
        else await request(call.peer().userId,'action',{callId:id,action:payload.state==='ACTIVE'?'connected':'reconnecting'}).then(snapshot=>applyRemote(call,snapshot));
      }else if(type==='call:resume'){await transmit(call.peer().userId,'resume',{callId:id});}
      else if(['rtc:offer','rtc:answer','rtc:ice','rtc:restart','call:quality'].includes(type))await transmit(call.peer().userId,'signal',{callId:id,type,payload});
      else throw fail('UNSUPPORTED','Unsupported local command');
      return {ok:true};
    },
    async failLocal(call,reason){await finish(call,'FAILED',reason);if(connected)await transmit(call.peer().userId,'terminal',{callId:call.id,reason,state:'FAILED'}).catch(()=>{});},
    async dispose(){
      if(disposed)return;disposed=true;clearInterval(heartbeat);
      for(const call of calls.values())if(!TERMINAL.has(call.snapshot.state)){await finish(call,call.snapshot.state==='RINGING'?(call.initiator()?'CANCELED':'REJECTED'):'ENDED','LOCAL_CLIENT_DISPOSED');if(connected)await transmit(call.peer().userId,'terminal',{callId:call.id,reason:'LOCAL_CLIENT_DISPOSED'}).catch(()=>{});}
      connected=false;removeMessage();removeConnection();transport.disconnect();
      for(const item of pending.values()){clearTimeout(item.timer);item.reject(fail('DISPOSED','Local client disposed'));}pending.clear();
      calls.forEach(call=>call.cleanup());await saving;adapter.dispose?.();listeners.clear();peers.clear();
    }
  };
  client.subscribe=client.on;client.logout=client.dispose;
  function emitError(error){client.emit('error',{error:asError(error)});}
  function ready(){if(disposed)throw fail('DISPOSED','Local client disposed');if(!connected)throw fail('LOCAL_SIGNALING_OFFLINE','Connect local signaling first');}
  function checkCanceled(signal){if(disposed||signal?.aborted)throw fail('CANCELED','Local operation canceled');}
  function idle(ignoreCapture=false,except){if(!ignoreCapture&&capturing||[...calls.values()].some(call=>!call.closed&&call.id!==except))throw fail('BUSY','A local call is already pending or active');}
  function mediaCapability(kind){if(!client.getCapabilities().audio||kind==='video'&&!client.getCapabilities().video)throw fail('UNSUPPORTED','Requested local media is unavailable');}
  function lookup(id){const call=calls.get(id);if(!call)throw fail('CALL_NOT_FOUND','Unknown local call');return call;}
  async function trusted(peerId,key,deviceId) {
    if(!validId(peerId)||peerId===identity.userId)throw fail('LOCAL_TRUST_REQUIRED','Invalid peer');
    const full=await trustStore.getPeer(peerId),record=await authorizeLocalPeer({peerId,trustStore:{getPeer:async()=>full}});
    if(!validId(full.deviceId)||deviceId&&deviceId!==full.deviceId||key&&await signer.fingerprint(key)!==record.fingerprint)throw fail('LOCAL_TRUST_REQUIRED','Local key or device does not match verified trust');
    return full;
  }
  function persist(snapshot){const record=historyRecord(snapshot);saving=saving.then(()=>history.put(record)).catch(error=>emitError(new CallingError('LOCAL_HISTORY_FAILED','Local history could not be saved',{cause:error})));return saving;}
  function store(snapshot) {
    if(calls.size>=50){const old=[...calls.values()].find(call=>call.closed);if(old)calls.delete(old.id);else throw fail('CALL_LIMIT','Too many local call handles');}
    const call=new LocalPeerCall(client,snapshot);calls.set(call.id,call);persist(snapshot);client.emit('stateChanged',{callId:call.id,state:call.snapshot});deadline(call);return call;
  }
  function update(call,snapshot){if(snapshot.revision<=call.snapshot.revision)return;require('./index').applySnapshot(call.snapshot,snapshot);persist(snapshot);call.update(snapshot);deadline(call);}
  function deadline(call) {
    clearTimeout(call.localDeadline);
    if(TERMINAL.has(call.snapshot.state))return;
    const ms=Date.parse(call.snapshot.deadlineAt)-Date.now();
    if(Number.isFinite(ms))call.localDeadline=call.timer(()=>finish(call,call.snapshot.state==='RINGING'?'MISSED':'FAILED',call.snapshot.state==='RINGING'?'LOCAL_RING_TIMEOUT':'LOCAL_CONNECTION_TIMEOUT').then(()=>transmit(call.peer().userId,'terminal',{callId:call.id,reason:call.snapshot.endReason,state:call.snapshot.state})).catch(()=>{}),Math.max(0,ms));
  }
  async function finish(call,state,reason){
    if(TERMINAL.has(call.snapshot.state))return;
    update(call,{...call.snapshot,state,revision:call.snapshot.revision+1,deadlineAt:null,endedAt:new Date().toISOString(),endReason:reason,participants:call.snapshot.participants.map(peer=>({...peer,state:'left'}))});tombstones.add(call.id);await saving;
  }
  async function applyAction(call,action,actor) {
    const state=call.snapshot.state,isCaller=actor===call.snapshot.initiatorId;
    if(TERMINAL.has(state))return call.snapshot;
    let next;
    if(action==='accept'&&!isCaller&&state==='RINGING')next='CONNECTING';
    else if(action==='reject'&&!isCaller&&state==='RINGING')next='REJECTED';
    else if(action==='cancel'&&isCaller&&state==='RINGING')next='CANCELED';
    else if(['end','leave'].includes(action)&&state!=='RINGING')next='ENDED';
    else if(action==='connected'&&['CONNECTING','ACTIVE','RECONNECTING'].includes(state))next='ACTIVE';
    else if(action==='reconnecting'&&['ACTIVE','RECONNECTING'].includes(state))next='RECONNECTING';
    else throw fail('INVALID_STATE','Invalid local call action');
    const terminal=TERMINAL.has(next),now=new Date().toISOString();
    const participants=call.snapshot.participants.map(peer=>({...peer,state:terminal?'left':next==='CONNECTING'?'joining':action==='connected'&&peer.userId===actor?'connected':peer.state}));
    if(next==='ACTIVE'&&!participants.every(peer=>peer.state==='connected'))next=state;
    update(call,{...call.snapshot,state:next,revision:call.snapshot.revision+1,answeredAt:next==='CONNECTING'?now:call.snapshot.answeredAt,
      endedAt:terminal?now:null,endReason:terminal?'LOCAL_'+next:null,deadlineAt:terminal||next==='ACTIVE'?null:new Date(Date.now()+(next==='RECONNECTING'?reconnectMs:setupMs)).toISOString(),participants});
    if(terminal)tombstones.add(call.id);
    await transmit(call.peer().userId,'state',{call:call.snapshot});return call.snapshot;
  }
  function validateSnapshot(snapshot,from) {
    if(!snapshot||!UUID.test(snapshot.id)||snapshot.mode!=='local'||snapshot.topology!=='p2p'||!['audio','video'].includes(snapshot.kind)||!['RINGING','CONNECTING','ACTIVE','RECONNECTING',...TERMINAL].includes(snapshot.state)||!Number.isSafeInteger(snapshot.revision)||snapshot.revision<1||snapshot.initiatorId!==from||!Array.isArray(snapshot.participants)||snapshot.participants.length!==2||!Number.isFinite(Date.parse(snapshot.createdAt)))throw fail('INVALID_SNAPSHOT','Invalid local snapshot');
    if(!snapshot.participants.some(peer=>peer.userId===identity.userId&&peer.deviceId===identity.deviceId)||!snapshot.participants.some(peer=>peer.userId===from&&peer.deviceId===peers.get(from)?.deviceId))throw fail('PEER_IDENTITY_MISMATCH','Local participant identity mismatch');
    if(['RINGING','CONNECTING','RECONNECTING'].includes(snapshot.state)&&(!Number.isFinite(Date.parse(snapshot.deadlineAt))||Date.parse(snapshot.deadlineAt)>Date.now()+120000))throw fail('INVALID_SNAPSHOT','Invalid local deadline');
  }
  function applyRemote(call,snapshot){validateSnapshot(snapshot,call.snapshot.initiatorId);if(snapshot.id!==call.id||snapshot.kind!==call.snapshot.kind)throw fail('INVALID_SNAPSHOT','Local snapshot changed identity');if(TERMINAL.has(call.snapshot.state))return;update(call,snapshot);}
  async function transmit(to,type,payload={},extra={}) {
    const peer=peers.get(to),record=to!=='*'?await trusted(to):null;
    const body={v:1,namespace,from:identity.userId,deviceId:identity.deviceId,to,toDeviceId:record?.deviceId||'',toKey:record?.fingerprint?.toUpperCase()||'',relayChallenge:transport.getChallenge?.()||'',session,toSession:to==='*'?'':peer?.session||extra.toSession||'',id:adapter.uuid(),seq:seq++,at:Date.now(),type,payload,...extra};
    await transport.send({body,key:signer.publicKey,signature:await signer.sign(body)});
  }
  async function request(to,type,payload) {
    const requestId=adapter.uuid();let resolve,reject;
    const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
    const timer=setTimeout(()=>{pending.delete(requestId);reject(fail('LOCAL_PEER_UNREACHABLE','Local peer did not respond'));},5000);
    pending.set(requestId,{resolve,reject,timer,to});
    transmit(to,type,payload,{requestId}).catch(error=>{const item=pending.get(requestId);if(item){clearTimeout(item.timer);pending.delete(requestId);item.reject(error);}});
    return promise;
  }
  async function announce(){if(connected&&!disposed)await transmit('*','hello');}
  async function tick(){
    await announce();
    for(const [peerId,peer] of peers){try{await trusted(peerId);}catch{peers.delete(peerId);for(const call of calls.values())if(!call.closed&&call.peer().userId===peerId)await client.failLocal(call,'LOCAL_TRUST_REVOKED');}if(Date.now()-peer.lastSeen>10000){peers.delete(peerId);client.emit('peersChanged',{peers:client.discoverPeers()});}}
  }
  async function authenticate(envelope) {
    if(!envelope||JSON.stringify(envelope).length>98304)throw fail('SIGNAL_LIMIT','Invalid local envelope');
    const {body,key,signature}=envelope;
    if(!body||body.v!==1||body.namespace!==namespace||body.from===identity.userId||!IDENTIFIER.test(body.from)||!UUID.test(body.id)||!UUID.test(body.session)||!Number.isSafeInteger(body.seq)||body.seq<0||!Number.isFinite(body.at)||Math.abs(Date.now()-body.at)>30000||body.to!==identity.userId&&body.to!=='*')return null;
    if(body.to!=='*'&&(body.toDeviceId!==identity.deviceId||body.toKey!==await signer.fingerprint(signer.publicKey)))return null;
    if(body.type!=='hello'&&(body.to!==identity.userId||body.toSession!==session))return null;
    if(body.type==='hello'&&body.to!=='*'&&body.toSession!==session)return null;
    await trusted(body.from,key,body.deviceId);
    if(!await signer.verify(key,body,signature))throw fail('LOCAL_AUTH_FAILED','Local envelope signature failed');
    const replay=body.from+':'+body.id;
    if(seen.has(replay))return null;
    if(seen.size>=4096){for(const [id,time] of seen)if(Date.now()-time>30000)seen.delete(id);if(seen.size>=4096)throw fail('SIGNAL_LIMIT','Local replay window is full');}
    seen.set(replay,Date.now());return body;
  }
  async function receive(envelope) {
    if(disposed)return;const body=await authenticate(envelope);if(!body)return;
    const {from,type,payload}=body;
    if(type==='hello') {
      if(body.to==='*'){await transmit(from,'hello',{}, {toSession:body.session});return;}
      peers.set(from,{deviceId:body.deviceId,session:body.session,lastSeen:Date.now()});
      await transmit(from,'ready');client.emit('peersChanged',{peers:client.discoverPeers()});return;
    }
    if(type==='ready') {peers.set(from,{deviceId:body.deviceId,session:body.session,lastSeen:Date.now()});client.emit('peersChanged',{peers:client.discoverPeers()});return;}
    const peer=peers.get(from);if(!peer||peer.session!==body.session)return;peer.lastSeen=Date.now();
    if(type==='ack') {
      const item=pending.get(payload.requestId);if(!item||item.to!==from)return;
      clearTimeout(item.timer);pending.delete(payload.requestId);if(payload.error)item.reject(fail(payload.error,'Local peer rejected request'));else item.resolve(payload.call);return;
    }
    try {
      let result;
      if(type==='invite') {
        const snapshot=payload.call;validateSnapshot(snapshot,from);
        if(snapshot.state!=='RINGING'||snapshot.revision!==1||Date.parse(snapshot.deadlineAt)<=Date.now()||tombstones.has(snapshot.id))throw fail('INVALID_STATE','Stale local invitation');
        const existing=calls.get(snapshot.id);
        if(existing)result=existing.snapshot;
        else {
          const active=[...calls.values()].find(call=>!call.closed);
          // Deterministic simultaneous invitations: lower caller identity wins.
          if(active){if(active.peer().userId===from&&active.initiator()&&active.snapshot.state==='RINGING'&&from<identity.userId)await finish(active,'CANCELED','LOCAL_GLARE');else throw fail('BUSY','Local peer is busy');}
          const call=store(snapshot);result=call.snapshot;client.emit('incomingCall',{callId:call.id,call});
        }
      }else {
        const call=lookup(payload.callId||payload.call?.id);if(call.peer().userId!==from)throw fail('PEER_IDENTITY_MISMATCH','Envelope is not from this call peer');
        if(type==='action'){if(!call.initiator())throw fail('FORBIDDEN','Only the caller coordinates local state');result=await applyAction(call,payload.action,from);}
        else if(type==='state'){if(call.initiator())throw fail('FORBIDDEN','Invitee cannot publish authoritative state');applyRemote(call,payload.call);}
        else if(type==='signal'){if(call.closed||!call.localStream)return;if(!['rtc:offer','rtc:answer','rtc:ice','rtc:restart','call:quality'].includes(payload.type))throw fail('UNSUPPORTED','Unknown local signal');call.receive({type:payload.type,payload:{...payload.payload,fromUserId:from,fromDeviceId:body.deviceId}}).catch(error=>call.fail(error));}
        else if(type==='terminal'){const state=payload.state==='FAILED'?'FAILED':payload.state==='MISSED'&&call.snapshot.state==='RINGING'?'MISSED':call.snapshot.state==='RINGING'?(call.initiator()?'REJECTED':'CANCELED'):'ENDED';await finish(call,state,'LOCAL_PEER_ENDED');}
        else if(type==='resume'){
          if(call.initiator())await transmit(from,'state',{call:call.snapshot});
          if(!call.closed&&call.pc){
            call.reported=false;
            if(call.initiator()&&call.pc.signalingState==='have-local-offer') {
              await call.signal('rtc:offer',{sdp:call.pc.localDescription.sdp,negotiationId:call.negotiationId});call.descriptionSent=true;await call.flushOutgoing();
            }else if(['connected','completed'].includes(call.pc.connectionState||call.pc.iceConnectionState))call.reportConnected();
            else call.restartIce().catch(error=>call.fail(error));
          }
        }
      }
      if(body.requestId)await transmit(from,'ack',{requestId:body.requestId,call:result});
    }catch(error){if(body.requestId)await transmit(from,'ack',{requestId:body.requestId,error:error.code||'LOCAL_REQUEST_FAILED'});emitError(error);}
  }
  const removeMessage=transport.on('message',envelope=>{queue=queue.then(()=>receive(envelope)).catch(emitError);});
  const removeConnection=transport.on('connection',({connected:value})=>{
    if(disposed)return;const was=connected;connected=value;client.emit('connectionChanged',{connected:value,mode:'local'});
    if(value){announce().catch(emitError);if(!was)for(const call of calls.values())if(!call.closed)transmit(call.peer().userId,'resume',{callId:call.id}).catch(emitError);}
    // Existing media remains independent of relay availability. Never contact the online API.
  });
  return client;
}
module.exports={createLocalCallingClient,localSdp,hostCandidate};
