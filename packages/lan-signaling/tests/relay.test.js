const {test}=require('node:test');
const assert=require('node:assert/strict');
const {WebSocket}=require('ws');
const {randomUUID}=require('node:crypto');
const {createLanRelay}=require('..');
const {createLocalIdentity,createLanSignalingAdapter}=require('../../sdk-core');

test('standalone relay verifies signed routes, targets the trusted key and does not broadcast SDP',async()=>{
  const origin='http://127.0.0.1:5177';
  const relay=createLanRelay({port:0,allowedOrigins:[origin]});const address=await relay.listen();
  const identities=await Promise.all([0,1,2].map(()=>createLocalIdentity()));
  const received=[[],[],[]];const adapters=identities.map((_,index)=>createLanSignalingAdapter({url:`ws://127.0.0.1:${address.port}/local`,WebSocket:class extends WebSocket{constructor(url){super(url,{origin});}}}));
  const session=randomUUID();
  async function send(index,to,type,payload={}){
    const body={namespace:'app',from:'user'+index,deviceId:'device'+index,to:to===null?'*':'user'+to,toDeviceId:to===null?'':'device'+to,toKey:to===null?'':await identities[index].fingerprint(identities[to].publicKey),relayChallenge:adapters[index].getChallenge(),session,toSession:session,id:randomUUID(),seq:1,at:Date.now(),type,payload};
    await adapters[index].send({body,key:identities[index].publicKey,signature:await identities[index].sign(body)});
  }
  try {
    await Promise.all(adapters.map((adapter,index)=>{adapter.on('message',message=>received[index].push(message));return adapter.connect();}));
    for(let index=0;index<3;index++)await send(index,null,'hello');
    await new Promise(resolve=>setTimeout(resolve,50));received.forEach(list=>list.splice(0));
    await send(0,1,'signal',{sdp:'private description'});
    await new Promise(resolve=>setTimeout(resolve,60));
    assert.equal(received[1].length,1);assert.equal(received[1][0].body.payload.sdp,'private description');assert.equal(received[2].length,0);
    const socket=new WebSocket(`ws://127.0.0.1:${address.port}/local`,{origin:'http://unapproved.invalid'});
    await new Promise(resolve=>{socket.on('error',resolve);socket.on('close',resolve);});assert.notEqual(socket.readyState,WebSocket.OPEN);
  }finally{adapters.forEach(adapter=>adapter.disconnect());await relay.close();}
});
