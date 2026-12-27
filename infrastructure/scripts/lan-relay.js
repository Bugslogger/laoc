const fs=require('node:fs');
const {createLanRelay}=require('../../packages/lan-signaling');
const origins=(process.env.LAN_ALLOWED_ORIGINS||'http://127.0.0.1:5173,http://127.0.0.1:5177').split(',');
if(Boolean(process.env.LAN_TLS_CERT)!==Boolean(process.env.LAN_TLS_KEY))throw new Error('Both LAN_TLS_CERT and LAN_TLS_KEY are required for TLS');
const tls=process.env.LAN_TLS_CERT&&process.env.LAN_TLS_KEY?{cert:fs.readFileSync(process.env.LAN_TLS_CERT),key:fs.readFileSync(process.env.LAN_TLS_KEY)}:undefined;
const relay=createLanRelay({host:process.env.LAN_HOST||'127.0.0.1',port:Number(process.env.LAN_PORT||5103),allowedOrigins:origins,tls});
relay.listen().then(()=>console.log('Local signaling relay listening; no calling API, database, Redis or TURN is used.')).catch(error=>{console.error(error.message);process.exitCode=1;});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>relay.close().catch(()=>{}));
