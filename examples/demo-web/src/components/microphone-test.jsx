import React,{useEffect,useRef,useState} from 'react';

/** Explicit, time-limited local monitor. No recording, upload or calling session. */
export default function MicrophoneTest({adapter,inputDevice,outputDevice,disabled,onActiveChange,onDevices}){
  const [active,setActive]=useState(false),[status,setStatus]=useState('Not started'),[level,setLevel]=useState(null),[label,setLabel]=useState('');
  const audio=useRef(null),resources=useRef({generation:0});
  function stop(notify=true){
    const state=resources.current;state.generation++;
    clearTimeout(state.timeout);clearInterval(state.interval);
    if(audio.current){audio.current.pause();audio.current.srcObject=null;}
    if(state.stream){state.stream.getTracks().forEach(track=>track.stop());state.adapter.releaseStream?.(state.stream);state.stream=null;}
    state.context?.close().catch(()=>{});state.context=null;
    if(notify){setActive(false);setLevel(null);setStatus('Stopped');onActiveChange(false);}
  }
  useEffect(()=>()=>stop(false),[]);
  useEffect(()=>{if(disabled)stop();},[disabled]);
  async function start(){
    stop();const state=resources.current,generation=state.generation;state.adapter=adapter;
    setActive(true);onActiveChange(true);setStatus('Requesting microphone…');setLabel('');
    const current=()=>resources.current.generation===generation;
    try{
      const stream=await adapter.capture({kind:'audio',video:false,audioDeviceId:inputDevice||undefined});
      if(!current()){stream.getTracks().forEach(track=>track.stop());adapter.releaseStream?.(stream);return;}
      state.stream=stream;setLabel(adapter.microphoneLabel?.(stream)||stream.getAudioTracks()[0]?.label||'Selected microphone');
      state.timeout=setTimeout(()=>stop(),10000);
      audio.current.srcObject=stream;audio.current.volume=.35;
      if(outputDevice)await adapter.setAudioOutput(outputDevice,audio.current);
      if(!current())return;
      await audio.current.play();if(!current())return;
      setStatus('Listening locally — stops after 10 seconds');
      const Context=globalThis.AudioContext||globalThis.webkitAudioContext;
      if(Context){
        const context=new Context();state.context=context;
        const source=context.createMediaStreamSource(stream),analyser=context.createAnalyser();
        const silent=context.createGain();silent.gain.value=0;
        source.connect(analyser);analyser.connect(silent);silent.connect(context.destination);
        await context.resume();if(!current())return;
        const samples=new Float32Array(analyser.fftSize);
        state.interval=setInterval(()=>{
          analyser.getFloatTimeDomainData(samples);
          const rms=Math.sqrt(samples.reduce((sum,value)=>sum+value*value,0)/samples.length);
          setLevel(Math.min(100,Number((rms*100).toFixed(2))));
        },100);
      }
      const devices=await adapter.enumerateDevices();if(current())onDevices(devices);
    }catch(error){if(current()){stop();setStatus(error.name==='NotAllowedError'?'Microphone or local playback permission denied':error.message||'Microphone test failed');}}
  }
  return <div className="microphone-test">
    <h3>Check your microphone</h3>
    <p className="muted">End the call first and wear headphones. This plays your selected microphone locally for up to 10 seconds. It does not record or send audio.</p>
    <div className="call-buttons"><button className="secondary" data-testid="test-microphone" disabled={disabled||active} onClick={start}>Test microphone locally</button>
      {active&&<button className="secondary" data-testid="stop-microphone-test" onClick={()=>stop()}>Stop test</button>}</div>
    <p className="muted" role="status" data-testid="microphone-test-status">{status}</p>
    {label&&<p className="muted">Input: {label}</p>}
    {active&&<label className="field">Microphone signal: {level==null?'Measuring…':level+'%'}<meter aria-label="Local microphone signal" min="0" max="100" value={level||0}/></label>}
    <audio data-testid="microphone-test-audio" ref={audio}/>
  </div>;
}
