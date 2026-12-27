const {test,expect}=require('@playwright/test');

async function pair(browser){
  const contexts=await Promise.all([0,1].map(()=>browser.newContext({permissions:['camera','microphone']})));
  const pages=await Promise.all(contexts.map(context=>context.newPage()));const requests=[];
  for(const page of pages){
    page.on('request',request=>requests.push(request.url()));
    await page.addInitScript(()=>{
      globalThis.localPeers=[];globalThis.localEvents=[];const Peer=globalThis.RTCPeerConnection;
      globalThis.RTCPeerConnection=class extends Peer{constructor(configuration){super(configuration);globalThis.localPeers.push(this);for(const event of ['connectionstatechange','iceconnectionstatechange','signalingstatechange'])this.addEventListener(event,()=>globalThis.localEvents.push({event,connection:this.connectionState,ice:this.iceConnectionState,signaling:this.signalingState}));}};
      globalThis.localSockets=[];const Socket=globalThis.WebSocket;
      globalThis.WebSocket=class extends Socket{constructor(...args){super(...args);if(String(args[0]).includes(':5113'))globalThis.localSockets.push(this);}};
    });
  }
  await Promise.all(pages.map((page,index)=>page.goto('/?mode=local&user='+['alice','bob'][index])));
  for(const page of pages)await page.getByTestId('local-identity').click();
  for(const page of pages)await expect(page.getByTestId('local-pairing')).toContainText('fingerprint');
  const cards=await Promise.all(pages.map(page=>page.getByTestId('local-pairing').textContent()));
  for(let index=0;index<2;index++){
    const page=pages[index];await page.getByTestId('local-peer-card').fill(cards[1-index]);await page.getByTestId('local-confirm').check();await page.getByTestId('local-verify').click();
    await page.getByTestId('local-url').fill('ws://127.0.0.1:5113/local');await page.getByTestId('local-connect').click();
  }
  for(const page of pages)await expect(page.getByTestId('local-peers')).not.toContainText('none');
  return {a:pages[0],b:pages[1],pages,contexts,requests,cards,close:()=>Promise.all(contexts.map(context=>context.close()))};
}
test('offline-only real browser RTP, controls, ICE recovery, relay reconnect and persistent local history without API',async({browser})=>{
  const f=await pair(browser);try {
    await f.a.getByTestId('local-video').click();await f.b.getByTestId('local-accept').click();
    for(const page of f.pages){await expect(page.getByTestId('local-state')).toHaveText('ACTIVE');await expect.poll(()=>page.getByTestId('local-remote').evaluate(video=>video.videoWidth)).toBeGreaterThan(0);await expect.poll(async()=>Number(await page.getByTestId('local-stats').getAttribute('data-bytes'))).toBeGreaterThan(0);}
    for(const page of f.pages){expect(await page.evaluate(()=>globalThis.localPeers.every(peer=>peer.getConfiguration().iceServers.length===0))).toBe(true);}
    await f.a.getByTestId('local-restart').click();
    try{for(const page of f.pages)await expect(page.getByTestId('local-state')).toHaveText('ACTIVE');}catch(error){for(const page of f.pages)console.log(await page.evaluate(()=>({events:globalThis.localEvents,error:document.querySelector('[role=alert]')?.textContent})));throw error;}
    await f.b.evaluate(()=>globalThis.localSockets.at(-1).close());await expect(f.b.getByTestId('local-connection')).toHaveText('Local signaling disconnected');await expect(f.b.getByTestId('local-connection')).toHaveText('Local signaling connected');
    await expect(f.a.getByTestId('local-state')).toHaveText('ACTIVE');
    await f.b.getByTestId('local-end').click();for(const page of f.pages){await expect(page.getByTestId('local-state')).toHaveText('ENDED');await expect(page.getByTestId('local-history')).toContainText('ENDED');}
    await f.a.reload();await f.a.getByTestId('local-identity').click();await expect(f.a.getByTestId('local-pairing')).toHaveText(f.cards[0]);await expect(f.a.getByTestId('local-history')).toContainText('ENDED');
    expect(f.requests.filter(url=>new URL(url).hostname!=='127.0.0.1')).toEqual([]);expect(f.requests.filter(url=>/\/api\/|\/demo-api|\/socket.io/.test(url))).toEqual([]);
  }catch(error){for(const page of f.pages)if(!page.isClosed())console.log(await page.evaluate(()=>({events:globalThis.localEvents,error:document.querySelector('[role=alert]')?.textContent,state:document.querySelector('[data-testid=local-state]')?.textContent})));throw error;}finally{await f.close();}
});
test('offline invitation rejection and cancellation release capture',async({browser})=>{
  const f=await pair(browser);try{
    await f.a.getByTestId('local-audio').click();await f.b.getByTestId('local-reject').click();await expect(f.a.getByTestId('local-state')).toHaveText('REJECTED');
    await f.a.getByTestId('local-audio').click();await expect(f.b.getByTestId('local-accept')).toBeVisible();await f.a.getByTestId('local-end').click();await expect(f.b.getByTestId('local-state')).toHaveText('CANCELED');
    for(const page of f.pages)await expect.poll(()=>page.getByTestId('local-preview').evaluate(video=>video.srcObject===null)).toBe(true);
  }finally{await f.close();}
});
test('unknown local peer cannot trigger capture or online authentication',async({page})=>{
  const requests=[];page.on('request',request=>requests.push(request.url()));
  await page.addInitScript(()=>{globalThis.captureCount=0;const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=(...args)=>{globalThis.captureCount++;return original(...args);};});
  await page.goto('/?mode=local&user=unpaired');await page.getByTestId('local-identity').click();await page.getByTestId('local-url').fill('ws://127.0.0.1:5113/local');await page.getByTestId('local-connect').click();await expect(page.getByTestId('local-connection')).toHaveText('Local signaling connected');
  await page.getByTestId('local-audio').click();await expect(page.getByTestId('local-error')).toContainText('verified');expect(await page.evaluate(()=>globalThis.captureCount)).toBe(0);expect(requests.filter(url=>/\/api\/|\/demo-api|\/socket.io/.test(url))).toEqual([]);
});
