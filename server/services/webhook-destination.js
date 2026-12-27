const dns=require('node:dns/promises');
const https=require('node:https');
const net=require('node:net');
const ipaddr=require('ipaddr.js');
const {fail}=require('../utils/errors');
function publicAddress(address) {
  try{
    const value=ipaddr.process(address);
    if(value.range()!=='unicast')return false;
    const forbidden=value.kind()==='ipv4'?['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/4','240.0.0.0/4']:['2001::/23','2001:db8::/32','2002::/16','3fff::/20'];
    return (value.kind()!=='ipv6'||value.match(ipaddr.parse('2000::'),3))&&!forbidden.some(cidr=>value.match(...ipaddr.parseCIDR(cidr)));
  }catch{return false;}
}
function destinationUrl(value) {
  let url;try{url=new URL(value);}catch{fail(400,'WEBHOOK_DESTINATION_FORBIDDEN','A public HTTPS webhook URL is required');}
  if(url.protocol!=='https:'||url.username||url.password||url.hash||url.port&&url.port!=='443'||url.href.length>2048||!url.hostname.includes('.')&&!net.isIP(url.hostname.replace(/^\[|\]$/g,'')))fail(400,'WEBHOOK_DESTINATION_FORBIDDEN','A public HTTPS URL on port 443 without credentials is required');
  return url;
}
async function resolveDestination(value,{lookup=dns.lookup,timeoutMs=2500}={}) {
  const url=destinationUrl(value),host=url.hostname.replace(/^\[|\]$/g,'');
  let addresses,timer;try{addresses=net.isIP(host)?[{address:host,family:net.isIP(host)}]:await Promise.race([lookup(host,{all:true,verbatim:true}),new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(new Error('DNS timeout')),timeoutMs);})]);}catch{fail(400,'WEBHOOK_DESTINATION_UNRESOLVED','Webhook hostname did not resolve');}finally{clearTimeout(timer);}
  if(!addresses.length||addresses.length>32||addresses.some(entry=>!publicAddress(entry.address)))fail(400,'WEBHOOK_DESTINATION_FORBIDDEN','Webhook destinations must resolve exclusively to public addresses');
  return {url,addresses};
}
async function sendWebhook(url,body,headers,{lookup=dns.lookup,request=https.request}={}) {
  // Resolve on EVERY attempt. Pin validated addresses in the connection lookup to prevent rebinding.
  const target=await resolveDestination(url,{lookup}),selected=target.addresses[0];
  return new Promise((resolve,reject)=>{
    const req=request(target.url,{method:'POST',agent:false,timeout:5000,maxHeaderSize:8192,headers:{...headers,'content-type':'application/json','content-length':Buffer.byteLength(body)},
      lookup(host,options,callback){callback(null,options?.all?[selected]:selected.address,selected.family);}},response=>{
      // Redirects are never followed. Bound and discard response bodies, never log their contents.
      response.destroy();if(response.statusCode>=200&&response.statusCode<300)resolve();else reject(Object.assign(new Error('Webhook receiver did not acknowledge'),{code:'WEBHOOK_HTTP_FAILED'}));
    });
    req.on('timeout',()=>req.destroy(new Error('Webhook timeout')));req.on('error',reject);req.end(body);
  });
}
module.exports={publicAddress,destinationUrl,resolveDestination,sendWebhook};
