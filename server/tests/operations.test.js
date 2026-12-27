const {test}=require('node:test'),assert=require('node:assert/strict');
const {Writable}=require('node:stream'),winston=require('winston');
const {createMetrics}=require('../services/metrics.service'),{createLogger}=require('../services/logger.service'),{createLifecycle}=require('../services/lifecycle.service');
const {transaction,afterCommit}=require('../models/database');
test('production log allowlist drops credentials, SDP, addresses and arbitrary errors',async()=>{
  const lines=[];const stream=new Writable({write(chunk,encoding,callback){lines.push(String(chunk));callback();}});
  const logger=createLogger({enabled:true,transport:new winston.transports.Stream({stream})});logger.event('http_completed',{source:'http',outcome:'ok',durationMs:1,password:'hidden-password',sdp:'hidden-sdp',authorization:'hidden-token',ip:'hidden-address',error:new Error('hidden-error')});await logger.close();const text=lines.join('');assert.match(text,/http_completed/);assert.doesNotMatch(text,/hidden-|password|authorization|sdp/);
});
test('metrics reject arbitrary labels and expose bounded histograms without identifiers',()=>{const metrics=createMetrics();assert.throws(()=>metrics.increment('socket_commands',{category:'user-123'}));metrics.observe('http_seconds',.01,{operation:'token'});metrics.increment('media_path_reports',{path:'relay'});const text=metrics.render();assert.match(text,/calling_http_seconds_bucket/);assert.match(text,/path="relay"/);assert.doesNotMatch(text,/user-123|token_hash|address/);});
test('drain refuses new calls, waits for in-flight creation and enforces a deadline',async()=>{
  const lifecycle=createLifecycle({drainTimeoutMs:1000}),release=lifecycle.enterCreate();lifecycle.begin();assert.throws(()=>lifecycle.enterCreate(),{code:'SERVER_DRAINING'});setTimeout(release,20);assert.deepEqual(await lifecycle.wait(async()=>0,{pollMs:5}),{forced:false});const forced=createLifecycle({drainTimeoutMs:0});forced.begin();assert.deepEqual(await forced.wait(async()=>1),{forced:true});
});
test('transaction observers run after commit and never after rollback',async()=>{let committed=0;const db={query:async()=>{},release(){}},pool={connect:async()=>db};await transaction(pool,async connection=>afterCommit(connection,()=>committed++));assert.equal(committed,1);await assert.rejects(transaction(pool,async connection=>{afterCommit(connection,()=>committed++);throw new Error('rollback');}));assert.equal(committed,1);});
