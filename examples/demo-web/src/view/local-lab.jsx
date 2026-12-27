import React,{useEffect,useRef,useState} from 'react';
import {createCallingClient,createWebMediaAdapter,createBrowserLocalStore,createLanSignalingAdapter} from '@calling-internal/sdk-web';

export default function LocalLab(){
  const [user,setUser]=useState(new URLSearchParams(location.search).get('user')||'alice');
  const [url,setUrl]=useState('ws://127.0.0.1:5103/local'),[peerId,setPeerId]=useState(user==='alice'?'bob':'alice');
  const [pairing,setPairing]=useState(''),[peerCard,setPeerCard]=useState(''),[confirmed,setConfirmed]=useState(false),[connected,setConnected]=useState(false);
  const [peers,setPeers]=useState([]),[state,setState]=useState(null),[error,setError]=useState(''),[history,setHistory]=useState([]),[stats,setStats]=useState(null);
  const client=useRef(null),store=useRef(null),active=useRef(null),localVideo=useRef(null),remoteVideo=useRef(null),initializing=useRef(false),mounted=useRef(true);
  const namespace='calling-local-demo';
  async function run(operation){setError('');try{await operation();}catch(error){setError(error.message||'Local operation failed');}}
  function tracks(){const streams=active.current?.getTracks()||{};if(localVideo.current&&localVideo.current.srcObject!==streams.local)localVideo.current.srcObject=streams.local||null;if(remoteVideo.current&&remoteVideo.current.srcObject!==streams.remote){remoteVideo.current.srcObject=streams.remote||null;remoteVideo.current.play().catch(()=>{});}}
  async function initialize(){
    if(initializing.current||store.current)return;initializing.current=true;
    try {
      const value=await createBrowserLocalStore({namespace,userId:user});if(!mounted.current){value.close();throw new Error('Local initialization canceled');}store.current=value;
      setPairing(JSON.stringify({namespace,userId:user,deviceId:value.deviceId,fingerprint:await value.identity.fingerprint(value.identity.publicKey)},null,2));
      setHistory(await value.history.list());
    }finally{initializing.current=false;}
  }
  async function verify(){
    if(!confirmed)throw new Error('Compare the full fingerprint with the other person before confirming');
    await initialize();const card=JSON.parse(peerCard);
    if(card.namespace!==namespace||card.userId===user)throw new Error('Pairing card belongs to a different application or the same user');
    await store.current.trustStore.verifyPeer({peerId:card.userId,deviceId:card.deviceId,fingerprint:card.fingerprint,expiresAt:new Date(Date.now()+7*86400000).toISOString()});setPeerId(card.userId);setConfirmed(false);
  }
  async function connect(){
    await initialize();if(client.current)return;
    const value=store.current;
    const sdk=createCallingClient({mode:'local',namespace,identity:{userId:user,deviceId:value.deviceId},localIdentity:value.identity,localTrustStore:value.trustStore,localHistory:value.history,
      localSignalingAdapter:createLanSignalingAdapter({url}),mediaAdapter:createWebMediaAdapter()});
    client.current=sdk;
    sdk.on('connectionChanged',value=>setConnected(value.connected));sdk.on('peersChanged',value=>setPeers(value.peers));
    sdk.on('incomingCall',value=>{active.current=value.call;setState(value.call.getState());tracks();});
    sdk.on('stateChanged',value=>{active.current=sdk.getCalls().find(call=>call.id===value.callId);setState(value.state);tracks();});
    for(const event of ['trackAdded','trackRemoved'])sdk.on(event,tracks);
    sdk.on('ended',()=>{tracks();sdk.getHistory().then(value=>setHistory(value.calls));});
    sdk.on('qualityChanged',value=>{if(value.origin==='local')setStats(value.stats);});sdk.on('error',value=>setError(value.error.message));
    try{await sdk.connect();setConnected(true);}catch(error){await sdk.dispose();client.current=null;throw error;}
  }
  async function disconnect(){await client.current?.dispose();client.current=null;active.current=null;setConnected(false);setState(null);setPeers([]);tracks();if(store.current)setHistory(await store.current.history.list());}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;const sdk=client.current;if(sdk)sdk.dispose().finally(()=>store.current?.close());else store.current?.close();};},[]);
  const live=state&&!['ENDED','REJECTED','CANCELED','MISSED','FAILED'].includes(state.state);
  const incoming=live&&state.state==='RINGING'&&state.initiatorId!==user;
  return <main style={{maxWidth:1100,margin:'auto',padding:24,color:'#e3e9e6',background:'#101619',minHeight:'100vh'}}>
    <h1>Offline LAN calling</h1><p>Foreground 1:1 over reachable LAN/hotspot. No calling API, tokens, database server, Redis, STUN or TURN. Wi-Fi Direct and physical-device support remain unverified.</p>
    <p><a href="/">Online calling demo</a> · Both peers must verify each other before calling. Use headphones.</p>
    <section><h2>1. Pair devices explicitly</h2>
      <label>Your user ID <input data-testid="local-user" value={user} disabled={!!pairing} onChange={event=>setUser(event.target.value)}/></label>
      <button data-testid="local-identity" onClick={()=>run(initialize)}>Create/load local identity</button>
      <pre data-testid="local-pairing" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{pairing}</pre>
      <label>Other device’s pairing card <textarea data-testid="local-peer-card" rows={6} value={peerCard} onChange={event=>setPeerCard(event.target.value)} style={{width:'100%'}}/></label>
      <label><input data-testid="local-confirm" type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/> I compared the full fingerprint through a trusted channel or in person.</label>
      <button data-testid="local-verify" onClick={()=>run(verify)}>Verify peer for 7 days</button>
      <button onClick={()=>run(async()=>{await store.current?.trustStore.blockPeer(peerId);await disconnect();})}>Block peer and disconnect</button>
    </section>
    <section><h2>2. Connect to your LAN relay</h2>
      <label>LAN WebSocket URL <input data-testid="local-url" value={url} disabled={!!client.current} onChange={event=>setUrl(event.target.value)} style={{width:'100%'}}/></label>
      <button data-testid="local-connect" onClick={()=>run(connect)} disabled={!!client.current}>Connect locally</button><button onClick={()=>run(disconnect)}>Disconnect</button>
      <p data-testid="local-connection">{connected?'Local signaling connected':'Local signaling disconnected'}</p><p data-testid="local-peers">Verified reachable peers: {peers.map(peer=>peer.userId).join(', ')||'none'}</p>
      <p>For two devices, use a private LAN IP and trusted HTTPS/WSS certificates. A browser on plain HTTP at a LAN IP cannot capture media. AP isolation or denied local-network permission can prevent calls.</p>
    </section>
    <section><h2>3. Call</h2><label>Peer <input value={peerId} onChange={event=>setPeerId(event.target.value)} disabled={live}/></label>
      {['audio','video'].map(kind=><button key={kind} data-testid={'local-'+kind} disabled={!connected||live} onClick={()=>run(async()=>{active.current=await client.current.startCall({peerIds:[peerId],kind,mode:'local'});setState(active.current.getState());tracks();})}>{kind} call</button>)}
      {incoming&&<><button data-testid="local-accept" onClick={()=>run(()=>active.current.accept())}>Accept</button><button data-testid="local-reject" onClick={()=>run(()=>active.current.reject())}>Reject</button></>}
      {live&&<><button data-testid="local-end" onClick={()=>run(()=>state.state==='RINGING'?(incoming?active.current.reject():active.current.cancel()):active.current.end())}>End/cancel</button><button onClick={()=>run(()=>active.current.setMicrophoneEnabled(!active.current.microphoneEnabled))}>Toggle microphone</button>{state.kind==='video'&&<button onClick={()=>run(()=>active.current.setCameraEnabled(!active.current.cameraEnabled))}>Toggle camera</button>}<button data-testid="local-restart" onClick={()=>run(()=>active.current.restartIce())}>Restart ICE</button></>}
      <p data-testid="local-state">{state?.state||'READY'}</p>
      <video data-testid="local-preview" ref={localVideo} autoPlay muted playsInline style={{width:'45%'}}/><video data-testid="local-remote" ref={remoteVideo} autoPlay playsInline style={{width:'45%'}}/>
      <button onClick={()=>run(()=>remoteVideo.current.play())}>Play remote audio</button>
      <p data-testid="local-stats" data-bytes={stats?.bytesReceived||0}>{stats?`Path: ${stats.connectionType}; received: ${stats.bytesReceived} bytes`:'No media statistics yet'}</p>
    </section>
    <section><h2>Local history</h2><button onClick={()=>run(async()=>{await store.current.history.clear();setHistory([]);})}>Delete local history</button><ul data-testid="local-history">{history.map(call=><li key={call.id}>{call.kind} · {call.state} · {call.mode} · {call.createdAt}</li>)}</ul></section>
    {error&&<p role="alert" data-testid="local-error">{error}</p>}
  </main>;
}
