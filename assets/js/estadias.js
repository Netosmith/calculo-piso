/* estadias.js | NOVA FROTA */
(function(){
"use strict";

const ACTIONS={
  list:"estadias_list",
  save:"estadias_save",
  update:"estadias_update",
  remove:"estadias_delete",
  status:"estadias_status"
};

const STATUS_OPTIONS=[
  "AGUARDANDO",
  "EM ANÁLISE",
  "LIBERADA",
  "NEGADA PELO CLIENTE",
  "SOLICITAR CORREÇÃO",
  "PAGA"
];

const statusEmAtualizacao=new Set();
const $=id=>document.getElementById(id);
let dados=[];
let filtrados=[];
let paginaAtual=1;
let colunaOrdenada="";
let direcaoOrdenacao="asc";

const ESTADIAS_CACHE_TTL_MS=10*60*1000;
function estadiasCacheKey(){
  const a=estadiasIdentity;
  if(!a)throw new Error("Cache sem sessão confirmada.");
  return "nf_estadias_cache_v2_"+[a.empresa,a.usuario,a.estado].map(encodeURIComponent).join(":");
}
function saveEstadiasCache(){
  try{
    sessionStorage.setItem(estadiasCacheKey(),JSON.stringify({ts:Date.now(),rows:dados}));
  }catch(error){
    console.warn("[ESTADIAS] Cache local indisponível.",error);
  }
}
function restoreEstadiasCache(){
  try{
    const raw=sessionStorage.getItem(estadiasCacheKey());
    if(!raw)return false;
    const cached=JSON.parse(raw);
    if(!Array.isArray(cached?.rows)||!cached.rows.length)return false;
    if(Date.now()-Number(cached.ts||0)>ESTADIAS_CACHE_TTL_MS)return false;
    dados=cached.rows.map(normalizeRow);
    popularFiltros();
    aplicarFiltros();
    if($("syncStatus"))$("syncStatus").textContent="Exibindo última consulta • atualizando...";
    return true;
  }catch(error){
    console.warn("[ESTADIAS] Não foi possível restaurar o cache local.",error);
    return false;
  }
}

function txt(v){return String(v??"").trim()}
function up(v){return txt(v).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")}
function num(v){if(typeof v==="number")return Number.isFinite(v)?v:0;let s=txt(v).replace(/[^\d,.-]/g,"");if(s.includes(","))s=s.replace(/\./g,"").replace(",",".");const n=Number(s);return Number.isFinite(n)?n:0}
function esc(v){return String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")}
function money(v){return num(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}
function moneyInput(v){return num(v).toLocaleString("pt-BR",{style:"currency",currency:"BRL",minimumFractionDigits:2,maximumFractionDigits:2})}
function dateTimeBR(v){if(!v)return "-";if(typeof v==="number"){const excelEpoch=new Date(Date.UTC(1899,11,30));const d=new Date(excelEpoch.getTime()+v*86400000);return d.toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"medium"})}const raw=txt(v);const parsed=Date.parse(raw);if(!Number.isNaN(parsed))return new Date(parsed).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"medium"});return raw}
function dateOnlyBR(v){if(!v)return "-";const d=new Date(v);return Number.isNaN(d.getTime())?txt(v):d.toLocaleDateString("pt-BR")}
function toDateInput(v){if(!v)return "";const d=new Date(v);if(Number.isNaN(d.getTime()))return "";return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`}
function toDateTimeInput(v){if(!v)return "";const d=new Date(v);if(Number.isNaN(d.getTime()))return "";return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}T${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}:${String(d.getSeconds()).padStart(2,"0")}`}
function parseDateValue(v){if(!v)return null;if(v instanceof Date)return Number.isNaN(v.getTime())?null:v;if(typeof v==="number"){const epoch=new Date(Date.UTC(1899,11,30));const d=new Date(epoch.getTime()+v*86400000);return Number.isNaN(d.getTime())?null:d}const raw=txt(v);const br=raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);if(br){const d=new Date(+br[3],+br[2]-1,+br[1],+(br[4]||0),+(br[5]||0),+(br[6]||0));return Number.isNaN(d.getTime())?null:d}const d=new Date(raw);return Number.isNaN(d.getTime())?null:d}
function hoursBetween(start,end){const a=parseDateValue(start),b=parseDateValue(end);if(!a||!b)return 0;return Math.max(0,(b-a)/3600000)}
function roundMoney(v){return Math.round((num(v)+Number.EPSILON)*100)/100}
function lucroLinha(r){const valor=num(r?.valorTotal);const pago=num(r?.valorPago);return valor>0&&pago>0?roundMoney(valor-pago):0}
function hoursText(v){const totalMinutes=Math.round(num(v)*60);const hours=Math.floor(totalMinutes/60);const minutes=totalMinutes%60;return `${hours}:${String(minutes).padStart(2,"0")} h`}

const ESTADIA_META_RE=/\s*\[\[NF_ESTADIA_META:([^\]]*)\]\]\s*/i;
function boolValue(v,fallback=false){
  if(v===undefined||v===null||v==="")return !!fallback;
  return ["1","SIM","S","TRUE","OK","RECEBIDO","PAGO","PAGA"].includes(up(v));
}
function parseEstadiaMeta(raw){
  const original=txt(raw);
  const match=original.match(ESTADIA_META_RE);
  const values={};
  if(match){
    String(match[1]||"").split(";").forEach(part=>{
      const pos=part.indexOf("=");
      if(pos<0)return;
      const key=up(part.slice(0,pos));
      const value=txt(part.slice(pos+1));
      values[key]=value;
    });
  }
  return {
    recibo:boolValue(values.RECIBO,false),
    pago:boolValue(values.PAGO,false),
    cteRecebido:boolValue(values.CTE,false),
    chamado:txt(values.CHAMADO||""),
    observacoes:original.replace(ESTADIA_META_RE,"").trim()
  };
}
function sanitizeMetaValue(v){
  return up(v).replace(/[\]\r\n]/g," ").replace(/;/g,",").replace(/\s+/g," ").trim();
}
function packEstadiaMeta(observacoes,recibo,pago,cteRecebido,chamado){
  const clean=parseEstadiaMeta(observacoes).observacoes;
  const meta=`[[NF_ESTADIA_META:RECIBO=${recibo?1:0};PAGO=${pago?1:0};CTE=${cteRecebido?1:0};CHAMADO=${sanitizeMetaValue(chamado)}]]`;
  return [clean,meta].filter(Boolean).join("\n");
}
function setMiniSwitch(id,checked){
  const el=$(id);
  if(!el)return;
  el.setAttribute("aria-checked",checked?"true":"false");
}
function miniSwitchChecked(id){
  return $(id)?.getAttribute("aria-checked")==="true";
}
function bindMiniSwitch(id){
  const el=$(id);
  if(!el)return;
  const toggle=()=>setMiniSwitch(id,!miniSwitchChecked(id));
  el.addEventListener("click",toggle);
  el.addEventListener("keydown",e=>{
    if(e.key==="Enter"||e.key===" "){
      e.preventDefault();
      toggle();
    }
  });
}
function normalizeStatus(status){const normalized=up(status);return STATUS_OPTIONS.find(item=>up(item)===normalized)||"AGUARDANDO"}
function statusClass(status){const s=up(status);if(s.includes("PAGA"))return "paid";if(s.includes("LIBER"))return "ok";if(s.includes("NEGAD"))return "no";if(s.includes("CORRE"))return "correct";if(s.includes("ANAL"))return "analysis";return "wait"}
function readonlyStatusStyle(status){const s=up(status);if(s.includes("PAGA"))return "background:#e7f8ef;color:#006b44;border:1px solid #8ed8b4;";if(s.includes("LIBER"))return "background:#e8f8ef;color:#087e4b;border:1px solid #9be0bf;";if(s.includes("NEGAD"))return "background:#ffebed;color:#c9212b;border:1px solid #ffb2b8;";if(s.includes("CORRE"))return "background:#f1ebff;color:#6b35d0;border:1px solid #d9c8ff;";if(s.includes("ANAL"))return "background:#e8efff;color:#255bd0;border:1px solid #b8cbff;";return "background:#fff5df;color:#a85f00;border:1px solid #ffd27d;"}
function authContext(){if(typeof getAuthContext==="function")return getAuthContext();return {usuario:localStorage.getItem("nf_auth_user")||"USUARIO",nome:localStorage.getItem("nf_auth_name")||localStorage.getItem("nf_auth_user")||"USUARIO",perfil:localStorage.getItem("nf_auth_profile")||"PERFIL",estado:localStorage.getItem("nf_auth_state")||""}}
function canWrite(){return typeof canWriteEstadias==="function"?canWriteEstadias():up(currentRole())==="ADMINISTRADOR"}
function canDelete(){return typeof canDeleteEstadias==="function"?canDeleteEstadias():up(currentRole())==="ADMINISTRADOR"}
function ensureWrite(){if(canWrite())return true;alert("Seu perfil possui acesso somente para consulta.");return false}
function auditPayload(){const a=authContext();return {usuario:up(a.usuario),nomeUsuario:up(a.nome),perfil:up(a.perfil),estado:up(a.estado),atualizadoPor:up(a.nome||a.usuario),atualizadoEm:new Date().toISOString()}}
function normalizeRow(r,index){
  const chegada=r.dataHoraChegada??r["DATA/HORA CHEGADA"]??r.chegada??"";
  const saida=r.dataHoraSaida??r["DATA/HORA SAÍDA"]??r.saida??"";
  const espera=(chegada&&saida)?hoursBetween(chegada,saida):num(r.tempoEspera??r["TEMPO ESPERA (HORAS)"]);
  const retro=Math.max(0,num(r.tempoRetroativo??r["TEMPO RETROATIVO (HS)"]));
  const pagar=Math.max(0,espera-retro);
  const valorHora=Math.max(0,num(r.valorHora??r["VALOR ESTADIA (H)"]));
  const pesoDestino=num(r.pesoDestino??r["PESO DESTINO (kg)"]??r["PESO DESTINO (KG)"]);
  const pesoToneladas=Math.max(0,pesoDestino/1000);
  const valorTotal=roundMoney(pagar*valorHora*pesoToneladas);
  const meta=parseEstadiaMeta(r.observacoes??r.OBSERVACOES??"");
  const recibo=boolValue(r.recibo??r.RECIBO,meta.recibo);
  const pago=boolValue(r.pago??r.PAGO??r.estadiaPaga,meta.pago);
  const cteRecebido=boolValue(r.cteRecebido??r["CTE RECEBIDO"]??r.cteOk,meta.cteRecebido);
  const chamado=txt(r.chamado??r.CHAMADO??meta.chamado);

  return {
    id:txt(r.id??r.ID??r.rowId??index+2),
    cliente:txt(r.cliente??r.CLIENTE),
    cte:txt(r.cte??r.CTE),
    nf:txt(r.nf??r.NF),
    dataNf:r.dataNf??r["DATA NF"]??"",
    placa:txt(r.placa??r.PLACA),
    motorista:txt(r.motorista??r.MOTORISTA),
    origem:txt(r.origem??r.ORIGEM),
    destino:txt(r.destino??r.DESTINO),
    produto:txt(r.produto??r.PRODUTO),
    pesoDestino,
    dataHoraChegada:chegada,
    dataHoraSaida:saida,
    tempoEspera:espera,
    tempoRetroativo:retro,
    horasPagar:pagar,
    valorHora,
    valorTotal,
    valorPago:Math.max(0,num(r.valorPago??r["VALOR PAGO"]??r["VALOR PAGO (R$)"]??r["VALOR_PAGO"])),
    motivo:txt(r.motivo??r["MOTIVO DA ESTADIA"]),
    status:normalizeStatus(r.status??r["STATUS DA ESTADIA"]??"AGUARDANDO"),
    responsavel:txt(r.responsavel??r.RESPONSAVEL),
    recibo,
    pago,
    cteRecebido,
    chamado,
    observacoes:meta.observacoes,
    anexoUrl:txt(r.anexoUrl??r.ANEXO_URL??r.anexo)
  };
}
// A autorização continua no Worker. A identidade original vem da sessão
// autenticada que abriu o módulo, nunca de dados editáveis do localStorage.
let estadiasIdentity=null;
let estadiasReauth=null;
let estadiasSaving=false;
function identityFromSession(session){
  const usuario=up(session?.usuario),empresa=txt(session?.transportadoraId||"nova-frota"),estado=up(session?.estado);
  if(!session||!usuario||!empresa||!estado)throw new Error("Não foi possível identificar a sessão autenticada. Entre novamente no Portal.");
  return {usuario,empresa,estado,tenant:session.tenantMode===true,ownerSupport:session.ownerSupport===true};
}
function sameIdentity(session,expected=estadiasIdentity){
  if(!expected||!session)return false;
  try{
    const actual=identityFromSession(session);
    return actual.usuario===expected.usuario&&actual.empresa===expected.empresa&&actual.estado===expected.estado&&actual.tenant===expected.tenant&&actual.ownerSupport===expected.ownerSupport;
  }catch{return false}
}
function requireSameIdentity(session,expected){
  if(!sameIdentity(session,expected))throw new Error("A conta, transportadora ou estado da sessão mudou. Não foi enviado nenhum registro nesta tentativa. Volte ao usuário e estado que abriram a página; o formulário permanece preenchido.");
  return session;
}
function applyVerifiedSession(session){
  // Só espelhar dados vindos da API e pertencentes ao contexto original.
  requireSameIdentity(session,estadiasIdentity);
  if(typeof mirrorServerSession==="function")mirrorServerSession(session);
  window.portalAuthReady=Promise.resolve(session);
  if(typeof applyEstadiasAccessUI==="function")applyEstadiasAccessUI();
  renderUser();
  return session;
}
async function estadiasExpired(error,expected){
  if(Number(error?.status)===401)return true;
  // O endpoint de contexto de tenant responde 403 também quando o cookie
  // expira. Diferenciar expiração real de troca/negativa de transportadora.
  if(Number(error?.status)===403&&expected?.tenant&&typeof portalApiRequest==="function"){
    try{await portalApiRequest("/v1/session");return false}catch(e){return Number(e?.status)===401}
  }
  return false;
}
async function authenticateEstadias(expected,senha){
  const api=window.PortalAPI;
  if(!api)throw new Error("API segura do Portal indisponível.");
  // O proprietário em modo suporte autentica em Nova Frota, não como
  // usuário de uma empresa acessada. A API decide se o suporte é permitido.
  const loginCompany=expected.ownerSupport?"nova-frota":expected.empresa;
  const result=await api.login(expected.usuario,senha,loginCompany);
  const login=result?.session;
  if(!login||up(login.usuario)!==expected.usuario||txt(login.transportadoraId||"nova-frota")!==loginCompany)
    throw new Error("A autenticação retornou outra conta ou transportadora.");
  // O contexto virtual de suporte (GERAL) não usa a seleção de UF do legado.
  if(!expected.tenant){
    if(!Array.isArray(login.estados)||!login.estados.map(up).includes(expected.estado))
      throw new Error("O estado desta estadia não está mais liberado para o usuário.");
    await api.selectState(expected.estado);
  }
  const verified=(await api.session()).session;
  requireSameIdentity(verified,expected);
  applyVerifiedSession(verified);
  if(typeof refreshNovaFrotaModuleGrants==="function")await refreshNovaFrotaModuleGrants(verified);
  return verified;
}
function pedirReauthEstadias(expected){
  if(estadiasReauth)return estadiasReauth;
  // Modal nativo: não redireciona a página, não serializa o formulário e
  // nunca guarda senha em storage ou em logs.
  const dlg=$("estadiasReauthDlg"),form=$("estadiasReauthForm"),secret=$("estadiasReauthPassword"),submit=$("estadiasReauthSubmit"),cancel=$("estadiasReauthCancel"),msg=$("estadiasReauthMessage");
  if(!dlg||!form||typeof dlg.showModal!=="function")
    return Promise.reject(new Error("Sessão expirada. Entre novamente em outra aba com o mesmo usuário e estado e retorne ao formulário."));
  $("estadiasReauthUser").value=expected.usuario;
  $("estadiasReauthScope").textContent="Estado: "+expected.estado+" · Transportadora: "+expected.empresa;
  secret.value="";msg.textContent="";submit.disabled=false;cancel.disabled=false;
  let busy=false,finished=false,resolveAuth,rejectAuth;
  const pending=new Promise((resolve,reject)=>{resolveAuth=resolve;rejectAuth=reject});
  estadiasReauth=pending;
  function cleanup(err,session){
    if(finished)return;finished=true;secret.value="";form.onsubmit=null;cancel.onclick=null;dlg.oncancel=null;dlg.onclose=null;
    if(dlg.open)dlg.close();estadiasReauth=null;
    if(err)rejectAuth(err);else resolveAuth(session);
  }
  function abort(){if(!busy)cleanup(new Error("Autenticação cancelada. Os dados digitados continuam no formulário."))}
  dlg.oncancel=e=>{e.preventDefault();abort()};
  dlg.onclose=()=>{if(!finished)cleanup(new Error("Autenticação encerrada. Os dados digitados continuam no formulário."))};
  cancel.onclick=abort;
  form.onsubmit=async e=>{
    e.preventDefault();if(busy||!secret.value)return;
    busy=true;submit.disabled=true;cancel.disabled=true;msg.textContent="Validando com o servidor...";
    const senha=secret.value;secret.value="";
    try{
      const verified=await authenticateEstadias(expected,senha);
      cleanup(null,verified);
    }catch(error){
      if(finished)return;
      // A senha não é enviada a outro destino e jamais entra no log.
      msg.textContent=error?.message||"Não foi possível validar a sessão. Tente novamente.";
      busy=false;submit.disabled=false;cancel.disabled=false;secret.focus();
    }
  };
  try{dlg.showModal();secret.focus()}catch{cleanup(new Error("Não foi possível abrir a confirmação de sessão. Entre novamente em outra aba."))}
  return pending;
}
async function ensureEstadiasSession(interactive=false){
  const initial=window.portalAuthReady?await window.portalAuthReady:null;
  if(!estadiasIdentity)estadiasIdentity=identityFromSession(initial);
  const expected=estadiasIdentity;
  const api=window.PortalAPI;
  if(!api)throw new Error("API segura do Portal indisponível.");
  let session;
  try{session=(await api.session()).session}
  catch(error){
    if(!await estadiasExpired(error,expected))throw error;
    if(!interactive)throw new Error("Sessão expirada. Revalide ao salvar ou entre novamente no Portal.");
    session=await pedirReauthEstadias(expected);
  }
  requireSameIdentity(session,expected);
  const perfilAnterior=up(initial?.perfil);
  applyVerifiedSession(session);
  if(up(session.perfil)!==perfilAnterior&&typeof refreshNovaFrotaModuleGrants==="function")
    await refreshNovaFrotaModuleGrants(session);
  if(typeof canAccessFeature==="function"&&!canAccessFeature("estadias"))
    throw new Error("Controle de Estadias não liberado para este perfil. Consulte o administrador.");
  return session;
}
async function portalCall(action,params={}){
  const write=action!=="read";
  // Verificação anterior ao envio: se o cookie venceu, pedir autenticação
  // mantendo todos os campos e só então enviar a operação uma única vez.
  const session=await ensureEstadiasSession(write);
  if(write&&(action==="delete"?!canDelete():!canWrite()))
    throw new Error("Seu perfil não possui permissão para esta operação em Estadias.");
  // Recalcular metadados do autor a partir da sessão recém-confirmada, sem
  // substituir o responsável escolhido no formulário.
  const currentParams=write?{...params,usuario:up(session.usuario),nomeUsuario:up(session.nome||session.usuario),
    perfil:up(session.perfil),estado:up(session.estado),atualizadoPor:up(session.nome||session.usuario),atualizadoEm:new Date().toISOString()}:params;
  try{return await window.PortalAPI.call("estadias",action,currentParams)}
  catch(error){
    if(write&&await estadiasExpired(error,estadiasIdentity)){
      // A API foi chamada. Evitar uma segunda gravação automática, mesmo
      // que a falha tenha sido 401, pois o resultado pode ser ambíguo.
      await ensureEstadiasSession(true);
      throw new Error("Sessão conferida. Verifique se o registro apareceu na lista antes de salvar novamente; nenhum reenvio automático foi realizado. Seus dados foram mantidos.");
    }
    throw error;
  }
}
async function readApi(params={}){const {action,...filters}=params;return portalCall("read",{...filters,resource:"registros"})}
async function postApi(payload={}){const action=payload.action;if(action===ACTIONS.save||action===ACTIONS.update){const operation=action===ACTIONS.save?"create":"update";return portalCall(operation,{...(payload.data||{}),resource:"registros"})}if(action===ACTIONS.status){const current=dados.find(item=>item.id===payload.id);if(!current)throw new Error("Registro não encontrado.");return portalCall("update",{...current,status:payload.status,responsavel:payload.responsavel||current.responsavel,resource:"registros"})}if(action===ACTIONS.remove)return portalCall("delete",{id:payload.id,resource:"registros"});throw new Error(`Operação de estadia inválida: ${action||"vazia"}.`)}
async function updateValorPago(id,valorPago,inputEl=null){if(!ensureWrite())return false;const item=dados.find(r=>r.id===id);if(!item){alert("Registro não encontrado.");return false}const novoValor=Math.max(0,roundMoney(valorPago));const valorAnterior=Math.max(0,roundMoney(item.valorPago));if(novoValor===valorAnterior){if(inputEl)inputEl.value=moneyInput(novoValor);return true}if(inputEl){inputEl.disabled=true;inputEl.classList.add("saving")}try{const res=await portalCall("update",{...item,valorPago:novoValor,resource:"registros",...auditPayload()});if(!res||res.ok===false)throw new Error(res?.error||"Falha ao atualizar o valor pago.");item.valorPago=novoValor;aplicarFiltros();return true}catch(error){console.error("[ESTADIAS] Erro ao atualizar valor pago:",error);item.valorPago=valorAnterior;if(inputEl)inputEl.value=moneyInput(valorAnterior);alert(`Não foi possível atualizar o Valor Pago.\n\n${error.message}`);return false}finally{if(inputEl){inputEl.disabled=false;inputEl.classList.remove("saving")}}}
function loading(show,text="Processando..."){$("loading")?.classList.toggle("show",!!show);if($("loadingText"))$("loadingText").textContent=text}
function currentUser(){const a=authContext();return txt(a.nome||a.usuario||"USUÁRIO")}
function currentRole(){return txt(authContext().perfil||"PERFIL")}
function renderUser(){const name=currentUser();const role=currentRole();if($("userName"))$("userName").textContent=up(name);if($("userRole"))$("userRole").textContent=up(role);const initials=txt(name).split(/\s+/).filter(Boolean).slice(0,2).map(v=>v[0]).join("").toUpperCase()||"NF";if($("userInitials"))$("userInitials").textContent=initials}
async function loadData(options={}){
  const silent=options?.silent===true;
  if(!silent)loading(true,"Consultando estadias...");
  if($("syncStatus"))$("syncStatus").textContent=silent?"Atualizando em segundo plano...":"Atualizando...";
  try{
    const a=auditPayload();
    const res=await readApi({action:ACTIONS.list,usuario:a.usuario,perfil:a.perfil,estado:a.estado});
    if(!res||res.ok===false)throw new Error(res?.error||"O serviço de estadias não respondeu.");
    const rows=Array.isArray(res.data)?res.data:Array.isArray(res)?res:[];
    dados=rows.map(normalizeRow);
    popularFiltros();
    aplicarFiltros();
    saveEstadiasCache();
    if($("syncStatus"))$("syncStatus").textContent=`Atualizado às ${new Date().toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}`;
    return true;
  }catch(error){
    console.error("[ESTADIAS] Erro ao carregar:",error);
    if(silent&&dados.length){
      if($("syncStatus"))$("syncStatus").textContent="Última consulta mantida • atualização indisponível";
      return false;
    }
    dados=[];
    filtrados=[];
    renderTudo();
    if($("syncStatus"))$("syncStatus").textContent="Serviço de estadias indisponível";
    $("tabelaEstadias").innerHTML=`<tr><td colspan="14" class="empty">Não foi possível consultar as estadias pelo servidor seguro.</td></tr>`;
    return false;
  }finally{
    if(!silent)loading(false);
  }
}
function populateSelect(id,values){const el=$(id);if(!el)return;const old=el.value;const first=el.querySelector("option")?.outerHTML||'<option value="">Todos</option>';el.innerHTML=first+values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");el.value=values.includes(old)?old:""}
function popularFiltros(){const unique=field=>[...new Set(dados.map(r=>txt(r[field])).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"pt-BR"));populateSelect("filtroCliente",unique("cliente"));populateSelect("filtroProduto",unique("produto"));populateSelect("filtroResponsavel",unique("responsavel"))}
function applyDateFilter(row){const ini=$("dataInicio")?.value;const fim=$("dataFim")?.value;if(!ini&&!fim)return true;const d=new Date(row.dataHoraChegada||row.dataNf);if(Number.isNaN(d.getTime()))return false;if(ini&&d<new Date(`${ini}T00:00:00`))return false;if(fim&&d>new Date(`${fim}T23:59:59`))return false;return true}
// Ordenação local de todos os registros filtrados (antes da paginação).
// Ações não são ordenáveis. A coluna Valor segue a permissão já aplicada à tabela.
const CAMPOS_ORDENACAO=Object.freeze({
  status:"texto",cliente:"texto",cte:"texto",nf:"texto",placa:"texto",
  origem:"texto",destino:"texto",dataHoraChegada:"data",dataHoraSaida:"data",
  horasPagar:"numero",valorTotal:"numero",valorPago:"numero",responsavel:"texto"
});
const comparadorPtBr=new Intl.Collator("pt-BR",{numeric:true,sensitivity:"base"});
function valorOrdenacao(row,campo){
  const tipo=CAMPOS_ORDENACAO[campo];
  if(!tipo)return null;
  if(tipo==="data"){
    const d=parseDateValue(row[campo]);
    return d?d.getTime():null;
  }
  if(tipo==="numero"){
    const valor=row[campo];
    return valor===null||valor===undefined||valor===""?null:num(valor);
  }
  const valor=txt(row[campo]);
  return valor&&valor!=="-"?valor:null;
}
function compararEstadias(a,b,campo,direcao="asc"){
  const va=valorOrdenacao(a,campo),vb=valorOrdenacao(b,campo);
  // Campos vazios vão sempre ao final, em ambas as direções.
  if(va===null&&vb===null)return 0;
  if(va===null)return 1;
  if(vb===null)return -1;
  const cmp=CAMPOS_ORDENACAO[campo]==="texto"?
    comparadorPtBr.compare(va,vb):(va-vb);
  return direcao==="desc"?-cmp:cmp;
}
function ordenarFiltrados(){
  if(!Object.hasOwn(CAMPOS_ORDENACAO,colunaOrdenada))return;
  // Ordenação estável para preservar a ordem de registros com valores iguais.
  filtrados=filtrados.map((row,index)=>({row,index}))
    .sort((a,b)=>compararEstadias(a.row,b.row,colunaOrdenada,direcaoOrdenacao)||a.index-b.index)
    .map(item=>item.row);
}
function atualizarIndicadoresOrdenacao(){
  document.querySelectorAll(".sortHeader[data-sort]").forEach(button=>{
    const campo=button.dataset.sort;
    const restrito=campo==="valorTotal"&&!canWrite();
    button.disabled=restrito;
    const ativo=!restrito&&colunaOrdenada===campo;
    const th=button.closest("th");
    if(th)th.setAttribute("aria-sort",ativo?
      (direcaoOrdenacao==="asc"?"ascending":"descending"):"none");
    const indicador=button.querySelector(".sortIndicator");
    if(indicador)indicador.textContent=ativo?
      (direcaoOrdenacao==="asc"?"↑":"↓"):"↕";
    const titulo=button.dataset.title||button.textContent.trim();
    button.setAttribute("aria-label",restrito?
      titulo+" indisponível para ordenação neste perfil":
      "Ordenar "+titulo+(ativo?
        (direcaoOrdenacao==="asc"?" de Z a A / maior para menor":" de A a Z / menor para maior"):
        " em ordem crescente"));
  });
}
function alternarOrdenacao(campo){
  if(!Object.hasOwn(CAMPOS_ORDENACAO,campo))return;
  if(campo==="valorTotal"&&!canWrite())return;
  direcaoOrdenacao=colunaOrdenada===campo&&direcaoOrdenacao==="asc"?"desc":"asc";
  colunaOrdenada=campo;
  ordenarFiltrados();
  paginaAtual=1;
  renderTable();
  renderPagination();
  atualizarIndicadoresOrdenacao();
}
function aplicarFiltros(){const query=up($("busca")?.value);const cliente=up($("filtroCliente")?.value);const status=up($("filtroStatus")?.value);const produto=up($("filtroProduto")?.value);const responsavel=up($("filtroResponsavel")?.value);filtrados=dados.filter(r=>{const haystack=up([r.chamado,r.cliente,r.cte,r.nf,r.placa,r.motorista,r.origem,r.destino,r.produto,r.status,r.responsavel].join(" "));return (!query||haystack.includes(query))&&(!cliente||up(r.cliente)===cliente)&&(!status||up(r.status)===status)&&(!produto||up(r.produto)===produto)&&(!responsavel||up(r.responsavel)===responsavel)&&applyDateFilter(r)});ordenarFiltrados();paginaAtual=1;renderTudo()}
function renderKpis(){const total=filtrados.length;const aguardando=filtrados.filter(r=>up(r.status).includes("AGUARD")).length;const liberadas=filtrados.filter(r=>up(r.status).includes("LIBER")).length;const negadas=filtrados.filter(r=>up(r.status).includes("NEGAD")).length;const valor=filtrados.reduce((sum,r)=>sum+num(r.valorTotal),0);const valorPago=filtrados.reduce((sum,r)=>sum+num(r.valorPago),0);const lucro=roundMoney(filtrados.reduce((sum,r)=>sum+lucroLinha(r),0));$("kpiTotal").textContent=total.toLocaleString("pt-BR");$("kpiAguardando").textContent=aguardando.toLocaleString("pt-BR");$("kpiLiberadas").textContent=liberadas.toLocaleString("pt-BR");$("kpiNegadas").textContent=negadas.toLocaleString("pt-BR");$("kpiValor").textContent=money(valor);const kpiLucro=$("kpiLucro");if(kpiLucro){const cardLucro=kpiLucro.closest(".kpi");if(canWrite()){kpiLucro.textContent=money(lucro);if(cardLucro)cardLucro.style.display=""}else{kpiLucro.textContent="";if(cardLucro)cardLucro.style.display="none"}}}
function getPageRows(){const size=num($("porPagina")?.value)||10;const start=(paginaAtual-1)*size;return filtrados.slice(start,start+size)}
function statusOptionsHtml(current){return STATUS_OPTIONS.map(status=>`<option value="${esc(status)}" ${up(status)===up(current)?"selected":""}>${esc(status)}</option>`).join("")}
function renderStatusCell(r){const statusAtual=normalizeStatus(r.status);if(!canWrite())return `<span title="Status atual da solicitação" style="display:inline-flex;align-items:center;justify-content:center;min-width:132px;min-height:28px;padding:0 10px;border-radius:999px;font-size:8px;font-weight:1000;text-transform:uppercase;white-space:nowrap;${readonlyStatusStyle(statusAtual)}">${esc(statusAtual)}</span>`;return `<select class="statusSelect ${statusClass(statusAtual)}" data-id="${esc(r.id)}" data-old-status="${esc(statusAtual)}" ${statusEmAtualizacao.has(r.id)?"disabled":""}>${statusOptionsHtml(statusAtual)}</select>`}
function renderValorPagoCell(r){if(canWrite()){const raw=Math.max(0,num(r.valorPago));const display=moneyInput(raw);return `<input class="paidValueInput" type="text" inputmode="decimal" data-id="${esc(r.id)}" value="${esc(display)}" title="Clique para editar o valor pago" aria-label="Valor pago" autocomplete="off" style="width:112px;height:30px;border:1px solid transparent;border-radius:8px;background:transparent;color:#086f47;padding:0;text-align:left;font-size:9px;font-weight:900;outline:none;cursor:text;box-shadow:none">`}return `<span class="paidValueReadOnly" style="color:#086f47;font-weight:900">${moneyInput(r.valorPago||0)}</span>`}
function renderActionsCell(r){const actions=[];if(canWrite())actions.push(`<button class="btn ghost btnEdit" data-id="${esc(r.id)}" data-estadias-write style="min-height:28px;padding:0 9px">✏ Editar</button>`);if(r.anexoUrl)actions.push(`<a class="btn ghost" href="${esc(r.anexoUrl)}" target="_blank" rel="noopener" style="min-height:28px;padding:0 9px">📎</a>`);if(canDelete())actions.push(`<button class="btn red btnDelete" data-id="${esc(r.id)}" data-estadias-delete style="min-height:28px;padding:0 9px">🗑</button>`);return actions.length?`<div style="display:flex;gap:5px;align-items:center">${actions.join("")}</div>`:'<span style="color:#8795aa">Consulta</span>'}
function renderTable(){const tbody=$("tabelaEstadias");const rows=getPageRows();if($("tableMeta"))$("tableMeta").textContent=`${filtrados.length} registro(s)`;if(!rows.length){tbody.innerHTML='<tr><td colspan="14" class="empty">Nenhuma estadia encontrada para os filtros selecionados.</td></tr>';return}tbody.innerHTML=rows.map(r=>`<tr data-id="${esc(r.id)}"><td>${renderStatusCell(r)}</td><td>${esc(r.cliente||"-")}</td><td>${esc(r.cte||"-")}</td><td>${esc(r.nf||"-")}</td><td><b>${esc(r.placa||"-")}</b></td><td>${esc(r.origem||"-")}</td><td>${esc(r.destino||"-")}</td><td>${esc(dateTimeBR(r.dataHoraChegada))}</td><td>${esc(dateTimeBR(r.dataHoraSaida))}</td><td>${r.horasPagar>0?hoursText(r.horasPagar):"-"}</td><td class="moneyCell">${canWrite()?(r.valorTotal>0?money(r.valorTotal):"-"):"••••••"}</td><td class="paidValueCell">${renderValorPagoCell(r)}</td><td>${esc(r.responsavel||"-")}</td><td>${renderActionsCell(r)}</td></tr>`).join("");tbody.querySelectorAll(".paidValueInput").forEach(input=>{input.addEventListener("click",e=>e.stopPropagation());input.addEventListener("mouseenter",()=>{if(document.activeElement!==input){input.style.borderColor="#dfe6ef";input.style.background="#fff";input.style.padding="0 8px"}});input.addEventListener("mouseleave",()=>{if(document.activeElement!==input){input.style.borderColor="transparent";input.style.background="transparent";input.style.padding="0"}});input.addEventListener("focus",()=>{input.style.borderColor="#4d83f3";input.style.background="#fff";input.style.padding="0 8px";input.style.boxShadow="0 0 0 3px rgba(37,99,235,.12)";input.select()});input.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();input.blur()}if(e.key==="Escape"){const item=dados.find(r=>r.id===input.dataset.id);input.value=moneyInput(Math.max(0,num(item?.valorPago)));input.blur()}});input.addEventListener("blur",async e=>{e.stopPropagation();const id=input.dataset.id;const valor=Math.max(0,num(input.value));input.value=moneyInput(valor);input.style.borderColor="transparent";input.style.background="transparent";input.style.padding="0";input.style.boxShadow="none";await updateValorPago(id,valor,input)})});tbody.querySelectorAll(".statusSelect").forEach(select=>{select.addEventListener("click",e=>e.stopPropagation());select.addEventListener("change",async e=>{e.stopPropagation();const oldStatus=select.dataset.oldStatus||"AGUARDANDO";const newStatus=normalizeStatus(select.value);select.className=`statusSelect ${statusClass(newStatus)}`;const ok=await updateStatus(select.dataset.id,newStatus,oldStatus);if(!ok){select.value=oldStatus;select.className=`statusSelect ${statusClass(oldStatus)}`}})});tbody.querySelectorAll(".btnEdit").forEach(btn=>btn.onclick=e=>{e.stopPropagation();const item=dados.find(r=>r.id===btn.dataset.id);if(item)openModal(item)});tbody.querySelectorAll(".btnDelete").forEach(btn=>btn.onclick=e=>{e.stopPropagation();deleteItem(btn.dataset.id)})}
function renderPagination(){const wrap=$("paginacao");const size=num($("porPagina")?.value)||10;const pages=Math.max(1,Math.ceil(filtrados.length/size));if(paginaAtual>pages)paginaAtual=pages;const items=[];items.push(`<button class="pageBtn" data-page="${paginaAtual-1}" ${paginaAtual===1?"disabled":""}>‹</button>`);const start=Math.max(1,paginaAtual-2);const end=Math.min(pages,start+4);for(let p=start;p<=end;p++)items.push(`<button class="pageBtn ${p===paginaAtual?"active":""}" data-page="${p}">${p}</button>`);items.push(`<button class="pageBtn" data-page="${paginaAtual+1}" ${paginaAtual===pages?"disabled":""}>›</button>`);wrap.innerHTML=items.join("");wrap.querySelectorAll("button:not(:disabled)").forEach(btn=>{btn.onclick=()=>{paginaAtual=Number(btn.dataset.page);renderTable();renderPagination()}})}
function renderTudo(){renderKpis();renderTable();renderPagination();atualizarIndicadoresOrdenacao();if(typeof applyEstadiasAccessUI==="function")applyEstadiasAccessUI()}
function clearForm(){
  $("formEstadia").reset();
  $("registroId").value="";
  $("status").value="AGUARDANDO";
  $("tempoRetroativo").value="0";
  $("valorHora").value="0";
  $("responsavel").value=currentUser();
  if($("chamado"))$("chamado").value="";
  setMiniSwitch("toggleRecibo",false);
  setMiniSwitch("togglePago",false);
  setMiniSwitch("toggleCteRecebido",false);
  updateCalculationPreview();
}
function openModal(item=null){
  if(!ensureWrite())return;
  clearForm();
  $("modalTitulo").textContent=item?"Editar solicitação":"Nova solicitação de estadia";
  if(item){
    $("registroId").value=item.id;
    $("cliente").value=item.cliente;
    $("cte").value=item.cte;
    $("nf").value=item.nf;
    $("dataNf").value=toDateInput(item.dataNf);
    $("placa").value=item.placa;
    $("motorista").value=item.motorista;
    $("origem").value=item.origem;
    $("destino").value=item.destino;
    $("produto").value=item.produto;
    $("pesoDestino").value=item.pesoDestino||"";
    $("dataHoraChegada").value=toDateTimeInput(item.dataHoraChegada);
    $("dataHoraSaida").value=toDateTimeInput(item.dataHoraSaida);
    $("tempoRetroativo").value=item.tempoRetroativo||0;
    $("valorHora").value=item.valorHora||0;
    $("status").value=item.status||"AGUARDANDO";
    $("responsavel").value=item.responsavel||currentUser();
    $("motivo").value=item.motivo;
    $("observacoes").value=item.observacoes;
    $("anexoUrl").value=item.anexoUrl;
    if($("chamado"))$("chamado").value=item.chamado||"";
    setMiniSwitch("toggleRecibo",!!item.recibo);
    setMiniSwitch("togglePago",!!item.pago);
    setMiniSwitch("toggleCteRecebido",!!item.cteRecebido);
  }
  updateCalculationPreview();
  $("modalEstadia").classList.add("show");
}
function closeModal(){$("modalEstadia").classList.remove("show")}
function calculateFormValues(){const espera=hoursBetween($("dataHoraChegada")?.value,$("dataHoraSaida")?.value);const retro=Math.max(0,num($("tempoRetroativo")?.value));const pagar=Math.max(0,espera-retro);const valorHora=Math.max(0,num($("valorHora")?.value));const pesoDestino=Math.max(0,num($("pesoDestino")?.value));const pesoToneladas=pesoDestino/1000;const valorTotal=roundMoney(pagar*valorHora*pesoToneladas);return {espera,retro,pagar,valorHora,pesoDestino,pesoToneladas,valorTotal}}
function updateCalculationPreview(){const c=calculateFormValues();if($("calcTempoEspera"))$("calcTempoEspera").textContent=hoursText(c.espera);if($("calcHorasPagar"))$("calcHorasPagar").textContent=hoursText(c.pagar);if($("calcValorTotal"))$("calcValorTotal").textContent=money(c.valorTotal);return c}
function formPayload(){
  const c=calculateFormValues();
  const recibo=miniSwitchChecked("toggleRecibo");
  const pago=miniSwitchChecked("togglePago");
  const cteRecebido=miniSwitchChecked("toggleCteRecebido");
  const chamado=up($("chamado")?.value||"");
  const observacoes=packEstadiaMeta(up($("observacoes").value),recibo,pago,cteRecebido,chamado);

  return {
    id:$("registroId").value,
    cliente:up($("cliente").value),
    cte:txt($("cte").value),
    nf:txt($("nf").value),
    dataNf:$("dataNf").value,
    placa:up($("placa").value),
    motorista:up($("motorista").value),
    origem:up($("origem").value),
    destino:up($("destino").value),
    produto:up($("produto").value),
    pesoDestino:c.pesoDestino,
    dataHoraChegada:$("dataHoraChegada").value,
    dataHoraSaida:$("dataHoraSaida").value,
    tempoEspera:c.espera,
    tempoRetroativo:c.retro,
    horasPagar:c.pagar,
    valorHora:c.valorHora,
    valorTotal:c.valorTotal,
    recibo:recibo?"SIM":"NÃO",
    pago:pago?"SIM":"NÃO",
    cteRecebido:cteRecebido?"SIM":"NÃO",
    chamado,
    motivo:up($("motivo").value),
    status:normalizeStatus($("status").value),
    responsavel:up($("responsavel").value||currentUser()),
    observacoes,
    anexoUrl:txt($("anexoUrl").value),
    ...auditPayload()
  };
}
async function saveItem(){
  if(estadiasSaving||!ensureWrite())return;
  if(!$("formEstadia").reportValidity())return;
  const payload=formPayload();
  estadiasSaving=true;
  $("btnSalvarEstadia").disabled=true;
  const isEdit=!!payload.id;
  loading(true,isEdit?"Atualizando solicitação...":"Salvando solicitação...");
  try{
    const res=await postApi({action:isEdit?ACTIONS.update:ACTIONS.save,data:payload,auth:auditPayload()});
    if(!res||res.ok===false)throw new Error(res?.error||"Não foi possível salvar.");

    if(isEdit){
      const index=dados.findIndex(r=>r.id===payload.id);
      if(index>=0){
        dados[index]=normalizeRow({...dados[index],...payload},index);
        popularFiltros();
        aplicarFiltros();
        saveEstadiasCache();
      }
    }

    closeModal();
    if($("syncStatus"))$("syncStatus").textContent=isEdit?"Estadia atualizada • sincronizando...":"Estadia salva • atualizando lista...";
    setTimeout(()=>loadData({silent:true}),80);
  }catch(error){
    console.error("[ESTADIAS] Erro ao salvar:",error);
    alert(`Não foi possível ${isEdit?"atualizar":"salvar"} a estadia.\n\n${error.message}`);
  }finally{
    estadiasSaving=false;
    $("btnSalvarEstadia").disabled=!canWrite();
    loading(false);
  }
}
async function updateStatus(id,status,oldStatus){if(!ensureWrite())return false;const item=dados.find(r=>r.id===id);if(!item){alert("Registro não encontrado.");return false}const newStatus=normalizeStatus(status);if(up(newStatus)===up(item.status))return true;if(!confirm(`Alterar o status de "${item.status}" para "${newStatus}"?`))return false;statusEmAtualizacao.add(id);renderTable();try{const res=await postApi({action:ACTIONS.status,id,status:newStatus,statusAnterior:oldStatus||item.status,responsavel:item.responsavel||currentUser(),auth:auditPayload(),...auditPayload()});if(!res||res.ok===false)throw new Error(res?.error||"Falha ao atualizar status.");item.status=newStatus;item.atualizadoPor=currentUser();item.atualizadoEm=new Date().toISOString();aplicarFiltros();return true}catch(error){console.error(error);alert(`Não foi possível atualizar o status.\n\n${error.message}`);return false}finally{statusEmAtualizacao.delete(id);renderTudo()}}
async function deleteItem(id){
  if(!canDelete()){alert("Somente administradores podem excluir estadias.");return}
  const item=dados.find(r=>r.id===id);
  if(!item)return;
  if(!confirm(`Excluir definitivamente a estadia da placa ${item.placa||"-"}?`))return;
  loading(true,"Excluindo solicitação...");
  try{
    const res=await postApi({action:ACTIONS.remove,id,auth:auditPayload(),...auditPayload()});
    if(!res||res.ok===false)throw new Error(res?.error||"Falha ao excluir.");
    dados=dados.filter(r=>r.id!==id);
    popularFiltros();
    aplicarFiltros();
    saveEstadiasCache();
    if($("syncStatus"))$("syncStatus").textContent="Estadia excluída • sincronizando...";
    setTimeout(()=>loadData({silent:true}),80);
  }catch(error){
    alert(`Não foi possível excluir a estadia.\n\n${error.message}`);
  }finally{
    loading(false);
  }
}
function clearFilters(){$("busca").value="";$("filtroCliente").value="";$("filtroStatus").value="";$("dataInicio").value="";$("dataFim").value="";$("filtroProduto").value="";$("filtroResponsavel").value="";aplicarFiltros()}
function exportCsv(){if(!filtrados.length)return alert("Não há dados para exportar.");const header=["CLIENTE","CTE","NF","DATA NF","PLACA","MOTORISTA","ORIGEM","DESTINO","PRODUTO","PESO DESTINO (KG)","DATA/HORA CHEGADA","DATA/HORA SAÍDA","TEMPO ESPERA (HORAS)","TEMPO RETROATIVO (HS)","HORA A PAGAR","VALOR ESTADIA (H)","VALOR ESTADIA (R$)","VALOR PAGO (R$)","LUCRO (R$)","MOTIVO DA ESTADIA","STATUS DA ESTADIA","RESPONSÁVEL","OBSERVAÇÕES","ANEXO"];const rows=filtrados.map(r=>[r.cliente,r.cte,r.nf,dateOnlyBR(r.dataNf),r.placa,r.motorista,r.origem,r.destino,r.produto,r.pesoDestino,dateTimeBR(r.dataHoraChegada),dateTimeBR(r.dataHoraSaida),r.tempoEspera,r.tempoRetroativo,r.horasPagar,r.valorHora,r.valorTotal,r.valorPago,lucroLinha(r),r.motivo,r.status,r.responsavel,r.observacoes,r.anexoUrl]);const csv=[header,...rows].map(row=>row.map(v=>`"${String(v??"").replaceAll('"','""')}"`).join(";")).join("\n");const blob=new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`estadias_${new Date().toISOString().slice(0,10)}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function bind(){
  renderUser();
  ["dataHoraChegada","dataHoraSaida"].forEach(id=>{const el=$(id);if(el)el.step="1"});
  bindMiniSwitch("toggleRecibo");
  bindMiniSwitch("togglePago");
  bindMiniSwitch("toggleCteRecebido");
  if($("btnNovaEstadia"))$("btnNovaEstadia").onclick=()=>{if(ensureWrite())openModal()};
  $("btnAtualizar").onclick=()=>loadData({silent:false});
  $("btnExportar").onclick=exportCsv;
  $("btnFiltrar").onclick=aplicarFiltros;
  document.querySelectorAll(".sortHeader[data-sort]").forEach(btn=>{
    btn.addEventListener("click",()=>alternarOrdenacao(btn.dataset.sort));
  });
  $("btnLimparFiltros").onclick=clearFilters;
  $("btnFecharModal").onclick=closeModal;
  $("btnCancelarModal").onclick=closeModal;
  $("btnSalvarEstadia").onclick=saveItem;
  let modalBackdropMouseDown=false;
  $("modalEstadia").addEventListener("mousedown",e=>{modalBackdropMouseDown=e.target===$("modalEstadia")});
  $("modalEstadia").addEventListener("click",e=>{if(e.target===$("modalEstadia")&&modalBackdropMouseDown)closeModal();modalBackdropMouseDown=false});
  $("busca").addEventListener("input",()=>{clearTimeout(window.__nfEstadiaSearch);window.__nfEstadiaSearch=setTimeout(aplicarFiltros,250)});
  ["filtroCliente","filtroStatus","dataInicio","dataFim","filtroProduto","filtroResponsavel"].forEach(id=>{$(id).addEventListener("change",aplicarFiltros)});
  $("porPagina").addEventListener("change",()=>{paginaAtual=1;renderTable();renderPagination()});
  ["dataHoraChegada","dataHoraSaida","tempoRetroativo","valorHora","pesoDestino"].forEach(id=>{$(id)?.addEventListener("input",updateCalculationPreview);$(id)?.addEventListener("change",updateCalculationPreview)});
}
window.addEventListener("DOMContentLoaded",async()=>{
 const session=window.portalAuthReady?await window.portalAuthReady:null;
 if(!session)return;
 if(typeof requireEstadiasAuth==="function"&&requireEstadiasAuth()!==true)return;
 try{estadiasIdentity=identityFromSession(session)}catch(error){console.warn("[ESTADIAS] Sessão inicial indisponível.");return;}
 bind();const restored=restoreEstadiasCache();loadData({silent:restored});
});
})();
