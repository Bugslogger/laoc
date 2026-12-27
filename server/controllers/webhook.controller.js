const {parse,uuid}=require('../validators/control');
const {webhook}=require('../validators/integration');
function webhooks(runtime){return {
  async create(req,res){res.status(201).json({data:await runtime.webhooks.create(req.application,parse(webhook,req.body))});},
  async list(req,res){res.json({data:await runtime.webhooks.list(req.application)});},
  async remove(req,res){res.json({data:await runtime.webhooks.remove(req.application,parse(uuid,req.params.id))});},
  async rotate(req,res){res.json({data:await runtime.webhooks.rotate(req.application,parse(uuid,req.params.id))});},
  async deliveries(req,res){res.json({data:await runtime.webhooks.deliveries(req.application)});}
};}
module.exports={webhooks};
