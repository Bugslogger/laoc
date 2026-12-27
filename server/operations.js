const http=require('node:http');
const {createHash,timingSafeEqual}=require('node:crypto');
const {collectMetrics}=require('./services/observability.service');
const equal=(provided,expected)=>typeof provided==='string'&&typeof expected==='string'&&expected.length>=32&&timingSafeEqual(createHash('sha256').update(provided).digest(),createHash('sha256').update(expected).digest());
function createOperationsServer(pool,runtime){
  const server=http.createServer({maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('cache-control','no-store');res.setHeader('x-content-type-options','nosniff');
    const token=/^Bearer (\S+)$/.exec(req.headers.authorization||'')?.[1];
    if(req.headers.origin){res.writeHead(403);res.end();return;}
    if(req.url==='/metrics'&&req.method==='GET'){
      if(!equal(token,runtime.metricsSecret)){res.writeHead(401);res.end();return;}
      try{res.setHeader('content-type','text/plain; version=0.0.4');res.end(await collectMetrics(pool,runtime));}catch{res.writeHead(503);res.end();}return;
    }
    if(!equal(token,runtime.operatorSecret)){res.writeHead(401);res.end();return;}
    res.setHeader('content-type','application/json');
    if(req.url==='/ops/state'&&req.method==='GET'){try{res.end(JSON.stringify({data:{phase:runtime.lifecycle.phase,activeCalls:await runtime.calls.activeCount()}}));}catch{res.writeHead(503);res.end('{}');}return;}
    if(req.url==='/ops/drain'&&req.method==='POST'){
      runtime.lifecycle.begin();runtime.metrics.gauge('draining',1);runtime.logger.event('drain_started',{source:'lifecycle',outcome:'started'});res.writeHead(202);res.end(JSON.stringify({data:{phase:'draining'}}));setTimeout(()=>runtime.requestShutdown?.(),0);return;
    }
    res.writeHead(404);res.end('{}');
  });
  server.requestTimeout=10000;server.headersTimeout=5000;server.keepAliveTimeout=2000;server.maxHeadersCount=100;return server;
}
module.exports={createOperationsServer};
