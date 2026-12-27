const http=require('node:http');
const https=require('node:https');
const {WebSocketServer,WebSocket}=require('ws');
const {createPublicKey,verify,createHash,randomUUID}=require('node:crypto');
const {canonical,publicKey}=require('../sdk-core/local-identity');

/** LAN-only, stateless, untrusted signaling relay. No HTTP API, identity authority or media. */
function createLanRelay({host='127.0.0.1',port=5103,tls,allowedOrigins=[],maxClients=32}={}) {
  const {isLocalAddress}=require('../sdk-core/local-transport');
  if(!isLocalAddress(host)&&host!=='0.0.0.0'&&host!=='::')throw new Error('LAN relay must bind a local interface');
  const server=(tls?https:http).createServer(tls||{},(request,response)=>{response.writeHead(404,{'cache-control':'no-store'});response.end();});
  const wss=new WebSocketServer({noServer:true,maxPayload:98304,perMessageDeflate:false});
  const routes=new Map();
  const routeKey=(namespace,user,device,fingerprint)=>JSON.stringify([namespace,user,device,fingerprint]);
  server.on('upgrade',(request,socket,head)=>{
    const address=request.socket.remoteAddress?.replace(/^::ffff:/,'');
    if(request.url!=='/local'||!isLocalAddress(address||'')||wss.clients.size>=maxClients||!allowedOrigins.includes(request.headers.origin)){socket.destroy();return;}
    wss.handleUpgrade(request,socket,head,ws=>wss.emit('connection',ws));
  });
  wss.on('connection',socket=>{
    socket.challenge=randomUUID();socket.send(JSON.stringify({localChallenge:socket.challenge}));
    let started=Date.now(),messages=0;
    socket.on('message',(buffer,isBinary)=>{
      if(Date.now()-started>1000){started=Date.now();messages=0;}
      if(isBinary||++messages>100){socket.close(1008,'Rate limit');return;}
      let envelope;try{envelope=JSON.parse(buffer.toString());}catch{socket.close(1008,'Invalid envelope');return;}
      if(!envelope?.body||!envelope.key||!/^([a-f0-9]{128})$/.test(envelope.signature)){socket.close(1008,'Invalid envelope');return;}
      const {body}=envelope;let fingerprint;
      try {
        if(body.relayChallenge!==socket.challenge||!Number.isFinite(body.at)||Math.abs(Date.now()-body.at)>30000||!verify('sha256',Buffer.from(canonical(body)),{key:createPublicKey({key:publicKey(envelope.key),format:'jwk'}),dsaEncoding:'ieee-p1363'},Buffer.from(envelope.signature,'hex')))throw new Error('Authentication failed');
        fingerprint=createHash('sha256').update(canonical(publicKey(envelope.key))).digest('hex').toUpperCase().match(/../g).join(':');
      }catch{socket.close(1008,'Invalid signature');return;}
      const ownRoute=routeKey(body.namespace,body.from,body.deviceId,fingerprint);
      if(socket.route&&socket.route!==ownRoute){socket.close(1008,'Identity changed');return;}
      socket.route=ownRoute;socket.namespace=body.namespace;routes.set(ownRoute,socket);
      const targets=body.to==='*'&&body.type==='hello'?[...wss.clients].filter(peer=>peer.namespace===body.namespace):[routes.get(routeKey(body.namespace,body.to,body.toDeviceId,body.toKey))];
      for(const peer of targets)if(peer&&peer!==socket&&peer.readyState===WebSocket.OPEN){if(peer.bufferedAmount>262144)peer.close(1008,'Slow client');else peer.send(buffer.toString());}
    });
    socket.on('close',()=>{if(routes.get(socket.route)===socket)routes.delete(socket.route);});
    socket.on('error',()=>{});
  });
  return {server,wss,async listen(){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});return server.address();},
    async close(){for(const socket of wss.clients)socket.terminate();await new Promise(resolve=>wss.close(resolve));await new Promise(resolve=>server.close(resolve));}};
}
module.exports={createLanRelay};
