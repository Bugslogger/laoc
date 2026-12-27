const {CallingError}=require('./errors');

function isLocalAddress(host) {
  host=host.replace(/^\[|\]$/g,'').toLowerCase();
  if(host==='::1')return true;
  if(/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const parts=host.split('.').map(Number);if(parts.some(part=>part>255))return false;
    return parts[0]===127||parts[0]===10||parts[0]===192&&parts[1]===168||parts[0]===169&&parts[1]===254||parts[0]===172&&parts[1]>=16&&parts[1]<=31;
  }
  return /^[a-f0-9:]+$/.test(host)&&(/^(fc|fd)[a-f0-9]{2}:/.test(host)||/^fe[89ab][a-f0-9]:/.test(host));
}
/** Untrusted LAN delivery only. The local client authenticates every envelope end-to-end. */
function createLanSignalingAdapter({url,WebSocket=globalThis.WebSocket,retryMs=1000}={}) {
  const target=new URL(url);
  if(!['ws:','wss:'].includes(target.protocol)||!isLocalAddress(target.hostname)||target.username||target.password||target.search||target.hash)throw new CallingError('INVALID_CONFIGURATION','LAN signaling must use a literal private/link-local/loopback address without credentials');
  if(!WebSocket)throw new CallingError('UNSUPPORTED','A WebSocket implementation is required');
  let socket,timer,closed=true,opening,challenge='';const listeners=new Map();
  const emit=(event,value)=>{for(const listener of listeners.get(event)||[])listener(value);};
  function open() {
    opening=new Promise((resolve,reject)=>{
      challenge='';socket=new WebSocket(target.href);
      const timeout=setTimeout(()=>{socket.close();reject(new CallingError('LOCAL_SIGNALING_TIMEOUT','LAN signaling is unreachable; check local-network permission and AP isolation'));},8000);
      socket.onopen=()=>{};
      socket.onmessage=event=>{if(typeof event.data==='string'&&event.data.length<=98304){try{const value=JSON.parse(event.data);if(!challenge&&typeof value.localChallenge==='string'&&/^[a-f0-9-]{36}$/i.test(value.localChallenge)){challenge=value.localChallenge;clearTimeout(timeout);emit('connection',{connected:true});resolve();}else if(challenge)emit('message',value);}catch{/* Malformed relay input is ignored. */}}};
      socket.onerror=()=>{};
      socket.onclose=()=>{clearTimeout(timeout);reject(new CallingError('LOCAL_SIGNALING_OFFLINE','LAN signaling disconnected'));emit('connection',{connected:false});if(!closed)timer=setTimeout(()=>open().catch(()=>{}),retryMs);};
    });return opening;
  }
  return {on(event,listener){if(!listeners.has(event))listeners.set(event,new Set());listeners.get(event).add(listener);return()=>listeners.get(event)?.delete(listener);},
    getChallenge(){return challenge;},
    async connect(){if(!closed)return opening;closed=false;return open();},
    async send(envelope){if(closed||socket?.readyState!==1)throw new CallingError('LOCAL_SIGNALING_OFFLINE','LAN signaling is disconnected',{retryable:true});const raw=JSON.stringify(envelope);if(raw.length>98304)throw new CallingError('SIGNAL_LIMIT','Local envelope is too large');socket.send(raw);},
    disconnect(){closed=true;clearTimeout(timer);socket?.close();listeners.clear();}};
}
module.exports={createLanSignalingAdapter,isLocalAddress};
