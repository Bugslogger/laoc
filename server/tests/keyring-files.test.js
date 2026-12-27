const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{randomBytes,randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {readKeyring,validateKeyring}=require('../config/keyring');
test('keyring CLI preserves legacy and prior entries with purpose validation',()=>{
  const folder=path.resolve('.verification/keyring-'+randomUUID());fs.mkdirSync(folder,{recursive:true});const legacy=path.join(folder,'legacy.key');fs.writeFileSync(legacy,randomBytes(48),{mode:0o600});
  execFileSync(process.execPath,['infrastructure/scripts/operations.js','keyring','--kind','token','--directory',folder,'--legacy-file',legacy],{stdio:'pipe'});const first=readKeyring(path.join(folder,'token-keyring.json'),'token');
  execFileSync(process.execPath,['infrastructure/scripts/operations.js','keyring','--kind','token','--directory',folder],{stdio:'pipe'});const second=readKeyring(path.join(folder,'token-keyring.json'),'token');assert.equal(Object.keys(second.keys).length,3);assert.ok(second.keys.legacy.equals(fs.readFileSync(legacy)));assert.ok(second.keys[first.active]);assert.notEqual(first.active,second.active);assert.throws(()=>readKeyring(path.join(folder,'token-keyring.json'),'webhook'));assert.throws(()=>validateKeyring({active:'toString',keys:{}},'token'));
});
