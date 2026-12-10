import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {runInNewContext} from "node:vm";
const read=path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8");

test("A barra mantém links e menu já montados ao confirmar módulos",()=>{
 const auth=read("assets/js/auth.js");
 const slice=(start,end)=>auth.slice(auth.indexOf(start),auth.indexOf(end,auth.indexOf(start)));
 const nav={children:[],insertBefore(link,next){
  assert.ok(!this.children.includes(link),"link existente não deve ser movido");
  this.children.splice(next?this.children.indexOf(next):this.children.length,0,link);
 }};
 const makeLink=()=>{
  const classes=new Set();
  return {dataset:{},attributes:{},title:"",
   getAttribute(key){return key==="href"?this.href:this.attributes[key];},
   setAttribute(key,value){this.attributes[key]=value;},
   classList:{contains:key=>classes.has(key),toggle(key,on){if(on)classes.add(key);else classes.delete(key);}},
   remove(){nav.children.splice(nav.children.indexOf(this),1);}
  };
 };
 const allowed=new Set(["home","piso2","fretes"]);
 const items=["home","piso2","pedidos","fretes"].map(key=>({key,label:key,icon:""}));
 let reflows=0;
 const ctx={
  document:{body:{},getElementById:id=>id==="nfGlobalNav"?nav:null,createElement:makeLink},
  PORTAL_NAV_ITEMS:items,portalNavAllowed:item=>allowed.has(item.key),
  portalNavHref:item=>"./"+item.key+".html",portalNavIsActive:item=>item.key==="piso2",
  ensureTenantFreightNavItems(){},ensurePortalAuthorizedNavItems(){},
  isAuthedHome:()=>true,portalNavCurrentFile:()=>"calculo-antt.html",injectPortalNavStyles(){},
  syncPortalNavOverflow(){reflows++;}
 };
 runInNewContext(slice("function syncPortalNavLinks(","function createPortalNavMoreButton(")+
  slice("function renderPortalGlobalNav(","async function initPortalGlobalNav("),ctx);
 const keys=()=>nav.children.map(link=>link.dataset.navKey);
 ctx.renderPortalGlobalNav();
 assert.deepEqual(keys(),["home","piso2","fretes"]);
 const [,piso,fretes]=nav.children;
 assert.ok(piso.classList.contains("active"));
 fretes.classList.toggle("nf-adv-favorite",true);
 ctx.renderPortalGlobalNav();
 assert.equal(reflows,1);
 allowed.add("pedidos");ctx.renderPortalGlobalNav();
 assert.equal(reflows,2);
 assert.ok(keys().includes("pedidos"));
 assert.equal(nav.children.find(e=>e.dataset.navKey==="piso2"),piso);
 assert.equal(nav.children.find(e=>e.dataset.navKey==="fretes"),fretes);
 assert.ok(fretes.classList.contains("nf-adv-favorite"));
 allowed.delete("pedidos");ctx.renderPortalGlobalNav();
 assert.deepEqual(keys(),["home","piso2","fretes"]);
 assert.equal(reflows,3);
});

test("As páginas do Portal usam a mesma revisão da barra compartilhada",()=>{
 const pages=new URL("../../pages/",import.meta.url);
 const refs=[];
 for(const entry of readdirSync(pages,{recursive:true,withFileTypes:true})){
  if(!entry.isFile()||!entry.name.endsWith(".html"))continue;
  const html=readFileSync(entry.parentPath+"/"+entry.name,"utf8");
  for(const ref of html.matchAll(/<script\b[^>]*?\bsrc=["'][^"']*\/assets\/js\/auth\.js([^"']*)["']/gi)){
   refs.push([entry.name,ref[1]]);
  }
 }
 assert.ok(refs.length>=30,"Detectar as referências ao script usado pela barra");
 assert.deepEqual([...new Set(refs.map(([,version])=>version))],["?v=20261210-nav-estavel-1"]);
});
