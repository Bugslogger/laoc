const {test,expect}=require('@playwright/test');
const fs=require('node:fs/promises');

test('local SDK guide explains pairing, separate architecture and unverified device boundaries',async({page})=>{
  await page.goto('/?page=local');await expect(page.getByRole('heading',{level:1})).toContainText('Local LAN calling');await expect(page.getByTestId('diagram').locator('svg')).toContainText('Private LAN relay');await expect(page.locator('article')).toContainText('Physical WAN-disconnected');
});

test('package and webhook guides document private installation and authenticated delivery',async({page})=>{
  await page.goto('/?page=packaging');await expect(page.getByRole('heading',{level:1})).toContainText('Install the SDK packages');await expect(page.getByTestId('documentation-content')).toContainText('0.1.0');await expect(page.getByTestId('documentation-content')).toContainText('not published to a public registry');
  await page.getByRole('navigation',{name:'Documentation',exact:true}).getByRole('link',{name:'Signed webhooks',exact:true}).click();await expect(page.getByRole('heading',{level:1})).toContainText('Signed webhook integration');await expect(page.getByTestId('documentation-content')).toContainText('WEBHOOK_REPLAY');await expect(page.getByTestId('documentation-content')).toContainText('revalidated on every attempt');
});

test('built documentation opens the guide, renders diagrams and copies code',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');await expect(page.locator('.welcome h2')).toContainText('Bring your application');
  await page.locator('.welcome').getByRole('link',{name:/Start integrating/}).click();
  await expect(page).toHaveURL(/page=integration/);
  await expect(page.getByRole('heading',{level:1})).toContainText('Calling SDK and API integration guide');
  await expect(page.getByTestId('diagram').locator('svg')).toBeVisible({timeout:20000});
  await expect(page.getByTestId('diagram').locator('svg')).toContainText('Your application backend');
  await expect(page.locator('.diagram > p')).toHaveCount(0);
  const expected=(await page.locator('.code-block pre').first().textContent()).trim();
  const copy=page.getByRole('button',{name:'Copy code'}).first();await copy.click();await expect(copy).toHaveText('Copied');
  expect((await page.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n').trim()).toBe(expected);
  expect(errors).toEqual([]);
});

test('search navigates to matching sections and keyboard shortcut focuses the search',async({page})=>{
  await page.goto('/');await expect(page.locator('.welcome')).toBeVisible();await page.keyboard.press('Control+k');
  const search=page.getByRole('searchbox',{name:'Search documentation'});await expect(search).toBeFocused();
  await search.fill('ttlSeconds');
  await expect(page.locator('.search-results a').first()).toBeVisible();await search.press('Enter');
  await expect(page).toHaveURL(/page=integration#/);
  await expect(page.getByRole('heading',{level:1})).toContainText('Calling SDK');
  await search.fill('unfindable_xyz_123');await expect(page.locator('.search-meta')).toHaveText('No matching sections');
  await search.press('Escape');await expect(page.locator('.search-results')).toHaveCount(0);
});

test('Markdown links, anchors, reload and back navigation work on a static host',async({page})=>{
  await page.goto('/?page=integration');
  await page.getByRole('link',{name:'API key setup',exact:true}).click();
  await expect(page).toHaveURL(/page=api-keys/);
  await expect(page.getByRole('heading',{level:1})).toHaveText(/API keys and tokens/);
  await page.goBack();await expect(page).toHaveURL(/page=integration/);
  await page.getByRole('complementary',{name:'On this page'}).getByRole('link',{name:'6. REST endpoint reference',exact:true}).click();
  await expect(page).toHaveURL(/#6-rest-endpoint-reference/);await page.reload();
  await expect(page.locator('[id="6-rest-endpoint-reference"]')).toBeVisible();
  expect(await page.locator('[id="6-rest-endpoint-reference"]').evaluate(element=>element.getBoundingClientRect().top)).toBeLessThan(220);
});

test('schema downloads contain the actual contracts and docs make no calling API requests',async({page})=>{
  const serviceRequests=[];
  page.on('request',request=>{if(/\/api\/v1\/|\/socket\.io\//.test(request.url()))serviceRequests.push(request.url());});
  for(const [id,filename] of [['rest-api','openapi.yaml'],['signaling','asyncapi.yaml']]){
    await page.goto('/?page='+id);
    const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'Download document'}).click();
    const download=await downloading;expect(download.suggestedFilename()).toBe(filename);
    expect(await fs.readFile(await download.path(),'utf8')).toBe(await fs.readFile(require('node:path').resolve(__dirname,'../../docs',filename),'utf8'));
  }
  expect(serviceRequests).toEqual([]);
});

test('mobile navigation and long code/tables fit the viewport',async({page})=>{
  await page.setViewportSize({width:390,height:844});await page.goto('/');
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  await page.getByRole('navigation',{name:'Documentation',exact:true}).getByRole('link',{name:'API keys & tokens',exact:true}).click();
  await expect(page.getByRole('heading',{level:1})).toContainText('API keys and tokens');
  await expect(page.getByRole('button',{name:'Open navigation',exact:true})).toHaveAttribute('aria-expanded','false');
  await page.goto('/?page=integration');await expect(page.getByTestId('diagram').locator('svg')).toContainText('Your application backend',{timeout:20000});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>globalThis.innerWidth)).toBe(false);
});

test('unknown documentation page shows a useful recovery link',async({page})=>{
  await page.goto('/?page=does-not-exist');await expect(page.getByRole('heading',{level:1})).toHaveText('Page not found');
  await page.getByRole('link',{name:'Back to overview'}).click();await expect(page.locator('.welcome')).toBeVisible();
});

test('customer navigation and published assets exclude internal project tracking',async({page})=>{
  await page.goto('/');
  const navigation=page.getByRole('navigation',{name:'Documentation',exact:true});
  await expect(navigation.getByRole('link')).toHaveCount(13);
  await expect(navigation).not.toContainText('Implementation status');await expect(navigation).not.toContainText('Code review');
  await expect(navigation.getByRole('link',{name:'Provider migration',exact:true})).toBeVisible();await expect(navigation).not.toContainText('Documentation website');
  const search=page.getByRole('searchbox',{name:'Search documentation'});await search.fill('concurrent first joins');
  await expect(page.locator('.search-meta')).toHaveText('No matching sections');
  for(const id of ['review','status','specification']){
    await page.goto('/?page='+id);await expect(page.getByRole('heading',{level:1})).toHaveText('Page not found');
  }
  const assets=require('node:path').resolve(__dirname,'../../examples/docs-web/dist/assets');
  const files=(await fs.readdir(assets)).filter(name=>name.endsWith('.js'));
  for(const filename of files){
    const text=await fs.readFile(require('node:path').join(assets,filename),'utf8');
    for(const internal of ['C4 initial implementation','Concurrent first joins create competing routers','Calling system implementation status','C0 compatibility and reference inspection'])expect(text.includes(internal),filename+' contains internal content').toBe(false);
  }
});

test('platform guidance and architecture describe the SDK without claiming unverified support',async({page})=>{
  await page.goto('/?page=platforms');
  await expect(page.getByRole('heading',{level:1})).toHaveText(/Supported platforms/);
  await expect(page.getByTestId('documentation-content')).toContainText('not a verified supported mobile release');
  await expect(page.getByTestId('documentation-content')).toContainText('Edge, Firefox and Safari');
  await page.getByRole('navigation',{name:'Documentation',exact:true}).getByRole('link',{name:'Architecture',exact:true}).click();
  await expect(page.getByRole('heading',{level:1})).toHaveText(/SDK and service architecture/);
  await expect(page.getByTestId('diagram').locator('svg')).toContainText('Direct WebRTC media',{timeout:20000});
  await expect(page.locator('.diagram > p')).toHaveCount(0);
});
