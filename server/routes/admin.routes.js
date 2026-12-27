const {Router}=require('express');
const {adminController}=require('../controllers/admin.controller');
function adminRoutes(runtime){
  const router=Router(),c=adminController(runtime);
  router.use(c.ready);router.post('/login',c.login);router.use(c.authenticate);
  router.get('/session',c.session);router.post('/logout',c.logout);
  router.get('/applications',c.list);router.post('/applications',c.create);
  router.post('/applications/:id/policy',c.policy);router.get('/applications/:id/keys',c.keys);
  router.post('/applications/:id/keys',c.issue);router.delete('/applications/:id/keys/:keyId',c.revoke);
  return router;
}
module.exports={adminRoutes};
