const {createHash,timingSafeEqual}=require('node:crypto');
const {parse,uuid}=require('../validators/control');
const schemas=require('../validators/integration');
const {fail}=require('../utils/errors');
function adminController(runtime){
  const cookie=req=>{const matches=(req.get('cookie')||'').split(';').map(value=>value.trim()).filter(value=>value.startsWith('calling_admin='));return matches.length===1?matches[0].slice(14):'';};
  const setCookie=(res,token)=>res.set('set-cookie',`calling_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token?28800:0}${runtime.production?'; Secure':''}`);
  return {
    ready(req,res,next){if(!runtime)fail(503,'UNAVAILABLE','Customer service is not configured');next();},
    async login(req,res){
      if(!runtime.adminOrigins.includes(req.get('origin')))fail(403,'ORIGIN_FORBIDDEN','Customer login requires an allowed console origin');
      const input=parse(schemas.login,req.body);await runtime.redis.limit('admin-login:'+createHash('sha256').update(req.ip+':'+input.email.toLowerCase()).digest('hex'),10);
      const result=await runtime.admins.login(input);setCookie(res,result.token);res.json({data:{admin:result.admin,csrfToken:result.csrfToken}});
    },
    async authenticate(req,res,next){
      req.adminToken=cookie(req);req.customer=await runtime.admins.authenticate(req.adminToken);
      if(req.method!=='GET'){
        const expected=runtime.admins.csrf(req.adminToken),provided=req.get('x-csrf-token')||'';
        if(!runtime.adminOrigins.includes(req.get('origin'))||!/^[-_A-Za-z0-9]{43}$/.test(provided)||!timingSafeEqual(Buffer.from(provided),Buffer.from(expected)))fail(403,'CSRF_FORBIDDEN','Invalid customer CSRF token');
      }
      next();
    },
    session(req,res){res.json({data:{admin:req.customer,csrfToken:runtime.admins.csrf(req.adminToken)}});},
    async logout(req,res){const data=await runtime.admins.logout(req.adminToken);setCookie(res,'');res.json({data});},
    async list(req,res){res.json({data:await runtime.admins.list(req.customer)});},
    async create(req,res){res.status(201).json({data:await runtime.admins.create(req.customer,parse(schemas.application,req.body))});},
    async policy(req,res){res.json({data:await runtime.admins.setPolicy(req.customer,parse(uuid,req.params.id),parse(schemas.policy,req.body))});},
    async keys(req,res){res.json({data:await runtime.admins.keys(req.customer,parse(uuid,req.params.id))});},
    async issue(req,res){res.status(201).json({data:await runtime.admins.issue(req.customer,parse(uuid,req.params.id),parse(schemas.credential,req.body))});},
    async revoke(req,res){res.json({data:await runtime.admins.revoke(req.customer,parse(uuid,req.params.id),parse(uuid,req.params.keyId))});}
  };
}
module.exports={adminController};
