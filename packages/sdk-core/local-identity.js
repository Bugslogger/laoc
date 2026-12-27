const {CallingError}=require('./errors');

// Canonical JSON is shared by established WebCrypto ECDSA sign/verify operations.
function canonical(value) {
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
}
function bytes(text){return new globalThis.TextEncoder().encode(text);}
function hex(buffer){return [...new Uint8Array(buffer)].map(value=>value.toString(16).padStart(2,'0')).join('');}
function unhex(value){if(typeof value!=='string'||!/^[a-f0-9]{128}$/.test(value))throw new CallingError('LOCAL_AUTH_FAILED','Invalid signature');return Uint8Array.from(value.match(/../g),part=>parseInt(part,16));}
function publicKey(value) {
  if(value?.kty!=='EC'||value.crv!=='P-256'||typeof value.x!=='string'||typeof value.y!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value.x)||!/^[A-Za-z0-9_-]{43}$/.test(value.y))throw new CallingError('LOCAL_AUTH_FAILED','Invalid local identity key');
  return {kty:'EC',crv:'P-256',x:value.x,y:value.y};
}
async function createLocalIdentity({crypto=globalThis.crypto,keyPair}={}) {
  if(!crypto?.subtle)throw new CallingError('UNSUPPORTED','Local identity requires WebCrypto or a host-provided signing adapter');
  const subtle=crypto.subtle;
  keyPair=keyPair||await subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const jwk=publicKey(await subtle.exportKey('jwk',keyPair.publicKey));
  const fingerprint=async key=>hex(await subtle.digest('SHA-256',bytes(canonical(publicKey(key))))).toUpperCase().match(/../g).join(':');
  return Object.freeze({publicKey:jwk,keyPair,
    fingerprint,
    async sign(value){return hex(await subtle.sign({name:'ECDSA',hash:'SHA-256'},keyPair.privateKey,bytes(canonical(value))));},
    async verify(key,value,signature){try{return await subtle.verify({name:'ECDSA',hash:'SHA-256'},await subtle.importKey('jwk',publicKey(key),{name:'ECDSA',namedCurve:'P-256'},false,['verify']),unhex(signature),bytes(canonical(value)));}catch{return false;}}
  });
}
module.exports={createLocalIdentity,canonical,publicKey};
