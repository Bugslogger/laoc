const fs=require('node:fs'),path=require('node:path');
function validateKeyring(value,kind){
  if(!value||!/^[-_A-Za-z0-9]{1,64}$/.test(value.active)||!value.keys||Object.keys(value.keys).length>8||!Object.hasOwn(value.keys,value.active))throw new Error('Invalid '+kind+' keyring');
  for(const [id,key]of Object.entries(value.keys))if(!/^[-_A-Za-z0-9]{1,64}$/.test(id)||!Buffer.isBuffer(key)||(kind==='webhook'?key.length!==32:key.length<32))throw new Error('Invalid '+kind+' key material');
  return value;
}
function readKeyring(filename,kind){
  if(!filename)return undefined;
  const target=path.resolve(filename),manifest=JSON.parse(fs.readFileSync(target,'utf8'));
  if(manifest.kind!==kind||!Array.isArray(manifest.keys)||manifest.keys.length>8)throw new Error('Keyring purpose or entries are invalid');
  const keys=Object.create(null);for(const entry of manifest.keys){if(Object.hasOwn(keys,entry.id))throw new Error('Duplicate key identifier');keys[entry.id]=fs.readFileSync(path.resolve(path.dirname(target),entry.file));}
  return validateKeyring({active:manifest.active,keys},kind);
}
module.exports={readKeyring,validateKeyring};
