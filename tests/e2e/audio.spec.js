const {test,expect}=require('@playwright/test');

async function openPair(browser,{blockBobPlayback=false,aliceGain=1,aliceTone=false}={}){
  const a=await browser.newContext({permissions:['microphone','camera']}),b=await browser.newContext({permissions:['microphone','camera']});
  if(aliceTone)await a.addInitScript(()=>{
    const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);globalThis.__toneContexts=[];
    navigator.mediaDevices.getUserMedia=async constraints=>{
      const stream=await capture(constraints);if(!constraints.audio)return stream;
      const context=new globalThis.AudioContext();globalThis.__toneContexts.push(context);await context.resume();
      const tone=context.createOscillator(),gain=context.createGain(),destination=context.createMediaStreamDestination();
      tone.frequency.value=440;gain.gain.value=.01;tone.connect(gain);gain.connect(destination);tone.start();
      stream.getAudioTracks().forEach(track=>{stream.removeTrack(track);track.stop();});
      stream.addTrack(destination.stream.getAudioTracks()[0]);globalThis.__sourceAudio=stream.getAudioTracks()[0];return stream;
    };
  });
  if(blockBobPlayback)await b.addInitScript(()=>{
    globalThis.__blockRemotePlayback=true;
    const play=globalThis.HTMLMediaElement.prototype.play;
    globalThis.HTMLMediaElement.prototype.play=function(){
      if(this.dataset.testid==='remote-video'&&globalThis.__blockRemotePlayback)return Promise.reject(new globalThis.DOMException('Playback blocked by test policy','NotAllowedError'));
      return play.call(this);
    };
    new globalThis.MutationObserver(()=>{
      document.querySelectorAll('[data-testid="remote-video"]').forEach(element=>{element.autoplay=false;});
    }).observe(document,{childList:true,subtree:true});
  });
  const alice=await a.newPage(),bob=await b.newPage();
  for(const [page,user] of [[alice,'alice'],[bob,'bob']]){
    await page.goto('/?user='+user);if(user==='alice')await page.getByTestId('voice-booster').selectOption(String(aliceGain));await page.getByTestId('connect').click();
    await expect(page.getByTestId('connection')).toHaveText('Connected as '+user);await expect(page.getByTestId('connect')).toHaveText('Connect');
  }
  return {alice,bob,close:async()=>{await a.close();await b.close();}};
}

test('audio-only call decodes a non-silent synthetic waveform and explicit playback restores volume',async({browser})=>{
  const p=await openPair(browser);
  try{
    await p.alice.getByTestId('audio-call').click();await p.bob.getByTestId('accept').click();
    await expect(p.bob.getByTestId('call-state')).toHaveText('ACTIVE');
    for(const page of [p.alice,p.bob]){
      await expect.poll(async()=>Number(await page.getByTestId('audio-received').getAttribute('data-bytes'))).toBeGreaterThan(0);
      await expect(page.getByTestId('audio-playback')).toHaveText('Playing');
      expect(await page.getByTestId('remote-video').evaluate(async element=>{
        const context=new globalThis.AudioContext();
        try{
          await context.resume();const source=context.createMediaStreamSource(element.srcObject),analyser=context.createAnalyser(),silent=context.createGain();
          silent.gain.value=0;source.connect(analyser);analyser.connect(silent);silent.connect(context.destination);
          const samples=new Float32Array(analyser.fftSize);let peak=0;
          for(let attempt=0;attempt<25&&peak<.001;attempt++){
            await new Promise(resolve=>setTimeout(resolve,100));analyser.getFloatTimeDomainData(samples);
            peak=Math.max(peak,...samples.map(Math.abs));
          }
          return peak;
        }finally{await context.close();}
      })).toBeGreaterThan(.001);
    }
    await p.bob.getByRole('slider',{name:'Remote volume'}).fill('0');await expect(p.bob.getByTestId('audio-playback')).toHaveText('Muted');
    await p.bob.getByTestId('play-audio').click();await expect(p.bob.getByTestId('audio-playback')).toHaveText('Playing');
    expect(await p.bob.getByTestId('remote-video').evaluate(element=>({muted:element.muted,volume:element.volume,paused:element.paused}))).toEqual({muted:false,volume:1,paused:false});
    await p.alice.getByTestId('end-call').click();await expect(p.bob.getByTestId('call-state')).toHaveText('ENDED');
  }finally{await p.close();}
});

test('voice booster amplifies outgoing audio and releases the original microphone on end',async({browser})=>{
  const p=await openPair(browser,{aliceGain:2,aliceTone:true});
  try{
    await expect(p.alice.getByTestId('voice-booster')).toBeDisabled();
    await p.alice.getByTestId('audio-call').click();await p.bob.getByTestId('accept').click();
    await expect(p.bob.getByTestId('call-state')).toHaveText('ACTIVE');
    await expect.poll(async()=>Number(await p.bob.getByTestId('audio-received').getAttribute('data-bytes'))).toBeGreaterThan(0);
    const peak=await p.bob.getByTestId('remote-video').evaluate(async element=>{
      const context=new globalThis.AudioContext();
      try{
        await context.resume();const source=context.createMediaStreamSource(element.srcObject),analyser=context.createAnalyser(),silent=context.createGain();
        silent.gain.value=0;source.connect(analyser);analyser.connect(silent);silent.connect(context.destination);
        const samples=new Float32Array(analyser.fftSize);let peak=0;
        for(let index=0;index<15;index++){await new Promise(resolve=>setTimeout(resolve,100));analyser.getFloatTimeDomainData(samples);peak=Math.max(peak,...samples.map(Math.abs));}
        return peak;
      }finally{await context.close();}
    });
    expect(peak).toBeGreaterThan(.014);expect(peak).toBeLessThan(.06);
    await p.alice.getByTestId('end-call').click();await expect(p.bob.getByTestId('call-state')).toHaveText('ENDED');
    expect(await p.alice.evaluate(()=>globalThis.__sourceAudio.readyState)).toBe('ended');
    await p.alice.evaluate(()=>Promise.all(globalThis.__toneContexts.map(context=>context.close())));
  }finally{await p.close();}
});

test('blocked remote playback is visible and user playback recovers without reconnecting',async({browser})=>{
  const p=await openPair(browser,{blockBobPlayback:true});
  try{
    await p.alice.getByTestId('video-call').click();await p.bob.getByTestId('accept').click();
    await expect(p.bob.getByTestId('call-state')).toHaveText('ACTIVE');
    await expect(p.bob.getByTestId('audio-playback')).toContainText('Playback blocked');
    await p.bob.evaluate(()=>{globalThis.__blockRemotePlayback=false;});await p.bob.getByTestId('play-audio').click();
    await expect(p.bob.getByTestId('audio-playback')).toHaveText('Playing');await expect(p.bob.getByTestId('call-state')).toHaveText('ACTIVE');
    await p.alice.getByTestId('end-call').click();await expect(p.bob.getByTestId('call-state')).toHaveText('ENDED');
  }finally{await p.close();}
});

test('local microphone check is explicit, isolated, and releases capture on stop and timeout',async({page})=>{
  let sessions=0,requests=0;
  page.on('request',request=>{
    if(request.url().endsWith('/demo-api/session'))sessions++;
    if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/v1/calls')requests++;
  });
  await page.addInitScript(()=>{
    const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    globalThis.__micCaptures=[];
    navigator.mediaDevices.getUserMedia=async constraints=>{
      const stream=await capture(constraints);globalThis.__micCaptures.push({constraints,stream});return stream;
    };
  });
  await page.goto('/');expect(await page.evaluate(()=>globalThis.__micCaptures.length)).toBe(0);
  await page.getByTestId('test-microphone').click();
  await expect(page.getByTestId('microphone-test-status')).toContainText('Listening locally');
  await expect(page.getByTestId('connect')).toBeDisabled();
  await expect(page.getByTestId('audio-processing')).toBeDisabled();
  expect(await page.evaluate(()=>globalThis.__micCaptures[0].constraints.audio.echoCancellation)).toBe(true);
  await page.getByTestId('stop-microphone-test').click();await expect(page.getByTestId('microphone-test-status')).toHaveText('Stopped');
  expect(await page.evaluate(()=>globalThis.__micCaptures[0].stream.getTracks().every(track=>track.readyState==='ended'))).toBe(true);
  expect(await page.getByTestId('microphone-test-audio').evaluate(element=>element.srcObject)).toBeNull();
  await page.getByTestId('audio-processing').selectOption('raw');await page.getByTestId('test-microphone').click();
  await expect(page.getByTestId('microphone-test-status')).toContainText('Listening locally');
  expect(await page.evaluate(()=>globalThis.__micCaptures[1].constraints.audio)).toMatchObject({echoCancellation:false,noiseSuppression:false,autoGainControl:false});
  await expect(page.getByTestId('microphone-test-status')).toHaveText('Stopped',{timeout:13000});
  expect(await page.evaluate(()=>globalThis.__micCaptures[1].stream.getTracks().every(track=>track.readyState==='ended'))).toBe(true);
  expect({sessions,requests}).toEqual({sessions:0,requests:0});
});

test('canceling a pending microphone check releases a late permission stream',async({page})=>{
  await page.addInitScript(()=>{
    const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async constraints=>{
      const stream=await capture(constraints);globalThis.__delayedMicStream=stream;
      await new Promise(resolve=>{globalThis.__resolveMicCapture=resolve;});return stream;
    };
  });
  await page.goto('/');await page.getByTestId('test-microphone').click();
  await expect.poll(()=>page.evaluate(()=>!!globalThis.__resolveMicCapture)).toBe(true);
  await page.getByTestId('stop-microphone-test').click();await page.evaluate(()=>globalThis.__resolveMicCapture());
  await expect.poll(()=>page.evaluate(()=>globalThis.__delayedMicStream.getTracks().every(track=>track.readyState==='ended'))).toBe(true);
  await expect(page.getByTestId('connect')).toBeEnabled();
});
