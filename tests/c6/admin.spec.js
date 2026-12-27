const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path');
const fixture=()=>JSON.parse(fs.readFileSync(path.resolve('.verification/c6-browser-fixture.json'),'utf8'));
async function login(page,role='owner'){const data=fixture();await page.goto('/admin/');await page.getByLabel('Email',{exact:true}).fill(data[role].email);await page.getByLabel('Password',{exact:true}).fill(data.password);await page.getByRole('button',{name:'Log in',exact:true}).click();await expect(page.locator('#identity')).toContainText(data[role].email);}
test('customer console creates application, reveals/revokes a backend key, saves policy and logs out',async({page,context})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));await login(page);
  await page.getByLabel('Application name',{exact:true}).fill('Browser inventory app');await page.getByRole('button',{name:'Create application',exact:true}).click();
  const card=page.locator('.application').filter({has:page.getByRole('heading',{name:'Browser inventory app',exact:true})});await expect(card).toBeVisible();
  await card.getByRole('button',{name:'Generate 30-day API key'}).click();await expect(page.locator('#new-key')).toHaveText(/^ck_/);const key=await page.locator('#new-key').textContent();expect(key).toMatch(/^ck_/);
  const storage=await page.evaluate(()=>({local:Object.keys(globalThis.localStorage),session:Object.keys(globalThis.sessionStorage)}));expect(storage).toEqual({local:[],session:[]});
  const cookie=(await context.cookies()).find(cookie=>cookie.name==='calling_admin');expect(cookie.httpOnly).toBe(true);expect(cookie.sameSite).toBe('Strict');
  await page.getByRole('button',{name:'I saved the key'}).click();await expect(page.locator('#new-key')).toBeEmpty();await page.reload();await expect(card).toBeVisible();await expect(page.locator('body')).not.toContainText(key);
  await card.getByLabel('Allowed user pairs for Browser inventory app').fill('[["inventory:42","inventory:77"]]');await card.getByRole('button',{name:'Save calling policy'}).click();await expect(page.locator('#notice')).toHaveText('Application calling policy saved.');
  await card.getByRole('button',{name:'Revoke key'}).click();await expect(card.locator('li')).toContainText('revoked');await page.getByRole('button',{name:'Log out'}).click();await expect(page.getByRole('button',{name:'Log in',exact:true})).toBeVisible();expect(errors).toEqual([]);
});
test('viewer console cannot create credentials and login rejection is clear',async({page})=>{
  await page.goto('/admin/');await page.getByLabel('Email',{exact:true}).fill('unknown@example.test');await page.getByLabel('Password',{exact:true}).fill('wrong-password');await page.getByRole('button',{name:'Log in',exact:true}).click();await expect(page.locator('#notice')).toHaveText('Invalid customer credentials');
  await login(page,'viewer');await expect(page.getByRole('button',{name:'Create application',exact:true})).toBeHidden();await expect(page.getByRole('button',{name:'Generate 30-day API key'})).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth>globalThis.innerWidth)).toBe(false);
});
