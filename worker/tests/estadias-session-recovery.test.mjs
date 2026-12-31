import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {setImmediate as next} from 'node:timers/promises';
const src=readFileSync(new URL('../../assets/js/estadias.js',import.meta.url),'utf8');
const source=src.replace(/\}\)\(\);\s*$/, 'globalThis.Test={portalCall,identityFromSession,ensureEstadiasSession,estadiasCacheKey,sameIdentity};})();');
function mock(expected,options={}){
 const elements=new Map(),state={current:expected,profile:expected.perfil,attempted:0,logins:0,selects:0,saved:[],passwordRetained:false,grants:0,roleAllowed:true};
 const error=(status,message)=>Object.assign(new Error(message),{status});
 function by(id){if(!elements.has(id)){const el={id,value:'',textContent:'',open:false,disabled:false,classList:{toggle(){}},focus(){},showModal(){this.open=true},close(){this.open=false;this.onclose?.()}};elements.set(id,el)}return elements.get(id)}
 const sandbox={console,Promise,Map,Set,setTimeout,clearTimeout,URL,Date,Error,document:{getElementById:by},localStorage:{getItem(){return ''}},sessionStorage:{getItem(){return null}},getAuthContext:()=>({usuario:expected.usuario,nome:expected.usuario,perfil:state.profile,estado:expected.estado}),mirrorServerSession:(s)=>{state.profile=s.perfil},canWriteEstadias:()=>["ADMINISTRADOR","GOADM","ESTADIAS_ADMIN","ESTADIAS_EDITOR"].includes(state.profile),canDeleteEstadias:()=>["ADMINISTRADOR","GOADM","ESTADIAS_ADMIN"].includes(state.profile),canAccessFeature:()=>state.roleAllowed,applyEstadiasAccessUI(){},refreshNovaFrotaModuleGrants:async()=>{state.grants++},portalAuthReady:Promise.resolve(expected),addEventListener(){},portalApiRequest:async()=>{if(state.current)return{session:state.current};throw error(401,'Sessao expirada')}};
 sandbox.window=sandbox;
 sandbox.PortalAPI={
  session:async()=>{if(!state.current)throw error(options.tenantContext?403:401,'Sessão inválida ou expirada.');return {session:state.current}},
  login:async(user,password,company)=>{state.logins++;assert.equal(user,expected.usuario);assert.equal(company,expected.ownerSupport?"nova-frota":expected.transportadoraId);if(password!=="senha-teste-local")throw error(401,"Usuário ou senha inválidos.");state.current={...expected,estado:expected.tenantMode?expected.estado:"",...(options.changedProfile?{perfil:options.changedProfile}:{})};return {session:state.current}},
  selectState:async(estado)=>{state.selects++;assert.equal(estado,expected.estado);state.current={...state.current,estado};return {session:state.current}},
  call:async(mod,action,params)=>{state.attempted++;assert.equal(mod,"estadias");if(options.race&&state.attempted===1){state.current=null;throw error(401,'Sessão inválida ou expirada.')}state.saved.push({mod,action,params,user:state.current.usuario,estado:state.current.estado});return {ok:true,data:[]}}
 };
 vm.createContext(sandbox);vm.runInContext(source,sandbox);
 return {state,el:by,test:sandbox.Test,root:sandbox}
}
const expected={usuario:"EDITOR_TESTE",nome:"EDITOR TESTE",perfil:"ESTADIAS_EDITOR",transportadoraId:"nova-frota",estado:"GO",estados:["GO","MT"]};
async function awaitDialog(m){for(let i=0;i<30&&!m.el("estadiasReauthDlg").open;i++)await next();assert(m.el("estadiasReauthDlg").open,"dialog opened")}
async function auth(m,password="senha-teste-local"){m.el("estadiasReauthPassword").value=password;await m.el("estadiasReauthForm").onsubmit({preventDefault(){}})}
test('Estadias revalida sessão preservando formulário e sem reenviar gravação',async()=>{
 // Active session: write once, no prompt; cache key includes user+tenant+state.
 let m=mock(expected);await m.test.portalCall("create",{cte:"TESTE-NÃO-REAL",resource:"registros"});assert.equal(m.state.attempted,1);assert.equal(m.state.logins,0);assert.match(m.test.estadiasCacheKey(),/nova-frota_EDITOR_TESTE_GO|nova-frota:EDITOR_TESTE:GO/);
 // Expired during editing: no write until same user logs in successfully.
 m=mock(expected);m.state.current=null;const draft={cte:"TESTE-NÃO-REAL",peso:123,resource:"registros"};const pending=m.test.portalCall("create",draft);
 await awaitDialog(m);assert.equal(m.state.attempted,0);assert.equal(m.el("estadiasReauthUser").value,"EDITOR_TESTE");
 await auth(m,"errada");assert.equal(m.state.attempted,0);assert.equal(m.el("estadiasReauthPassword").value,"");assert(m.el("estadiasReauthDlg").open);assert.match(m.el("estadiasReauthMessage").textContent,/senha/i);
 await auth(m);await pending;assert.equal(m.state.attempted,1);assert.equal(m.state.selects,1);assert.equal(m.state.saved[0].params.cte,draft.cte);assert.equal(m.state.saved[0].params.peso,draft.peso);assert.equal(m.state.saved[0].params.usuario,expected.usuario);assert.equal(m.state.saved[0].params.estado,expected.estado);assert.equal(m.el("estadiasReauthPassword").value,"");assert(!m.el("estadiasReauthDlg").open);
 // Cancel: preserve original draft and never call write.
 m=mock(expected);m.state.current=null;const cancel=m.test.portalCall("create",draft);const rejection=assert.rejects(cancel,/cancelada/);await awaitDialog(m);m.el("estadiasReauthCancel").onclick();await rejection;assert.equal(m.state.attempted,0);
 // Switch to another account or state: never send to that context.
 for(const change of [{usuario:"OUTRO"},{estado:"MT"},{transportadoraId:"outro"}]){m=mock(expected);m.state.current={...expected,...change};await assert.rejects(m.test.portalCall("create",draft),/conta, transportadora ou estado/);assert.equal(m.state.attempted,0);assert.equal(m.state.logins,0)}
 // Signed role changes: even if original UI is allowed, backend role is respected.
 m=mock(expected);m.state.current={...expected,perfil:"OPERACIONAL"};await assert.rejects(m.test.portalCall("create",draft),/permissão/);assert.equal(m.state.attempted,0);
 m=mock(expected);m.state.roleAllowed=false;await assert.rejects(m.test.portalCall("create",draft),/não liberado/);assert.equal(m.state.attempted,0);
 // Existing 401 after attempted save: refresh session without replaying write.
 m=mock(expected,{race:true});const race=m.test.portalCall("create",draft);const raceError=assert.rejects(race,/nenhum reenvio automático/);await awaitDialog(m);assert.equal(m.state.attempted,1);await auth(m);await raceError;assert.equal(m.state.attempted,1);assert.equal(m.state.saved.length,0);
 // Tenant 403 context expiry distinguished with direct session GET; no legacy state selection.
 const tenant={...expected,transportadoraId:"teste-01",estado:"GERAL",estados:["GERAL"],tenantMode:true};
 m=mock(tenant,{tenantContext:true});m.state.current=null;const tenantSave=m.test.portalCall("create",draft);await awaitDialog(m);await auth(m);await tenantSave;assert.equal(m.state.selects,0);assert.equal(m.state.saved[0].estado,"GERAL");
 // Read-only error does not ask password or send a failed write.
 m=mock(expected);m.state.current=null;await assert.rejects(m.test.portalCall("read",{}),/Sessão expirada/);assert.equal(m.state.logins,0);assert.equal(m.state.attempted,0);
 console.log("PASS: sessão ativa, expirada, senha inválida, rascunho mantido, cancelamento, conta/UF/tenant trocados, perfil revogado, 401 após envio, tenant e leitura");
});
