import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Script,runInNewContext} from "node:vm";

const read=path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8");
const optional=["cadastro-solicitacoes","execucao-cadastros",
 "solicitacao-troca-notas","execucao-troca-notas",
 "solicitacao-pedidos","execucao-pedidos"];

test("Os módulos da Home incluem todas as ferramentas fixas, inclusive Ordem",()=>{
 const home=read("pages/home.html");
 const admin=read("pages/super-admin.html");
 const auth=read("assets/js/auth.js");
 assert.ok(home.includes('data-feature="ordem" href="./ordem.html"'));
 assert.ok(admin.includes("['ordem','Ordem de Carregamento']"));
 assert.ok(auth.includes('key:"ordem"'));
 assert.ok(home.includes('window.addEventListener("portal:modules-confirmed"'));
 const scripts=[...home.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .map(x=>x[1]).filter(Boolean);
 for(const script of scripts)assert.doesNotThrow(()=>new Script(script));
});

test("Concessão do perfil não fica presa à confirmação que ela mesma aguarda",()=>{
 const auth=read("assets/js/auth.js");
 assert.ok(auth.includes('const PORTAL_OPTIONAL_FLAGS='));
 assert.match(auth,/if\(PORTAL_OPTIONAL_FLAGS\[feature\]\)\{[\s\S]*?context!=="navigation"\|\|optionalModuleConfirmed\(feature\)/);
 assert.ok(auth.includes('window.addEventListener("portal:modules-confirmed"'));
 for(const module of optional)assert.ok(auth.includes('"'+module+'"'),module);
 assert.doesNotThrow(()=>new Script(auth));
});

test("Autenticação termina sem esperar confirmações e a barra atualiza só ao final",async()=>{
 const auth=read("assets/js/auth.js");
 const boot=auth.slice(auth.indexOf("window.portalAuthReady = refreshPortalSession()"),
  auth.indexOf("// Carrega a implementação da tela Patrimônio BR"));
 const deferred=()=>{
  let resolve;
  const promise=new Promise(callback=>{resolve=callback;});
  return {promise,resolve};
 };
 const admin=deferred(),optional=deferred(),calls=[];
 const session={usuario:"TESTE",transportadoraId:"nova-frota"};
 const window={location:{pathname:"/pages/calculo-antt.html"},dispatchEvent:e=>calls.push(e.type)};
 runInNewContext(boot,{
  window,CustomEvent:class{constructor(type){this.type=type;}},
  refreshPortalSession:async()=>session,refreshNovaFrotaModuleGrants:async()=>{},
  enforceNovaFrotaPageGrant:()=>true,isAuthedHome:()=>true,
  verifyPortalSuperAdminNav:s=>{assert.equal(s,session);return admin.promise;},
  refreshOptionalNavGrants:s=>{assert.equal(s,session);calls.push("check");return optional.promise;},
  renderPortalGlobalNav:()=>calls.push("nav")
 });
 let timeout;
 try{
  assert.equal(await Promise.race([window.portalAuthReady,new Promise((_,reject)=>{
   timeout=setTimeout(()=>reject(new Error("A autenticação ficou esperando a barra")),1000);
  })]),session);
 }finally{clearTimeout(timeout);}
 assert.deepEqual(calls,["portal:session","check"]);
 admin.resolve();
 await new Promise(setImmediate);
 assert.deepEqual(calls,["portal:session","check"]);
 optional.resolve();
 await new Promise(setImmediate);
 assert.deepEqual(calls,["portal:session","check","nav"]);
});

test("Execução aguarda confirmação separada da API, sem liberar só pela marcação",()=>{
 const home=read("pages/home.html");
 assert.ok(home.includes('window[config]?.[feature]===true'));
 const workspace=read("assets/js/tenant-workspace.js");
 assert.ok(workspace.includes('if(["cadastro-solicitacoes","execucao-cadastros"'));
 for(const [file,check] of [
  ["assets/js/cadastro-exec-home.js","result.executor===true"],
  ["assets/js/troca-home.js","data.executor===true"],
  ["assets/js/pedidos-home.js","data.executor===true"]
 ]){
  const src=read(file);
  assert.ok(src.includes(check),file);
  assert.ok(src.includes('portal:modules-confirmed'),file);
  assert.doesNotThrow(()=>new Script(src));
 }
});

test("O Super Admin autenticado mantém acesso de suporte sem desbloquear os demais usuários",()=>{
 for(const file of ["cadastro-solicitacoes","troca-notas","abertura-pedidos"]){
  const c=read("worker/src/controllers/"+file+".js");
  assert.ok(c.includes("ownerSupport===true"),file);
  assert.ok(c.includes("env.SUPER_ADMIN_USER"),file);
 }
 const profile=read("worker/src/services/profile-access.js");
 assert.match(profile,/if\(ownerSupport===true\)return enabled/);
});
