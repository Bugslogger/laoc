const {createCallingClient:core,CallingError}=require('@calling-internal/sdk-core');
function createWebMediaAdapter(environment=globalThis,{audioProcessing=true,microphoneGain=1}={}) {
  if(typeof audioProcessing!=='boolean')throw new CallingError('INVALID_CONFIGURATION','Audio processing must be boolean');
  if(!Number.isFinite(microphoneGain)||microphoneGain<1||microphoneGain>4)throw new CallingError('INVALID_CONFIGURATION','Microphone gain must be between 1 and 4');
  const devices=environment.navigator?.mediaDevices;
  const Context=environment.AudioContext||environment.webkitAudioContext;
  const processing=new Map();
  function releaseTrack(track){
    const resource=processing.get(track);if(!resource)return;processing.delete(track);
    resource.input.onended=null;resource.input.stop();track.stop();
    for(const node of resource.nodes)node.disconnect();
    resource.context.close().catch(()=>{});
  }
  async function boost(stream){
    const input=stream.getAudioTracks()[0];if(!input)return stream;
    let context,output;const nodes=[];
    try{
      context=new Context();
      const source=context.createMediaStreamSource(new environment.MediaStream([input]));nodes.push(source);
      const gain=context.createGain();nodes.push(gain);gain.gain.value=microphoneGain;
      const compressor=context.createDynamicsCompressor();nodes.push(compressor);
      compressor.threshold.value=-6;compressor.knee.value=6;compressor.ratio.value=12;compressor.attack.value=.003;compressor.release.value=.15;
      const destination=context.createMediaStreamDestination();nodes.push(destination);
      output=destination.stream.getAudioTracks()[0];
      source.connect(gain);gain.connect(compressor);compressor.connect(destination);
      let resumeTimer;
      try{await Promise.race([context.resume(),new Promise((resolve,reject)=>{resumeTimer=setTimeout(()=>reject(new CallingError('AUDIO_PROCESSING_UNAVAILABLE','Microphone boost could not start; use 1× or allow browser audio playback')),4000);})]);}
      finally{clearTimeout(resumeTimer);}
      if(context.state!=='running')throw new CallingError('AUDIO_PROCESSING_UNAVAILABLE','Microphone boost could not start; use 1× or allow browser audio playback');
      if(!output)throw new CallingError('AUDIO_PROCESSING_UNAVAILABLE','Microphone boost produced no audio track');
      output.enabled=input.enabled;stream.removeTrack(input);stream.addTrack(output);
      processing.set(output,{input,context,nodes});input.onended=()=>releaseTrack(output);
      return stream;
    }catch(error){
      stream.getTracks().forEach(track=>track.stop());input.stop();output?.stop();nodes.forEach(node=>node.disconnect());
      context?.close().catch(()=>{});throw error;
    }
  }
  return {
    capabilities:Object.freeze({audio:!!devices?.getUserMedia,video:!!devices?.getUserMedia,screenShare:!!devices?.getDisplayMedia,
      deviceSelection:!!devices?.enumerateDevices,audioOutput:typeof environment.HTMLMediaElement?.prototype?.setSinkId==='function',cameraSwitch:!!devices?.getUserMedia,nativeIncomingCalls:false,microphoneBoost:!!Context&&!!environment.MediaStream}),
    uuid:()=>environment.crypto.randomUUID(),
    async capture({kind,audio=true,video=kind==='video',deviceId,audioDeviceId,videoDeviceId}={}) {
      if(!devices?.getUserMedia)throw new CallingError('UNSUPPORTED','Media capture requires a supported browser in a secure context');
      if(audio&&microphoneGain>1&&(!Context||!environment.MediaStream))throw new CallingError('UNSUPPORTED','Microphone boost is unavailable in this browser; choose 1×');
      for(const name of [...(audio?['microphone']:[]),...(video?['camera']:[])]){
        let permission;try{permission=await environment.navigator.permissions?.query({name});}catch{/* Some browsers do not expose media permission queries. */}
        if(permission?.state==='denied')throw new CallingError('PERMISSION_DENIED','Camera or microphone permission was denied');
      }
      const stream=await devices.getUserMedia({audio:audio?{echoCancellation:audioProcessing,noiseSuppression:audioProcessing,autoGainControl:audioProcessing,...((audioDeviceId||deviceId)&&!video?{deviceId:{exact:audioDeviceId||deviceId}}:audioDeviceId?{deviceId:{exact:audioDeviceId}}:{})}:false,
        video:video?{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:24,max:30},...((videoDeviceId||deviceId)?{deviceId:{exact:videoDeviceId||deviceId}}:{})}:false});
      return audio&&microphoneGain>1?boost(stream):stream;
    },
    releaseTrack,
    releaseStream:stream=>stream.getTracks().forEach(releaseTrack),
    microphoneLabel:stream=>{const track=stream.getAudioTracks()[0];return processing.get(track)?.input.label||track?.label;},
    dispose:()=>[...processing.keys()].forEach(releaseTrack),
    createPeer:configuration=>new environment.RTCPeerConnection(configuration),
    createStream:()=>new environment.MediaStream(),description:value=>new environment.RTCSessionDescription(value),iceCandidate:value=>new environment.RTCIceCandidate(value),
    enumerateDevices:()=>devices.enumerateDevices(),
    captureScreen:()=>devices.getDisplayMedia({video:true,audio:false}),
    async setAudioOutput(deviceId,element){if(!element?.setSinkId)throw new CallingError('UNSUPPORTED','Audio output selection is unavailable');await element.setSinkId(deviceId);}
  };
}
function createCallingClient(options){return core({...options,mediaAdapter:options.mediaAdapter||createWebMediaAdapter()});}
module.exports={createCallingClient,createWebMediaAdapter,CallingError,...require('./local-storage'),
  createLocalIdentity:require('@calling-internal/sdk-core').createLocalIdentity,
  createLanSignalingAdapter:require('@calling-internal/sdk-core').createLanSignalingAdapter};
