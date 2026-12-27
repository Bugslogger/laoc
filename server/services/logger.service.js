const winston=require('winston');
const EVENTS=new Set(['http_completed','socket_connected','socket_disconnected','socket_command','worker_batch','dependency_error','drain_started','drain_completed','drain_forced','server_started','server_stopped','operation_completed','operation_failed','retention_completed','security_configuration']);
const SOURCES=new Set(['http','socket','worker','lifecycle','rotation','retention','backup','deployment']);
function createLogger({enabled=false,transport,level='info'}={}) {
  if(!['error','warn','info'].includes(level))throw new TypeError('Invalid log level');
  const logger=winston.createLogger({silent:!enabled,level,format:winston.format.combine(winston.format.timestamp(),winston.format.json()),transports:[transport||new winston.transports.Console()]});
  return {event(event,fields={}){
    if(!EVENTS.has(event))throw new TypeError('Unregistered log event');
    const data={event};
    if(SOURCES.has(fields.source))data.source=fields.source;
    if(['ok','rejected','failed','started','completed','forced'].includes(fields.outcome))data.outcome=fields.outcome;
    for(const name of ['durationMs','count','port'])if(Number.isFinite(fields[name])&&fields[name]>=0)data[name]=Math.round(fields[name]*1000)/1000;
    if(typeof fields.requestId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(fields.requestId))data.requestId=fields.requestId;
    // Never serialize arbitrary error objects, request headers, URLs, identities or payloads.
    logger.log(fields.outcome==='failed'?'error':fields.outcome==='rejected'?'warn':'info',event,data);
  },async close(){await new Promise(resolve=>{logger.on('finish',resolve);logger.end();});}};
}
module.exports={createLogger};
