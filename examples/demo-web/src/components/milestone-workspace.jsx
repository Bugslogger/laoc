import React,{useEffect,useRef,useState} from 'react';
import {downloadJson} from '../utils/download-json';

const gates=[
  {id:'C3',name:'Browser lifecycle',status:'Partial',remaining:'Native incoming calls, push delivery, locked/background behavior and physical audio-route tests remain open.'},
  {id:'C4',name:'Group calls',status:'Unavailable',remaining:'Group signaling and SDK media flows are not connected. SFU defects, 3/8-person tests and the encryption release decision remain open.'},
  {id:'C5',name:'Offline calling',status:'Local SDK added',remaining:'A separate local lab implements signed LAN signaling, host-only media and local history. Physical WAN-disconnected and native/hotspot acceptance remain open.'},
  {id:'C6',name:'Application integration',status:'Implemented locally',remaining:'Private SDK tarballs, unrelated host integration, signed webhooks and customer key console are implemented. Public receiver/deployment and native runtime acceptance remain separate.'},
  {id:'C7',name:'Service diagnostics',status:'Tooling implemented',remaining:'Logging/metrics, rotation, retention, encrypted restore, drain and local load/container checks are implemented. Independent review, public TURN/TLS, Linux host and long media acceptance remain open.'},
  {id:'C8',name:'Migration readiness',status:'Toolkit implemented',remaining:'Durable routing, identity mapping, rollout flags and reversible history imports have standalone tests. Actual messaging integration, provider parity and V1/V2 regression acceptance remain gated.'}
];

function Gate({id,children}){
  const gate=gates.find(item=>item.id===id);
  return <section className="side-card milestone-card" data-testid={'milestone-'+id} aria-labelledby={'title-'+id}>
    <div className="card-title"><div><span className="step">{id}</span><h2 id={'title-'+id}>{gate.name}</h2></div><span className="gate-status">{gate.status}</span></div>
    {children}<p className="gate-note">{gate.remaining}</p>
  </section>;
}

export default function MilestoneWorkspace({browserStatus,capabilities,connected,sessionAttached,busy,onRefreshToken,onDisconnect,lastRefresh}){
  const [services,setServices]=useState(null),[checking,setChecking]=useState(false);
  const [copied,setCopied]=useState(false),[copyError,setCopyError]=useState('');
  const controllers=useRef(new Set()),mounted=useRef(true);
  useEffect(()=>()=>{mounted.current=false;controllers.current.forEach(controller=>controller.abort());},[]);
  const snippet=`import { createCallingClient } from '@calling-internal/sdk-web';

const client = createCallingClient({
  apiUrl: ${JSON.stringify(location.origin)},
  signalingUrl: ${JSON.stringify(location.origin)},
  getAccessToken: async () => {
    const response = await fetch('/your-host/calling-session', {
      method: 'POST', credentials: 'same-origin'
    });
    if (!response.ok) throw new Error('Session unavailable');
    return (await response.json()).data;
  }
});
await client.connect();
// Subscribe to incomingCall; call startCall only on user action.
// On host logout, await client.logout().`;

  async function checkServices(){
    setChecking(true);
    const results=await Promise.all(['live','ready'].map(async name=>{
      const controller=new AbortController();controllers.current.add(controller);
      const timer=setTimeout(()=>controller.abort(),5000);
      try{
        const response=await fetch('/health/'+name,{cache:'no-store',signal:controller.signal});
        const body=await response.json();
        const expected=name==='live'?'ok':'ready';
        return {name,available:response.ok&&body.data?.status===expected,httpStatus:response.status};
      }catch{return {name,available:false,httpStatus:null};}
      finally{clearTimeout(timer);controllers.current.delete(controller);}
    }));
    if(mounted.current){setServices({checkedAt:new Date().toISOString(),results});setChecking(false);}
  }
  async function copySnippet(){
    setCopyError('');
    try{await navigator.clipboard.writeText(snippet);setCopied(true);}
    catch{setCopyError('Clipboard unavailable. Select and copy the example below.');}
  }
  function exportReadiness(){
    downloadJson('calling-demo-readiness.json',{version:1,collectedAt:new Date().toISOString(),
      browser:{...browserStatus},capabilities:{...capabilities},signalingConnected:connected,
      services,milestones:gates.map(gate=>({...gate,accepted:gate.id==='C6',acceptanceScope:gate.id==='C6'?'local packaging/integration only':null})),
      migration:{demoProvider:'independent',integrationApproved:false,ready:false}});
  }
  return <section className="workspace" aria-labelledby="workspace-title">
    <div className="workspace-heading"><div><div className="eyebrow">C3–C8 WORKSPACE</div><h2 id="workspace-title">Capabilities & readiness</h2><p>Live browser checks and integration tools. Milestone acceptance remains open.</p></div>
      <button className="secondary" data-testid="readiness-report" onClick={exportReadiness}>Export readiness report</button></div>
    <div className="milestone-grid">
      <Gate id="C3">
        <dl className="status-list"><div><dt>Microphone permission</dt><dd data-testid="microphone-permission">{browserStatus.microphone}</dd></div>
          <div><dt>Camera permission</dt><dd data-testid="camera-permission">{browserStatus.camera}</dd></div>
          <div><dt>Page visibility</dt><dd>{browserStatus.visibility}</dd></div><div><dt>Signaling</dt><dd>{connected?'Connected':'Disconnected'}</dd></div>
          <div><dt>Last token issued</dt><dd>{lastRefresh?new Date(lastRefresh).toLocaleTimeString():'No session'}</dd></div></dl>
        <div className="call-buttons"><button className="secondary" data-testid="refresh-token" disabled={!connected||busy} onClick={onRefreshToken}>Refresh session</button>
          <button className="secondary" data-testid="disconnect" disabled={!sessionAttached||busy} onClick={onDisconnect}>Disconnect</button></div>
        <p className="muted">Disconnect ends calls owned by this session. Permission checks do not start capture. Browser background calling is not guaranteed.</p>
      </Gate>
      <Gate id="C4">
        <p>Online one-to-one audio/video is available in the calling panel. Group calling is not available in this demo.</p>
        <button className="secondary unavailable-action" data-testid="group-call" disabled>Create group call</button>
        <p className="muted">No group E2EE support is claimed.</p>
      </Gate>
      <Gate id="C5">
        <dl className="status-list"><div><dt>Browser network hint</dt><dd data-testid="browser-network">{browserStatus.online?'Online':'Offline'}</dd></div>
          <div><dt>Local calling</dt><dd>{capabilities.localCalling?'Available':'Unavailable'}</dd></div></dl>
        <button className="secondary unavailable-action" data-testid="offline-call" disabled>Start offline call</button>
        <a className="peer-link" href="/?mode=local">Open the separate offline LAN lab</a>
        <p className="muted">The browser network hint does not prove API or peer reachability. The direct test still uses online signaling; it is not an offline call.</p>
      </Gate>
      <Gate id="C6">
        <p>This web demo consumes the public SDK. Your application backend authenticates users and exchanges their identity for a scoped calling token.</p>
        <details><summary>Web integration example</summary><pre data-testid="integration-example"><code>{snippet}</code></pre>
          <button className="secondary" onClick={copySnippet}>{copied?'Copied':'Copy example'}</button>{copyError&&<p role="status" className="muted">{copyError}</p>}</details>
        <p className="muted">Use the private 0.1.0 tarballs and replace the example host endpoint. Application keys belong in your backend; manage them in the calling API’s customer console at /admin/.</p>
      </Gate>
      <Gate id="C7">
        <p>Check API liveness and database/Redis readiness through this demo’s configured proxy.</p>
        <button className="secondary unavailable-action" data-testid="check-services" disabled={checking} onClick={checkServices}>{checking?'Checking…':'Check services'}</button>
        <div aria-live="polite">{services?<><dl className="status-list">{services.results.map(result=><div key={result.name}><dt>{result.name==='live'?'API liveness':'Dependency readiness'}</dt>
          <dd data-testid={'health-'+result.name} className={result.available?'check-pass':'check-fail'}>{result.available?'Passed':'Unavailable'}{result.httpStatus?' · HTTP '+result.httpStatus:''}</dd></div>)}</dl><p className="muted">Checked {new Date(services.checkedAt).toLocaleTimeString()}. This does not test media, TURN or production capacity.</p></>:<p className="muted">Not checked</p>}</div>
      </Gate>
      <Gate id="C8">
        <dl className="status-list"><div><dt>This demo’s provider</dt><dd>Independent calling</dd></div><div><dt>Messaging integration</dt><dd>Not connected</dd></div><div><dt>Migration readiness</dt><dd>Blocked</dd></div></dl>
        <p>The backend SDK includes durable provider routing, identity mapping, rollout flags and reversible history imports. This demo does not switch application providers or migrate real data. Integration and release acceptance remain open.</p>
      </Gate>
    </div>
  </section>;
}
