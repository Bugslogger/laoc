const {test,expect}=require('@playwright/test');
const fs=require('node:fs/promises');

async function connect(page,user){
  await page.goto('/?user='+user);await page.getByTestId('connect').click();
  await expect(page.getByTestId('connection')).toHaveText('Connected as '+user);
  await expect(page.getByTestId('connect')).toHaveText('Connect');
}

test('workspace exposes real checks and keeps unavailable calling modes disabled without capture',async({page})=>{
  let sessionRequests=0,callRequests=0,captureRequests=0;
  await page.addInitScript(()=>{
    globalThis.__captureRequests=0;
    const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=(...args)=>{globalThis.__captureRequests++;return capture(...args);};
  });
  page.on('request',request=>{
    if(request.url().endsWith('/demo-api/session'))sessionRequests++;
    if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/v1/calls')callRequests++;
  });
  await page.goto('/');
  for(const id of ['C3','C4','C5','C6','C7','C8'])await expect(page.getByTestId('milestone-'+id)).toBeVisible();
  await expect(page.getByTestId('group-call')).toBeDisabled();await expect(page.getByTestId('offline-call')).toBeDisabled();
  await expect(page.getByTestId('refresh-token')).toBeDisabled();await expect(page.getByTestId('disconnect')).toBeDisabled();
  await expect(page.getByTestId('microphone-permission')).toHaveText('granted');
  await expect(page.getByTestId('camera-permission')).toHaveText('granted');
  await page.getByTestId('milestone-C6').locator('summary').click();
  await expect(page.getByTestId('integration-example')).toContainText('/your-host/calling-session');
  await page.getByTestId('check-services').click();
  await expect(page.getByTestId('health-live')).toHaveText('Passed · HTTP 200');
  await expect(page.getByTestId('health-ready')).toHaveText('Passed · HTTP 200');
  const downloading=page.waitForEvent('download');await page.getByTestId('readiness-report').click();
  const download=await downloading,report=JSON.parse(await fs.readFile(await download.path(),'utf8'));
  expect(report.milestones).toHaveLength(6);expect(report.milestones.find(gate=>gate.id==='C6').accepted).toBe(true);expect(report.milestones.filter(gate=>gate.id!=='C6').every(gate=>gate.accepted===false)).toBe(true);
  expect(report.capabilities.groupCalling).toBe(false);expect(report.capabilities.localCalling).toBe(false);
  expect(report.migration.ready).toBe(false);expect(report.services.results.every(result=>result.available)).toBe(true);
  expect(JSON.stringify(report)).not.toMatch(/"(?:accessToken|sdp|tenantId|userId|deviceId|apiKey)"/);
  captureRequests=await page.evaluate(()=>globalThis.__captureRequests);
  expect({sessionRequests,callRequests,captureRequests}).toEqual({sessionRequests:0,callRequests:0,captureRequests:0});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>globalThis.innerWidth)).toBe(false);
});

test('readiness failure is shown independently of liveness and network hints',async({page,context})=>{
  await page.route('**/health/ready',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'NOT_READY'}})}));
  await page.goto('/');await page.getByTestId('check-services').click();
  await expect(page.getByTestId('health-live')).toContainText('Passed');
  await expect(page.getByTestId('health-ready')).toHaveText('Unavailable · HTTP 503');
  await context.setOffline(true);await expect(page.getByTestId('browser-network')).toHaveText('Offline');
  await expect(page.getByTestId('offline-call')).toBeDisabled();
  await context.setOffline(false);await expect(page.getByTestId('browser-network')).toHaveText('Online');
});

test('session refresh preserves an active call and disconnect ends owned media',async({browser})=>{
  const contexts=await Promise.all([browser.newContext({permissions:['camera','microphone']}),browser.newContext({permissions:['camera','microphone']})]);
  try{
    const [alice,bob]=await Promise.all(contexts.map(context=>context.newPage()));
    await connect(alice,'alice');await connect(bob,'bob');
    await alice.getByTestId('audio-call').click();await bob.getByTestId('accept').click();
    await expect(alice.getByTestId('call-state')).toHaveText('ACTIVE');
    const token=alice.waitForResponse(response=>response.url().endsWith('/demo-api/session')&&response.status()===201);
    await alice.getByTestId('refresh-token').click();await token;
    await expect(alice.getByTestId('call-state')).toHaveText('ACTIVE');await expect(bob.getByTestId('call-state')).toHaveText('ACTIVE');
    await alice.getByTestId('disconnect').click();await expect(alice.getByTestId('connection')).toHaveText('Not connected');
    await expect(bob.getByTestId('call-state')).toHaveText('ENDED');await expect(alice.getByTestId('connect')).toBeEnabled();
    expect(await alice.getByTestId('local-video').evaluate(video=>video.srcObject)).toBeNull();
    await alice.getByTestId('connect').click();await expect(alice.getByTestId('connection')).toHaveText('Connected as alice');
  }finally{await Promise.all(contexts.map(context=>context.close()));}
});

test('another-device acceptance clears losing browser controls without ending the winning call',async({browser})=>{
  const contexts=await Promise.all([0,1,2].map(()=>browser.newContext({permissions:['camera','microphone']})));
  try{
    const [alice,bob,otherBob]=await Promise.all(contexts.map(context=>context.newPage()));
    await connect(alice,'alice');await connect(bob,'bob');await connect(otherBob,'bob');
    await alice.getByTestId('audio-call').click();await expect(bob.getByTestId('accept')).toBeVisible();await expect(otherBob.getByTestId('accept')).toBeVisible();
    await bob.getByTestId('accept').click();await expect(alice.getByTestId('call-state')).toHaveText('ACTIVE');
    await expect(otherBob.getByTestId('answered-elsewhere')).toBeVisible();await expect(otherBob.getByTestId('accept')).toHaveCount(0);
    await expect(otherBob.getByTestId('end-call')).toHaveCount(0);await expect(otherBob.getByTestId('microphone')).toHaveCount(0);
    await otherBob.getByTestId('disconnect').click();await expect(otherBob.getByTestId('connection')).toHaveText('Not connected');
    await expect(bob.getByTestId('call-state')).toHaveText('ACTIVE');await expect(alice.getByTestId('call-state')).toHaveText('ACTIVE');
    await alice.getByTestId('end-call').click();await expect(bob.getByTestId('call-state')).toHaveText('ENDED');
  }finally{await Promise.all(contexts.map(context=>context.close()));}
});
