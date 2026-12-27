/** API-only integration: no calling SDK import. The host authenticates identity first. */
function createApiOnlyTokenIssuer({apiUrl,apiKey,fetch:send=globalThis.fetch}) {
  const url=new URL(apiUrl);if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw new Error('Trusted HTTPS calling origin required');
  return async({userId,deviceId,platform})=>{
    const response=await send(url.origin+'/api/v1/tokens',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{authorization:'Bearer '+apiKey,'content-type':'application/json'},body:JSON.stringify({userId,deviceId,platform,scopes:['calls:read','calls:write','devices:write','signaling:write','ice:read'],ttlSeconds:300})});
    const body=await response.json();if(!response.ok)throw new Error('Calling token exchange failed');return body.data;
  };
}
module.exports={createApiOnlyTokenIssuer};
