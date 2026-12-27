const http=require('node:http');
const jwt=require('jsonwebtoken');
const {createApiOnlyTokenIssuer}=require('./api-only');
function createExternalHost({identityKey,callingApiUrl,callingApiKey,apiOnly=false,fetch=globalThis.fetch}={}) {
  if(!identityKey||identityKey.length<32||!callingApiKey)throw new Error('Independent host identity key and backend calling API key are required');
  const issue=apiOnly?createApiOnlyTokenIssuer({apiUrl:callingApiUrl,apiKey:callingApiKey,fetch}):require('@calling-internal/sdk-server').createCallingServerClient({apiUrl:callingApiUrl,apiKey:callingApiKey,fetch}).issueToken;
  return http.createServer(async(req,res)=>{
    res.setHeader('cache-control','no-store');res.setHeader('content-type','application/json');
    if(req.method!=='POST'||req.url!=='/calling/session'){res.writeHead(404);res.end('{}');return;}
    try{
      const identity=jwt.verify(/^Bearer (\S+)$/.exec(req.headers.authorization||'')?.[1],identityKey,{algorithms:['HS256'],issuer:'inventory-identity',audience:'inventory-host'});
      if(typeof identity.sub!=='string'||!identity.sub||identity.callingEnabled!==true)throw new Error('Forbidden');
      const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)throw new Error('Too large');chunks.push(chunk);}const input=JSON.parse(Buffer.concat(chunks));
      if(Object.keys(input).some(key=>!['deviceId','platform'].includes(key))||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.deviceId)||!['web','android','ios','other'].includes(input.platform))throw new Error('Invalid device');
      const session=await issue({userId:identity.sub,deviceId:input.deviceId,platform:input.platform,scopes:['calls:read','calls:write','devices:write','signaling:write','ice:read'],ttlSeconds:300});res.end(JSON.stringify({data:session}));
    }catch{res.writeHead(403);res.end(JSON.stringify({error:{code:'HOST_AUTHORIZATION_FAILED',message:'Host identity or token exchange was rejected'}}));}
  });
}
if(require.main===module){const fs=require('node:fs');try{const server=createExternalHost({identityKey:fs.readFileSync(process.env.HOST_IDENTITY_KEY_PATH),callingApiUrl:process.env.CALLING_API_URL,callingApiKey:process.env.CALLING_API_KEY,apiOnly:process.env.API_ONLY==='true'});server.listen(Number(process.env.HOST_PORT||5200),'127.0.0.1',()=>console.log('Independent inventory host listening on loopback; existing host JWT authentication is required.'));}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={createExternalHost};
