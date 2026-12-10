// =====================================================
// auth.js | PORTAL FRETE
// Sessão real via Cloudflare Worker + KV
// localStorage permanece apenas como cache visual temporário
// =====================================================

// =====================================================
// PERMISSÕES POR PERFIL
// =====================================================
const STATE_FEATURES = {
  GO: ["fretes", "divulgacao", "estadias", "chamados"],
  GOADM: ["administrativo", "patrimonio", "estadias", "chamados"],

  OPERACIONAL: [
    "piso", "piso2", "fretes", "share", "divulgacao",
    "fretes-mercado", "bi", "controle", "estadias", "embarques", "chamados", "monitoramento"],

  COMERCIAL: [
    "piso", "piso2", "fretes", "share", "divulgacao",
    "bi", "custo-frota", "fretes-mercado", "controle", "fretes2", "estadias", "relatorio", "embarques", "chamados", "monitoramento"],

  ADMINISTRADOR: [
    "piso", "piso2", "fretes", "share", "divulgacao", "bi",
    "custo-filial", "custo-frota", "fretes-mercado", "administrativo",
    "patrimonio", "cadastros", "fretes2", "controle", "estadias", "relatorio", "embarques", "chamados"],

  ESTADIAS_ADMIN: ["estadias"],
  ESTADIAS_EDITOR: ["estadias"],
  ESTADIAS_CONSULTA: ["estadias"],
  PISO: ["piso2"],
  SOLICITACOES: ["solicitacao-pedidos","execucao-pedidos","cadastro-solicitacoes","execucao-cadastros","solicitacao-troca-notas","execucao-troca-notas"],

  SP: ["piso", "divulgacao", "estadias"],
  MG: ["piso", "divulgacao", "estadias"],
  MT: ["piso", "divulgacao", "fretes2", "controle", "share", "embarques", "relatorio", "chamados"],
  BA: ["piso", "divulgacao", "estadias"],
  SC: ["piso", "divulgacao", "estadias"],
  TO: ["piso", "divulgacao", "estadias"],
  PR: ["piso", "divulgacao", "estadias"],
  PA: ["piso", "divulgacao", "estadias"],
  MA: ["piso", "divulgacao", "estadias"]
};

const ESTADIAS_WRITE_PROFILES = [
  "ADMINISTRADOR",
  "GOADM",
  "ESTADIAS_ADMIN",
  "ESTADIAS_EDITOR"
];

const ESTADIAS_DELETE_PROFILES = [
  "ADMINISTRADOR",
  "GOADM",
  "ESTADIAS_ADMIN"
];

// =====================================================
// CACHE LOCAL DE COMPATIBILIDADE
// =====================================================
const KEY_HOME    = "nf_auth_home";
const KEY_USER    = "nf_auth_user";
const KEY_NAME    = "nf_auth_name";
const KEY_PROFILE = "nf_auth_profile";
const KEY_STATES  = "nf_auth_states";
const KEY_STATE   = "nf_auth_state";
const KEY_PISO    = "nf_auth_piso";
const KEY_PISO2   = "nf_auth_piso2";

function normalizeUpper(value){
  return String(value || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function setAuthHome(ok = true){
  localStorage.setItem(KEY_HOME, ok ? "1" : "0");
}

function isAuthedHome(){
  return localStorage.getItem(KEY_HOME) === "1";
}

function setUser(user){
  localStorage.setItem(KEY_USER, normalizeUpper(user));
}

function getUser(){
  return normalizeUpper(localStorage.getItem(KEY_USER));
}

function setPortalUserName(name){
  localStorage.setItem(KEY_NAME, String(name || "").trim());
}

function getPortalUserName(){
  return localStorage.getItem(KEY_NAME) || getUser();
}

function setProfile(profile){
  localStorage.setItem(KEY_PROFILE, normalizeUpper(profile || "OPERACIONAL"));
}

function getProfile(){
  return normalizeUpper(localStorage.getItem(KEY_PROFILE) || "OPERACIONAL");
}

function setUserStates(states){
  const normalized = Array.isArray(states)
    ? states.map(normalizeUpper).filter(Boolean)
    : [];

  localStorage.setItem(KEY_STATES, JSON.stringify(normalized));
}

function getUserStates(){
  try{
    const value = JSON.parse(localStorage.getItem(KEY_STATES) || "[]");
    return Array.isArray(value)
      ? value.map(normalizeUpper).filter(Boolean)
      : [];
  }catch(error){
    return [];
  }
}

function setSelectedState(uf){
  localStorage.setItem(KEY_STATE, normalizeUpper(uf));
}

function getSelectedState(){
  return normalizeUpper(localStorage.getItem(KEY_STATE));
}

function setAuth(key, value = true){
  localStorage.setItem(key, value ? "1" : "0");
}

function isAuthed(key){
  return localStorage.getItem(key) === "1";
}

function clearAuthCache(){
  window.__PORTAL_TENANT_SESSION = null;
  [
    KEY_HOME,
    KEY_USER,
    KEY_NAME,
    KEY_PROFILE,
    KEY_STATES,
    KEY_STATE,
    KEY_PISO,
    KEY_PISO2
  ].forEach(key => localStorage.removeItem(key));
}

function logoutAll(){
  clearAuthCache();
}

function enforcePisoPageScope(session){
  if(String(session?.perfil||"").trim().toUpperCase()!=="PISO")return true;
  // Signed PISO sessions may navigate only Home and ANTT Piso 2.
  // API permissions independently block every other data endpoint.
  const file=String(window.location.pathname||"").toLowerCase().split("/").pop();
  if(["login.html","home.html","calculo-antt.html"].includes(file))return true;
  window.location.href=window.portalTenantHref?.("home.html") || "./home.html";
  return false;
}

function mirrorServerSession(session){
  // This value comes ONLY from a verified API session, never localStorage.
  window.__PORTAL_TENANT_SESSION = session?.tenantMode===true ? session : null;
  if(!session){
    clearAuthCache();
    return false;
  }

  setAuthHome(true);
  setUser(session.usuario || "");
  setPortalUserName(session.nome || session.usuario || "");
  setProfile(session.perfil || "OPERACIONAL");
  setUserStates(session.estados || []);

  if(session.estado){
    setSelectedState(session.estado);
  }else{
    localStorage.removeItem(KEY_STATE);
  }

  return true;
}

// The scoped static page loader has already verified this signed API session.
// Mirror it before legacy module scripts perform their synchronous auth guards.
if(window.__PORTAL_TENANT_EXPECTED &&
   window.__PORTAL_TENANT_SESSION?.tenantMode===true &&
   window.__PORTAL_TENANT_SESSION.transportadoraId===window.__PORTAL_TENANT_EXPECTED){
  mirrorServerSession(window.__PORTAL_TENANT_SESSION);
}

function getAuthContext(){
  return {
    usuario: getUser(),
    nome: getPortalUserName(),
    perfil: getProfile(),
    estado: getSelectedState(),
    estados: getUserStates()
  };
}

// =====================================================
// API E SESSÃO
// =====================================================
async function ensurePortalApi(){
  if(window.PortalAPI){
    return window.PortalAPI;
  }

  await new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-portal-api]');

    if(existing){
      existing.addEventListener("load", resolve, { once:true });
      existing.addEventListener("error", reject, { once:true });
      return;
    }

    const script = document.createElement("script");
    script.src = "../assets/js/api.js?v=20261107-client-logo-1";
    script.dataset.portalApi = "1";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Falha ao carregar a API do Portal."));
    document.head.appendChild(script);
  });

  if(!window.PortalAPI){
    throw new Error("API do Portal indisponível.");
  }

  return window.PortalAPI;
}

function hidePortalMaintenanceScreen(){
  document.getElementById("nfMaintenanceScreen")?.remove();
  document.documentElement.style.removeProperty("overflow");
  if(document.body) document.body.style.removeProperty("overflow");
}

function showPortalMaintenanceScreen(maintenance = {}){
  if(normalizeUpper(getProfile()) === "ADMINISTRADOR"){
    hidePortalMaintenanceScreen();
    return false;
  }

  const existing = document.getElementById("nfMaintenanceScreen");
  if(existing) return true;

  const overlay = document.createElement("div");
  overlay.id = "nfMaintenanceScreen";
  overlay.setAttribute("role", "alert");
  overlay.style.cssText = [
    "position:fixed","inset:0","z-index:2147483647",
    "display:grid","place-items:center","padding:24px",
    "background:radial-gradient(circle at 50% 0%,#0c3157 0%,#071a35 42%,#041126 100%)",
    "font-family:Inter,Arial,sans-serif","color:#eef7ff"
  ].join(";");

  const message = String(
    maintenance?.message || "Portal temporariamente indisponível para manutenção."
  ).trim();

  const updatedAt = maintenance?.updatedAt
    ? new Date(maintenance.updatedAt).toLocaleString("pt-BR")
    : "";

  overlay.innerHTML = `
    <div style="width:min(560px,100%);text-align:center;padding:34px 28px;border:1px solid rgba(93,177,255,.24);border-radius:24px;background:linear-gradient(180deg,rgba(10,39,73,.94),rgba(5,24,49,.96));box-shadow:0 28px 80px rgba(0,0,0,.46);">
      <img src="../assets/img/logo-novafrota.png" alt="Nova Frota" style="width:min(230px,70%);max-height:70px;object-fit:contain;margin-bottom:26px">
      <div style="width:70px;height:70px;margin:0 auto 20px;display:grid;place-items:center;border-radius:20px;border:1px solid rgba(66,185,255,.35);background:rgba(66,185,255,.10);font-size:32px">🛠️</div>
      <h1 style="margin:0;font-size:30px;line-height:1.1;font-weight:900;letter-spacing:-.8px">Portal em manutenção</h1>
      <p style="margin:14px auto 0;max-width:440px;color:#b9cce0;font-size:14px;line-height:1.65">${message.replace(/[<>&]/g, "")}</p>
      ${updatedAt ? `<div style="margin-top:16px;color:#7898b8;font-size:11px">Atualizado em ${updatedAt}</div>` : ""}
      <button id="nfMaintenanceRetry" type="button" style="margin-top:24px;height:44px;padding:0 18px;border:1px solid rgba(66,185,255,.52);border-radius:12px;background:linear-gradient(180deg,#116bb3,#0b4f8b);color:#fff;font-weight:850;cursor:pointer">Verificar novamente</button>
      <div style="margin-top:16px;color:#6685a5;font-size:10px">NOVA FROTA • Sistema Operacional</div>
    </div>
  `;

  document.documentElement.style.overflow = "hidden";
  if(document.body){
    document.body.style.overflow = "hidden";
    document.body.appendChild(overlay);
  }else{
    document.documentElement.appendChild(overlay);
  }

  overlay.querySelector("#nfMaintenanceRetry")?.addEventListener("click", () => {
    window.location.reload();
  });

  return true;
}

async function applyPortalMaintenanceGate(session, apiInstance){
  if(session?.tenantMode===true)return false;
  if(normalizeUpper(session?.perfil || getProfile()) === "ADMINISTRADOR"){
    hidePortalMaintenanceScreen();
    return false;
  }

  try{
    const api = apiInstance || await ensurePortalApi();
    const result = await api.maintenanceStatus();
    const maintenance = result?.maintenance || {};

    if(maintenance.enabled === true){
      showPortalMaintenanceScreen(maintenance);
      return true;
    }

    hidePortalMaintenanceScreen();
  }catch(error){
    console.warn("[MAINTENANCE] Não foi possível consultar o estado:", error);
  }

  return false;
}

window.showPortalMaintenanceScreen = showPortalMaintenanceScreen;
window.applyPortalMaintenanceGate = applyPortalMaintenanceGate;

async function refreshPortalSession(){
  try{
    const api = await ensurePortalApi();
    const result = await api.session();
    const expected=window.__PORTAL_TENANT_EXPECTED;
    if(expected && (result?.session?.tenantMode!==true ||
       result.session.transportadoraId!==expected)){
      throw new Error("A sessão não pertence a esta transportadora.");
    }
    mirrorServerSession(result.session);
    enforcePisoPageScope(result.session);
    await applyPortalMaintenanceGate(result.session, api);
    return result.session;
  }catch(error){
    if(error?.status === 401){
      clearAuthCache();
    }
    throw error;
  }
}

async function validateLogin(username, password){
  const usuario = normalizeUpper(username);
  const senha = String(password || "").trim();

  if(!usuario || !senha){
    return { ok:false, error:"Informe usuário e senha." };
  }

  try{
    const api = await ensurePortalApi();
    const result = await api.login(usuario, senha);
    const session = result.session;

    mirrorServerSession(session);

    return {
      ok:true,
      usuario:session.usuario,
      nome:session.nome,
      perfil:session.perfil,
      states:session.estados || [],
      estado:session.estado || ""
    };
  }catch(error){
    clearAuthCache();
    return {
      ok:false,
      error:error?.message || "Usuário ou senha inválidos."
    };
  }
}

async function selectPortalState(estado){
  const api = await ensurePortalApi();
  const result = await api.selectState(normalizeUpper(estado));
  mirrorServerSession(result.session);
  return result.session;
}

async function logoutPortal(){
  try{
    const api = await ensurePortalApi();
    await api.logout();
  }catch(error){
    console.warn("[AUTH] Não foi possível encerrar a sessão remota:", error);
  }finally{
    clearAuthCache();
  }
}

async function verifyPortalSession(options = {}){
  try{
    const session = await refreshPortalSession();

    if(options.requireState && !session?.estado){
      redirectToLogin();
      return null;
    }

    return session;
  }catch(error){
    if(options.redirect !== false){
      redirectToLogin();
    }
    return null;
  }
}

// =====================================================
// ESTADOS E FEATURES
// =====================================================
function userAllowedStates(){
  return getUserStates();
}

function isStateAllowedForUser(uf){
  return userAllowedStates().includes(normalizeUpper(uf));
}


// Liberações globais da Nova Frota, validadas no Worker.
// Não substituem nem ampliam os perfis GO, MT, PISO, COMERCIAL etc.
const NOVA_MANAGED_FEATURES=new Set([
 "piso","piso2","fretes","bi","divulgacao","controle","share","ordem","leitura-documentos","cadastros",
 "cadastro-solicitacoes","execucao-cadastros","estadias","custo-frota","administrativo",
 "monitoramento","fretes-mercado","custo-filial","patrimonio","embarques","chamados",
 "fretes2","funcionarios","relatorio",
 "solicitacao-troca-notas","execucao-troca-notas","solicitacao-pedidos","execucao-pedidos"
]);
let novaFrotaEnabledModules=new Set();
let novaFrotaModulesConfirmed=false;
async function refreshNovaFrotaModuleGrants(session){
 novaFrotaEnabledModules=new Set();
 novaFrotaModulesConfirmed=false;
 if(!session || session.tenantMode===true||session.transportadoraId!=="nova-frota")return;
 try{
  const response=await fetch("https://api.portalfrete.net.br/v1/nova-frota/modules",{
   method:"GET",credentials:"include",cache:"no-store",headers:{Accept:"application/json"}
  });
  if(!response.ok)throw new Error("Permissões globais indisponíveis.");
  const data=await response.json();
  if(data?.ok!==true||data.empresa!=="nova-frota"||!Array.isArray(data.modules))
   throw new Error("Resposta de permissões inválida.");
  // A lista assinada pelo Worker já foi cruzada com os perfis do Super Admin.
  // Não limitar a navegação a uma segunda lista fixa no navegador.
  novaFrotaEnabledModules=new Set(data.modules.filter(m=>
   typeof m==="string"&&/^[a-z][a-z0-9-]{1,63}$/.test(m)&&m!=="super-admin"));
  novaFrotaModulesConfirmed=true;
 }catch(error){
  // Falhar fechado: jamais interpretar falha de rede como autorização.
  console.warn("[AUTH] Não foi possível confirmar os módulos da Nova Frota.",error?.message||error);
 }
}
function novaFrotaModuleGranted(feature){
 // Fonte única: módulos efetivos recebidos da API autenticada, sem permissões
 // inferidas de nomes de arquivos ou dados do localStorage.
 return novaFrotaModulesConfirmed&&novaFrotaEnabledModules.has(feature);
}
// Navegação global: em páginas internas, os controladores da Home não são
// carregados. Consultar a mesma API de status para renderizar corretamente os
// módulos de solicitação e execução liberados ao usuário autenticado.
async function refreshOptionalNavGrants(session){
 if(!session||!isAuthedHome())return;
 const id=session.transportadoraId;
 if(!id)return;
 if(window.__PORTAL_TENANT_EXPECTED&&id!==window.__PORTAL_TENANT_EXPECTED)return;
 const specs=[
  {endpoint:"cadastro-solicitacoes",varName:"__PORTAL_CADASTRO_MODULES_CONFIRMED",
   request:"cadastro-solicitacoes",execution:"execucao-cadastros"},
  {endpoint:"troca-notas",varName:"__PORTAL_TROCA_MODULES_CONFIRMED",
   request:"solicitacao-troca-notas",execution:"execucao-troca-notas"},
  {endpoint:"abertura-pedidos",varName:"__PORTAL_PEDIDOS_MODULES_CONFIRMED",
   request:"solicitacao-pedidos",execution:"execucao-pedidos"}
 ];
 const headers={Accept:"application/json"};
 if(session.tenantMode===true&&session.ownerSupport===true&&window.__PORTAL_TENANT_EXPECTED)
  headers["X-Portal-Support-Tenant"]=window.__PORTAL_TENANT_EXPECTED;
 await Promise.all(specs.map(async spec=>{
  try{
   const response=await fetch("https://api.portalfrete.net.br/v1/"+spec.endpoint+"/config",{
    method:"GET",credentials:"include",cache:"no-store",headers
   });
   if(!response.ok)return;
   const data=await response.json();
   if(data?.ok!==true||data.empresa!==id)return;
   window[spec.varName]={
    [spec.request]:data.solicitacoesHabilitadas===true&&canAccessFeature(spec.request),
    [spec.execution]:data.execucaoHabilitada===true&&data.executor===true&&
      canAccessFeature(spec.execution)
   };
  }catch(error){
   console.warn("[AUTH] Permissão de central indisponível:",spec.endpoint,error?.message||error);
  }
 }));
}
function enforceNovaFrotaPageGrant(session){
 if(!session||session.tenantMode===true||session.transportadoraId!=="nova-frota")return true;
 const file=String(window.location.pathname||"").toLowerCase().split("/").pop();
 const filenames={
  "calculo-piso.html":"piso","calculo-antt.html":"piso2","calculo-antt2.html":"piso2","ordem.html":"ordem","leitura-documentos.html":"leitura-documentos",
  "fretes.html":"fretes","fretes2.html":"fretes2","funcionarios.html":"funcionarios","funcionarios-cadastro.html":"funcionarios","funcionarios-lancamentos.html":"funcionarios","funcionarios-tabela.html":"funcionarios","funcionarios-comissoes.html":"funcionarios","relatorio.html":"relatorio",
  "bi.html":"bi","divulgacao.html":"divulgacao",
  "controle.html":"controle","share-clientes.html":"share",
  "cadastros.html":"cadastros","cadastro-solicitacoes.html":"cadastro-solicitacoes",
  "execucao-cadastros.html":"execucao-cadastros","estadias.html":"estadias",
  "custo-frota-pesada.html":"custo-frota","administrativo.html":"administrativo",
  "monitoramento.html":"monitoramento","fretes-mercado.html":"fretes-mercado",
  "custo-filial.html":"custo-filial","patrimonio-br.html":"patrimonio",
  "embarques.html":"embarques","chamados.html":"chamados",
  "solicitacao-troca-notas.html":"solicitacao-troca-notas",
  "execucao-troca-notas.html":"execucao-troca-notas",
  "solicitacao-pedidos.html":"solicitacao-pedidos","execucao-pedidos.html":"execucao-pedidos"
 };
 // Um novo módulo com nome canônico (slug.html) também entra no bloqueio
 // do Worker: a ausência em "filenames" nunca é uma permissão.
 const feature=filenames[file]||(
  /^[a-z][a-z0-9-]{2,63}\.html$/.test(file)&&
  !["home.html","login.html","index.html","super-admin.html"].includes(file)
   ?file.slice(0,-5):null);
 if(feature&&!novaFrotaModuleGranted(feature)){
  window.location.replace("./home.html");
  return false;
 }
 return true;
}

function featuresForProfile(profile){
  return STATE_FEATURES[normalizeUpper(profile)] || [];
}

// Estes módulos têm DUAS verificações: concessão da empresa/perfil e
// confirmação operacional da API (incluindo executor autorizado).
// O carregador NÃO pode depender de sua própria confirmação para iniciar.
const PORTAL_OPTIONAL_FLAGS={
 "cadastro-solicitacoes":"__PORTAL_CADASTRO_MODULES_CONFIRMED",
 "execucao-cadastros":"__PORTAL_CADASTRO_MODULES_CONFIRMED",
 "solicitacao-troca-notas":"__PORTAL_TROCA_MODULES_CONFIRMED",
 "execucao-troca-notas":"__PORTAL_TROCA_MODULES_CONFIRMED",
 "solicitacao-pedidos":"__PORTAL_PEDIDOS_MODULES_CONFIRMED",
 "execucao-pedidos":"__PORTAL_PEDIDOS_MODULES_CONFIRMED"
};
function optionalModuleConfirmed(feature){
 const store=PORTAL_OPTIONAL_FLAGS[feature];
 return !store||window[store]?.[feature]===true;
}
function canAccessFeature(featureKey, context=""){
  let feature = String(featureKey || "").trim().toLowerCase();
  const profile = getProfile();
  // Super Admin nunca é concedido por perfil local ou módulo liberado.
  if(feature==="super-admin")return false;

  // Compatibilidade da tela Fretes MT:
  // o fretes2.js ainda valida "fretes" na inicialização, mas nesta página
  // a permissão correta é "fretes2". A conversão é limitada à rota Fretes2,
  // sem liberar o módulo Fretes GO para o perfil MT.
  const currentPath = String(window.location.pathname || "").toLowerCase();
  if(feature === "fretes" && currentPath.endsWith("/fretes2.html") && context!=="navigation"){
    feature = "fretes2";
  }

  const tenantSession=window.__PORTAL_TENANT_SESSION;
  if(tenantSession){
    // Pages are reused at /pages/<company-slug>/<module>.html.
    // The signed API session and backend role permissions remain authoritative.
    if(!/^\/pages\/[a-z][a-z0-9-]{2,63}\/[a-z0-9-]+\.html$/.test(currentPath))return false;
    if(window.__PORTAL_TENANT_EXPECTED &&
       tenantSession.transportadoraId!==window.__PORTAL_TENANT_EXPECTED)return false;
    if(feature==="super-admin"||feature==="fretes2")return false;
    const modules=Array.isArray(tenantSession.modules)?tenantSession.modules:[];
    const role=String(tenantSession.perfil||"").trim().toUpperCase();
    // Primeiro validar a matriz do perfil. No menu, aguardar ainda a
    // confirmação da API; não exigir essa confirmação DURANTE o próprio load.
    if(PORTAL_OPTIONAL_FLAGS[feature]){
      return modules.includes(feature) &&
        (context!=="navigation"||optionalModuleConfirmed(feature));
    }
    // PISO only gets the empty Home entrypoint and an enabled Piso 2.
    if(role==="PISO")return feature==="home" ||
      (feature==="piso2" && modules.includes("piso2"));
    if(feature==="home")return true;
    // Piso 1 and Piso 2 are independently granted by the Super Admin.
    // Never map piso2 to piso: that exposed both calculators with one checkbox.
    if(!modules.includes(feature))return false;
    // O Worker já reduziu session.modules ao cruzamento com a matriz do perfil.
    // Nenhum segundo array local pode ocultar um card autorizado no Super Admin.
    return true;
  }

  if(!novaFrotaModuleGranted(feature))return false;
  if(PORTAL_OPTIONAL_FLAGS[feature]){
    return isAuthedHome() &&
      (context!=="navigation"||optionalModuleConfirmed(feature));
  }
  // PISO cannot inherit global support, Piso 1 or other modules.
  if(profile==="PISO")return isAuthedHome() && feature==="piso2" && novaFrotaModuleGranted(feature);

  // A lista retornada pelo Worker já combina as liberações da empresa
  // com as caixas selecionadas no Super Admin para cada perfil.

  // Suporte também obedece à matriz do perfil e à liberação da empresa.
  if(novaFrotaModulesConfirmed){
    return isAuthedHome() && novaFrotaModuleGranted(feature);
  }
  const features = featuresForProfile(profile)
    .map(item => String(item || "").trim().toLowerCase());

  return features.includes(feature);
}

function canViewEstadias(){
  return canAccessFeature("estadias");
}

function canWriteEstadias(){
  return ESTADIAS_WRITE_PROFILES.includes(getProfile());
}

function canDeleteEstadias(){
  return ESTADIAS_DELETE_PROFILES.includes(getProfile());
}

function getEstadiasAccessMode(){
  if(!canViewEstadias()) return "DENIED";
  if(canWriteEstadias()) return "WRITE";
  return "READ";
}

function applyEstadiasAccessUI(){
  const mode = getEstadiasAccessMode();
  const readOnly = mode === "READ";

  document.body.classList.toggle("estadiasReadOnly", readOnly);
  document.body.dataset.estadiasAccess = mode.toLowerCase();

  document.querySelectorAll("[data-estadias-write]").forEach(element => {
    element.hidden = readOnly;
    element.disabled = readOnly;
  });

  document.querySelectorAll("[data-estadias-delete]").forEach(element => {
    const allowed = canDeleteEstadias();
    element.hidden = !allowed;
    element.disabled = !allowed;
  });

  return mode;
}

// =====================================================
// GUARDAS DE COMPATIBILIDADE
// =====================================================
function redirectToLogin(){
  // UI navigation hint only. The API still authenticates and authorizes by
  // the signed server session; changing this path never selects data access.
  let target="../pages/login.html";
  try{
    const path=sessionStorage.getItem("pf:tenant-login-path")||"";
    if(/^\/pages\/[a-z0-9-]{3,64}\/login\.html$/.test(path))target=path;
  }catch(_){}
  window.location.href=target;
}

function requireHomeAuth(){
  if(!isAuthedHome()){
    redirectToLogin();
    return false;
  }

  const state = getSelectedState();
  if(!state || !isStateAllowedForUser(state)){
    clearAuthCache();
    redirectToLogin();
    return false;
  }

  verifyPortalSession({ requireState:true });
  return true;
}

function requireFeatureAuth(featureKey, deniedMessage){
  if(requireHomeAuth() !== true){
    return false;
  }

  const key=String(featureKey||"").trim().toLowerCase();
  if(window.__PORTAL_TENANT_SESSION?.tenantMode!==true&&
     NOVA_MANAGED_FEATURES.has(key)&&!novaFrotaModulesConfirmed){
    alert("Não foi possível confirmar as liberações do Portal. Atualize a página e tente novamente.");
    window.location.href=window.portalTenantHref?.("home.html")||"../pages/home.html";
    return false;
  }
  if(!canAccessFeature(featureKey)){
    alert(deniedMessage || "Esta funcionalidade não está liberada para este perfil.");
    window.location.href = window.portalTenantHref?.("home.html") || "../pages/home.html";
    return false;
  }

  return true;
}

async function awaitPortalFeatureAuth(featureKey, deniedMessage){
  // Aguarda a sessão assinada e as liberações do Super Admin antes de negar o acesso.
  const session=window.portalAuthReady?await window.portalAuthReady:null;
  if(!session){
    redirectToLogin();
    return false;
  }
  return requireFeatureAuth(featureKey,deniedMessage);
}
function requireEstadiasAuth(){
  if(requireFeatureAuth(
    "estadias",
    "Controle de Estadias não liberado para este perfil."
  ) !== true){
    return false;
  }

  applyEstadiasAccessUI();
  return true;
}

function requireChamadosAuth(){
  return requireFeatureAuth(
    "chamados",
    "Central de Suporte não liberada para este perfil."
  );
}

function requirePisoAuth(){
  if(requireFeatureAuth(
    "piso",
    "Cálculo de Piso não liberado para este perfil."
  ) !== true){
    return false;
  }

  setAuth(KEY_PISO, true);
  return true;
}

function requirePiso2Auth(){
  if(requireFeatureAuth(
    "piso2",
    "Cálculo de Piso 2 não liberado para este perfil."
  ) !== true){
    return false;
  }

  setAuth(KEY_PISO2, true);
  return true;
}

function bindLogoutButton(){
  const button = document.querySelector("[data-logout]");
  if(!button) return;

  button.onclick = async () => {
    button.disabled = true;
    await logoutPortal();
    redirectToLogin();
  };
}

// =====================================================
// PORTAL GLOBAL NAV
// Menu superior compartilhado entre os módulos do Portal.
// Os itens são filtrados pelas mesmas permissões usadas na Home.
// =====================================================
const PORTAL_NAV_ITEMS = [
  {
    key:"home",
    label:"Home",
    href:"./home.html",
    always:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/></svg>'
  },
  {
    key:"super-admin",
    label:"Super Admin",
    feature:"super-admin",
    href:"/pages/super-admin.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 20 6v6c0 5-3.6 8.4-8 10-4.4-1.6-8-5-8-10V6Z"/><path d="m9 12 2 2 4-4"/></svg>'
  },
  {
    key:"piso",
    label:"Cálculo Piso",
    feature:"piso",
    href:"./calculo-piso.html",
    paths:["calculo-piso.html"],
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 2 6-7"/></svg>'
  },
  {
    key:"piso2",
    label:"Piso ANTT",
    feature:"piso2",
    href:"./calculo-antt.html",
    paths:["calculo-antt.html","calculo-antt2.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 2 6-7"/><circle cx="19" cy="5" r="2"/></svg>'
  },
  {
    key:"fretes",
    label:"Fretes",
    feature:"fretes",
    href:"./fretes.html",
    paths:["fretes.html"],
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h11v10H3zM14 10h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg>'
  },
  {
    key:"fretes2",
    label:"Fretes MT",
    feature:"fretes2",
    href:"./fretes2.html",
    paths:["fretes2.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h11v10H3zM14 10h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg>'
  },
  {
    key:"monitoramento",
    label:"Monitoramento",
    feature:"monitoramento",
    href:"./monitoramento.html",
    paths:["monitoramento.html"],
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10l9-7 9 7v10H3z"/><circle cx="12" cy="12" r="3"/><path d="M12 15v3"/></svg>'
  },
  {
    key:"controle",
    label:"Controle Embarque",
    feature:"controle",
    href:"./controle.html",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7"/><path d="M3 20h18"/></svg>'
  },
  {
    key:"ordem",
    label:"Ordem Carregamento",
    feature:"ordem",
    href:"./ordem.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h10l3 3v15H6z"/><path d="M16 3v4h4M9 11h7M9 15h7M9 19h5"/></svg>'
  },
  {
    key:"leitura-documentos",
    label:"Leitura OCR",
    feature:"leitura-documentos",
    href:"./leitura-documentos.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h9l5 5v13H5zM14 3v5h5M8 12h8M8 16h6"/><path d="M2 9v6M22 9v6"/></svg>'
  },
  {
    key:"share",
    label:"Share Clientes",
    feature:"share",
    href:"./share-clientes.html",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-4 2-7 5-7s5 3 5 7M14 14c4-.8 7 1.7 7 6"/></svg>'
  },
  {
    key:"divulgacao",
    label:"Divulgação",
    feature:"divulgacao",
    href:"./divulgacao.html",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13V9l12-5v14L4 13Z"/><path d="M16 8h3a2 2 0 0 1 0 4h-3M6 13l1 6h4l-2-5"/></svg>'
  },
  {
    key:"bi",
    label:"BI Operacional",
    feature:"bi",
    href:"./bi.html",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20V10h3v10M11 20V4h3v16M17 20v-7h3v7M3 20h19"/></svg>'
  },
  {
    key:"funcionarios",
    label:"Funcionários",
    feature:"funcionarios",
    href:"./funcionarios.html",
    paths:["funcionarios.html","funcionarios-cadastro.html","funcionarios-lancamentos.html","funcionarios-tabela.html","funcionarios-comissoes.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2"/><circle cx="18" cy="9" r="2.4"/><path d="M16 15c3 0 5 2 5 5"/></svg>'
  },
  {
    key:"administrativo",
    label:"Administrativo",
    feature:"administrativo",
    href:"./administrativo.html",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19 13.5v-3l-2-.7-.7-1.7.9-1.9-2.1-2.1-1.9.9-1.7-.7L10.5 2h-3l-.7 2-1.7.7-1.9-.9L1.1 5.9l.9 1.9-.7 1.7-2 .7v3l2 .7.7 1.7-.9 1.9 2.1 2.1 1.9-.9 1.7.7.7 2h3l.7-2 1.7-.7 1.9.9 2.1-2.1-.9-1.9.7-1.7 2-.7Z" transform="translate(1.5 0) scale(.85)"/></svg>'
  },
  {
    key:"cadastro-solicitacoes",
    label:"Solic. Cadastros",
    feature:"cadastro-solicitacoes",
    href:"./cadastro-solicitacoes.html",
    paths:["cadastro-solicitacoes.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h4"/></svg>'
  },
  {
    key:"execucao-cadastros",
    label:"Exec. Cadastros",
    feature:"execucao-cadastros",
    href:"./execucao-cadastros.html",
    paths:["execucao-cadastros.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8 9l2 2 4-4M8 16h9M16 9h2"/></svg>'
  },
  {
    key:"solicitacao-troca-notas",
    label:"Solic. Notas",
    feature:"solicitacao-troca-notas",
    href:"./solicitacao-troca-notas.html",
    paths:["solicitacao-troca-notas.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h12l3 3v15H5zM8 11h8M8 15h8"/><path d="m14 6 3 3 3-3"/></svg>'
  },
  {
    key:"execucao-troca-notas",
    label:"Exec. Notas",
    feature:"execucao-troca-notas",
    href:"./execucao-troca-notas.html",
    paths:["execucao-troca-notas.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 10l2 2 4-4M8 16h8"/></svg>'
  },
  {
    key:"solicitacao-pedidos",
    label:"Solic. Pedidos",
    feature:"solicitacao-pedidos",
    href:"./solicitacao-pedidos.html",
    paths:["solicitacao-pedidos.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8 9h9M8 13h9M8 17h6"/></svg>'
  },
  {
    key:"execucao-pedidos",
    label:"Exec. Pedidos",
    feature:"execucao-pedidos",
    href:"./execucao-pedidos.html",
    paths:["execucao-pedidos.html"],
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8 10l2 2 4-4M8 17h9"/></svg>'
  },
  {
    key:"cadastros",
    label:"Cadastro",
    feature:"cadastros",
    href:"./cadastros.html",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>'
  },
  {
    key:"relatorio",
    label:"Relatório",
    feature:"relatorio",
    href:"./relatorio.html",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l3 3v15H6z"/><path d="M15 3v4h4M9 11h6M9 15h6"/></svg>'
  },
  {
    key:"estadias",
    label:"Estadia",
    feature:"estadias",
    href:"./estadias.html",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>'
  },
  {
    key:"fretes-mercado",
    label:"Fretes Mercado",
    feature:"fretes-mercado",
    href:"./fretes-mercado.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10h4v10M10 20V6h4v14M16 20V3h4v17"/><path d="M3 20h18"/></svg>'
  },
  {
    key:"custo-frota",
    label:"Cálculo Frota",
    feature:"custo-frota",
    href:"./custo-frota-pesada.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17h16M6 17l2-7h8l2 7"/><circle cx="8" cy="18" r="2"/><circle cx="16" cy="18" r="2"/></svg>'
  },
  {
    key:"custo-filial",
    label:"Resultado Filial",
    feature:"custo-filial",
    href:"./custo-filial.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V9l8-5 8 5v11"/><path d="M8 20v-6h8v6M8 10h.01M12 10h.01M16 10h.01"/></svg>'
  },
  {
    key:"patrimonio",
    label:"Patrimônio",
    feature:"patrimonio",
    href:"./patrimonio-br.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V8l7-4 7 4v13"/><path d="M9 12h6M9 16h6"/></svg>'
  },
  {
    key:"embarques",
    label:"Embarques",
    feature:"embarques",
    href:"./embarques.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z"/><path d="M4 9h16M8 5v14M15 12h3"/></svg>'
  },
  {
    key:"chamados",
    label:"Suporte",
    feature:"chamados",
    href:"./chamados.html",
    secondary:true,
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13v-1a8 8 0 0 1 16 0v1"/><path d="M4 13a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2v-2ZM20 13a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2v-2Z"/></svg>'
  }
];

// Freight base links live in the overflow menu only for independent tenants.
// Nova Frota keeps the original global navigation unchanged.
function ensureTenantFreightNavItems(){
  // Carregar as bases DEPOIS que a sessão assinada terminar de carregar.
  // Antes, alguns módulos de Fretes por Estado sumiam ao trocar de página.
  if(window.__PORTAL_TENANT_SESSION?.tenantMode!==true)return;
  const existing=new Set(PORTAL_NAV_ITEMS.map(item=>item.key));
  for(const uf of ["GO","MT","SP","MS","BA","PR","SC","RO","TO","MA","AC","AL","AP","AM","CE","DF","ES","MG","PA","PB","PE","PI","RJ","RN","RS","RR","SE"]){
    if(existing.has("fretes-"+uf.toLowerCase()))continue;
    const key="fretes-"+uf.toLowerCase();
    PORTAL_NAV_ITEMS.push({
      key,label:"Fretes "+uf,feature:key,
      href:"./fretes-"+uf+".html",
      paths:["fretes-"+uf.toLowerCase()+".html"],
      secondary:true,
      icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h11v10H3zM14 10h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg>'
    });
  }
}

// Os nomes e acessos vêm da sessão assinada; os itens legados acima fornecem
// apenas ícones, rótulos e aliases. Módulos novos que seguem a convenção
// modulo-chave -> modulo-chave.html entram automaticamente na barra.
function portalGrantedModuleKeys(){
 const session=window.__PORTAL_TENANT_SESSION;
 if(session?.tenantMode===true)
  return Array.isArray(session.modules)?session.modules:[];
 return novaFrotaModulesConfirmed?[...novaFrotaEnabledModules]:[];
}
function portalGeneratedNavLabel(key){
 if(/^fretes-[a-z]{2}$/.test(key))return "Fretes "+key.slice(-2).toUpperCase();
 return key.split("-").map(word=>word.length<=2?word.toUpperCase():
  word.charAt(0).toUpperCase()+word.slice(1)).join(" ");
}
function ensurePortalAuthorizedNavItems(){
 const existing=new Set(PORTAL_NAV_ITEMS.flatMap(item=>
  [item.key,...(Array.isArray(item.feature)?item.feature:[item.feature])].filter(Boolean)));
 for(const feature of portalGrantedModuleKeys()){
  if(typeof feature!=="string"||!/^[a-z][a-z0-9-]{2,63}$/.test(feature)||
     feature==="super-admin"||existing.has(feature))continue;
  // Esses módulos são exclusivos da Nova Frota. Somente a API pode liberá-los
  // e a página canônica só deve ser construída para um slug seguro.
  if(!canAccessFeature(feature,"navigation"))continue;
  const file=feature+".html";
  PORTAL_NAV_ITEMS.push({
   key:feature,feature,label:portalGeneratedNavLabel(feature),
   href:"./"+file,paths:[file],secondary:true,
   icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h5"/></svg>'
  });
  existing.add(feature);
 }
}

function injectPortalNavStyles(){
  if(document.getElementById("nfGlobalNavStyle")) return;

  const style = document.createElement("style");
  style.id = "nfGlobalNavStyle";
  style.textContent = `
    .nf-global-nav{
      flex:1 1 auto;
      min-width:0;
      height:62px;
      display:flex;
      align-items:stretch;
      justify-content:center;
      gap:0;
      overflow-x:hidden;
      overflow-y:hidden;
      scrollbar-width:none;
      -ms-overflow-style:none;
      position:relative;
      z-index:80;
      margin:0 12px;
      background:linear-gradient(90deg,rgba(4,22,47,.94),rgba(7,31,62,.94) 55%,rgba(4,22,47,.94));
      border:1px solid rgba(67,139,210,.12);
      border-radius:12px;
      box-shadow:inset 0 -1px 0 rgba(255,255,255,.025);
    }
    .nf-global-nav::-webkit-scrollbar{display:none}
    .nf-global-nav-item{
      position:relative;
      flex:0 0 auto;
      min-width:78px;
      height:62px;
      padding:7px 11px 6px;
      box-sizing:border-box;
      display:flex;
      flex-direction:column;
      align-items:center;
      justify-content:center;
      gap:4px;
      color:#d6e7fb!important;
      text-decoration:none!important;
      border-left:1px solid rgba(255,255,255,.035);
      border-right:1px solid rgba(255,255,255,.02);
      background:transparent;
      font-family:Inter,Arial,sans-serif;
      transition:background .2s ease,color .2s ease,transform .2s ease;
      white-space:nowrap;
    }
    .nf-global-nav-item svg{
      width:20px;
      height:20px;
      fill:none;
      stroke:currentColor;
      stroke-width:1.8;
      stroke-linecap:round;
      stroke-linejoin:round;
      opacity:.95;
      transition:filter .2s ease,transform .2s ease;
    }
    .nf-global-nav-item span{
      font-size:10px;
      line-height:1;
      font-weight:800;
      letter-spacing:-.01em;
    }
    .nf-global-nav-item::after{
      content:"";
      position:absolute;
      left:11px;
      right:11px;
      bottom:2px;
      height:2px;
      border-radius:999px;
      background:#42b9ff;
      box-shadow:
        0 0 4px #42b9ff,
        0 0 10px #168fff,
        0 0 20px rgba(0,153,255,.92),
        0 -3px 18px rgba(61,177,255,.38);
      transform:scaleX(0);
      transform-origin:center;
      opacity:0;
      transition:transform .18s ease,opacity .18s ease;
    }
    .nf-global-nav-item:hover,
    .nf-global-nav-item:focus-visible{
      color:#fff!important;
      background:linear-gradient(180deg,rgba(14,83,154,.14),rgba(14,115,215,.09));
      outline:none;
    }
    .nf-global-nav-item:hover::after,
    .nf-global-nav-item:focus-visible::after,
    .nf-global-nav-item.active::after{
      transform:scaleX(1);
      opacity:1;
    }
    .nf-global-nav-item:hover svg,
    .nf-global-nav-item:focus-visible svg,
    .nf-global-nav-item.active svg{
      filter:drop-shadow(0 0 5px rgba(56,189,248,.95));
      transform:translateY(-1px);
    }
    .nf-global-nav-item.active{
      color:#fff!important;
      background:linear-gradient(180deg,rgba(18,85,157,.2),rgba(8,73,143,.12));
    }

    /* O menu entra dentro do cabeçalho que a página já possui. */
    .topbar-inner.nf-global-nav-host,
    .nf-topbar-inner.nf-global-nav-host,
    .fleet-topbar-inner.nf-global-nav-host{
      display:flex!important;
      align-items:center!important;
      min-width:0;
    }
    header.topbar.nf-global-nav-host,
    header.portal-header.nf-global-nav-host{
      display:flex!important;
      align-items:center!important;
      min-width:0;
    }
    .nf-global-nav-host > .nf-global-nav{min-width:240px}

    .nf-global-nav-more-button{
      position:relative;
      flex:0 0 48px;
      width:48px;
      height:48px;
      margin-left:2px;
      align-self:center;
      display:inline-flex;
      align-items:center;
      justify-content:center;
      border:1px solid rgba(90,146,205,.2);
      border-radius:12px;
      background:linear-gradient(180deg,rgba(8,34,68,.96),rgba(4,22,47,.96));
      color:#d9ecff;
      cursor:pointer;
      box-shadow:inset 0 -1px 0 rgba(255,255,255,.03);
      transition:border-color .18s ease,box-shadow .18s ease,transform .18s ease;
      z-index:85;
    }
    .nf-global-nav-more-button[hidden]{display:none!important}
    .nf-global-nav-more-button:hover,
    .nf-global-nav-more-button:focus-visible{
      color:#fff;
      border-color:rgba(66,185,255,.72);
      box-shadow:0 0 8px rgba(66,185,255,.3),0 0 22px rgba(22,143,255,.18);
      transform:translateY(-1px);
      outline:none;
    }
    .nf-global-nav-more-button::after{
      content:"";
      position:absolute;
      left:9px;
      right:9px;
      bottom:2px;
      height:2px;
      border-radius:999px;
      background:#42b9ff;
      box-shadow:0 0 4px #42b9ff,0 0 10px #168fff,0 0 20px rgba(0,153,255,.92);
      opacity:.9;
    }
    .nf-global-nav-more-button svg{
      width:23px;
      height:23px;
      fill:none;
      stroke:currentColor;
      stroke-width:2;
      stroke-linecap:round;
    }
    .nf-global-nav-more-count[hidden]{display:none!important}
    .nf-global-nav-more-count{
      position:absolute;
      top:-5px;
      right:-5px;
      min-width:18px;
      height:18px;
      padding:0 4px;
      box-sizing:border-box;
      display:flex;
      align-items:center;
      justify-content:center;
      border-radius:999px;
      background:#168fff;
      color:#fff;
      font:800 10px/1 Inter,Arial,sans-serif;
      box-shadow:0 0 0 2px #071a35,0 0 9px rgba(22,143,255,.7);
    }

    .nf-global-nav-backdrop{
      position:fixed;
      inset:0;
      z-index:10020;
      background:rgba(1,9,21,.48);
      backdrop-filter:blur(2px);
      opacity:0;
      visibility:hidden;
      transition:opacity .2s ease,visibility .2s ease;
    }
    .nf-global-nav-backdrop.open{
      opacity:1;
      visibility:visible;
    }
    .nf-global-nav-drawer{
      position:fixed;
      top:0;
      right:0;
      z-index:10030;
      width:min(360px,88vw);
      height:100dvh;
      box-sizing:border-box;
      display:flex;
      flex-direction:column;
      background:linear-gradient(180deg,#071a35 0%,#06152b 48%,#041126 100%);
      border-left:1px solid rgba(77,157,231,.28);
      box-shadow:-20px 0 55px rgba(0,0,0,.4);
      transform:translateX(104%);
      transition:transform .24s cubic-bezier(.2,.8,.2,1);
      color:#eef7ff;
      font-family:Inter,Arial,sans-serif;
    }
    .nf-global-nav-drawer.open{transform:translateX(0)}
    .nf-global-nav-drawer-head{
      min-height:76px;
      padding:16px 16px 13px 20px;
      box-sizing:border-box;
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:12px;
      border-bottom:1px solid rgba(90,146,205,.18);
    }
    .nf-global-nav-drawer-title strong{
      display:block;
      font-size:18px;
      line-height:1.1;
      font-weight:900;
    }
    .nf-global-nav-drawer-title span{
      display:block;
      margin-top:4px;
      color:#8eabc7;
      font-size:11px;
      line-height:1.2;
    }
    .nf-global-nav-drawer-close{
      width:38px;
      height:38px;
      flex:0 0 38px;
      display:grid;
      place-items:center;
      border:1px solid rgba(102,157,210,.24);
      border-radius:10px;
      background:rgba(255,255,255,.035);
      color:#fff;
      font-size:23px;
      line-height:1;
      cursor:pointer;
    }
    .nf-global-nav-drawer-list{
      flex:1;
      min-height:0;
      overflow:auto;
      padding:12px;
      scrollbar-width:thin;
      scrollbar-color:#1f6fb8 transparent;
    }
    .nf-global-nav-drawer-item{
      position:relative;
      width:100%;
      min-height:58px;
      box-sizing:border-box;
      display:flex;
      align-items:center;
      gap:13px;
      padding:10px 14px;
      margin-bottom:6px;
      border:1px solid rgba(80,137,193,.14);
      border-radius:12px;
      background:rgba(255,255,255,.025);
      color:#dcecff!important;
      text-decoration:none!important;
      overflow:hidden;
      transition:background .18s ease,border-color .18s ease,transform .18s ease;
    }
    .nf-global-nav-drawer-item::after{
      content:"";
      position:absolute;
      left:14px;
      right:14px;
      bottom:0;
      height:2px;
      border-radius:999px;
      background:#42b9ff;
      box-shadow:0 0 5px #42b9ff,0 0 14px #168fff;
      transform:scaleX(0);
      opacity:0;
      transition:transform .18s ease,opacity .18s ease;
    }
    .nf-global-nav-drawer-item:hover,
    .nf-global-nav-drawer-item:focus-visible{
      background:rgba(20,100,181,.15);
      border-color:rgba(66,185,255,.36);
      transform:translateX(-2px);
      outline:none;
    }
    .nf-global-nav-drawer-item:hover::after,
    .nf-global-nav-drawer-item:focus-visible::after,
    .nf-global-nav-drawer-item.active::after{
      transform:scaleX(1);
      opacity:1;
    }
    .nf-global-nav-drawer-item svg{
      width:24px;
      height:24px;
      flex:0 0 24px;
      fill:none;
      stroke:#8fd1ff;
      stroke-width:1.8;
      stroke-linecap:round;
      stroke-linejoin:round;
    }
    .nf-global-nav-drawer-item-text{
      min-width:0;
      display:flex;
      flex-direction:column;
      gap:3px;
    }
    .nf-global-nav-drawer-item-text strong{
      color:#fff;
      font-size:13px;
      line-height:1.15;
      font-weight:850;
    }
    .nf-global-nav-drawer-item-text span{
      color:#7898b8;
      font-size:10px;
      line-height:1.1;
    }
    .nf-global-nav-item.nf-nav-overflow-hidden{display:none!important}

    /* Barra autônoma para páginas antigas que não tinham cabeçalho padrão. */
    /* Na Ordem de Carregamento, body é flex na horizontal por padrão.
       O menu compartilhado deve ficar acima do formulário, nunca ao lado. */
    body.nf-global-order-shell{flex-direction:column!important}
    body.nf-global-order-shell > main{width:100%;min-width:0}
    .nf-global-nav-standalone{
      position:sticky;
      top:0;
      z-index:9999;
      width:100%;
      height:66px;
      box-sizing:border-box;
      display:flex;
      align-items:center;
      gap:12px;
      padding:0 14px;
      background:linear-gradient(90deg,#06152b,#071a35 62%,#06152b);
      border-bottom:1px solid rgba(90,146,205,.22);
      box-shadow:0 8px 24px rgba(2,12,27,.16);
    }
    .nf-global-nav-standalone-brand{
      flex:0 0 150px;
      min-width:150px;
      height:54px;
      display:flex;
      align-items:center;
      justify-content:center;
      text-decoration:none;
    }
    .nf-global-nav-standalone-brand img{
      display:block;
      width:142px;
      max-height:42px;
      object-fit:contain;
    }
    .nf-global-nav-settings,
    .nf-global-nav-logout{
      position:relative;
      flex:0 0 46px;
      width:46px;
      height:46px;
      display:grid;
      place-items:center;
      border:1px solid rgba(90,146,205,.22);
      border-radius:12px;
      background:linear-gradient(180deg,rgba(8,34,68,.96),rgba(4,22,47,.96));
      color:#d9ecff;
      font-size:18px;
      cursor:pointer;
      transition:border-color .18s ease,box-shadow .18s ease,transform .18s ease;
    }
    .nf-global-nav-settings:hover,
    .nf-global-nav-settings:focus-visible,
    .nf-global-nav-logout:hover,
    .nf-global-nav-logout:focus-visible{
      color:#fff;
      border-color:rgba(66,185,255,.72);
      box-shadow:0 0 8px rgba(66,185,255,.3),0 0 22px rgba(22,143,255,.18);
      transform:translateY(-1px);
      outline:none;
    }

    /* A barra global é única. Cabeçalhos antigos viram apenas ferramentas do módulo. */
    .nf-global-legacy-hidden{display:none!important}
    .nf-global-module-tools{
      min-height:0!important;
      height:auto!important;
      margin:10px auto 0!important;
      padding:8px 14px!important;
      box-sizing:border-box!important;
      background:#fff!important;
      border:1px solid #dbe5f0!important;
      border-radius:14px!important;
      box-shadow:0 6px 18px rgba(15,42,72,.06)!important;
    }
    .nf-global-module-tools .brandText,
    .nf-global-module-tools .userMini,
    .nf-global-module-tools [data-logout],
    .nf-global-module-tools #btnLogout,
    .nf-global-module-tools #btnHome,
    .nf-global-module-tools .home,
    .nf-global-module-tools a[href$="home.html"],
    .nf-global-module-tools a[href="./home.html"],
    .nf-global-module-tools .brand > img,
    .nf-global-module-tools .brandArea > img,
    .nf-global-module-tools .fleet-brand > img{
      display:none!important;
    }
    .nf-global-module-tools .brand,
    .nf-global-module-tools .brandArea,
    .nf-global-module-tools .fleet-brand{
      display:flex!important;
      align-items:center!important;
      min-width:0!important;
      gap:10px!important;
    }
    .nf-global-module-tools,
    .nf-global-module-tools .topbar-inner,
    .nf-global-module-tools .nf-topbar-inner,
    .nf-global-module-tools .fleet-topbar-inner{
      justify-content:flex-end!important;
      gap:8px!important;
    }
    body.nf-standard-shell .app,
    body.nf-standard-shell .page,
    body.nf-standard-shell .container,
    body.nf-standard-shell .pageBI{
      position:relative;
    }

    @media(max-width:1450px){
      .nf-global-nav-item{min-width:62px;padding-left:8px;padding-right:8px}
      .nf-global-nav-item span{font-size:9px}
    }
    @media(max-width:1180px){
      .nf-global-nav{justify-content:flex-start}
      .nf-global-nav-item{min-width:48px}
      .nf-global-nav-item span{display:none}
      .nf-global-nav-item svg{width:21px;height:21px}
    }
    @media(max-width:760px){
      .nf-global-nav{height:54px;margin:0 5px}
      .nf-global-nav-item{height:54px;min-width:44px}
      .nf-global-nav-standalone{height:58px;padding:0 8px;gap:6px}
      .nf-global-nav-standalone-brand{flex-basis:108px;min-width:108px;height:48px}
      .nf-global-nav-standalone-brand img{width:105px}
      .nf-global-nav-settings,.nf-global-nav-logout{width:42px;height:42px;flex-basis:42px}
    }
    /* Barra superior e gavetas nunca entram nas vias impressas. */
    @media print{
      .nf-global-nav-standalone,
      .nf-global-nav-drawer,
      .nf-global-nav-backdrop{display:none!important}
    }
  `;

  document.head.appendChild(style);
}

function portalNavCurrentFile(){
  return String(window.location.pathname || "")
    .split("/")
    .pop()
    .toLowerCase();
}

let portalSuperAdminNavVerified=false;
async function verifyPortalSuperAdminNav(session){
 portalSuperAdminNavVerified=false;
 if(!session||!isAuthedHome())return;
 if(session.tenantMode===true){
  portalSuperAdminNavVerified=session.ownerSupport===true;
 }else{
  try{
   const response=await fetch("https://api.portalfrete.net.br/v1/super-admin/me",{
    method:"GET",credentials:"include",cache:"no-store",headers:{Accept:"application/json"}
   });
   if(response.ok){
    const data=await response.json();
    portalSuperAdminNavVerified=data?.superAdmin===true&&
     String(data.usuario||"").trim().toUpperCase()===String(session.usuario||"").trim().toUpperCase();
   }
  }catch(_){}
 }
}
function portalNavAllowed(item){
  if(item.always) return isAuthedHome();
  if(item.key==="super-admin")return portalSuperAdminNavVerified;
  // Bases Fretes por Estado pertencem SOMENTE aos tenants; nunca misturar
  // itens residuais numa troca de sessão com a Home principal da Nova Frota.
  if(/^fretes-[a-z]{2}$/.test(item.key) &&
     window.__PORTAL_TENANT_SESSION?.tenantMode!==true)return false;
  // RH existe somente na Nova Frota; autorização individual vem da matriz
  // do perfil, nunca de ADMINISTRADOR fixo.
  if(item.key==="funcionarios"){
    return window.__PORTAL_TENANT_SESSION?.tenantMode!==true &&
      canAccessFeature("funcionarios","navigation");
  }
  const features = Array.isArray(item.feature) ? item.feature : [item.feature];
  return features.filter(Boolean).some(feature => canAccessFeature(feature,"navigation"));
}

function portalNavHref(item){
  const href=typeof item.href === "function" ? item.href() : item.href;
  if(typeof href==="string" && /^\.\/[a-zA-Z0-9-]+\.html$/.test(href)){
    return window.portalTenantHref?.(href.slice(2)) || href;
  }
  return href;
}

function portalNavIsActive(item){
  const file = portalNavCurrentFile();
  const paths = item.paths || [String(portalNavHref(item) || "").split("/").pop().toLowerCase()];
  return paths.map(path => String(path || "").toLowerCase()).includes(file);
}

function createPortalGlobalNav(){
  const nav = document.createElement("nav");
  nav.className = "nf-global-nav";
  nav.id = "nfGlobalNav";
  nav.setAttribute("aria-label","Navegação principal do Portal");
  return nav;
}

function syncPortalNavLinks(nav){
  ensureTenantFreightNavItems();
  ensurePortalAuthorizedNavItems();
  const allowed = PORTAL_NAV_ITEMS.filter(portalNavAllowed);
  const allowedKeys = new Set(allowed.map(item => item.key));
  const existing = new Map();
  let changed = false;
  for(const link of Array.from(nav.children)){
    if(!allowedKeys.has(link.dataset.navKey)){
      link.remove();
      changed = true;
    }else existing.set(link.dataset.navKey, link);
  }
  for(let i=0;i<allowed.length;i++){
    const item = allowed[i];
    const href = portalNavHref(item);
    const active = portalNavIsActive(item);
    let link = existing.get(item.key);
    const isNew = !link;
    if(isNew){
      link = document.createElement("a");
      link.className = "nf-global-nav-item";
      link.dataset.navKey = item.key;
      link.dataset.secondary = item.secondary ? "1" : "0";
      link.innerHTML = `${item.icon}<span>${item.label}</span>`;
    }
    if(isNew || link.getAttribute("href")!==href || link.title!==item.label || link.classList.contains("active")!==active){
      link.href = href;
      link.title = item.label;
      link.setAttribute("aria-label",item.label);
      link.classList.toggle("active",active);
      changed = true;
    }
    if(isNew){
      // Inserir só o ícone novo, sem reordenar os favoritos já posicionados.
      const next = allowed.slice(i+1).map(entry=>existing.get(entry.key)).find(el=>el && !el.classList.contains("nf-adv-favorite"));
      nav.insertBefore(link,next || null);
      existing.set(item.key,link);
    }
  }
  return changed;
}

function createPortalNavMoreButton(){
  const button = document.createElement("button");
  button.type = "button";
  button.id = "nfGlobalNavMore";
  button.className = "nf-global-nav-more-button";
  button.hidden = true;
  button.title = "Todos os módulos";
  button.setAttribute("aria-label","Abrir lista de todos os módulos liberados");
  button.setAttribute("aria-expanded","false");
  button.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 7h14M5 12h14M5 17h14"></path>
    </svg>
    <span class="nf-global-nav-more-count" id="nfGlobalNavMoreCount">0</span>
  `;
  return button;
}

function closePortalNavDrawer(){
  document.getElementById("nfGlobalNavDrawer")?.classList.remove("open");
  document.getElementById("nfGlobalNavBackdrop")?.classList.remove("open");
  const button = document.getElementById("nfGlobalNavMore");
  button?.setAttribute("aria-expanded","false");
  document.body?.classList.remove("nf-nav-drawer-open");
}

function openPortalNavDrawer(){
  const drawer = document.getElementById("nfGlobalNavDrawer");
  const backdrop = document.getElementById("nfGlobalNavBackdrop");
  const button = document.getElementById("nfGlobalNavMore");
  if(!drawer || !backdrop || !button || button.hidden) return;

  drawer.classList.add("open");
  backdrop.classList.add("open");
  button.setAttribute("aria-expanded","true");
  document.body?.classList.add("nf-nav-drawer-open");
}

function ensurePortalNavDrawer(){
  document.getElementById("nfGlobalNavDrawer")?.remove();
  document.getElementById("nfGlobalNavBackdrop")?.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "nfGlobalNavBackdrop";
  backdrop.className = "nf-global-nav-backdrop";
  backdrop.addEventListener("click", closePortalNavDrawer);

  const drawer = document.createElement("aside");
  drawer.id = "nfGlobalNavDrawer";
  drawer.className = "nf-global-nav-drawer";
  drawer.setAttribute("aria-label","Mais módulos do Portal");
  drawer.innerHTML = `
    <div class="nf-global-nav-drawer-head">
      <div class="nf-global-nav-drawer-title">
        <strong>Todos os módulos</strong>
        <span>Acessos liberados para o seu perfil</span>
      </div>
      <button class="nf-global-nav-drawer-close" type="button" aria-label="Fechar menu">×</button>
    </div>
    <nav class="nf-global-nav-drawer-list" id="nfGlobalNavDrawerList"></nav>
  `;

  drawer.querySelector(".nf-global-nav-drawer-close")?.addEventListener("click", closePortalNavDrawer);

  document.body.appendChild(backdrop);
  document.body.appendChild(drawer);

  return drawer;
}

function populatePortalNavDrawer(hiddenItems){
  const list = document.getElementById("nfGlobalNavDrawerList");
  if(!list) return;
  const signature = JSON.stringify(hiddenItems.map(link=>[
    link.dataset.navKey,link.href,link.title,link.classList.contains("active")
  ]));
  if(list.dataset.navSignature===signature) return;
  list.dataset.navSignature=signature;
  list.innerHTML = "";

  hiddenItems.forEach(link => {
    const item = document.createElement("a");
    item.className = "nf-global-nav-drawer-item";
    if(link.classList.contains("active")) item.classList.add("active");
    item.href = link.href;
    item.title = link.title || "";
    item.innerHTML = `
      ${link.querySelector("svg")?.outerHTML || ""}
      <span class="nf-global-nav-drawer-item-text">
        <strong>${link.querySelector("span")?.textContent || link.title || "Módulo"}</strong>
        <span>Abrir módulo</span>
      </span>
    `;
    item.addEventListener("click", closePortalNavDrawer);
    list.appendChild(item);
  });
}

function syncPortalNavOverflow(){
  const nav = document.getElementById("nfGlobalNav");
  const more = document.getElementById("nfGlobalNavMore");
  if(!nav || !more) return;

  const items=Array.from(nav.querySelectorAll(".nf-global-nav-item"));
  items.forEach(item=>item.classList.remove("nf-nav-overflow-hidden"));

  // O botão Todos os módulos é permanente. Mesmo se alguma largura estiver
  // incorreta (mobile, fontes carregando, zoom), NENHUM acesso liberado se perde.
  more.hidden=false;
  const count=document.getElementById("nfGlobalNavMoreCount");
  const space=nav.clientWidth;
  let used=items.reduce((total,item)=>total+item.getBoundingClientRect().width,0);

  if(space>0 && used>space+2){
    // Manter primeiro o módulo atual e os acessos principais.
    // Esconder ícones secundários ou do fim da barra quando não couberem.
    const secondary=items.filter(item=>item.dataset.secondary==="1"&&!item.classList.contains("active")).reverse();
    const regular=items.filter(item=>item.dataset.secondary!=="1"&&item.dataset.navKey!=="home"&&!item.classList.contains("active")).reverse();
    const home=items.filter(item=>item.dataset.navKey==="home"&&!item.classList.contains("active"));
    for(const item of [...secondary,...regular,...home]){
      if(used<=space+2)break;
      const width=item.getBoundingClientRect().width;
      if(width<=0)continue;
      item.classList.add("nf-nav-overflow-hidden");
      used-=width;
    }
  }

  const hidden=items.filter(item=>item.classList.contains("nf-nav-overflow-hidden"));
  if(count){
    if(count.textContent!==String(hidden.length))count.textContent=String(hidden.length);
    count.hidden=hidden.length===0;
  }
  // Exibir a LISTA COMPLETA no menu, não apenas os ícones cortados.
  // Garante acesso a todos os módulos liberados em qualquer tela ou largura.
  populatePortalNavDrawer(items);
}

let portalNavResizeFrame = 0;
function schedulePortalNavOverflow(){
  cancelAnimationFrame(portalNavResizeFrame);
  portalNavResizeFrame = requestAnimationFrame(() => {
    syncPortalNavOverflow();
  });
}

function findPortalNavHost(){
  const selectors = [
    ".nf-topbar-inner",
    ".topbar-inner",
    ".fleet-topbar-inner",
    "header.portal-header",
    "header.topbar"
  ];

  for(const selector of selectors){
    const host = document.querySelector(selector);
    if(host) return host;
  }

  return null;
}

function insertPortalNavIntoHost(host, nav, more){
  host.classList.add("nf-global-nav-host");

  const preferredRight = host.querySelector(
    ".actions,.topRight,.topActions,.userbox,.account,.fleet-logout,.nf-solic-wrap,.nf-actions"
  );

  if(preferredRight){
    host.insertBefore(nav, preferredRight);
    host.insertBefore(more, preferredRight);
    return;
  }

  if(host.children.length > 1){
    host.insertBefore(nav, host.lastElementChild);
    host.insertBefore(more, host.lastElementChild);
    return;
  }

  host.appendChild(nav);
  host.appendChild(more);
}

function normalizeLegacyPortalChrome(){
  document.body?.classList.add("nf-standard-shell");

  const candidates = Array.from(document.querySelectorAll(
    "body > .topbar, body > header.topbar, body > .portal-header, body > .fleet-topbar, main.app > header.topbar, .app > header.topbar"
  ));

  candidates.forEach((bar) => {
    if(bar.closest(".nf-global-nav-standalone")) return;

    const usefulControls = Array.from(
      bar.querySelectorAll("button,select,input,a")
    ).filter((el) => {
      if(el.matches("[data-logout],#btnLogout,#btnHome,.home,.burger,.back,.fleet-home")) return false;
      if(el.matches('a[href="./home.html"],a[href$="/home.html"],a[href$="home.html"]')) return false;
      if(el.closest(".userMini,.userBox,.account")) return false;
      return true;
    });

    const hasModuleTitle = Boolean(
      bar.querySelector(".titlebar,h1,h2,.stateChip,.syncStatus,#sync")
    );

    if(!usefulControls.length && !hasModuleTitle){
      bar.classList.add("nf-global-legacy-hidden");
      return;
    }

    bar.classList.add("nf-global-module-tools");
  });
}

function createPortalGlobalShell(nav, more){
  const shell = document.createElement("header");
  shell.className = "nf-global-nav-standalone";
  shell.id = "nfGlobalShell";

  const brand = document.createElement("a");
  brand.className = "nf-global-nav-standalone-brand";
  brand.href = window.portalTenantHref?.("home.html") || "./home.html";
  brand.title = "Home";
  const company=window.__PORTAL_TENANT_SESSION?.tenantMode===true
    ? String(window.__PORTAL_TENANT_SESSION.transportadoraNome||"Portal Frete") : "";
  if(company){
    const name=document.createElement("strong");
    name.className="pf-company-name";
    name.textContent=company;
    brand.appendChild(name);
  }else{
    brand.innerHTML = '<img src="../assets/img/logo-novafrota.png" alt="NOVA FROTA">';
  }

  // Preferências visuais aparecem na mesma barra fixa, ao lado de Sair.
  // O painel é montado pelo módulo de personalização, sem duplicar interfaces.
  const settings = document.createElement("button");
  settings.type = "button";
  settings.className = "nf-global-nav-settings";
  settings.title = "Configurações do Portal";
  settings.setAttribute("aria-label", "Configurações do Portal");
  settings.setAttribute("aria-haspopup", "dialog");
  settings.dataset.nfPreferencesOpen = "1";
  settings.innerHTML = '<svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15.4a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8Z"/><path d="M19.4 13.8 21 12l-1.6-1.8.2-2.2-2.3-1.1-1.1-2.2-2.2.2L12 3l-2 1.9-2.2-.2-1.1 2.2L4.4 8l.2 2.2L3 12l1.6 1.8-.2 2.2 2.3 1.1 1.1 2.2 2.2-.2L12 21l2-1.9 2.2.2 1.1-2.2 2.3-1.1-.2-2.2Z"/></svg>';

  const logout = document.createElement("button");
  logout.type = "button";
  logout.className = "nf-global-nav-logout";
  logout.title = "Sair";
  logout.setAttribute("aria-label","Sair do Portal");
  logout.textContent = "↪";
  logout.addEventListener("click", async () => {
    logout.disabled = true;
    try{ await logoutPortal(); }catch{}
    redirectToLogin();
  });

  shell.appendChild(brand);
  shell.appendChild(nav);
  shell.appendChild(more);
  if(getProfile()!=="PISO")shell.appendChild(settings);
  shell.appendChild(logout);
  return shell;
}

function renderPortalGlobalNav(){
  if(!document.body || !isAuthedHome()) return;

  // A Ordem usa body.flex e precisa empilhar cabeçalho e formulário.
  if(portalNavCurrentFile()==="ordem.html"){
    document.body.classList.add("nf-global-order-shell");
  }
  injectPortalNavStyles();

  const mounted = document.getElementById("nfGlobalNav");
  if(mounted){
    if(syncPortalNavLinks(mounted))syncPortalNavOverflow();
    return;
  }

  const nav = createPortalGlobalNav();
  syncPortalNavLinks(nav);
  if(!nav.children.length) return;

  const more = createPortalNavMoreButton();
  more.addEventListener("click", () => {
    const drawer = document.getElementById("nfGlobalNavDrawer");
    if(drawer?.classList.contains("open")) closePortalNavDrawer();
    else openPortalNavDrawer();
  });

  ensurePortalNavDrawer();

  const shell = createPortalGlobalShell(nav, more);
  document.body.insertBefore(shell, document.body.firstChild);

  normalizeLegacyPortalChrome();
  syncPortalNavOverflow();
}

async function initPortalGlobalNav(){
  const file = portalNavCurrentFile();
  if(["login.html","index.html","home.html"].includes(file)) return;

  try{
    if(window.portalAuthReady) await window.portalAuthReady;
  }catch{}

  if(!isAuthedHome()) return;
  renderPortalGlobalNav();
}

if(document.readyState === "loading"){
  document.addEventListener("DOMContentLoaded", initPortalGlobalNav, { once:true });
}else{
  initPortalGlobalNav();
}

window.addEventListener("portal:session", () => {
  if(portalNavCurrentFile() === "home.html") return;
  renderPortalGlobalNav();
});
// As três centrais confirmam os direitos de execução em chamadas separadas.
// Quando retornarem, a barra de títulos precisa refletir o resultado.
window.addEventListener("portal:modules-confirmed", () => {
  if(portalNavCurrentFile() !== "home.html" && isAuthedHome())
    renderPortalGlobalNav();
});

window.addEventListener("resize", schedulePortalNavOverflow, { passive:true });

document.addEventListener("keydown", (event) => {
  if(event.key === "Escape") closePortalNavDrawer();
});

window.portalAuthReady = refreshPortalSession()
  .then(async session => {
    await refreshNovaFrotaModuleGrants(session);
    if(!enforceNovaFrotaPageGrant(session))return session;
    window.dispatchEvent(new CustomEvent("portal:session", { detail:session }));
    // Na Home os controladores especializados já fazem a consulta. Nas
    // páginas internas, atualizar a navegação sem atrasar a autenticação.
    const currentFile=String(window.location.pathname||"").split("/").pop().toLowerCase();
    if(!["home.html","login.html","index.html"].includes(currentFile)){
      // Unir as respostas remotas e reconciliar os atalhos uma única vez.
      const checks=[verifyPortalSuperAdminNav(session)];
      if(currentFile!=="super-admin.html")checks.push(refreshOptionalNavGrants(session));
      void Promise.allSettled(checks).then(()=>{
        if(isAuthedHome())renderPortalGlobalNav();
      });
    }
    return session;
  })
  .catch(() => null);

// Carrega a implementação da tela Patrimônio BR sem depender de chamada pública.
(function loadPatrimonioBrModule(){
  const path = String(window.location.pathname || "").toLowerCase();
  if(!path.endsWith("/patrimonio-br.html")) return;

  ensurePortalApi()
    .then(() => new Promise((resolve, reject) => {
      if(document.querySelector('script[data-patrimonio-br]')) return resolve();
      const script = document.createElement("script");
      script.src = "../assets/js/patrimonio-br.js?v=1";
      script.dataset.patrimonioBr = "1";
      script.onload = resolve;
      script.onerror = () => reject(new Error("Falha ao carregar o módulo Patrimônio BR."));
      document.head.appendChild(script);
    }))
    .catch(error => {
      console.error("[AUTH] Patrimônio BR:", error);
      const status = document.getElementById("syncStatus");
      if(status) status.textContent = "❌ Módulo indisponível";
    });
})();
