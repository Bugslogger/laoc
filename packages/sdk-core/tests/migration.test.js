const {test}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),{EventEmitter}=require('node:events');
const {createCallingClient}=require('..');

test('host-reserved call idempotency survives an uncertain HTTP response and validates before capture',async()=>{
  const deviceId=randomUUID(),callId=randomUUID(),key=randomUUID(),keys=[];let captures=0,posts=0;
  const tracks=[{id:randomUUID(),kind:'audio',enabled:true,stop(){this.stopped=true;}}];
  class Socket extends EventEmitter{constructor(){super();this.io=new EventEmitter();}connect(){queueMicrotask(()=>super.emit('session',{epoch:1,userId:'alice',deviceId,expiresAt:new Date(Date.now()+300000).toISOString()}));}disconnect(){}timeout(){return this;}}
  const snapshot={id:callId,kind:'audio',mode:'online',topology:'p2p',state:'RINGING',revision:1,initiatorId:'alice',createdAt:new Date().toISOString(),answeredAt:null,endedAt:null,deadlineAt:new Date(Date.now()+30000).toISOString(),endReason:null,participants:[{userId:'alice',deviceId,role:'initiator',state:'invited'},{userId:'bob',deviceId:null,role:'member',state:'invited'}]};
  const client=createCallingClient({directOnly:true,apiUrl:'http://127.0.0.1',createSocket:()=>new Socket(),getAccessToken:async()=>'synthetic-test-session',mediaAdapter:{uuid:randomUUID,capabilities:{audio:true},capture:async()=>{captures++;return {getTracks:()=>tracks,getAudioTracks:()=>tracks,getVideoTracks:()=>[]};}},
    fetch:async(url,options)=>{if(options.method!=='POST')return {ok:true,status:200,json:async()=>({data:{calls:[],nextCursor:null}})};keys.push(options.headers['idempotency-key']);posts++;if(posts===1)throw new Error('Simulated response loss after server commit');return {ok:true,status:201,json:async()=>({data:snapshot})};}});
  try{
    await client.connect();await assert.rejects(client.startCall({peerIds:['bob'],kind:'audio'},{idempotencyKey:'invalid'}),{code:'INVALID_REQUEST'});assert.equal(captures,0);assert.equal(posts,0);
    const call=await client.startCall({peerIds:['bob'],kind:'audio'},{idempotencyKey:key});assert.equal(call.id,callId);assert.deepEqual(keys,[key,key]);assert.equal(captures,1);
  }finally{await client.dispose({endCalls:false});}
  assert.equal(tracks[0].stopped,true);
});
