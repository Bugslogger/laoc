import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createCallingClient,createWebMediaAdapter} from '@calling-internal/sdk-web';
import useBrowserStatus from '../hooks/use-browser-status';
import MilestoneWorkspace from '../components/milestone-workspace';
import MicrophoneTest from '../components/microphone-test';
import {downloadJson} from '../utils/download-json';

export default function CallingLab(){
  const [user,setUser]=useState(new URLSearchParams(location.search).get('user')==='bob'?'bob':'alice');
  const [connected,setConnected]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [state,setState]=useState(null),[incoming,setIncoming]=useState(null),[call,setCall]=useState(null);
  const [microphone,setMicrophone]=useState(true),[camera,setCamera]=useState(true),[screen,setScreen]=useState(false);
  const [stats,setStats]=useState(null),[history,setHistory]=useState([]),[devices,setDevices]=useState([]);
  const [policy,setPolicy]=useState('direct'),[audioInput,setAudioInput]=useState(''),[videoInput,setVideoInput]=useState('');
  const [sessionAttached,setSessionAttached]=useState(false),[answeredElsewhere,setAnsweredElsewhere]=useState(false),[lastRefresh,setLastRefresh]=useState(null);
  const [playback,setPlayback]=useState('Waiting for audio'),[volume,setVolume]=useState(1),[outputDevice,setOutputDevice]=useState('');
  const [audioProcessing,setAudioProcessing]=useState(true),[microphoneTesting,setMicrophoneTesting]=useState(false);
  const [microphoneGain,setMicrophoneGain]=useState(1);
  const browserStatus=useBrowserStatus();
  const browserAdapter=useMemo(()=>createWebMediaAdapter(globalThis,{audioProcessing,microphoneGain}),[audioProcessing,microphoneGain]);
  const client=useRef(null),local=useRef(null),remote=useRef(null),current=useRef(null);
  function playbackChanged(){
    const element=remote.current;
    setPlayback(!element?.srcObject?.getAudioTracks().length?'Waiting for audio':element.muted||element.volume===0?'Muted':element.paused?'Paused':'Playing');
  }
  async function playRemote(explicit=false){
    const element=remote.current;if(!element?.srcObject)return;
    if(explicit){element.muted=false;if(element.volume===0){element.volume=1;setVolume(1);}}
    try{await element.play();if(element.srcObject)playbackChanged();}
    catch(error){if(!element.srcObject)return;setPlayback(error.name==='NotAllowedError'?'Playback blocked — click Play remote audio':'Paused — click Play remote audio');}
  }
  function attach(){
    const tracks=current.current?.getTracks();
    if(local.current&&local.current.srcObject!==(tracks?.local||null))local.current.srcObject=tracks?.local||null;
    if(remote.current&&remote.current.srcObject!==(tracks?.remote||null))remote.current.srcObject=tracks?.remote||null;
    if(tracks?.remote)playRemote();else playbackChanged();
  }
  async function run(operation){setBusy(true);setError('');try{await operation();}catch(e){setError(e.message||'Operation failed');}finally{setBusy(false);}}
  useEffect(()=>()=>{client.current?.dispose();},[]);
  async function connect(){
    if(client.current)return;
    setHistory([]);setAnsweredElsewhere(false);
    const deviceKey='calling-lab-device-'+user;
    let deviceId=sessionStorage.getItem(deviceKey);if(!deviceId){deviceId=crypto.randomUUID();sessionStorage.setItem(deviceKey,deviceId);}
    const sdk=createCallingClient({apiUrl:location.origin,signalingUrl:location.origin,mediaAdapter:browserAdapter,directOnly:policy==='direct',iceTransportPolicy:policy==='relay'?'relay':'all',
      getAccessToken:async()=>{
        const response=await fetch('/demo-api/session',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({userId:user,deviceId})});
        const result=await response.json();if(!response.ok)throw new Error(result.error?.message||'Demo token request failed');setLastRefresh(Date.now());return result.data;
      }});
    client.current=sdk;setSessionAttached(true);
    sdk.on('connectionChanged',value=>setConnected(value.connected));
    sdk.on('incomingCall',value=>{setAnsweredElsewhere(false);setIncoming(value.call);setCall(value.call);current.current=value.call;setState(value.call.getState());});
    sdk.on('stateChanged',value=>{
      const handle=sdk.getCalls().find(item=>item.id===value.callId);
      if(handle&&(!current.current||current.current.id===value.callId||handle.getState().state==='RINGING')){
        current.current=handle;setCall(handle);setState(value.state);
        const participant=value.state.participants.find(item=>item.userId===sdk.identity?.userId);
        const elsewhere=['CONNECTING','ACTIVE','RECONNECTING'].includes(value.state.state)&&!!participant?.deviceId&&participant.deviceId!==sdk.identity?.deviceId;
        setAnsweredElsewhere(elsewhere);
        if(value.state.state!=='RINGING')setIncoming(null);
        // PeerCall performs losing-device cleanup after emitting stateChanged.
        queueMicrotask(attach);
      }
    });
    sdk.on('trackAdded',attach);sdk.on('trackRemoved',attach);
    sdk.on('qualityChanged',value=>{if(value.origin==='local')setStats(value.stats);});
    sdk.on('mediaChanged',value=>{if(value.microphoneEnabled!==undefined)setMicrophone(value.microphoneEnabled);if(value.cameraEnabled!==undefined)setCamera(value.cameraEnabled);if(value.screenSharing!==undefined)setScreen(value.screenSharing);});
    sdk.on('error',value=>setError(value.error.message));
    sdk.on('ended',()=>{setIncoming(null);setStats(null);attach();sdk.getHistory().then(value=>setHistory(value.calls)).catch(()=>{});});
    try{await sdk.connect();setHistory((await sdk.getHistory()).calls);setDevices(await navigator.mediaDevices.enumerateDevices());}
    catch(e){await sdk.dispose();client.current=null;setConnected(false);setSessionAttached(false);setLastRefresh(null);throw e;}
  }
  async function disconnect(){
    const sdk=client.current;
    try{await sdk?.dispose();}
    finally{client.current=null;current.current=null;setConnected(false);setSessionAttached(false);setCall(null);setState(null);setIncoming(null);setStats(null);setHistory([]);setAnsweredElsewhere(false);setLastRefresh(null);setScreen(false);attach();}
  }
  async function start(kind){
    const handle=await client.current.startCall({peerIds:[user==='alice'?'bob':'alice'],kind,mode:'online'},{audioDeviceId:audioInput||undefined,videoDeviceId:videoInput||undefined});
    current.current=handle;setCall(handle);setState(handle.getState());setAnsweredElsewhere(false);setMicrophone(true);setCamera(kind==='video');attach();
    setDevices(await navigator.mediaDevices.enumerateDevices());
  }
  async function accept(){const handle=await incoming.accept({audioDeviceId:audioInput||undefined,videoDeviceId:videoInput||undefined});current.current=handle;setCall(handle);setState(handle.getState());setIncoming(null);attach();setDevices(await navigator.mediaDevices.enumerateDevices());}
  async function exportReport(){
    downloadJson('calling-report-'+call.id+'.json',await call.getDiagnostics());
  }
  const active=state&&!answeredElsewhere&&!['ENDED','REJECTED','CANCELED','MISSED','FAILED'].includes(state.state);
  const joined=active&&state.state!=='RINGING';
  return <div className="shell">
    <header><div className="brand"><span className="brand-icon">◉</span><div><strong>calling lab</strong><small>DEVELOPER DEMO</small></div></div><span className="header-tag">Independent 1:1 calling</span></header>
    <main>
      <div className="heading"><div><div className="eyebrow"><span/> INDEPENDENT CALLING LAB</div><h1>A little closer.</h1><p>Open Alice and Bob in separate tabs, connect both, then call.</p></div><div className="phase">C3–C8 <span>ACCEPTANCE OPEN</span></div></div>
      <nav className="workspace-nav" aria-label="Demo sections"><a href="#calling">Calling</a><a href="#workspace-title">Capabilities & readiness</a><a href="#recent-calls">Call history</a></nav>
      {!browserStatus.online&&<p className="session-notice" role="status">Browser reports offline. Online signaling may be unavailable. Existing media may continue; this session does not switch to offline calling.</p>}
      <div className="call-layout">
        <section className="preview-card" id="calling">
          <div className="card-title"><div><span className="step">01</span><h2>{state?.kind==='audio'?'Audio call':'Video call'}</h2></div><span data-testid="call-state" className="private">{state?.state||'READY'}</span></div>
          <div className="remote-frame"><video data-testid="remote-video" ref={remote} autoPlay playsInline onLoadedMetadata={()=>playRemote()} onPlaying={playbackChanged} onPause={playbackChanged} onVolumeChange={playbackChanged} aria-label="Remote participant"/>{!joined&&<div className="video-placeholder"><div className="camera-icon">◉</div><strong>{incoming?'Incoming '+incoming.getState().kind+' call':active?'Waiting for an answer':'Your next conversation starts here'}</strong><p>{incoming?'Choose whether to answer.':'Camera and microphone start only when you call or accept.'}</p></div>}<video data-testid="local-video" ref={local} autoPlay muted playsInline className="local-inset" aria-label="Your camera"/></div>
          {incoming&&<div className="call-buttons"><button data-testid="accept" className="primary" disabled={busy||microphoneTesting} onClick={()=>run(accept)}>Accept</button><button data-testid="reject" className="danger" disabled={busy} onClick={()=>run(()=>incoming.reject())}>Reject</button></div>}
          {!active&&<div className="call-buttons"><button data-testid="video-call" className="primary" disabled={!connected||busy||microphoneTesting} onClick={()=>run(()=>start('video'))}>Video call {user==='alice'?'Bob':'Alice'}</button><button data-testid="audio-call" className="secondary" disabled={!connected||busy||microphoneTesting} onClick={()=>run(()=>start('audio'))}>Audio call</button></div>}
          {active&&!incoming&&<div className="call-buttons"><button data-testid="end-call" className="danger" disabled={busy} onClick={()=>run(()=>state.state==='RINGING'?call.cancel():call.end())}>{state.state==='RINGING'?'Cancel':'End call'}</button></div>}
          {joined&&<div className="call-buttons controls">
            <button data-testid="microphone" className="secondary" onClick={()=>run(()=>call.setMicrophoneEnabled(!microphone))}>{microphone?'Mute microphone':'Unmute microphone'}</button>
            {state.kind==='video'&&<button data-testid="camera" className="secondary" onClick={()=>run(()=>call.setCameraEnabled(!camera))}>{camera?'Turn camera off':'Turn camera on'}</button>}
            {state.kind==='video'&&client.current?.getCapabilities().screenShare&&<button className="secondary" onClick={()=>run(()=>screen?call.stopScreenShare():call.startScreenShare())}>{screen?'Stop sharing':'Share screen'}</button>}
            <button data-testid="play-audio" className="secondary" onClick={()=>playRemote(true)}>Play remote audio</button>
            <button data-testid="restart-ice" className="secondary" onClick={()=>run(()=>call.restartIce())}>Reconnect media</button>
          </div>}
          {joined&&<section className="audio-diagnostics" aria-label="Audio diagnostics">
            <div className="quality-grid"><span>Remote playback<strong data-testid="audio-playback" role="status">{playback}</strong></span>
              <span>Audio received<strong data-testid="audio-received" data-bytes={stats?.audio?.bytesReceived||0}>{Math.round((stats?.audio?.receiveBitrate||0)/1000)} kbps</strong></span>
              <span>Your microphone signal<strong data-testid="audio-input-level">{stats?.audio?.inputLevel==null?'Not reported':(stats.audio.inputLevel*100).toFixed(2)+'%'}</strong></span>
              <span>Incoming audio signal<strong data-testid="audio-output-level">{stats?.audio?.outputLevel==null?'Not reported':(stats.audio.outputLevel*100).toFixed(2)+'%'}</strong></span></div>
            <label className="field">Remote volume: {Math.round(volume*100)}%<input aria-label="Remote volume" type="range" min="0" max="1" step="0.05" value={volume} onChange={event=>{const value=Number(event.target.value);setVolume(value);if(remote.current)remote.current.volume=value;}}/></label>
            <p className="muted">Speak and check the signal on the other side. “Playing” confirms browser playback, not audible speakers. If silent, check the selected output, tab mute and system volume. Two tabs on one computer may suppress your own voice through echo cancellation; use headphones and another speaker for the test.</p>
          </section>}
          {error&&<p className="error" role="alert" data-testid="error">{error}</p>}
          {answeredElsewhere&&<p className="session-notice" role="status" data-testid="answered-elsewhere">This call was handled on another device. Media controls are available on the selected device.</p>}
          {call&&<div className="call-buttons"><button data-testid="call-report" className="secondary" onClick={()=>run(exportReport)}>Export call report</button></div>}
        </section>
        <aside>
          <section className="side-card"><div className="card-title"><div><span className="step">02</span><h2>Your session</h2></div></div>
            <label className="field">Demo identity<select data-testid="identity" value={user} disabled={sessionAttached||busy} onChange={event=>setUser(event.target.value)}><option value="alice">Alice</option><option value="bob">Bob</option></select></label>
            <label className="field">Connection route<select data-testid="route" value={policy} disabled={sessionAttached||busy} onChange={event=>setPolicy(event.target.value)}><option value="direct">Local direct test (no TURN)</option><option value="all">Direct with TURN fallback</option><option value="relay">Force TURN relay</option></select></label>
            <div className="status-row"><span className={'status-icon '+(connected?'online':'checking')}>{connected?'✓':'○'}</span><div><strong data-testid="connection">{connected?'Connected as '+user:'Not connected'}</strong><p>Development users only</p></div></div>
            <button data-testid="connect" className="outline" disabled={sessionAttached||busy||microphoneTesting} onClick={()=>run(connect)}>{busy?'Working…':'Connect'}</button>
            {sessionAttached&&!connected&&<p className="muted">The existing session is recovering. Disconnect before changing identity or route.</p>}
            <a className="peer-link" href={'/?user='+(user==='alice'?'bob':'alice')} target="_blank" rel="noopener noreferrer">Open {user==='alice'?'Bob':'Alice'} in another tab ↗</a>
          </section>
          <section className="side-card"><div className="card-title"><div><span className="step">03</span><h2>Devices</h2></div></div>
            <label className="field">Microphone<select value={audioInput} disabled={busy||microphoneTesting} onChange={event=>{const selected=event.target.value;if(joined)run(async()=>{await call.setAudioInput(selected||undefined);setAudioInput(selected);});else setAudioInput(selected);}}><option value="">System default</option>{devices.filter(device=>device.kind==='audioinput').map((device,index)=><option key={device.deviceId||index} value={device.deviceId}>{device.label||'Microphone '+(index+1)}</option>)}</select></label>
            <label className="field">Microphone processing<select data-testid="audio-processing" value={audioProcessing?'voice':'raw'} disabled={sessionAttached||busy||microphoneTesting} onChange={event=>setAudioProcessing(event.target.value==='voice')}><option value="voice">Voice — echo/noise processing</option><option value="raw">Unprocessed diagnostic — headphones</option></select></label>
            <label className="field">Voice booster<select data-testid="voice-booster" value={microphoneGain} disabled={!browserAdapter.capabilities.microphoneBoost||sessionAttached||busy||microphoneTesting} onChange={event=>setMicrophoneGain(Number(event.target.value))}><option value="1">1× — normal</option><option value="1.5">1.5×</option><option value="2">2×</option><option value="3">3×</option><option value="4">4× — maximum</option></select></label>
            <p className="muted">Boosts your outgoing microphone and the local mic test. Start at 1.5× or 2×; more gain also raises background noise. Change before connecting.</p>
            <p className="muted">Change processing before connecting. For a same-computer test, mute one side’s microphone and listen only in the receiving tab.</p>
            <label className="field">Camera<select value={videoInput} onChange={event=>{setVideoInput(event.target.value);if(joined&&state.kind==='video')run(()=>call.switchCamera(event.target.value));}}><option value="">System default</option>{devices.filter(device=>device.kind==='videoinput').map((device,index)=><option key={device.deviceId||index} value={device.deviceId}>{device.label||'Camera '+(index+1)}</option>)}</select></label>
            {client.current?.getCapabilities().audioOutput&&<label className="field">Audio output<select value={outputDevice} disabled={busy||microphoneTesting} onChange={event=>{const selected=event.target.value;run(async()=>{await browserAdapter.setAudioOutput(selected,remote.current);setOutputDevice(selected);});}}><option value="">System default</option>{devices.filter(device=>device.kind==='audiooutput').map((device,index)=><option key={device.deviceId||index} value={device.deviceId}>{device.label||'Speaker '+(index+1)}</option>)}</select></label>}
            <MicrophoneTest adapter={browserAdapter} inputDevice={audioInput} outputDevice={outputDevice} disabled={!!active||busy} onActiveChange={setMicrophoneTesting} onDevices={setDevices}/>
          </section>
          <section className="side-card" data-testid="stats" data-bytes-received={stats?.bytesReceived||0} data-route={stats?.connectionType||'unknown'}><div className="card-title"><div><span className="step">04</span><h2>Network quality</h2></div></div><div className="quality-grid"><span>Path<strong>{stats?.connectionType||'Waiting'}</strong></span><span>Round trip<strong>{Math.round(stats?.rttMs||0)} ms</strong></span><span>Packet loss<strong>{((stats?.packetLoss||0)*100).toFixed(1)}%</strong></span><span>Received<strong>{Math.round((stats?.receiveBitrate||0)/1000)} kbps</strong></span></div></section>
        </aside>
      </div>
      <section className="side-card history" id="recent-calls"><div className="card-title"><div><h2>Recent calls</h2></div></div>{history.length?<ul>{history.slice(0,10).map(item=><li key={item.id}><span>{item.kind} · {item.initiatorId}</span><span>{item.state}</span></li>)}</ul>:<p className="muted">Your call history appears after you connect.</p>}</section>
      <MilestoneWorkspace browserStatus={browserStatus} capabilities={client.current?.getCapabilities()||{...browserAdapter.capabilities,online:true,groupCalling:false,localCalling:false}} connected={connected} sessionAttached={sessionAttached} busy={busy} lastRefresh={lastRefresh} onRefreshToken={()=>run(()=>client.current.refreshToken())} onDisconnect={()=>run(disconnect)}/>
      <div className="notice"><span>ⓘ</span><p><strong>Development scope</strong><br/>This demo supports online 1:1 calls. The local direct route tests this computer only. A relay result here does not establish separate-network or physical-phone compatibility.</p></div>
    </main><footer><span>CALLING LAB / DEVELOPMENT ONLY</span><span>Foreground calling · no recording</span></footer>
  </div>;
}
