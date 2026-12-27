const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createWebMediaAdapter}=require('..');

test('web microphone defaults to voice processing and permits an explicit unprocessed diagnostic',async()=>{
  const captures=[];
  const environment={navigator:{mediaDevices:{getUserMedia:async constraints=>{captures.push(constraints);return {};}}}};
  const normal=createWebMediaAdapter(environment);
  await normal.capture({kind:'video',audioDeviceId:'microphone-array',videoDeviceId:'camera'});
  assert.deepEqual(captures[0].audio,{echoCancellation:true,noiseSuppression:true,autoGainControl:true,deviceId:{exact:'microphone-array'}});
  assert.deepEqual(captures[0].video.deviceId,{exact:'camera'});
  const diagnostic=createWebMediaAdapter(environment,{audioProcessing:false});
  await diagnostic.capture({kind:'audio',deviceId:'wired-mic'});
  assert.deepEqual(captures[1],{audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,deviceId:{exact:'wired-mic'}},video:false});
  assert.throws(()=>createWebMediaAdapter(environment,{audioProcessing:'false'}),error=>error.code==='INVALID_CONFIGURATION');
});

test('permission denial never invokes web capture even in diagnostic mode',async()=>{
  let captures=0;
  const adapter=createWebMediaAdapter({navigator:{permissions:{query:async()=>({state:'denied'})},mediaDevices:{getUserMedia:async()=>{captures++;}}}},{audioProcessing:false});
  await assert.rejects(adapter.capture({kind:'audio'}),error=>error.code==='PERMISSION_DENIED');assert.equal(captures,0);
});

function boostFixture({running=true}={}){
  const input={kind:'audio',label:'Microphone Array',enabled:true,stop(){this.stopped=true;}},video={kind:'video',stop(){this.stopped=true;}};
  class Stream{
    constructor(tracks=[]){this.tracks=[...tracks];}
    getTracks(){return [...this.tracks];}getAudioTracks(){return this.tracks.filter(track=>track.kind==='audio');}
    removeTrack(track){this.tracks=this.tracks.filter(item=>item!==track);}addTrack(track){this.tracks.push(track);}
  }
  const stream=new Stream([input,video]),contexts=[];
  class Context{
    constructor(){this.state=running?'running':'suspended';this.nodes=[];contexts.push(this);}
    node(value={}){const node={connect(){},disconnect(){this.disconnected=true;},...value};this.nodes.push(node);return node;}
    createMediaStreamSource(){return this.node();}createGain(){return this.node({gain:{value:1}});}
    createDynamicsCompressor(){return this.node(Object.fromEntries(['threshold','knee','ratio','attack','release'].map(name=>[name,{value:0}])));}
    createMediaStreamDestination(){return this.node({stream:new Stream([{kind:'audio',enabled:true,stop(){this.stopped=true;}}])});}
    async resume(){}async close(){this.closed=true;this.closes=(this.closes||0)+1;}
  }
  const environment={MediaStream:Stream,AudioContext:Context,navigator:{mediaDevices:{getUserMedia:async()=>stream}}};
  return {environment,stream,input,video,contexts,Stream};
}

test('boosted capture preserves video and transfers gain resources with the retained audio track',async()=>{
  const f=boostFixture(),adapter=createWebMediaAdapter(f.environment,{microphoneGain:2});
  const capture=await adapter.capture({kind:'video'}),output=capture.getAudioTracks()[0];
  assert.notEqual(output,f.input);assert.ok(capture.getTracks().includes(f.video));assert.equal(f.contexts[0].nodes[1].gain.value,2);
  assert.equal(adapter.microphoneLabel(capture),'Microphone Array');
  capture.removeTrack(output);const retained=new f.Stream([output]);adapter.releaseStream(capture);
  assert.ok(!f.input.stopped);assert.ok(!f.contexts[0].closed);
  adapter.releaseStream(retained);adapter.releaseTrack(output);adapter.dispose();
  assert.equal(f.input.stopped,true);assert.equal(output.stopped,true);assert.equal(f.contexts[0].closes,1);
  assert.ok(f.contexts[0].nodes.every(node=>node.disconnected));
});

test('blocked boost initialization stops original capture and closes audio resources',async()=>{
  const f=boostFixture({running:false}),adapter=createWebMediaAdapter(f.environment,{microphoneGain:2});
  await assert.rejects(adapter.capture({kind:'video'}),error=>error.code==='AUDIO_PROCESSING_UNAVAILABLE');
  assert.equal(f.input.stopped,true);assert.equal(f.video.stopped,true);assert.equal(f.contexts[0].closed,true);
  assert.equal(f.contexts[0].nodes[3].stream.getAudioTracks()[0].stopped,true);
});

test('normal capture bypasses boost and unavailable or invalid boost fails explicitly',async()=>{
  const f=boostFixture(),normal=createWebMediaAdapter(f.environment);
  assert.equal(await normal.capture({kind:'video'}),f.stream);assert.equal(f.contexts.length,0);
  for(const microphoneGain of [0,5,NaN,'2'])assert.throws(()=>createWebMediaAdapter(f.environment,{microphoneGain}),error=>error.code==='INVALID_CONFIGURATION');
  let captured=false;
  const unsupported=createWebMediaAdapter({navigator:{mediaDevices:{getUserMedia:async()=>{captured=true;}}}},{microphoneGain:2});
  await assert.rejects(unsupported.capture({kind:'audio'}),error=>error.code==='UNSUPPORTED');assert.equal(captured,false);
});
