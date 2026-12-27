const {z}=require('zod');
const {EVENTS}=require('@calling-internal/sdk-server');
const webhook=z.object({url:z.url().max(2048),events:z.array(z.enum(EVENTS)).min(1).max(EVENTS.length)}).strict();
const login=z.object({email:z.email().max(254),password:z.string().min(1).max(128)}).strict();
const application=z.object({name:z.string().trim().min(1).max(100)}).strict();
const credential=z.object({expiresInDays:z.number().int().min(1).max(90).default(30)}).strict();
const policy=z.object({allowedPairs:z.array(z.tuple([z.string().min(1).max(256),z.string().min(1).max(256)])).max(1000)}).strict();
module.exports={webhook,login,application,credential,policy};
