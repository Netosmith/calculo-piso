/* fretes.js | NOVA FROTA | Gateway seguro Cloudflare */
(function () {
  "use strict";
  const freightModule=window.__PORTAL_TENANT_SESSION?.tenantMode===true && window.PORTAL_BASE_MODULE ? window.PORTAL_BASE_MODULE : "fretes";
  const tenantBrand=window.__PORTAL_TENANT_SESSION?.tenantMode===true
    ? String(window.__PORTAL_TENANT_SESSION.transportadoraNome||"Portal Frete").toUpperCase()
    : "NOVA FROTA";

  // A lista de regionais, filiais, clientes e contatos vem SOMENTE do Sheets.
  // Sem cadastro no banco, o formulário deve ficar vazio, nunca usar defaults.
  function emptyDirectory(){
    return {regionais:[],filiaisPorRegional:{},clientes:[],contatosPorFilial:{}};
  }
  let DIRECTORY = emptyDirectory();
  const FILIAIS_CONTATOS_ARTE = Object.freeze({});

  let CONTACT_PHONE = {};

  function rebuildContactPhoneMap() {
    const map = {};

    Object.values(DIRECTORY.contatosPorFilial || {}).forEach((arr) => {
      (arr || []).forEach((c) => {
        const nome = upper(c?.nome);
        const fone = safeText(c?.fone);

        if (nome && fone) {
          map[nome] = fone;
        }
      });
    });

    CONTACT_PHONE = map;
  }

  const STATE = {
    rows: [],
    editingId: "",
    syncPromise: null,
    lastSuccessfulSyncAt: 0,
    inlineSaving: new Set(),
    movementTracking: false,
    movementPending: new Set(),
    movementVisibleSignature: "",
    floatingBarReady: false,
    floatingSyncing: false,
    selectedIds: new Set(),
    previewRow: null,
    previewModel: 3,
    modalBusy: false,
    pendingCreateId: "",
    editingUf: "",
  };

  const $ = (sel) => document.querySelector(sel);

  const COLS = [
    { key: "__select", label: "", isSelect: true },
    { key: "regional", label: "Regional" },
    { key: "filial", label: "Filial" },
    { key: "cliente", label: "Cliente", isColorTag: "cliente" },
    { key: "origem", label: "Origem" },
    { key: "coleta", label: "Coleta", isColeta: true },
    { key: "contato", label: "Contato", isContato: true, isColorTag: "contato" },
    { key: "destino", label: "Destino" },
    { key: "localizacaoDescarga", label: "Mapa Descarga", isMapaDescarga: true },
    { key: "descarga", label: "Descarga" },
    { key: "volume", label: "Volume" },
    { key: "valorEmpresa", label: "Vlr Empresa", isMoney: true },
    { key: "valorMotorista", label: "Vlr Motorista", isMoney: true },
    { key: "km", label: "KM" },
    { key: "pedagioEixo", label: "Pedágio/Eixo" },
    { key: "e5", label: "5E" },
    { key: "e6", label: "6E" },
    { key: "e7", label: "7E" },
    { key: "e4", label: "4E" },
    { key: "e9", label: "9E" },
    { key: "produto", label: "Produto", isColorTag: "produto" },
    { key: "icms", label: "ICMS" },
    { key: "pedidoSat", label: "Pedido SAT" },
    { key: "porta", label: "Porta", isInlineEditable: true },
    { key: "transito", label: "Trânsito", isInlineEditable: true },
    { key: "status", label: "Status" },
    { key: "obs", label: "Observações" },
    { key: "__ultimaAlteracao", label: "Última Alteração", isUltimaAlteracao: true },
    { key: "__acoes", label: "Ações", isAcoes: true },
  ];

  const MODAL = {
    wrap: () => document.getElementById("modal"),
    title: () => document.getElementById("modalTitle"),
    regional: () => document.getElementById("mRegional"),
    filial: () => document.getElementById("mFilial"),
    cliente: () => document.getElementById("mCliente"),
    contato: () => document.getElementById("mContato"),
    origem: () => document.getElementById("mOrigem"),
    coleta: () => document.getElementById("mColeta"),
    localizacaoColeta: () => document.getElementById("mLocalizacaoColeta"),
    destino: () => document.getElementById("mDestino"),
    localizacaoDescarga: () => document.getElementById("mLocalizacaoDescarga"),
    descarga: () => document.getElementById("mDescarga"),
    produto: () => document.getElementById("mProduto"),
    km: () => document.getElementById("mKM"),
    ped: () => document.getElementById("mPed"),
    volume: () => document.getElementById("mVolume"),
    icms: () => document.getElementById("mICMS"),
    empresa: () => document.getElementById("mEmpresa"),
    motorista: () => document.getElementById("mMotorista"),
    sat: () => document.getElementById("mSat"),
    porta: () => document.getElementById("mPorta"),
    transito: () => document.getElementById("mTransito"),
    status: () => document.getElementById("mStatus"),
    obs: () => document.getElementById("mObs"),
    btnSave: () => document.getElementById("btnSave"),
  };

  const FIXED_CLIENT_COLORS = {
    LDC: { bg: "#DBEAFE", fg: "#1D4ED8" },
    "OURO SAFRA": { bg: "#FEF3C7", fg: "#B45309" },
    CARAMURU: { bg: "#DCFCE7", fg: "#15803D" },
    CARGILL: { bg: "#FDE68A", fg: "#92400E" },
    COFCO: { bg: "#EDE9FE", fg: "#6D28D9" },
    MOSAIC: { bg: "#E0F2FE", fg: "#0369A1" },
    AMAGGI: { bg: "#FFE4E6", fg: "#BE123C" },
    CHS: { bg: "#ECFCCB", fg: "#4D7C0F" },
    BRF: { bg: "#F3E8FF", fg: "#7E22CE" },
    "JBS SEARA": { bg: "#FCE7F3", fg: "#BE185D" },
    "NOVA AGRI": { bg: "#D1FAE5", fg: "#047857" },
    CONCREBEL: { bg: "#E2E8F0", fg: "#334155" },
  };

  const FIXED_CONTACT_COLORS = {
    ARIEL: { bg: "#DBEAFE", fg: "#1D4ED8" },
    ROBSON: { bg: "#DCFCE7", fg: "#15803D" },
    SERGIO: { bg: "#FEF3C7", fg: "#B45309" },
    EVERALDO: { bg: "#EDE9FE", fg: "#6D28D9" },
    FABIOLA: { bg: "#FCE7F3", fg: "#BE185D" },
    RAFAEL: { bg: "#E0F2FE", fg: "#0369A1" },
    JHONATAN: { bg: "#FFE4E6", fg: "#BE123C" },
    KIEWERSON: { bg: "#ECFCCB", fg: "#4D7C0F" },
    RONE: { bg: "#F3E8FF", fg: "#7E22CE" },
    RICARDO: { bg: "#FDE68A", fg: "#92400E" },
    GUILHERME: { bg: "#D1FAE5", fg: "#047857" },
    NARCISO: { bg: "#E2E8F0", fg: "#334155" },
    ALFREDO: { bg: "#FEE2E2", fg: "#B91C1C" },
    MATEUS: { bg: "#CCFBF1", fg: "#0F766E" },
    FHELLIPE: { bg: "#F5D0FE", fg: "#A21CAF" },
    "EVERALDO JR": { bg: "#CFFAFE", fg: "#0E7490" },
    DIOGO: { bg: "#DCFCE7", fg: "#15803D" },
  };

  const FIXED_PRODUCT_COLORS = {
    SOJA: { bg: "#FEF3C7", fg: "#B45309" },
    MILHO: { bg: "#DBEAFE", fg: "#1D4ED8" },
    FERTILIZANTE: { bg: "#DCFCE7", fg: "#15803D" },
    ADUBO: { bg: "#FCE7F3", fg: "#BE185D" },
    AÇUCAR: { bg: "#EDE9FE", fg: "#6D28D9" },
    ACUCAR: { bg: "#EDE9FE", fg: "#6D28D9" },
    SORGO: { bg: "#FFE4E6", fg: "#BE123C" },
    FARELO: { bg: "#E0F2FE", fg: "#0369A1" },
    DDG: { bg: "#ECFCCB", fg: "#4D7C0F" },
    ETANOL: { bg: "#FDE68A", fg: "#92400E" },
    SEMENTE: { bg: "#D1FAE5", fg: "#047857" },
    SEMENTES: { bg: "#D1FAE5", fg: "#047857" },
    CALCÁRIO: { bg: "#E2E8F0", fg: "#334155" },
    CALCARIO: { bg: "#E2E8F0", fg: "#334155" },
    GESSO: { bg: "#F5D0FE", fg: "#A21CAF" },
    SAL: { bg: "#CFFAFE", fg: "#0E7490" },
  };

  const PRODUCT_BG_MAP_NF = {
    1: {
      SOJA: "../assets/img/SOJATESTE.png",
      MILHO: "../assets/img/MILHOTESTE.png",
      ACUCAR: "../assets/img/ACUCARTESTE.png",
      CALCARIO: "../assets/img/CALCARIOTESTE.png",
      FARELODESOJA: "../assets/img/FARELODESOJA.png",
      SORGO: "../assets/img/SORGOTESTE.png",
      FERTILIZANTE: "../assets/img/FERTILIZANTE.png",
    },
    2: {
      SOJA: "../assets/img/SOJA2.png",
      MILHO: "../assets/img/MILHO2.png",
      ACUCAR: "../assets/img/ACUCAR2.png",
      CALCARIO: "../assets/img/CALCARIO2.png",
      FARELODESOJA: "../assets/img/FARELODESOJA2.png",
      SEMENTE: "../assets/img/SEMENTE.png",
      SORGO: "../assets/img/SORGO2.png",
      FERTILIZANTE: "../assets/img/FERTILIZANTE2.png",
    },
  };

  const PISO_PARAMS = {
    e9: { eixos: 9, rkm: 9.4318, custoCC: 908.910, weightInputId: "w9", defaultPeso: 48 },
    e4: { eixos: 4, rkm: 8.2316, custoCC: 820.340, weightInputId: "w4", defaultPeso: 39 },
    e7: { eixos: 7, rkm: 8.2316, custoCC: 820.340, weightInputId: "w7", defaultPeso: 36 },
    e6: { eixos: 6, rkm: 7.5641, custoCC: 680.010, weightInputId: "w6", defaultPeso: 31 },
    e5: { eixos: 5, rkm: 6.8548, custoCC: 664.830, weightInputId: "w5", defaultPeso: 26 },
  };

  function safeText(v) {
    return String(v ?? "").trim();
  }

  function upper(v) {
    return safeText(v).toUpperCase();
  }

  function upperKeepSpaces(v) {
    return String(v ?? "").toUpperCase();
  }

  function normalizeKeyNF(v) {
    return String(v || "")
      .trim()
      .toUpperCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Z0-9]/g, "");
  }

  function setStatus(text) {
    const el = document.querySelector("[data-sync-status]") || document.querySelector("#syncStatus");
    if (el) {
      el.textContent = text;
      el.title = text;
    }
  }

  function nowPerformance() {
    return typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

  function recordPerformance(label, startedAt) {
    const elapsedMs = Math.max(0, Math.round(nowPerformance() - startedAt));
    window.__portalPerformance = window.__portalPerformance || {};
    window.__portalPerformance[`fretes:${label}`] = elapsedMs;
    console.info(`[fretes/perf] ${label}: ${elapsedMs} ms`);
    return elapsedMs;
  }

  function formatElapsed(elapsedMs) {
    if (elapsedMs < 1000) return `${elapsedMs} ms`;
    return `${(elapsedMs / 1000).toFixed(1).replace(".", ",")} s`;
  }

  function friendlySyncError(error) {
    const status = Number(error?.status || error?.data?.status || 0);
    const message = String(error?.message || "").toLowerCase();

    if (status === 401 || message.includes("sessão") || message.includes("session")) {
      return "Sessão expirada. Entre novamente.";
    }

    if (status === 403 || message.includes("permiss")) {
      return "Seu perfil não possui permissão para consultar os fretes.";
    }

    if (
      status === 502 || status === 503 || status === 504 ||
      error?.name === "AbortError" ||
      message.includes("timeout") ||
      message.includes("tempo limite") ||
      message.includes("aborted") ||
      message.includes("apps script")
    ) {
      return "Apps Script demorou para responder. Tente Atualizar.";
    }

    if (
      message.includes("failed to fetch") ||
      message.includes("network") ||
      message.includes("rede") ||
      (typeof navigator !== "undefined" && navigator.onLine === false)
    ) {
      return "Falha de rede. Verifique a conexão e tente Atualizar.";
    }

    return error?.message || "Não foi possível sincronizar os fretes.";
  }

  async function waitForPortalReady() {
    const startedAt = nowPerformance();

    if (!window.portalAuthReady || typeof window.portalAuthReady.then !== "function") {
      throw new Error("Validação de sessão indisponível.");
    }

    const session = await window.portalAuthReady;
    recordPerformance("sessao", startedAt);

    if (!session) {
      const error = new Error("Sessão expirada. Entre novamente.");
      error.status = 401;
      throw error;
    }

    if (!window.PortalAPI) {
      throw new Error("API segura do Portal indisponível.");
    }

    if (typeof canAccessFeature === "function" && !canAccessFeature(freightModule)) {
      const error = new Error("Seu perfil não possui permissão para consultar os fretes.");
      error.status = 403;
      throw error;
    }

    return session;
  }

  function normalizeFreteStatus(value) {
    const s = upper(value);
    if (s === "EM ANALISE") return "FINALIZANDO";
    if (s === "BLOQUEADO") return "SUSPENSO";
    return s;
  }

  function parsePtNumber(value) {
    if (value === null || value === undefined) return NaN;
    if (typeof value === "number") return Number.isFinite(value) ? value : NaN;

    let s = String(value).trim();
    if (!s) return NaN;

    s = s.replace(/\s+/g, "").replace(/[^\d.,-]/g, "");
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");

    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function formatMoneyBR(value) {
    const n = parsePtNumber(value);
    if (!Number.isFinite(n)) return safeText(value);
    return n.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  
function formatDateTimeBR(value) {
    const raw = safeText(value);
    if (!raw) return "";

    // A partir de agora, o Apps Script deve gravar a coluna ultimaAlteracao
    // já formatada como dd/MM/yyyy HH:mm. Então, quando vier nesse padrão,
    // apenas mostramos o texto como está.
    if (/^\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/.test(raw)) return raw;
    if (/^\d{2}\/\d{2}\/\d{4}/.test(raw)) return raw;
    if (/^\d{2}\/\d{2}\/\d{2}/.test(raw)) return raw;

    // Evita mostrar timestamps antigos do updatedAt/Date.now como números soltos.
    if (/^\d{12,}$/.test(raw)) return "";

    // Compatibilidade: se algum retorno vier como ISO, exibe em pt-BR.
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;

    const dia = String(d.getDate()).padStart(2, "0");
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const ano = String(d.getFullYear());
    const hora = String(d.getHours()).padStart(2, "0");
    const minuto = String(d.getMinutes()).padStart(2, "0");

    return `${dia}/${mes}/${ano} ${hora}:${minuto}`;
  }

  function getUltimaAlteracao(row) {
    if (!row) return "";

    const possibleKeys = [
      "ultimaAlteracao",
      "ultima_alteracao",
      "UltimaAlteracao",
      "Ultima Alteracao",
      "Última Alteração",
      "dataAlteracao",
      "data_alteracao",
      "Data Alteracao",
      "Data Alteração",
      "dataAtualizacao",
      "data_atualizacao",
      "Data Atualizacao",
      "Data Atualização"
    ];

    for (const key of possibleKeys) {
      if (row[key] !== undefined && row[key] !== null && safeText(row[key])) {
        return formatDateTimeBR(row[key]);
      }
    }

    return "";
  }

  function buildUltimaAlteracaoCell(row) {
    const td = document.createElement("td");
    td.className = "num";
    td.textContent = getUltimaAlteracao(row) || "-";
    return td;
  }


  function nowUltimaAlteracaoBR() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");

    return [
      pad(d.getDate()),
      pad(d.getMonth() + 1),
      d.getFullYear()
    ].join("/") + " " + [
      pad(d.getHours()),
      pad(d.getMinutes())
    ].join(":");
  }

  function normalizeMoneyInput(value) {
    const text = String(value ?? "").trim();
    if (!text) return "";

    const numeric = parsePtNumber(text);
    if (!Number.isFinite(numeric)) return text.toUpperCase();

    return numeric.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }


  const NF_MAP_LEGACY_RE = /(?:^|\n)\[\[NF_MAP:([^\]]+)\]\]/i;
  const NF_MAP_COLETA_RE = /(?:^|\n)\[\[NF_MAP_COLETA:([^\]]+)\]\]/i;
  const NF_MAP_DESCARGA_RE = /(?:^|\n)\[\[NF_MAP_DESCARGA:([^\]]+)\]\]/i;

  function extractMapMarker(obs, regex) {
    const match = String(obs ?? "").match(regex);
    return match ? safeText(match[1]) : "";
  }

  function cleanObsText(obs) {
    return String(obs ?? "")
      .replace(/(?:^|\n)\[\[NF_MAP_COLETA:[^\]]+\]\]/ig, "")
      .replace(/(?:^|\n)\[\[NF_MAP_DESCARGA:[^\]]+\]\]/ig, "")
      .replace(/(?:^|\n)\[\[NF_MAP:[^\]]+\]\]/ig, "")
      .trim();
  }

  function encodeObsLocations(obs, coletaLocation, descargaLocation) {
    const lines = [];
    const clean = cleanObsText(obs);
    const coleta = safeText(coletaLocation);
    const descarga = safeText(descargaLocation);

    if (clean) lines.push(clean);
    if (coleta) lines.push(`[[NF_MAP_COLETA:${coleta}]]`);
    if (descarga) lines.push(`[[NF_MAP_DESCARGA:${descarga}]]`);

    return lines.join("\n");
  }

  function isHttpLocation(value) {
    const raw = safeText(value);
    if (!raw) return false;
    try {
      const url = new URL(raw);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  }

  function getColetaLocation(row) {
    if (!row) return "";
    const direct = safeText(row.localizacaoColeta || row.localizacao);
    if (isHttpLocation(direct)) return direct;

    const marker = extractMapMarker(row.obs, NF_MAP_COLETA_RE);
    if (isHttpLocation(marker)) return marker;

    const legacy = extractMapMarker(row.obs, NF_MAP_LEGACY_RE);
    return isHttpLocation(legacy) ? legacy : "";
  }

  function getDescargaLocation(row) {
    if (!row) return "";
    const direct = safeText(row.localizacaoDescarga);
    if (isHttpLocation(direct)) return direct;

    const marker = extractMapMarker(row.obs, NF_MAP_DESCARGA_RE);
    return isHttpLocation(marker) ? marker : "";
  }

  function createMapLink(location, title) {
    if (!isHttpLocation(location)) return null;
    const a = document.createElement("a");
    a.href = location;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "🗺️";
    a.title = title;
    a.style.textDecoration = "none";
    a.style.fontSize = "15px";
    a.style.lineHeight = "1";
    a.addEventListener("click", (event) => event.stopPropagation());
    return a;
  }

  function buildColetaCell(row) {
    const td = document.createElement("td");
    const wrap = document.createElement("div");
    wrap.style.display = "flex";
    wrap.style.alignItems = "center";
    wrap.style.gap = "5px";

    const mapLink = createMapLink(getColetaLocation(row), "Abrir localização da coleta");
    if (mapLink) wrap.appendChild(mapLink);

    const text = document.createElement("span");
    text.textContent = safeText(row.coleta);
    wrap.appendChild(text);
    td.appendChild(wrap);
    return td;
  }

  function buildMapaDescargaCell(row) {
    const td = document.createElement("td");
    td.style.textAlign = "center";
    const mapLink = createMapLink(getDescargaLocation(row), "Abrir localização da descarga");
    if (mapLink) td.appendChild(mapLink);
    return td;
  }

  function ceil0(n) {
    return Math.ceil(n);
  }

  function createFreteId() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }

    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const random = Math.floor(Math.random() * 16);
      const value = char === "x" ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    });
  }

  async function apiGet(paramsObj = {}) {
    if (!window.PortalAPI) {
      throw new Error("API segura do Portal indisponível.");
    }

    const params = { ...paramsObj };
    const legacyAction = String(params.action || "").trim();
    delete params.action;

    const routes = {
      cadastros_fretes_list: { action: "read", params: { resource: "directory" } },
      fretes_list: { action: "read", params: {} },
      fretes_add: { action: "create", params },
      fretes_update: { action: "update", params },
      fretes_delete: { action: "delete", params }
    };

    const route = routes[legacyAction];
    if (!route) {
      throw new Error(`Ação de fretes não reconhecida: ${legacyAction || "vazia"}`);
    }

    const result = await window.PortalAPI.call(
      freightModule,
      route.action,
      route.params
    );

    return {
      ok: true,
      data: result?.data ?? {},
      freightMovementTracking: result?.freightMovementTracking === true
    };
  }


  function normalizeDirectoryData(data) {
    const regionais = Array.isArray(data?.regionais)
      ? data.regionais.map(upper).filter(Boolean)
      : [];

    const filiaisPorRegional = {};
    Object.entries(data?.filiaisPorRegional || {}).forEach(([regional, filiais]) => {
      const key = upper(regional);
      filiaisPorRegional[key] = Array.isArray(filiais)
        ? filiais.map(upper).filter(Boolean)
        : [];
    });

    const clientes = Array.isArray(data?.clientes)
      ? data.clientes.map(upper).filter(Boolean)
      : [];

    const contatosPorFilial = {};
    Object.entries(data?.contatosPorFilial || {}).forEach(([filial, contatos]) => {
      const key = upper(filial);
      contatosPorFilial[key] = Array.isArray(contatos)
        ? contatos
            .map((contato) => ({
              nome: upper(contato?.nome),
              fone: safeText(contato?.fone)
            }))
            .filter((contato) => contato.nome)
        : [];
    });

    return {
      regionais,
      filiaisPorRegional,
      clientes,
      contatosPorFilial
    };
  }

  async function carregarCadastrosFretes(options = {}) {
    const startedAt = nowPerformance();

    if (!options.background) {
      setStatus("🔄 Carregando cadastros...");
    }

    try {
      const requestStartedAt = nowPerformance();
      const res = await apiGet({ action: "cadastros_fretes_list" });
      recordPerformance("cadastros-api", requestStartedAt);
      const novosCadastros = normalizeDirectoryData(res?.data || {});

      const possuiDados =
        novosCadastros.regionais.length ||
        novosCadastros.clientes.length ||
        Object.keys(novosCadastros.filiaisPorRegional).length ||
        Object.keys(novosCadastros.contatosPorFilial).length;

      // Uma planilha nova e vazia é um estado válido.
      DIRECTORY = novosCadastros;
      if(window.__PORTAL_TENANT_SESSION?.tenantMode===true){
        // Lista de clientes é referência global aprovada; regionais, filiais
        // e contatos continuam exclusivos da planilha da transportadora.
        DIRECTORY.clientes=[];
        try{
          const catalog=await window.PortalAPI.tenantRequest("/catalogo/clientes");
          DIRECTORY.clientes=(catalog?.clientes||[])
            .map(row=>upper(row?.cliente)).filter(Boolean);
        }catch(error){
          console.warn("[FRETES] Catálogo compartilhado de clientes indisponível",
            error?.status||"indisponível");
        }
      }
      if(!possuiDados && !options.background){
        setStatus("ℹ️ Nenhuma regional, filial, cliente ou contato cadastrado nesta planilha.");
      }
    } catch (e) {
      // Falha fechada: não manter listas antigas, nem de outra transportadora.
      DIRECTORY = emptyDirectory();
      console.error("[fretes] erro ao carregar os cadastros da planilha:", e);
      if(!options.background)setStatus("⚠️ Não foi possível consultar os cadastros da planilha.");
    }

    rebuildContactPhoneMap();
    recordPerformance("cadastros-total", startedAt);
  }

  function getPesoFromUI(id, fallback) {
    const el = document.getElementById(id);
    const v = parsePtNumber(el?.value);
    return Number.isFinite(v) && v > 0 ? v : fallback;
  }

  function calcMinRPorTon(param, km, pedagioPorEixo) {
    const peso = getPesoFromUI(param.weightInputId, param.defaultPeso);
    const numerador = param.rkm * km + param.custoCC + pedagioPorEixo * param.eixos;
    return ceil0(numerador / peso);
  }

  function sn(valueMotoristaTon, minTon) {
    if (!Number.isFinite(valueMotoristaTon) || !Number.isFinite(minTon)) return "";
    return valueMotoristaTon >= minTon ? "S" : "N";
  }

  function applyPisoSN(rows) {
    return (rows || []).map((r) => {
      const km = parsePtNumber(r.km) || 0;
      const ped = parsePtNumber(r.pedagioEixo) || 0;
      const vm = parsePtNumber(r.valorMotorista);

      return {
        ...r,
        e5: sn(vm, calcMinRPorTon(PISO_PARAMS.e5, km, ped)),
        e6: sn(vm, calcMinRPorTon(PISO_PARAMS.e6, km, ped)),
        e7: sn(vm, calcMinRPorTon(PISO_PARAMS.e7, km, ped)),
        e4: sn(vm, calcMinRPorTon(PISO_PARAMS.e4, km, ped)),
        e9: sn(vm, calcMinRPorTon(PISO_PARAMS.e9, km, ped)),
      };
    });
  }

  function getFixedColorConfig(value, kind) {
    const key = upper(value);
    if (kind === "cliente" && FIXED_CLIENT_COLORS[key]) return FIXED_CLIENT_COLORS[key];
    if (kind === "contato" && FIXED_CONTACT_COLORS[key]) return FIXED_CONTACT_COLORS[key];
    if (kind === "produto" && FIXED_PRODUCT_COLORS[key]) return FIXED_PRODUCT_COLORS[key];
    return { bg: "#F1F5F9", fg: "#334155" };
  }

  function createColorTag(text, kind) {
    const span = document.createElement("span");
    const value = safeText(text);

    if (!value) {
      span.textContent = "";
      return span;
    }

    const c = getFixedColorConfig(value, kind);
    span.textContent = value;
    span.style.display = "inline-flex";
    span.style.alignItems = "center";
    span.style.maxWidth = "100%";
    span.style.padding = "2px 8px";
    span.style.borderRadius = "999px";
    span.style.fontWeight = "800";
    span.style.fontSize = "11px";
    span.style.lineHeight = "1.2";
    span.style.background = c.bg;
    span.style.color = c.fg;
    span.style.border = `1px solid ${c.fg}22`;
    span.style.whiteSpace = "nowrap";

    return span;
  }

  function extractPhoneBR(text) {
    const s = safeText(text);
    if (!s) return "";

    let digits = s.replace(/\D/g, "");
    if (digits) {
      if (digits.startsWith("55")) return digits;
      if (digits.length === 10 || digits.length === 11) return "55" + digits;
    }

    const phone = CONTACT_PHONE[upper(s)] || "";
    if (!phone) return "";

    const p = phone.replace(/\D/g, "");
    return p.startsWith("55") ? p : "55" + p;
  }

  // O embarcador precisa corresponder ao contato do frete e à filial,
  // nunca a outro contato com o mesmo nome em uma filial diferente.
  function whatsappForDriverFreight(row) {
    const contato = upper(row?.contato);
    const filial = upper(row?.filial);
    const registro = Object.entries(DIRECTORY.contatosPorFilial || {})
      .find(([nomeFilial]) => upper(nomeFilial) === filial)?.[1]
      ?.find((item) => upper(item?.nome) === contato);
    let telefone = safeText(registro?.fone);
    if (!telefone && /^[+\d()\s-]+$/.test(safeText(row?.contato))) {
      telefone = safeText(row?.contato);
    }
    const digitos = telefone.replace(/\D/g, "");
    if (digitos.length === 10 || digitos.length === 11) return "55" + digitos;
    return /^55\d{10,11}$/.test(digitos) ? digitos : "";
  }

  function whatsappLinkFromContato(contato) {
    const phone = extractPhoneBR(contato);
    return phone ? "https://wa.me/" + phone : "";
  }

  function buildContatoCell(contatoText) {
    const td = document.createElement("td");
    const wrap = document.createElement("div");

    wrap.style.display = "flex";
    wrap.style.alignItems = "center";
    wrap.style.justifyContent = "space-between";
    wrap.style.gap = "6px";

    const labelWrap = document.createElement("div");
    labelWrap.style.minWidth = "0";
    labelWrap.appendChild(createColorTag(contatoText || "", "contato"));
    wrap.appendChild(labelWrap);

    const wpp = whatsappLinkFromContato(contatoText);
    if (wpp) {
      const a = document.createElement("a");
      a.href = wpp;
      a.target = "_blank";
      a.rel = "noopener";
      a.className = "waIcon";
      a.title = "Chamar no WhatsApp";

      const img = document.createElement("img");
      img.src = "../assets/img/whatsapp.png";
      img.alt = "WhatsApp";
      img.onerror = () => { a.textContent = "📞"; };

      a.appendChild(img);
      wrap.appendChild(a);
    }

    td.appendChild(wrap);
    return td;
  }

  function buildPillSNCell(val) {
    const td = document.createElement("td");
    td.className = "num";

    const v = upper(val);
    const span = document.createElement("span");
    span.className = "pillSN " + (v === "S" ? "s" : v === "N" ? "n" : "empty");
    span.textContent = v || "-";

    td.appendChild(span);
    return td;
  }

  function buildStatusCell(value) {
    const td = document.createElement("td");
    const status = normalizeFreteStatus(value);
    const span = document.createElement("span");

    span.textContent = status || "-";
    span.style.display = "inline-flex";
    span.style.alignItems = "center";
    span.style.justifyContent = "center";
    span.style.minWidth = "96px";
    span.style.height = "22px";
    span.style.padding = "0 10px";
    span.style.borderRadius = "999px";
    span.style.fontWeight = "900";
    span.style.fontSize = "10px";
    span.style.color = "#fff";

    if (status === "LIBERADO") span.style.background = "#15803D";
    else if (status === "FINALIZANDO") span.style.background = "#1D4ED8";
    else if (status === "SUSPENSO") span.style.background = "#B91C1C";
    else span.style.background = "#64748B";

    td.appendChild(span);
    return td;
  }

  const movementLimitMs = 24 * 60 * 60 * 1000;
  const movementKeys = ["porta", "transito"];
  const formatMovementDate = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo"
  });
  const movementValues = row => movementKeys.map(k => safeText(row?.[k]));
  const isMovementActive = row => normalizeFreteStatus(row.status) !== "SUSPENSO";
  function movementState(row, now = Date.now()) {
    if (!STATE.movementTracking || !isMovementActive(row)) return "";
    const at = row.portaTransitoConfirmadoEm;
    if (!Number.isSafeInteger(at) || at <= 0) return "unknown";
    return now - at > movementLimitMs ? "stale" : "fresh";
  }

  async function confirmMovementFor(row) {
    const id = safeText(row.id);
    const [porta, transito] = movementValues(row);
    if (!STATE.movementTracking || !id || !porta || !transito || !isMovementActive(row)) return false;
    if (STATE.movementPending.has(id)) return false;
    STATE.movementPending.add(id);
    try {
      const response = await window.PortalAPI.call(freightModule, "update", {
        resource: "porta-transito-confirmacao", id, porta, transito
      });
      const at = response?.data?.portaTransitoConfirmadoEm;
      if (!Number.isSafeInteger(at) || at <= 0) throw Error("Não foi possível registrar a confirmação.");
      const latest = STATE.rows.find(item => safeText(item.id) === id);
      if (latest && movementValues(latest).every((value, i) => value === [porta, transito][i])) {
        latest.portaTransitoConfirmadoEm = at;
      }
      row.portaTransitoConfirmadoEm = at;
      return true;
    } finally {
      STATE.movementPending.delete(id);
    }
  }

  function addMovementControls(td, row, state) {
    if (!state) return;
    const controls = document.createElement("div");
    controls.className = "nf-movement-controls";
    if (state !== "fresh") {
      const chip = document.createElement("span");
      chip.className = "nf-movement-chip";
      chip.textContent = state === "stale" ? "24h+ sem atualização" : "Sem confirmação";
      controls.append(chip);
    }
    if (state !== "unknown") {
      const note = `Última confirmação: ${formatMovementDate.format(row.portaTransitoConfirmadoEm)} (Brasília)`;
      controls.title = note;
      if (state === "fresh") {
        const stamp = document.createElement("span");
        stamp.className = "nf-movement-stamp";
        stamp.textContent = `Conferido ${formatMovementDate.format(row.portaTransitoConfirmadoEm)}`;
        controls.append(stamp);
      }
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nf-movement-confirm";
    button.textContent = "Confirmar";
    button.setAttribute("aria-label", `Confirmar Porta e Trânsito: ${safeText(row.cliente)} · ${safeText(row.destino)}`);
    button.disabled = !safeText(row.id) || !movementValues(row).every(Boolean) || STATE.movementPending.has(safeText(row.id));
    if (!movementValues(row).every(Boolean)) button.title = "Preencha Porta e Trânsito; use 0 quando não houver veículos.";
    button.addEventListener("click", async event => {
      event.stopPropagation();
      button.disabled = true;
      setStatus("Registrando confirmação de Porta e Trânsito…");
      try {
        if (await confirmMovementFor(row)) {
          applyFilters();
          setStatus("✅ Porta e Trânsito confirmados");
        }
      } catch (error) {
        setStatus("⚠️ " + (error.message || "Não foi possível registrar a confirmação."));
      } finally {
        button.disabled = false;
      }
    });
    controls.append(button);
    td.append(controls);
  }

  function refreshMovementDisplay() {
    if (document.hidden || STATE.syncPromise || STATE.modalBusy || STATE.movementPending.size ||
        $("#tbody")?.contains(document.activeElement)) return;
    const signature = STATE.rows.map(row => movementState(row)).join("|");
    if (signature !== STATE.movementVisibleSignature) applyFilters();
  }

  function buildInlineEditableCell(row, key) {
    const td = document.createElement("td");
    td.className = "num";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "inlineCellInput";
    input.value = safeText(row[key]);
    input.setAttribute("inputmode", "numeric");
    input.setAttribute("autocomplete", "off");

    let originalValue = safeText(row[key]);
    let isSaving = false;

    async function commit() {
      const newValue = safeText(input.value);
      if (isSaving || newValue === originalValue || !safeText(row.id)) return;

      isSaving = true;
      input.disabled = true;

      try {
        setStatus(`💾 Salvando ${key}...`);

        const ultimaAlteracao = nowUltimaAlteracaoBR();
        const res = await apiGet({
          action: "fretes_update",
          id: safeText(row.id),
          [key]: newValue
        });

        const idx = STATE.rows.findIndex((r) => safeText(r.id) === safeText(row.id));
        if (idx >= 0) {
          STATE.rows[idx][key] = newValue;
          STATE.rows[idx].ultimaAlteracao = res?.data?.ultimaAlteracao || ultimaAlteracao;
          STATE.rows[idx].updatedAt = res?.data?.updatedAt || STATE.rows[idx].updatedAt;
        }

        row[key] = newValue;
        row.ultimaAlteracao = res?.data?.ultimaAlteracao || ultimaAlteracao;

        let confirmationFailed = false;
        if (STATE.movementTracking && movementKeys.includes(key)) {
          const current = STATE.rows[idx] ?? row;
          delete current.portaTransitoConfirmadoEm;
          delete row.portaTransitoConfirmadoEm;
          try { await confirmMovementFor(current); } catch { confirmationFailed = true; }
        }
        originalValue = newValue;
        applyFilters();
        setStatus(confirmationFailed ? "⚠️ Frete salvo; confirme Porta e Trânsito na linha." : "✅ Atualizado");
      } catch (e) {
        input.value = originalValue;
        setStatus("❌ Erro ao atualizar");
        alert(e.message || `Falha ao salvar ${key}.`);
      } finally {
        isSaving = false;
        input.disabled = false;
      }
    }

    input.addEventListener("blur", commit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        input.blur();
      }
      if (e.key === "Escape") {
        input.value = originalValue;
        input.blur();
      }
    });

    td.appendChild(input);
    if (key === "transito") addMovementControls(td, row, movementState(row));
    return td;
  }

  function buildSelectCell(row) {
    const td = document.createElement("td");
    td.className = "num";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "nfRowCheck";
    cb.checked = STATE.selectedIds.has(safeText(row.id));
    cb.title = "Selecionar para pacote de divulgação";

    cb.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = safeText(row.id);
      if (!id) return;

      if (cb.checked) STATE.selectedIds.add(id);
      else STATE.selectedIds.delete(id);

      const selected = getSelectedRows();

      updateBulkUI();

      if (selected.length >= 2) {
        STATE.previewRow = selected[0] || row;
        syncMultiFreteModelNF(selected);
      } else {
        renderPreview(row);
      }
    });

    td.appendChild(cb);
    return td;
  }

  function buildAcoesCell(row) {
    const td = document.createElement("td");
    td.className = "num";

    const wrap = document.createElement("div");
    wrap.className = "nfActionGroup";

    const btnEdit = document.createElement("button");
    btnEdit.type = "button";
    btnEdit.className = "btnTiny ghost";
    btnEdit.textContent = "Editar";
    btnEdit.addEventListener("click", (e) => {
      e.stopPropagation();
      openEditModal(row);
    });

    const btnDel = document.createElement("button");
    btnDel.type = "button";
    btnDel.className = "btnTiny";
    btnDel.textContent = "Excluir";
    btnDel.addEventListener("click", async (e) => {
      e.stopPropagation();

      if (!row.id) return;
      if (!confirm("Excluir este frete?")) return;

      try {
        setStatus("🗑 Excluindo...");
        if(window.NFDriverFreights?.enabled(freightModule))
          await window.NFDriverFreights.beforeDelete(row,freightModule);
        await apiGet({ action: "fretes_delete", id: row.id });
        const deletedId = safeText(row.id);
        STATE.rows = STATE.rows.filter((item) => safeText(item.id) !== deletedId);
        STATE.selectedIds.delete(deletedId);
        fillTopFilters(STATE.rows);
        applyFilters();
        updateBulkUI();
        setStatus("✅ Excluído sem recarregar toda a planilha");
      } catch (e) {
        setStatus("❌ Falha ao excluir");
        alert(e.message || "Falha ao excluir.");
      }
    });

    if(window.NFDriverFreights?.enabled(freightModule)){
      const btnApp=document.createElement("button");
      btnApp.type="button";
      btnApp.className="btnTiny nfAppPublishBtn";
      const updateLabel=()=>{
        const published=window.NFDriverFreights.isPublished(row,freightModule);
        btnApp.textContent=published?"📱 Retirar":"📱 Publicar";
        btnApp.title=published
          ?"Retirar este frete do aplicativo"
          :"Publicar este frete no aplicativo por até 72 horas";
        btnApp.classList.toggle("is-published",published);
      };
      updateLabel();
      btnApp.addEventListener("click",async event=>{
        event.stopPropagation();
        btnApp.disabled=true;
        try{
          const done=await window.NFDriverFreights.toggle(applyPisoSN([row])[0],freightModule,{whatsappEmbarcador:whatsappForDriverFreight(row)});
          if(done){
            setStatus(window.NFDriverFreights.isPublished(row,freightModule)?
              "📱 Frete divulgado para motoristas por 72 horas":
              "✅ Frete retirado do aplicativo");
            updateLabel();
          }
        }catch(error){alert(error.message||"Falha ao divulgar o frete.");}
        finally{btnApp.disabled=false;}
      });
      wrap.appendChild(btnApp);
    }
    wrap.appendChild(btnEdit);
    wrap.appendChild(btnDel);

    td.appendChild(wrap);
    return td;
  }

  function render(rowsRaw) {
    const tbody = $("#tbody");
    if (!tbody) return;

    tbody.innerHTML = "";

    if (!rowsRaw || !rowsRaw.length) {
      if (STATE.movementTracking && $("#fPortaTransitoAtrasado")?.checked) {
        const empty = tbody.insertRow();
        const cell = empty.insertCell();
        cell.colSpan = COLS.length;
        cell.textContent = "Nenhum frete com mais de 24h sem atualização nestes filtros.";
      }
      updateBulkUI();
      renderStats([]);
      syncFloatingHorizontalBar();
      return;
    }

    const rows = applyPisoSN(rowsRaw).slice().sort((a, b) => {
      const fa = safeText(a.filial).localeCompare(safeText(b.filial));
      if (fa !== 0) return fa;

      const ca = safeText(a.cliente).localeCompare(safeText(b.cliente));
      if (ca !== 0) return ca;

      return safeText(a.destino).localeCompare(safeText(b.destino));
    });

    let filialAtual = "";

    rows.forEach((row) => {
      if (safeText(row.filial) !== filialAtual) {
        filialAtual = safeText(row.filial);

        const trGroup = document.createElement("tr");
        trGroup.className = "groupRow";

        const td = document.createElement("td");
        td.colSpan = COLS.length;
        td.textContent = filialAtual || "SEM FILIAL";

        trGroup.appendChild(td);
        tbody.appendChild(trGroup);
      }

      const tr = document.createElement("tr");
      tr.classList.toggle("nf-movement-stale", movementState(row) === "stale");

      COLS.forEach((col) => {
        if (col.isSelect) {
          tr.appendChild(buildSelectCell(row));
          return;
        }

        if (col.isColeta) {
          tr.appendChild(buildColetaCell(row));
          return;
        }

        if (col.isMapaDescarga) {
          tr.appendChild(buildMapaDescargaCell(row));
          return;
        }

        if (col.isContato) {
          tr.appendChild(buildContatoCell(row.contato || ""));
          return;
        }

        if (col.isUltimaAlteracao) {
          tr.appendChild(buildUltimaAlteracaoCell(row));
          return;
        }

        if (col.isAcoes) {
          tr.appendChild(buildAcoesCell(row));
          return;
        }

        
        if (["e5", "e6", "e7", "e4", "e9"].includes(col.key)) {
          tr.appendChild(buildPillSNCell(row[col.key]));
          return;
        }

        if (col.key === "status") {
          tr.appendChild(buildStatusCell(row[col.key]));
          return;
        }

        if (col.isInlineEditable) {
          tr.appendChild(buildInlineEditableCell(row, col.key));
          return;
        }

        const td = document.createElement("td");

        if (["volume", "valorEmpresa", "valorMotorista", "km", "pedagioEixo", "pedidoSat", "porta", "transito"].includes(col.key)) {
          td.className = "num";
        }

        if (col.isColorTag) {
          td.appendChild(createColorTag(row[col.key], col.isColorTag));
        } else if (col.isMoney) {
          td.textContent = safeText(row[col.key]) ? formatMoneyBR(row[col.key]) : "";
        } else if (col.key === "obs") {
          td.textContent = cleanObsText(row[col.key]);
        } else {
          td.textContent = safeText(row[col.key]);
        }

        tr.appendChild(td);
      });

      tr.addEventListener("click", () => renderPreview(row));
      tbody.appendChild(tr);
    });

    syncFloatingHorizontalBar();
    updateBulkUI();
    renderStats(getFilteredRows());
  }

  function getFilteredRows() {
    const regional = upper($("#fRegional")?.value || "");
    const filial = upper($("#fFilial")?.value || "");
    const contato = upper($("#fContato")?.value || "");
    const busca = upper($("#fBusca")?.value || "");

    return STATE.rows.filter((row) => {
      if (STATE.movementTracking && $("#fPortaTransitoAtrasado")?.checked && movementState(row) !== "stale") return false;
      if (regional && upper(row.regional) !== regional) return false;
      if (filial && upper(row.filial) !== filial) return false;
      if (contato && upper(row.contato) !== contato) return false;

      if (busca) {
        const blob = upper(JSON.stringify(row));
        if (!blob.includes(busca)) return false;
      }

      return true;
    });
  }

  function applyFilters() {
    window.NFFilialMovimentacao?.render(STATE.rows, DIRECTORY);
    STATE.movementVisibleSignature = STATE.rows.map(row => movementState(row)).join("|");
    const filtered = getFilteredRows();
    const counter = $("#fPortaTransitoTotal");
    if (counter) counter.textContent = STATE.rows.filter(row => movementState(row) === "stale").length;
    render(filtered);
    if (filtered.length || !$("#fPortaTransitoAtrasado")?.checked) renderPreview(filtered[0] || STATE.rows[0]);
  }

  function setSelectOptions(selectEl, options, placeholderText) {
    if (!selectEl) return;

    const current = selectEl.value;
    selectEl.innerHTML = "";

    const ph = document.createElement("option");
    ph.value = "";
    ph.textContent = placeholderText;
    selectEl.appendChild(ph);

    options.forEach((opt) => {
      const o = document.createElement("option");
      o.value = opt;
      o.textContent = opt;
      selectEl.appendChild(o);
    });

    if ([...selectEl.options].some((o) => o.value === current)) {
      selectEl.value = current;
    }
  }

  function fillTopFilters(rows) {
    const regionais = [...new Set(rows.map((r) => upper(r.regional)).filter(Boolean))].sort();
    const filiais = [...new Set(rows.map((r) => upper(r.filial)).filter(Boolean))].sort();
    const contatos = [...new Set(rows.map((r) => upper(r.contato)).filter(Boolean))].sort();

    setSelectOptions($("#fRegional"), regionais, "Todas as regionais");
    setSelectOptions($("#fFilial"), filiais, "Todas as filiais");
    setSelectOptions($("#fContato"), contatos, "Todos os contatos");
  }

  function productFamilyNF(produto) {
    const n = normalizeKeyNF(produto);

    if (n.includes("FARELO") && n.includes("SOJA")) return "FARELODESOJA";
    if (n.includes("SOJA")) return "SOJA";
    if (n.includes("MILHO")) return "MILHO";
    if (n.includes("ACUCAR")) return "ACUCAR";
    if (n.includes("CALCARIO")) return "CALCARIO";
    if (n.includes("SORGO")) return "SORGO";
    if (n.includes("FERT") || n.includes("ADUBO")) return "FERTILIZANTE";

    return "SOJA";
  }

  function normalizeFilialKeyNF(filial) {
    const k = normalizeKeyNF(filial);

    if (k === "RIOVERDE") return "RIOVERDE";
    if (k === "RIOVERDEFERT") return "FERTILIZANTE";
    if (k === "SAOPAULO" || k === "SOROCABA") return "SAOPAULO";
    if (k === "CHAPCEU" || k === "CHAPEU") return "CHAPEU";
    if (k === "CATALAO") return "CATALAO";
    if (k === "URUAÇU" || k === "URUACU") return "URUACU";
    if (k === "BOMJESUS") return "BOMJESUS";

    return k;
  }

  function formatPhoneNF(phone) {
    const d = String(phone || "").replace(/\D/g, "");
    const p = d.startsWith("55") ? d.slice(2) : d;

    if (p.length === 11) return `(${p.slice(0, 2)}) ${p.slice(2, 7)}-${p.slice(7)}`;
    if (p.length === 10) return `(${p.slice(0, 2)}) ${p.slice(2, 6)}-${p.slice(6)}`;

    return phone || "";
  }

  function contactsFromFilial(row) {
    const filialKey = normalizeFilialKeyNF(row.filial);

    const contatosCadastro = Object.entries(DIRECTORY.contatosPorFilial || {})
      .filter(([filial]) => normalizeFilialKeyNF(filial) === filialKey)
      .flatMap(([, contatos]) => Array.isArray(contatos) ? contatos : [])
      .map((contato) => {
        const nome = upper(contato?.nome);
        const fone = formatPhoneNF(contato?.fone);
        return [nome, fone].filter(Boolean).join(" ");
      })
      .filter(Boolean);

    const contatosUnicos = [...new Set(contatosCadastro)];

    const contatosArte = (FILIAIS_CONTATOS_ARTE[filialKey] || [])
      .map((value) => safeText(value))
      .filter((value) => value && !/^-+$/.test(value.replace(/\s/g, "")));

    // Prefere a relação completa cadastrada para a filial.
    if (contatosUnicos.length > 1) {
      return contatosUnicos.slice(0, 5);
    }

    // Preserva a relação completa já usada pelos MOD 01 e MOD 02.
    if (contatosArte.length > 1) {
      return contatosArte.slice(0, 5);
    }

    // Filiais novas podem ter inicialmente apenas um contato cadastrado.
    if (contatosUnicos.length) {
      return contatosUnicos.slice(0, 5);
    }

    if (contatosArte.length) {
      return contatosArte.slice(0, 5);
    }

    // Último fallback: responsável principal do frete.
    const contato = safeText(row.contato);
    const phone = CONTACT_PHONE[upper(contato)] || "";

    return [
      contato ? `${contato} ${formatPhoneNF(phone)}` : "",
      "",
      "",
      "",
      ""
    ];
  }

  function formatTonelagemNF(row) {
    const raw = safeText(row?.tonelagem ?? row?.volume ?? "");
    if (!raw) return "";

    if (/[A-ZÀ-Ü]/i.test(raw)) return upper(raw);

    let numeric = NaN;
    try {
      numeric = typeof parsePtNumber === "function"
        ? parsePtNumber(raw)
        : Number(String(raw).replace(/\./g, "").replace(",", "."));
    } catch {}

    if (Number.isFinite(numeric)) {
      return `${numeric.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} TON`;
    }

    return upper(raw);
  }

  function cityUf(row, cityKey, ufKey) {
    const city = safeText(row[cityKey]);
    const uf = safeText(row[ufKey]);

    if (!city) return "";
    if (city.includes("-")) return upper(city);

    return uf ? `${upper(city)}-${upper(uf)}` : upper(city);
  }

  function divulgacaoDataFromRow(row) {
  const produto = upper(row.produto || "SOJA");
  const family = productFamilyNF(produto);
  const contatos = contactsFromFilial(row);
  const previewModel = Number(STATE.previewModel);
    const modelo = previewModel === 4 ? 4 : previewModel === 3 ? 3 : previewModel === 2 ? 2 : 1;
  const mapaModelo = PRODUCT_BG_MAP_NF[modelo] || PRODUCT_BG_MAP_NF[1];

  const valor = safeText(row.valorMotorista)
    ? formatMoneyBR(row.valorMotorista)
    : "A COMBINAR";

  return {
    // COLETA = SOMENTE ORIGEM
    coletaCidade: upper(row.origem || ""),

    coletaLocal: upper(row.coleta || ""),

    // DESCARGA = DESTINO + UF
    descargaCidade: cityUf(row, "destino", "uf"),

    descargaLocal: upper(row.descarga || ""),

    produto,
    productFamily: family,

    modelo,
    bg: mapaModelo[family] || mapaModelo.SOJA,

    valor,

    obs: upper(cleanObsText(row.obs || "")),
    filial: upper(row.filial || ""),

    contatos,

    contatoPrincipal: upper(row.contato || ""),

    phone: extractPhoneBR(row.contato),

    filename:
      `MOD${modelo}_` +
      `${family}_` +
      `${normalizeKeyNF(row.origem)}_` +
      `${normalizeKeyNF(row.destino)}_` +
      `${normalizeKeyNF(valor)}.jpg`
  };
}

  function setText(id, txt) {
    const el = document.getElementById(id);
    if (el) el.textContent = txt || "";
  }

  function normalizePreviewModelNF(modelo) {
    const n = Number(modelo);
    return n === 4 ? 4 : 3;
  }

  function syncPreviewModelUI() {
    const modelo = normalizePreviewModelNF(STATE.previewModel);
    const card = document.getElementById("nfArtCard");

    card?.classList.toggle("modelo2", modelo === 2);
    card?.classList.toggle("modelo3", modelo === 3);
    card?.classList.toggle("modelo4", modelo === 4);

    document.getElementById("nfModel1Btn")?.classList.toggle("active", modelo === 1);
    document.getElementById("nfModel2Btn")?.classList.toggle("active", modelo === 2);
    document.getElementById("nfModel3Btn")?.classList.toggle("active", modelo === 3);
    document.getElementById("nfModel4Btn")?.classList.toggle("active", modelo === 4);
  }

  function setPreviewModel(modelo) {
    const requested = normalizePreviewModelNF(modelo);

    if (requested === 4) {
      const selected = getSelectedRows();
      if (selected.length < 2) {
        alert("O MOD 04 precisa de pelo menos 2 fretes selecionados.");
        return;
      }
    }

    STATE.previewModel = requested;

    try {
      localStorage.setItem("nf_divulgacao_modelo", String(STATE.previewModel));
    } catch {}

    syncPreviewModelUI();
    renderPreview(STATE.previewRow || getFilteredRows()[0] || STATE.rows[0]);
  }

  function restorePreviewModel() {
    let modelo = 3;

    try {
      const migrationKey = "nf_divulgacao_modelo_principal_v3";
      const migrated = localStorage.getItem(migrationKey) === "1";

      if (!migrated) {
        modelo = 3;
        localStorage.setItem("nf_divulgacao_modelo", "3");
        localStorage.setItem(migrationKey, "1");
      } else {
        const saved = localStorage.getItem("nf_divulgacao_modelo");
        const normalized = saved == null || saved === ""
          ? 3
          : normalizePreviewModelNF(saved);
        modelo = normalized === 4 ? 3 : normalized;
      }
    } catch {
      modelo = 3;
    }

    STATE.previewModel = modelo;
    syncPreviewModelUI();
  }

  function ajustarFonteModelo2(target, field, value) {
    if (!target || Number(STATE.previewModel) !== 2) return;
    const len = safeText(value).length;
    target.style.fontSize = "";

    if (field === "cidade") {
      if (len >= 24) target.style.fontSize = "18px";
      else if (len >= 19) target.style.fontSize = "20px";
    } else if (field === "local") {
      if (len >= 28) target.style.fontSize = "12px";
      else if (len >= 22) target.style.fontSize = "13px";
    } else if (field === "contato") {
      if (len >= 26) target.style.fontSize = "9.5px";
      else if (len >= 22) target.style.fontSize = "10px";
    } else if (field === "filial" && len >= 16) {
      target.style.fontSize = "11px";
    }
  }

  function fitModel3TextNF(target) {
    if (!target || !target.hasAttribute("data-nf-fit")) return;

    const max = Number(target.dataset.max || 40);
    const min = Number(target.dataset.min || Math.max(16, max * 0.55));
    const lines = Math.max(1, Number(target.dataset.lines || 1));
    let size = max;

    target.style.fontSize = max + "px";
    target.style.letterSpacing = "";
    target.style.whiteSpace = lines === 1 ? "nowrap" : "normal";
    target.style.wordBreak = "normal";
    target.style.overflowWrap = "normal";
    target.style.textOverflow = "clip";

    let guard = 0;
    while (
      size > min &&
      guard < 140 &&
      (target.scrollWidth > target.clientWidth + 1 ||
       target.scrollHeight > target.clientHeight + 1)
    ) {
      size -= 1;
      target.style.fontSize = size + "px";
      guard += 1;
    }

    if (
      lines === 1 &&
      (target.scrollWidth > target.clientWidth + 1 ||
       target.scrollHeight > target.clientHeight + 1)
    ) {
      target.style.letterSpacing = "-0.8px";
    }
  }

  function fitModel3PreviewNF() {
    const canvas = document.getElementById("nfM3Canvas");
    if (!canvas) return;
    canvas.querySelectorAll("[data-nf-fit]").forEach(fitModel3TextNF);
  }

  function fitModel4TextNF(target) {
    if(!target || !target.hasAttribute("data-nf-m4-fit"))return;
    const max=Number(target.dataset.max||36),min=Number(target.dataset.min||15);
    const lines=Math.max(1,Number(target.dataset.lines||1));
    const text=String(target.textContent||"").trim();
    const isCity=target.classList.contains("nfM4City");
    // A single city (e.g. PARANAGUA) must never split its last letter.
    // Multiple words may use two lines, only at natural word boundaries.
    const singleWord=isCity && !/\s/.test(text);
    target.style.fontSize=max+"px";
    target.style.letterSpacing="";
    target.style.whiteSpace=singleWord||lines===1?"nowrap":"normal";
    target.style.wordBreak="normal";
    target.style.overflowWrap="normal";
    target.style.hyphens="none";
    target.style.display="block";
    target.style.webkitLineClamp="unset";
    target.style.webkitBoxOrient="";
    target.style.overflow="hidden";
    let size=max;
    while(size>min && (
      target.scrollHeight>target.clientHeight+1 ||
      (singleWord||lines===1 ? target.scrollWidth>target.clientWidth+1
         : target.scrollHeight>target.clientHeight+1)
    )){
      size-=1;
      target.style.fontSize=size+"px";
    }
    // Avoid truncating a single word at the configured minimum.
    if(singleWord && target.scrollWidth>target.clientWidth+1){
      target.style.fontSize=Math.max(12,Math.floor(size*target.clientWidth/target.scrollWidth))+"px";
    }
  }

  function fitModel4PreviewNF() {
    const canvas = document.getElementById("nfM4Canvas");
    if (!canvas) return;
    canvas.querySelectorAll("[data-nf-m4-fit]").forEach(fitModel4TextNF);
  }

  function model4ContactsNF(rows) {
    const seen = new Set();
    const result = [];

    rows.forEach((row) => {
      contactsFromFilial(row).forEach((contact) => {
        const value = safeText(contact);
        const key = normalizeKeyNF(value);
        if (!value || !key || seen.has(key) || result.length >= 4) return;
        seen.add(key);
        result.push(value);
      });
    });

    return result;
  }

  function renderModel4PreviewNF(rows) {
    const canvas = document.getElementById("nfM4Canvas");
    const fretesEl = document.getElementById("nfM4Fretes");
    const filialEl = document.getElementById("nfM4Filial");
    const contactsEl = document.getElementById("nfM4ContactsGrid");
    if (!canvas || !fretesEl || !contactsEl) return;

    const sourceRows = Array.isArray(rows) ? rows.slice(0, 4) : [];
    const n = sourceRows.length;
    const valid = n >= 2 ? sourceRows : [];

    canvas.classList.remove("ready", "count-2", "count-3", "count-4");
    fretesEl.innerHTML = "";
    contactsEl.innerHTML = "";

    if (n < 2) {
      if (filialEl) filialEl.textContent = tenantBrand;
      return;
    }

    canvas.classList.add("ready", `count-${n}`);

    valid.forEach((row, index) => {
      const origem = upper(row.origem || "");
      const coleta = upper(row.coleta || "");
      const destino = cityUf(row, "destino", "uf");
      const descarga = upper(row.descarga || "");
      const produto = upper(row.produto || "");
      const valor = safeText(row.valorMotorista)
        ? formatMoneyBR(row.valorMotorista)
        : "A COMBINAR";

      const item = document.createElement("article");
      item.className = "nfM4Frete";
      item.innerHTML = `
        <div class="nfM4Num">${String(index + 1).padStart(2, "0")}</div>
        <div class="nfM4Route">
          <div class="nfM4RouteSide">
            <div class="nfM4Label"><b>●</b> ORIGEM / COLETA</div>
            <div class="nfM4City" data-nf-m4-fit data-lines="2" data-max="${n === 2 ? 40 : n === 3 ? 34 : 29}" data-min="16">${escapeHtml(origem)}</div>
            <div class="nfM4Detail" data-nf-m4-fit data-lines="1" data-max="${n === 2 ? 22 : 18}" data-min="13">${escapeHtml(coleta)}</div>
          </div>
          <div class="nfM4RouteArrow">→</div>
          <div class="nfM4RouteSide">
            <div class="nfM4Label"><b>●</b> DESTINO / DESCARGA</div>
            <div class="nfM4City" data-nf-m4-fit data-lines="2" data-max="${n === 2 ? 40 : n === 3 ? 34 : 29}" data-min="16">${escapeHtml(destino)}</div>
            <div class="nfM4Detail" data-nf-m4-fit data-lines="1" data-max="${n === 2 ? 22 : 18}" data-min="13">${escapeHtml(descarga)}</div>
          </div>
        </div>
        <div class="nfM4Meta">
          <div class="nfM4Product">
            <span>PRODUTO</span>
            <strong data-nf-m4-fit data-lines="1" data-max="${n === 2 ? 33 : 27}" data-min="16">${escapeHtml(produto)}</strong>
          </div>
          <div class="nfM4Price">
            <span>VALOR DO FRETE</span>
            <strong data-nf-m4-fit data-lines="1" data-max="${n === 2 ? 50 : n === 3 ? 43 : 38}" data-min="21">${escapeHtml(valor)}</strong>
          </div>
        </div>`;
      fretesEl.appendChild(item);
    });

    const filiais = [...new Set(valid.map((r) => upper(r.filial || "")).filter(Boolean))];
    if (filialEl) {
      filialEl.textContent = filiais.length === 1 ? filiais[0] : tenantBrand;
    }

    model4ContactsNF(valid).forEach((contact) => {
      const div = document.createElement("div");
      div.className = "nfM4Contact";
      div.setAttribute("data-nf-m4-fit", "");
      div.dataset.max = "19";
      div.dataset.min = "14";
      div.textContent = contact;
      contactsEl.appendChild(div);
    });

    requestAnimationFrame(fitModel4PreviewNF);
  }

  function renderPreview(row) {
    if (!row) row = STATE.previewRow || getFilteredRows()[0] || STATE.rows[0];
    if (!row) return;

    STATE.previewRow = row;
    syncPreviewModelUI();

    if (normalizePreviewModelNF(STATE.previewModel) === 4) {
      renderModel4PreviewNF(getPreviewSelectedRows());
      const msg = document.getElementById("nfMensagemPronta");
      if (msg) msg.value = buildMessage();
      return;
    }

    const d = divulgacaoDataFromRow(row);

    const bg = document.getElementById("nfArtBg");
    if (bg) bg.src = d.bg;

    const badge = document.getElementById("nfPreviewProdutoBadge");
    if (badge) badge.textContent = d.productFamily;

    setText("nfArtColetaCidade", d.coletaCidade);
    setText("nfArtColetaLocal", d.coletaLocal);
    setText("nfArtDescargaCidade", d.descargaCidade);
    setText("nfArtDescargaLocal", d.descargaLocal);
    setText("nfArtProduto", d.produto);
    setText("nfArtValor", d.valor);
    setText("nfArtObs", d.obs);
    setText("nfArtFilial", d.filial);

    setText("nfArtContato1", d.contatos[0] || "");
    setText("nfArtContato2", d.contatos[1] || "");
    setText("nfArtContato3", d.contatos[2] || "");
    setText("nfArtContato4", d.contatos[3] || "");

    setText("nfM3ColetaCidade", d.coletaCidade);
    setText("nfM3ColetaLocal", d.coletaLocal);
    setText("nfM3DescargaCidade", d.descargaCidade);
    setText("nfM3DescargaLocal", d.descargaLocal);
    setText("nfM3Valor", d.valor);
    setText("nfM3Produto", d.produto);
    setText("nfM3Filial", d.filial);
    setText("nfM3Contato1", d.contatos[0] || "");
    setText("nfM3Contato2", d.contatos[1] || "");
    setText("nfM3Contato3", d.contatos[2] || "");
    setText("nfM3Contato4", d.contatos[3] || "");
    setText("nfM3Contato5", d.contatos[4] || "");

    if (d.modelo === 3) {
      requestAnimationFrame(fitModel3PreviewNF);
    }

    if (d.modelo === 2) {
      ajustarFonteModelo2(document.getElementById("nfArtColetaCidade"), "cidade", d.coletaCidade);
      ajustarFonteModelo2(document.getElementById("nfArtColetaLocal"), "local", d.coletaLocal);
      ajustarFonteModelo2(document.getElementById("nfArtDescargaCidade"), "cidade", d.descargaCidade);
      ajustarFonteModelo2(document.getElementById("nfArtDescargaLocal"), "local", d.descargaLocal);
      ajustarFonteModelo2(document.getElementById("nfArtFilial"), "filial", d.filial);
      d.contatos.forEach((contato, i) => {
        ajustarFonteModelo2(document.getElementById(`nfArtContato${i + 1}`), "contato", contato);
      });
    }

    const msg = document.getElementById("nfMensagemPronta");
    if (msg) msg.value = buildMessage(row);
  }

  function buildFreteBloco(row) {
  const origem = upper(row.origem || "");
  const coleta = upper(row.coleta || "");
  const destino = cityUf(row, "destino", "uf");
  const descarga = upper(row.descarga || "");
  const produto = upper(row.produto || "");

  const valor = safeText(row.valorMotorista)
    ? formatMoneyBR(row.valorMotorista)
    : "A COMBINAR";

  return [
    `🏷️ ${origem}${coleta ? ` (${coleta})` : ""}`,
    `🏁 ${destino}${descarga ? ` (${descarga})` : ""}`,
    `💢 ${produto}`,
    `💰${valor}`
  ].join("\n");
}

function buildMessage(row) {
  const selected = getSelectedRows();

  const rows = selected.length
    ? selected
    : row
      ? [row]
      : STATE.previewRow
        ? [STATE.previewRow]
        : [];

  if (!rows.length) return "";

  return [
    "🚛 "+tenantBrand,
    "✅ FRETES LIBERADOS",
    "",
    rows.map(buildFreteBloco).join("\n🟰🟰🟰🟰🟰🟰🟰🟰🟰\n")
  ].join("\n");
}


  function loadHtml2CanvasNF() {
    return new Promise((resolve, reject) => {
      if (typeof window.html2canvas === "function") {
        resolve(window.html2canvas);
        return;
      }

      const existing = document.querySelector('script[data-nf-html2canvas="1"]');
      if (existing) {
        existing.addEventListener("load", () => resolve(window.html2canvas), { once: true });
        existing.addEventListener("error", () => reject(new Error("Falha ao carregar html2canvas.")), { once: true });
        return;
      }

      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js";
      script.async = true;
      script.defer = true;
      script.dataset.nfHtml2canvas = "1";

      script.onload = () => {
        if (typeof window.html2canvas === "function") resolve(window.html2canvas);
        else reject(new Error("html2canvas carregou, mas não ficou disponível."));
      };

      script.onerror = () => reject(new Error("Não foi possível carregar html2canvas. Verifique internet/CDN."));
      document.head.appendChild(script);
    });
  }

  function waitForImage(img) {
    if (!img) return Promise.resolve();
    if (img.complete && img.naturalWidth > 0) return Promise.resolve();

    return new Promise((resolve) => {
      const done = () => resolve();
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      setTimeout(done, 2500);
    });
  }

  // Modelo 3: fotografa a logo no mesmo tamanho e na mesma posição da prévia.
  // Diferente do html2canvas direto, o raster mantém a proporção da imagem original.
  async function prepareLogoCanvasExport(source,visualSnapshot=false){
    if(!window.PortalArtLogoRaster?.prepare)
      throw new Error("Gerador de logo indisponível. Atualize a página e tente novamente.");
    return window.PortalArtLogoRaster.prepare(source,{
      logoSelector:".nfM3Logo",heroSelector:".nfM3Hero"
    });
  }

  // Model 4 is displayed at 240x300 but exported at 1080x1350.
  // Pre-rasterize only the visible logo within its 1080x300 hero. This
  // eliminates html2canvas differences with large transparent tenant PNGs,
  // CSS object-fit, blob URLs, and resized offscreen image elements.
  async function prepareMultiLogoRasterExport(source){
    const image=source?.querySelector(".nfM4Logo");
    const hero=image?.closest(".nfM4Hero");
    if(!image||!hero||image.hidden||getComputedStyle(image).display==="none")
      return {onclone:()=>{},finish:()=>{}};
    if(!image.complete||!image.naturalWidth||!image.naturalHeight)
      throw new Error("A logo ainda não carregou. Atualize a prévia e tente copiar novamente.");
    const parent=hero.getBoundingClientRect(),rect=image.getBoundingClientRect();
    const heroWidth=hero.offsetWidth,heroHeight=hero.offsetHeight;
    if(!parent.width||!parent.height||!heroWidth||!heroHeight)
      throw new Error("Não foi possível medir o cabeçalho da divulgação.");
    const scaleX=heroWidth/parent.width,scaleY=heroHeight/parent.height;
    const box={
      x:(rect.left-parent.left)*scaleX,y:(rect.top-parent.top)*scaleY,
      width:rect.width*scaleX,height:rect.height*scaleY
    };
    const raster=document.createElement("canvas");
    raster.width=heroWidth;raster.height=heroHeight;
    const ctx=raster.getContext("2d");
    if(!ctx)throw new Error("Não foi possível preparar a logo para exportação.");
    const ratio=Math.min(box.width/image.naturalWidth,box.height/image.naturalHeight);
    const width=image.naturalWidth*ratio,height=image.naturalHeight*ratio;
    // CSSOM may return "50% 0%" rather than "center top".
    const position=String(getComputedStyle(image).objectPosition||"center top").toLowerCase();
    const parts=position.trim().split(/\s+/);
    const fraction=(token,fallback)=>/%$/.test(token||"")
      ?Math.max(0,Math.min(1,Number.parseFloat(token)/100)):fallback;
    const alignX=position.includes("left")?0:position.includes("right")?1
      :fraction(parts[0],0.5);
    const alignY=position.includes("bottom")?1:position.includes("top")?0
      :fraction(parts[1],0.5);
    const opacity=Number.parseFloat(getComputedStyle(image).opacity);
    ctx.globalAlpha=Number.isFinite(opacity)?opacity:1;
    ctx.drawImage(image,
      box.x+(box.width-width)*alignX,
      box.y+(box.height-height)*alignY,width,height);
    let frozenUrl;
    try{frozenUrl=raster.toDataURL("image/png");}
    catch(_){throw new Error("Não foi possível renderizar a logo. Verifique o arquivo de imagem cadastrado.");}
    const ready=new Image();
    ready.src=frozenUrl;
    if(ready.decode)await ready.decode();
    source.setAttribute("data-pf-logo-raster","true");
    return {
      onclone(doc){
        const clone=doc.querySelector('[data-pf-logo-raster="true"] .nfM4Logo');
        if(!clone)return;
        const replacement=doc.createElement("img");
        replacement.src=frozenUrl;
        replacement.alt="";
        for(const [prop,value] of Object.entries({
          position:"absolute",left:"0px",top:"0px",width:heroWidth+"px",
          height:heroHeight+"px",transform:"none",objectFit:"fill",
          objectPosition:"center center",display:"block",visibility:"visible",
          opacity:"1",zIndex:"3",maxWidth:"none",maxHeight:"none",
          pointerEvents:"none"
        }))replacement.style.setProperty(
          prop.replace(/[A-Z]/g,c=>"-"+c.toLowerCase()),value,"important");
        clone.replaceWith(replacement);
      },
      finish(){source.removeAttribute("data-pf-logo-raster");}
    };
  }

  async function canvasFromPreview(row) {
    if(window.__PORTAL_TENANT_SESSION?.tenantMode===true && window.portalTenantArtThemeReady)
      await window.portalTenantArtThemeReady;
    renderPreview(row);

    const card = document.getElementById("nfArtCard");
    const img = document.getElementById("nfArtBg");
    const modelo = normalizePreviewModelNF(STATE.previewModel);

    if (!card) {
      alert("Prévia da divulgação não encontrada na página.");
      return null;
    }

    try {
      setStatus("🖼️ Gerando imagem...");
      const html2canvasLib = await loadHtml2CanvasNF();

      if (modelo === 4) {
        const source = document.getElementById("nfM4Canvas");
        const selected = getPreviewSelectedRows();

        if (selected.length < 2) {
          throw new Error("O MOD 04 precisa de pelo menos 2 fretes selecionados.");
        }
        if (!source) throw new Error("Canvas do MOD 04 não encontrado.");
        if (!window.PortalArtHero || !await window.PortalArtHero.ready(source))
          throw new Error("A imagem hero não carregou no MOD 04. Atualize a página e tente novamente.");

        renderModel4PreviewNF(selected);
        await Promise.all(Array.from(source.querySelectorAll("img")).map(waitForImage));
        fitModel4PreviewNF();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const logoExport=await prepareMultiLogoRasterExport(source);
        const oldCardStyle = card.getAttribute("style");
        const oldSourceStyle = source.getAttribute("style");

        card.style.position = "fixed";
        card.style.left = "-12000px";
        card.style.top = "0";
        card.style.width = "1080px";
        card.style.height = "1350px";
        card.style.overflow = "visible";
        source.style.transform = "none";

        try {
          const canvas=await html2canvasLib(source, {
            backgroundColor: getComputedStyle(source).backgroundColor,
            scale: 1,
            width: 1080,
            height: 1350,
            useCORS: true,
            allowTaint: true,
            logging: false,
            imageTimeout: 8000,
            onclone:logoExport.onclone
          });
          return canvas;
        } finally {
          logoExport.finish();
          if (oldCardStyle == null) card.removeAttribute("style");
          else card.setAttribute("style", oldCardStyle);

          if (oldSourceStyle == null) source.removeAttribute("style");
          else source.setAttribute("style", oldSourceStyle);
        }
      }

      if (modelo === 3) {
        const source = document.getElementById("nfM3Canvas");
        if (!source) throw new Error("Canvas do MOD 03 não encontrado.");
        if (!window.PortalArtHero || !await window.PortalArtHero.ready(source))
          throw new Error("A imagem hero não carregou no MOD 03. Atualize a página e tente novamente.");

        await Promise.all(
          Array.from(source.querySelectorAll("img")).map(waitForImage)
        );

        fitModel3PreviewNF();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const oldCardStyle = card.getAttribute("style");
        const oldSourceStyle = source.getAttribute("style");

        card.style.position = "fixed";
        card.style.left = "-12000px";
        card.style.top = "0";
        card.style.width = "1080px";
        card.style.height = "1440px";
        card.style.overflow = "visible";

        source.style.transform = "none";

        const logoExport=await prepareLogoCanvasExport(source);
        try {
          const canvas=await html2canvasLib(source, {
            backgroundColor: getComputedStyle(source).backgroundColor,
            scale: 1,
            width: 1080,
            height: 1440,
            useCORS: true,
            allowTaint: true,
            logging: false,
            imageTimeout: 8000,
            onclone:logoExport.onclone
          });
          return canvas;
        } finally {
          logoExport.finish();
          if (oldCardStyle == null) card.removeAttribute("style");
          else card.setAttribute("style", oldCardStyle);

          if (oldSourceStyle == null) source.removeAttribute("style");
          else source.setAttribute("style", oldSourceStyle);
        }
      }

      await waitForImage(img);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      return await html2canvasLib(card, {
        backgroundColor: null,
        scale: 4,
        useCORS: true,
        allowTaint: true,
        logging: false,
        imageTimeout: 8000
      });
    } catch (e) {
      console.error("[fretes] erro ao gerar canvas:", e);
      alert(e.message || "Não foi possível gerar a imagem. Tente baixar novamente.");
      return null;
    }
  }

  async function downloadDivulgacaoJPG(row) {
    const chosenRow = row || STATE.previewRow || getFilteredRows()[0];
    if (!chosenRow) {
      alert("Selecione um frete para baixar a imagem.");
      return;
    }

    const d = divulgacaoDataFromRow(chosenRow);
    const canvas = await canvasFromPreview(chosenRow);

    if (!canvas) return;

    try {
      const link = document.createElement("a");
      link.download = normalizePreviewModelNF(STATE.previewModel) === 4
        ? `MOD04_${Math.min(getSelectedRows().length, 4)}_FRETES${getSelectedRows().length > 4 ? `_DE_${getSelectedRows().length}_SELECIONADOS` : ""}.jpg`
        : (d.filename || "divulgacao-frete.jpg");
      link.href = canvas.toDataURL("image/jpeg", 0.95);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setStatus("✅ JPG baixado");
    } catch (e) {
      console.error("[fretes] erro ao baixar JPG:", e);
      alert("Não foi possível baixar o JPG neste navegador.");
    }
  }

  async function copyPreviewImage(row) {
    const chosenRow = row || STATE.previewRow || getFilteredRows()[0];
    if (!chosenRow) {
      alert("Selecione um frete para copiar a imagem.");
      return;
    }

    try {
      const canvas = await canvasFromPreview(chosenRow);
      if (!canvas) return;

      if (!navigator.clipboard || !window.ClipboardItem) {
        throw new Error("Clipboard indisponível neste navegador.");
      }

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Não foi possível gerar o PNG para copiar.");

      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setStatus("✅ Imagem copiada");
    } catch (e) {
      console.warn("[fretes] copiar imagem falhou:", e);
      alert("Não consegui copiar a imagem neste navegador. Use Baixar JPG.");
    }
  }

  async function copyMessage(row) {
    const msg = buildMessage(row || STATE.previewRow || getFilteredRows()[0] || {});

    try {
      await navigator.clipboard.writeText(msg);
      setStatus("✅ Mensagem copiada");
    } catch {
      prompt("Copie a mensagem:", msg);
    }
  }

  async function enviarWhatsAppRow(row) {
    await copyMessage(row);

    const phone = extractPhoneBR(row.contato);
    const msg = buildMessage(row);
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;

    window.open(url, "_blank");
  }

  function getSelectedRows() {
    return STATE.rows.filter((r) => STATE.selectedIds.has(safeText(r.id)));
  }

  function getPreviewSelectedRows(selectedRows) {
    const selected = Array.isArray(selectedRows) ? selectedRows : getSelectedRows();
    return selected.slice(0, 4);
  }

  function syncMultiFreteModelNF(selectedRows) {
    const selected = Array.isArray(selectedRows) ? selectedRows : getSelectedRows();
    const n = selected.length;
    const current = normalizePreviewModelNF(STATE.previewModel);

    if (n >= 2) {
      if (current !== 4) {
        STATE.previewModel = 4;
        syncPreviewModelUI();
      }

      const previewRows = getPreviewSelectedRows(selected);
      const badge = document.getElementById("nfPreviewProdutoBadge");
      if (badge) badge.textContent = n > 4 ? `4 DE ${n} FRETES` : `${n} FRETES`;

      renderModel4PreviewNF(previewRows);
      return true;
    }

    if (current === 4) {
      STATE.previewModel = 3;
      syncPreviewModelUI();

      const row = selected[0] || STATE.previewRow || getFilteredRows()[0] || STATE.rows[0];
      if (row) {
        const d = divulgacaoDataFromRow(row);
        const badge = document.getElementById("nfPreviewProdutoBadge");
        if (badge) badge.textContent = d.productFamily;
      }
    }

    return false;
  }

  function updateBulkUI() {
  const selected = getSelectedRows();
  const n = selected.length;

  const a = document.getElementById("nfSelecionadosTxt");
  const b = document.getElementById("nfArtesTxt");
  const c = document.getElementById("nfMsgsTxt");

  if (a) a.textContent = `${n} selecionado${n === 1 ? "" : "s"}`;
  if (b) b.textContent = `${n} arte${n === 1 ? "" : "s"}`;
  if (c) c.textContent = `${n} mensagem${n === 1 ? "" : "s"}`;

  const selectAll = document.getElementById("nfSelectAll");
  if (selectAll) {
    const visible = getFilteredRows().filter((r) => safeText(r.id));
    selectAll.checked = visible.length > 0 && visible.every((r) => STATE.selectedIds.has(safeText(r.id)));
    selectAll.indeterminate =
      visible.some((r) => STATE.selectedIds.has(safeText(r.id))) && !selectAll.checked;
  }

  syncMultiFreteModelNF(selected);

  const msg = document.getElementById("nfMensagemPronta");
  if (msg) {
    msg.value = selected.length
      ? buildMessage()
      : STATE.previewRow
        ? buildMessage(STATE.previewRow)
        : "";
  }
}
  function renderStats(rows) {
    rows = rows || [];

    const sum = (key) => rows.reduce((acc, r) => acc + (parsePtNumber(r[key]) || 0), 0);
    const avg = (key) => {
      const nums = rows.map((r) => parsePtNumber(r[key])).filter(Number.isFinite);
      return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
    };

    const set = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    set("nfStatVolume", `${sum("volume").toLocaleString("pt-BR", { maximumFractionDigits: 0 })} t`);
    set("nfStatEmpresa", `${formatMoneyBR(avg("valorEmpresa"))} / t`);
    set("nfStatMotorista", `${formatMoneyBR(avg("valorMotorista"))} / t`);
    set("nfStatKm", `${sum("km").toLocaleString("pt-BR", { maximumFractionDigits: 0 })} km`);
    set("nfStatPedagio", formatMoneyBR(sum("pedagioEixo")));
  }

  async function gerarPacoteJPG() {
    const rows = getSelectedRows();

    if (!rows.length) {
      alert("Selecione uma ou mais linhas para gerar o pacote JPG.");
      return;
    }

    if (normalizePreviewModelNF(STATE.previewModel) === 4) {
      const previewRows = getPreviewSelectedRows(rows);
      if (previewRows.length < 2) {
        alert("O MOD 04 precisa de pelo menos 2 fretes selecionados.");
        return;
      }
      setStatus(rows.length > 4
        ? `⚡ Gerando arte com os primeiros 4 de ${rows.length} fretes selecionados...`
        : `⚡ Gerando arte com ${previewRows.length} fretes...`);
      await downloadDivulgacaoJPG(previewRows[0]);
      return;
    }

    setStatus(`⚡ Gerando ${rows.length} artes...`);

    for (let i = 0; i < rows.length; i++) {
      await downloadDivulgacaoJPG(rows[i]);
      await new Promise((r) => setTimeout(r, 250));
    }

    setStatus("✅ Pacote JPG gerado");
  }

  async function enviarWhatsAppPacote() {
  const rows = getSelectedRows();

  if (!rows.length) {
    alert("Selecione uma ou mais linhas.");
    return;
  }

  const msg = buildMessage();

  try {
    await navigator.clipboard.writeText(msg);
  } catch {}

  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
}

  function buildDivulgacaoHtml(rows) {
    const linhas = rows.map((row) => `
      <tr>
        <td>${escapeHtml(row.regional)}</td>
        <td>${escapeHtml(row.filial)}</td>
        <td>${escapeHtml(row.origem)}</td>
        <td>${escapeHtml(row.coleta)}</td>
        <td>${escapeHtml(row.destino)}</td>
        <td>${escapeHtml(row.descarga)}</td>
        <td>${escapeHtml(row.produto)}</td>
        <td class="freteCol">${escapeHtml(formatMoneyBR(row.valorMotorista))}</td>
        <td>${escapeHtml(row.contato)}</td>
      </tr>
    `).join("");

    const hoje = new Date().toLocaleDateString("pt-BR");

    return `
<!doctype html>
<html lang="pt-br">
<head>
<meta charset="utf-8" />
<title>Divulgação de Frete</title>
<style>
@page { size: A4 landscape; margin: 10mm; }
body{ margin:0; font-family:Arial,sans-serif; color:#222; background:#fff; }
.page{ width:100%; padding:8px 10px; }
.head{ text-align:center; margin-bottom:10px; border:1px solid #cfd8dc; padding:12px 10px; }
.head img{ max-width:420px; max-height:75px; object-fit:contain; display:block; margin:0 auto 6px; }
.brand-print-name{display:block;font-size:24px;font-weight:900;color:#071c3c;padding:12px 0;}
.bar{ height:24px; background:#3B7D23; border:1px solid #2f661b; border-bottom:none; }
table{ width:100%; border-collapse:collapse; table-layout:fixed; font-size:10px; }
thead th{ background:#F6D96B; color:#1f2937; border:1px solid #666; padding:4px 3px; text-align:center; font-weight:900; }
tbody td{ border:1px solid #666; padding:2px 3px; font-size:9px; }
tbody tr:nth-child(even){ background:#f8f8f8; }
.freteCol{ color:#c62828; font-weight:900; text-align:right; }
.foot{ margin-top:8px; font-size:11px; color:#555; display:flex; justify-content:space-between; }
@media print { .printHint { display:none; } }
</style>
</head>
<body>
<div class="page">
  <div class="head">
    <img src="../assets/img/logo-novafrota.png" alt="NOVA FROTA" />
  </div>
  <div class="bar"></div>
  <table>
    <thead>
      <tr>
        <th>REGIONAL</th>
        <th>FILIAL</th>
        <th>ORIGEM</th>
        <th>LOCAL DE CARREGAMENTO</th>
        <th>DESTINO</th>
        <th>DESCARGA</th>
        <th>PRODUTO</th>
        <th>FRETE</th>
        <th>CONTATO</th>
      </tr>
    </thead>
    <tbody>
      ${linhas || `<tr><td colspan="9" style="text-align:center;padding:18px;font-weight:700;">NENHUM FRETE LIBERADO ENCONTRADO</td></tr>`}
    </tbody>
  </table>
  <div class="foot">
    <div><b>Data:</b> ${hoje}</div>
    <div><b>Total de fretes:</b> ${rows.length}</div>
  </div>
</div>
</body>
</html>`;
  }

  function getDivulgacaoRows() {
    return getFilteredRows().filter((row) => normalizeFreteStatus(row.status) === "LIBERADO");
  }

  async function logoImpressaoDaTransportadora() {
    const sessao = window.__PORTAL_TENANT_SESSION;
    const nome = sessao?.tenantMode === true
      ? String(sessao.transportadoraNome || "TRANSPORTADORA").trim()
      : "NOVA FROTA";
    if (sessao?.tenantMode !== true) {
      return {nome, src:new URL("../assets/img/logo-novafrota.png", document.baseURI).href};
    }
    try {
      const resposta=await fetch((window.portalTenantResourceUrl?.("logo") || "https://api.portalfrete.net.br/v1/tenant/logo"), {
        credentials:"include", cache:"no-store"
      });
      if (!resposta.ok) throw new Error("Logo ainda não cadastrada.");
      const blob=await resposta.blob();
      if (!["image/png","image/jpeg","image/webp"].includes(blob.type)) throw new Error("Logo inválida.");
      const src=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(new Error("Erro ao carregar logo."));
        reader.readAsDataURL(blob);
      });
      return {nome,src};
    } catch (error) {
      console.warn("[DIVULGACAO] Logo individual indisponível:",error.message);
      return {nome,src:""};
    }
  }

  async function openDivulgacaoFrete() {
    const rows=getDivulgacaoRows();
    if (!rows.length) {
      alert("Não há fretes LIBERADO para divulgar com os filtros atuais.");
      return;
    }
    // Open immediately on the click to avoid browser popup blockers.
    const win=window.open("","_blank");
    if (!win) {
      alert("O navegador bloqueou a nova janela. Libere pop-up para continuar.");
      return;
    }
    try {
      const brand=await logoImpressaoDaTransportadora();
      if (win.closed) return;
      const html=buildDivulgacaoHtml(rows)
        .replace('<img src="../assets/img/logo-novafrota.png" alt="NOVA FROTA" />',
          brand.src
            ? '<img src="'+brand.src+'" alt="'+escapeHtml(brand.nome)+'" />'
            : '<strong class="brand-print-name">'+escapeHtml(brand.nome)+'</strong>');
      const printWhenReady=async ()=>{
        try {await Promise.all(Array.from(win.document.images).map(img=>
          img.complete?Promise.resolve():new Promise(resolve=>{
            img.onload=resolve;img.onerror=resolve;
          })));}catch(_){}
        if (win.closed) return;
        win.focus();
        win.print();
      };
      win.document.open();
      win.document.write(html);
      win.document.close();
      if(win.document.readyState==="complete")void printWhenReady();
      else win.addEventListener("load",printWhenReady,{once:true});
    } catch(error) {
      console.error("[DIVULGACAO] Erro ao preparar impressão",error);
      if (!win.closed) win.close();
      alert("Não foi possível preparar a divulgação para impressão.");
    }
  }

  function modalShow(show) {
    const el = MODAL.wrap();
    if (!el) return;

    el.style.display = show ? "flex" : "none";
    el.setAttribute("aria-hidden", show ? "false" : "true");
  }


  function getModalLoadingElements() {
    return {
      overlay: document.getElementById("nfModalLoading"),
      title: document.getElementById("nfModalLoadingTitle"),
      sub: document.getElementById("nfModalLoadingSub"),
      btnSave: document.getElementById("btnSave"),
      btnCancel: document.getElementById("btnCancel"),
      btnClose: document.getElementById("btnCloseModal"),
    };
  }

  function setModalButtonsDisabled(disabled) {
    const els = getModalLoadingElements();
    [els.btnSave, els.btnCancel, els.btnClose].forEach((btn) => {
      if (btn) btn.disabled = !!disabled;
    });
  }

  function showModalLoading(title, sub) {
    STATE.modalBusy = true;
    const els = getModalLoadingElements();

    if (els.title) els.title.textContent = title || "Aguarde...";
    if (els.sub) els.sub.textContent = sub || "Processando informações.";

    if (els.overlay) {
      els.overlay.classList.add("show");
      els.overlay.setAttribute("aria-hidden", "false");
    }

    setModalButtonsDisabled(true);
  }

  function hideModalLoading() {
    const els = getModalLoadingElements();

    if (els.overlay) {
      els.overlay.classList.remove("show");
      els.overlay.setAttribute("aria-hidden", "true");
    }

    setModalButtonsDisabled(false);
    STATE.modalBusy = false;
  }

  function clearModalFields() {
    STATE.editingId = "";
    STATE.pendingCreateId = "";
    STATE.editingUf = "";

    if (MODAL.title()) MODAL.title().textContent = "Novo Frete";

    [
      MODAL.origem(), MODAL.coleta(), MODAL.localizacaoColeta(), MODAL.destino(), MODAL.localizacaoDescarga(), MODAL.descarga(),
      MODAL.produto(), MODAL.km(), MODAL.ped(), MODAL.volume(), MODAL.icms(),
      MODAL.empresa(), MODAL.motorista(), MODAL.sat(), MODAL.porta(),
      MODAL.transito(), MODAL.obs()
    ].forEach((el) => {
      if (el) el.value = "";
    });

    if (MODAL.status()) MODAL.status().value = "LIBERADO";
    if (MODAL.regional()) MODAL.regional().value = "";
    if (MODAL.filial()) MODAL.filial().value = "";
    if (MODAL.cliente()) MODAL.cliente().value = "";
    if (MODAL.contato()) MODAL.contato().value = "";
  }

  function fillModalSelectors() {
    setSelectOptions(MODAL.regional(), DIRECTORY.regionais.map(upper), "SELECIONE A REGIONAL");
    setSelectOptions(MODAL.cliente(), DIRECTORY.clientes.map(upper), "SELECIONE O CLIENTE");
    setSelectOptions(MODAL.filial(), [], "SELECIONE A FILIAL");
    setSelectOptions(MODAL.contato(), [], "SELECIONE O CONTATO");

    const regionalEl = MODAL.regional();
    const filialEl = MODAL.filial();

    if (regionalEl && !regionalEl.dataset.nfCadastrosBound) {
      regionalEl.dataset.nfCadastrosBound = "1";

      regionalEl.addEventListener("change", () => {
        const reg = upper(regionalEl.value);
        const filiais = (DIRECTORY.filiaisPorRegional?.[reg] || []).map(upper);

        setSelectOptions(MODAL.filial(), filiais, "SELECIONE A FILIAL");
        setSelectOptions(MODAL.contato(), [], "SELECIONE O CONTATO");
      });
    }

    if (filialEl && !filialEl.dataset.nfCadastrosBound) {
      filialEl.dataset.nfCadastrosBound = "1";

      filialEl.addEventListener("change", () => {
        const filial = upper(filialEl.value);
        const contatos = (DIRECTORY.contatosPorFilial?.[filial] || [])
          .map((c) => upper(c.nome))
          .filter(Boolean);

        setSelectOptions(MODAL.contato(), contatos, "SELECIONE O CONTATO");

        if (contatos.length === 1 && MODAL.contato()) {
          MODAL.contato().value = contatos[0];
        }
      });
    }
  }

  function fillModalFromRow(row) {
    STATE.editingId = safeText(row.id);

    if (MODAL.title()) MODAL.title().textContent = "Editar Frete";

    if (MODAL.regional()) MODAL.regional().value = upper(row.regional);
    MODAL.regional()?.dispatchEvent(new Event("change"));

    if (MODAL.filial()) MODAL.filial().value = upper(row.filial);
    MODAL.filial()?.dispatchEvent(new Event("change"));

    if (MODAL.cliente()) MODAL.cliente().value = upper(row.cliente);
    if (MODAL.contato()) MODAL.contato().value = upper(row.contato);

    STATE.editingUf = safeText(row.uf);
    if (MODAL.origem()) MODAL.origem().value = safeText(row.origem);
    if (MODAL.coleta()) MODAL.coleta().value = safeText(row.coleta);
    if (MODAL.localizacaoColeta()) MODAL.localizacaoColeta().value = getColetaLocation(row);
    if (MODAL.destino()) MODAL.destino().value = safeText(row.destino);
    if (MODAL.localizacaoDescarga()) MODAL.localizacaoDescarga().value = getDescargaLocation(row);
    if (MODAL.descarga()) MODAL.descarga().value = safeText(row.descarga);
    if (MODAL.produto()) MODAL.produto().value = safeText(row.produto);
    if (MODAL.km()) MODAL.km().value = safeText(row.km);
    if (MODAL.ped()) MODAL.ped().value = safeText(row.pedagioEixo);
    if (MODAL.volume()) MODAL.volume().value = safeText(row.volume);
    if (MODAL.icms()) MODAL.icms().value = safeText(row.icms);
    if (MODAL.empresa()) MODAL.empresa().value = normalizeMoneyInput(row.valorEmpresa);
    if (MODAL.motorista()) MODAL.motorista().value = normalizeMoneyInput(row.valorMotorista);
    if (MODAL.sat()) MODAL.sat().value = safeText(row.pedidoSat);
    if (MODAL.porta()) MODAL.porta().value = safeText(row.porta);
    if (MODAL.transito()) MODAL.transito().value = safeText(row.transito);
    if (MODAL.status()) MODAL.status().value = normalizeFreteStatus(row.status) || "LIBERADO";
    if (MODAL.obs()) MODAL.obs().value = cleanObsText(row.obs);
  }

  function collectModalPayload() {
    return {
      regional: upper(MODAL.regional()?.value),
      filial: upper(MODAL.filial()?.value),
      cliente: upper(MODAL.cliente()?.value),
      contato: upper(MODAL.contato()?.value),
      origem: upper(MODAL.origem()?.value),
      coleta: upper(MODAL.coleta()?.value),
      localizacao: safeText(MODAL.localizacaoColeta()?.value),
      localizacaoColeta: safeText(MODAL.localizacaoColeta()?.value),
      destino: upper(MODAL.destino()?.value),
      uf: safeText(STATE.editingUf),
      localizacaoDescarga: safeText(MODAL.localizacaoDescarga()?.value),
      descarga: upper(MODAL.descarga()?.value),
      volume: safeText(MODAL.volume()?.value),
      valorEmpresa: normalizeMoneyInput(MODAL.empresa()?.value),
      valorMotorista: normalizeMoneyInput(MODAL.motorista()?.value),
      km: safeText(MODAL.km()?.value),
      pedagioEixo: safeText(MODAL.ped()?.value),
      produto: upper(MODAL.produto()?.value),
      icms: safeText(MODAL.icms()?.value),
      pedidoSat: upper(MODAL.sat()?.value),
      porta: safeText(MODAL.porta()?.value),
      transito: safeText(MODAL.transito()?.value),
      status: normalizeFreteStatus(MODAL.status()?.value),
      obs: encodeObsLocations(
        cleanObsText(upperKeepSpaces(MODAL.obs()?.value).trim()),
        safeText(MODAL.localizacaoColeta()?.value),
        safeText(MODAL.localizacaoDescarga()?.value)
      ),
    };
  }

  function validateModalPayload(p) {
    const missing = [];

    if (!p.regional) missing.push("REGIONAL");
    if (!p.filial) missing.push("FILIAL");
    if (!p.cliente) missing.push("CLIENTE");
    if (!p.contato) missing.push("CONTATO");
    if (!p.origem) missing.push("ORIGEM");
    if (!p.destino) missing.push("DESTINO");
    if (!p.km) missing.push("KM");
    if (!p.valorMotorista) missing.push("VLR MOTORISTA");

    if (missing.length) {
      alert("Preencha: " + missing.join(", "));
      return false;
    }

    if (p.localizacaoColeta && !isHttpLocation(p.localizacaoColeta)) {
      alert("A Localização da coleta deve ser um link válido do Google Maps.");
      return false;
    }

    if (p.localizacaoDescarga && !isHttpLocation(p.localizacaoDescarga)) {
      alert("A Localização da descarga deve ser um link válido do Google Maps.");
      return false;
    }

    return true;
  }

  async function saveFrete(payload) {
    if (STATE.editingId) {
      return await apiGet({ action: "fretes_update", id: STATE.editingId, ...payload });
    }

    if (!STATE.pendingCreateId) {
      STATE.pendingCreateId = createFreteId();
    }

    return await apiGet({
      action: "fretes_add",
      id: STATE.pendingCreateId,
      ...payload
    });
  }

  async function handleSave() {
    if (STATE.modalBusy) return;

    const payload = collectModalPayload();

    if (!validateModalPayload(payload)) return;

    try {
      showModalLoading("Salvando Frete...", "Sincronizando. Aguarde alguns segundos.");
      setStatus("💾 Salvando...");

      const editingId = safeText(STATE.editingId);

      if (!editingId && !STATE.pendingCreateId) {
        STATE.pendingCreateId = createFreteId();
      }

      const requestId = editingId || safeText(STATE.pendingCreateId);
      const result = await saveFrete(payload);
      const data = result?.data || {};
      const serverRow = [data?.row, data?.frete, data?.item, data?.data, data]
        .find((item) => item && typeof item === "object" && !Array.isArray(item)) || {};
      const savedId = safeText(serverRow.id || data.id || requestId);

      let confirmationFailed = false;
      if (savedId) {
        const nextRow = {
          ...payload,
          ...serverRow,
          id: savedId,
          status: normalizeFreteStatus(serverRow.status || payload.status),
          ultimaAlteracao: serverRow.ultimaAlteracao || data.ultimaAlteracao || nowUltimaAlteracaoBR()
        };
        const index = STATE.rows.findIndex((row) => safeText(row.id) === savedId);

        const prior = index >= 0 ? STATE.rows[index] : null;
        const movementChanged = !prior || movementValues(nextRow).some((value, i) => value !== movementValues(prior)[i]);
        const savedRow = { ...prior, ...nextRow };
        if (STATE.movementTracking && movementChanged) delete savedRow.portaTransitoConfirmadoEm;
        if (index >= 0) STATE.rows[index] = savedRow;
        else STATE.rows.unshift(savedRow);
        if (movementChanged) {
          try { await confirmMovementFor(savedRow); } catch { confirmationFailed = true; }
        }

        if(window.NFDriverFreights?.enabled(freightModule)){
          try{await window.NFDriverFreights.afterSave(applyPisoSN([nextRow])[0],freightModule,{whatsappEmbarcador:whatsappForDriverFreight(nextRow)});}
          catch(error){alert("Frete salvo, mas não foi possível atualizar a divulgação no app: "+error.message);}
        }
        fillTopFilters(STATE.rows);
        applyFilters();
        renderPreview(nextRow);
        updateBulkUI();
      }

      STATE.pendingCreateId = "";
      modalShow(false);
      setStatus(confirmationFailed ? "⚠️ Frete salvo; confirme Porta e Trânsito na linha." :
        savedId ? "✅ Salvo sem recarregar toda a planilha" : "✅ Salvo • atualizando lista em segundo plano");

      if (!savedId) {
        void atualizar({ background: true });
      }
    } catch (e) {
      setStatus("❌ Erro ao salvar");
      alert(e.message || "Falha ao salvar.");
    } finally {
      hideModalLoading();
    }
  }

  async function openNewModal() {
    if(window.__PORTAL_TENANT_SESSION?.tenantMode===true){
      await carregarCadastrosFretes();
      fillModalSelectors();
    }
    clearModalFields();
    modalShow(true);
  }

  async function openEditModal(row) {
    if(window.__PORTAL_TENANT_SESSION?.tenantMode===true){
      await carregarCadastrosFretes();
      fillModalSelectors();
    }
    clearModalFields();
    fillModalFromRow(row);
    modalShow(true);
  }

  function closeModal(force) {
    if (STATE.modalBusy && !force) return;

    showModalLoading("Cancelando...", "Fechando a janela com segurança.");

    setTimeout(() => {
      modalShow(false);
      hideModalLoading();
    }, 180);
  }

  async function atualizar(options = {}) {
    if (STATE.syncPromise) return STATE.syncPromise;

    const syncPromise = (async () => {
      const startedAt = nowPerformance();
      const hadRows = STATE.rows.length > 0;

      try {
        setStatus(hadRows || options.background
          ? "🔄 Atualizando fretes em segundo plano..."
          : "🔄 Carregando fretes...");

        const requestStartedAt = nowPerformance();
        const res = await apiGet({ action: "fretes_list" });
        recordPerformance("fretes-api", requestStartedAt);

        const payload = res?.data ?? {};
        const rows = Array.isArray(payload)
          ? payload
          : Array.isArray(payload.data)
            ? payload.data
            : Array.isArray(payload.rows)
              ? payload.rows
              : Array.isArray(payload.fretes)
                ? payload.fretes
                : Array.isArray(payload.items)
                  ? payload.items
                  : [];

        const renderStartedAt = nowPerformance();
        const nextRows = rows.map((row) => ({
          ...row,
          status: normalizeFreteStatus(row.status)
        }));

        STATE.rows = nextRows;
        STATE.movementTracking = !!$("#fPortaTransitoAtrasado") && res.freightMovementTracking;
        const movementFilter = $("#nfMovementFilter");
        if (movementFilter) movementFilter.hidden = !STATE.movementTracking;
        if (!STATE.movementTracking && $("#fPortaTransitoAtrasado")) $("#fPortaTransitoAtrasado").checked = false;
        STATE.lastSuccessfulSyncAt = Date.now();

        fillTopFilters(STATE.rows);
        applyFilters();
        updateBulkUI();
        recordPerformance("renderizacao", renderStartedAt);

        const elapsedMs = recordPerformance("fretes-total", startedAt);
        setStatus(`✅ ${STATE.rows.length} fretes atualizados em ${formatElapsed(elapsedMs)}`);
        return true;
      } catch (e) {
        console.error("[fretes] erro ao atualizar:", e);
        const message = friendlySyncError(e);

        setStatus(hadRows
          ? `⚠️ ${message} Mantendo os dados exibidos.`
          : `❌ ${message}`);
        return false;
      }
    })();

    STATE.syncPromise = syncPromise;

    try {
      return await syncPromise;
    } finally {
      if (STATE.syncPromise === syncPromise) STATE.syncPromise = null;
    }
  }

  function ensureFloatingHorizontalBar() {
    if (STATE.floatingBarReady) return;

    if (document.getElementById("nfFloatingHBar")) {
      STATE.floatingBarReady = true;
      return;
    }

    const style = document.createElement("style");
    style.id = "nfFloatingHBarStyle";
    style.textContent = `
      #nfFloatingHBar{
        position:fixed;
        left:12px;
        right:330px;
        bottom:8px;
        height:18px;
        display:none;
        z-index:9999;
        background:rgba(255,255,255,.96);
        border:1px solid rgba(15,23,42,.12);
        border-radius:999px;
        box-shadow:0 4px 14px rgba(0,0,0,.12);
        overflow-x:auto;
        overflow-y:hidden;
        backdrop-filter:blur(6px);
      }

      body.preview-hidden #nfFloatingHBar{
        right:12px;
      }

      #nfFloatingHBarInner{
        height:1px;
      }

      @media(max-width:1250px){
        #nfFloatingHBar{
          right:12px;
        }
      }
    `;
    document.head.appendChild(style);

    const bar = document.createElement("div");
    bar.id = "nfFloatingHBar";
    bar.innerHTML = `<div id="nfFloatingHBarInner"></div>`;
    document.body.appendChild(bar);

    STATE.floatingBarReady = true;
  }

  function syncFloatingHorizontalBar() {
    ensureFloatingHorizontalBar();

    const wrap = document.querySelector(".tableWrap");
    const bar = document.getElementById("nfFloatingHBar");
    const inner = document.getElementById("nfFloatingHBarInner");

    if (!wrap || !bar || !inner) return;

    const hasOverflow = wrap.scrollWidth > wrap.clientWidth + 2;

    if (!hasOverflow) {
      bar.style.display = "none";
      return;
    }

    inner.style.width = wrap.scrollWidth + "px";
    bar.style.display = "block";

    if (!STATE.floatingSyncing) bar.scrollLeft = wrap.scrollLeft;
  }

  function bindFloatingHorizontalBar() {
    ensureFloatingHorizontalBar();

    const wrap = document.querySelector(".tableWrap");
    const bar = document.getElementById("nfFloatingHBar");

    if (!wrap || !bar) return;

    wrap.addEventListener("scroll", () => {
      if (STATE.floatingSyncing) return;

      STATE.floatingSyncing = true;
      bar.scrollLeft = wrap.scrollLeft;
      STATE.floatingSyncing = false;
    }, { passive: true });

    bar.addEventListener("scroll", () => {
      if (STATE.floatingSyncing) return;

      STATE.floatingSyncing = true;
      wrap.scrollLeft = bar.scrollLeft;
      STATE.floatingSyncing = false;
    }, { passive: true });

    window.addEventListener("resize", syncFloatingHorizontalBar, { passive: true });
    window.addEventListener("scroll", syncFloatingHorizontalBar, { passive: true });
  }

  function bindFilters() {
    $("#fRegional")?.addEventListener("change", applyFilters);
    $("#fFilial")?.addEventListener("change", applyFilters);
    $("#fContato")?.addEventListener("change", applyFilters);
    $("#fBusca")?.addEventListener("input", applyFilters);
    $("#fPortaTransitoAtrasado")?.addEventListener("change", applyFilters);
    if ($("#fPortaTransitoAtrasado")) {
      setInterval(refreshMovementDisplay, 60_000);
      document.addEventListener("visibilitychange", refreshMovementDisplay);
    }
  }

  function bindMoneyMask(inputEl) {
    if (!inputEl) return;

    inputEl.addEventListener("blur", () => {
      inputEl.value = normalizeMoneyInput(inputEl.value);
    });
  }

  function initUppercaseFields() {
    [
      MODAL.origem(), MODAL.coleta(), MODAL.destino(),
      MODAL.descarga(), MODAL.produto(), MODAL.sat(), MODAL.obs()
    ].forEach((el) => {
      if (!el) return;

      el.addEventListener("input", () => {
        const start = el.selectionStart;
        const end = el.selectionEnd;

        el.value = upperKeepSpaces(el.value);

        if (start !== null && end !== null) {
          el.setSelectionRange(start, end);
        }
      });
    });
  }

  function initMasks() {
    bindMoneyMask(MODAL.empresa());
    bindMoneyMask(MODAL.motorista());
  }

  function abrirOrdemOff() {
    window.location.href = window.portalTenantHref?.("ordem.html") || "./ordem.html";
  }

  function abrirShareClientes() {
    window.location.href = window.portalTenantHref?.("share-clientes.html") || "./share-clientes.html";
  }

  function bindButtons() {
    // Amarração direta dos botões principais
    $("#btnReloadFromSheets")?.addEventListener("click", atualizar);
    $("#btnNew")?.addEventListener("click", openNewModal);
    $("#btnCloseModal")?.addEventListener("click", closeModal);
    $("#btnCancel")?.addEventListener("click", closeModal);
    $("#btnSave")?.addEventListener("click", handleSave);
    $("#btnDivulgacaoFrete")?.addEventListener("click", openDivulgacaoFrete);
    $("#btnOrdem")?.addEventListener("click", abrirOrdemOff);
    $("#btnShareClientes")?.addEventListener("click", abrirShareClientes);
    $("#btnShareCliente")?.addEventListener("click", abrirShareClientes);
    $("#btnShare")?.addEventListener("click", abrirShareClientes);

    // Segurança extra: captura por delegação.
    // Isso resolve casos de botão recriado, botão duplicado ou listener perdido.
    if (!document.body.dataset.nfFretesDelegatedClicks) {
      document.body.dataset.nfFretesDelegatedClicks = "1";

      document.addEventListener("click", (e) => {
        const btn = e.target.closest("button");
        if (!btn) return;

        const id = btn.id || "";

        if (id === "btnSave") {
          e.preventDefault();
          e.stopPropagation();
          handleSave();
          return;
        }

        if (id === "btnCancel" || id === "btnCloseModal") {
          e.preventDefault();
          e.stopPropagation();
          closeModal();
          return;
        }

        if (id === "btnNew") {
          e.preventDefault();
          e.stopPropagation();
          openNewModal();
          return;
        }

        if (id === "btnReloadFromSheets") {
          e.preventDefault();
          e.stopPropagation();
          atualizar();
          return;
        }

        if (id === "btnOrdem") {
          e.preventDefault();
          e.stopPropagation();
          abrirOrdemOff();
          return;
        }

        if (id === "btnShareClientes" || id === "btnShareCliente" || id === "btnShare") {
          e.preventDefault();
          e.stopPropagation();
          abrirShareClientes();
          return;
        }

        if (id === "btnDivulgacaoFrete") {
          e.preventDefault();
          e.stopPropagation();
          openDivulgacaoFrete();
          return;
        }

        if (id === "nfModel1Btn") {
          e.preventDefault();
          e.stopPropagation();
          setPreviewModel(1);
          return;
        }

        if (id === "nfModel2Btn") {
          e.preventDefault();
          e.stopPropagation();
          setPreviewModel(2);
          return;
        }
      });
    }

    MODAL.wrap()?.addEventListener("click", (e) => {
      if (STATE.modalBusy) return;
      if (e.target === MODAL.wrap()) closeModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (STATE.modalBusy) {
          e.preventDefault();
          return;
        }
        closeModal();
      }
    });

    ["#w9", "#w4", "#w7", "#w6", "#w5"].forEach((sel) => {
      document.querySelector(sel)?.addEventListener("input", applyFilters);
    });

    $("#btnResetWeights")?.addEventListener("click", () => {
      if ($("#w9")) $("#w9").value = "47";
      if ($("#w4")) $("#w4").value = "39";
      if ($("#w7")) $("#w7").value = "36";
      if ($("#w6")) $("#w6").value = "31";
      if ($("#w5")) $("#w5").value = "26";
      applyFilters();
    });

    $("#btnSaveWeights")?.addEventListener("click", () => {
      applyFilters();
      alert("Pesos recalculados ✅");
    });
  }

  function bindModoRaio() {
    const model1Btn = document.getElementById("nfModel1Btn");
    const model2Btn = document.getElementById("nfModel2Btn");
    const model3Btn = document.getElementById("nfModel3Btn");
    const model4Btn = document.getElementById("nfModel4Btn");

    if (model1Btn && !model1Btn.dataset.nfModelBound) {
      model1Btn.dataset.nfModelBound = "1";
      model1Btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setPreviewModel(1);
      });
    }

    if (model2Btn && !model2Btn.dataset.nfModelBound) {
      model2Btn.dataset.nfModelBound = "1";
      model2Btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setPreviewModel(2);
      });
    }

    if (model3Btn && !model3Btn.dataset.nfModelBound) {
      model3Btn.dataset.nfModelBound = "1";
      model3Btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setPreviewModel(3);
      });
    }

    if (model4Btn && !model4Btn.dataset.nfModelBound) {
      model4Btn.dataset.nfModelBound = "1";
      model4Btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setPreviewModel(4);
      });
    }

    syncPreviewModelUI();

    document.getElementById("btnSelecionarTodosVisiveis")?.addEventListener("click", () => {
      const visible = getFilteredRows().filter((r) => safeText(r.id));
      const allSelected = visible.length && visible.every((r) => STATE.selectedIds.has(safeText(r.id)));

      visible.forEach((r) => {
        if (allSelected) STATE.selectedIds.delete(safeText(r.id));
        else STATE.selectedIds.add(safeText(r.id));
      });

      applyFilters();
      updateBulkUI();

      const selected = getSelectedRows();
      if (selected.length >= 2) {
        STATE.previewRow = selected[0];
        syncMultiFreteModelNF(selected);
      }
    });

    document.getElementById("nfSelectAll")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      const visible = getFilteredRows().filter((r) => safeText(r.id));

      visible.forEach((r) => {
        const id = safeText(r.id);
        if (!id) return;

        if (checked) STATE.selectedIds.add(id);
        else STATE.selectedIds.delete(id);
      });

      applyFilters();
      updateBulkUI();

      const selected = getSelectedRows();
      if (selected.length >= 2) {
        STATE.previewRow = selected[0];
        syncMultiFreteModelNF(selected);
      }
    });

    document.getElementById("btnGerarPacoteJPG")?.addEventListener("click", gerarPacoteJPG);
    document.getElementById("btnEnviarWhatsAppPacote")?.addEventListener("click", enviarWhatsAppPacote);
    document.getElementById("nfBaixarJPG")?.addEventListener("click", () => downloadDivulgacaoJPG(STATE.previewRow || getFilteredRows()[0]));
    document.getElementById("nfCopiarImagem")?.addEventListener("click", () => copyPreviewImage(STATE.previewRow || getFilteredRows()[0]));
    document.getElementById("nfEnviarWhatsapp")?.addEventListener("click", () => {
      const row = STATE.previewRow || getFilteredRows()[0];
      if (row) enviarWhatsAppRow(row);
    });
    document.getElementById("nfCopiarMensagem")?.addEventListener("click", () => copyMessage(STATE.previewRow || getFilteredRows()[0]));
    document.getElementById("nfClosePreview")?.addEventListener("click", () => {
      const workspace = document.querySelector(".fretes-workspace");
      if (!workspace) return;

      workspace.classList.toggle("preview-hidden");

      document.body.classList.toggle(
        "preview-hidden",
        workspace.classList.contains("preview-hidden")
      );

      setTimeout(syncFloatingHorizontalBar, 80);
      setTimeout(syncFloatingHorizontalBar, 240);
    });
  }

  async function init() {
    const initStartedAt = nowPerformance();
    ensureFloatingHorizontalBar();

    rebuildContactPhoneMap();
    fillModalSelectors();

    initUppercaseFields();
    initMasks();
    bindButtons();
    bindFilters();
    bindFloatingHorizontalBar();
    bindModoRaio();
    restorePreviewModel();

    setStatus("🔐 Validando sessão...");
    await waitForPortalReady();
    if(window.NFDriverFreights?.enabled(freightModule)){
      void window.NFDriverFreights.refresh(freightModule)
        .then(()=>applyFilters())
        .catch(error=>console.warn("[DRIVER FREIGHTS] publicação indisponível:",error.message));
    }

    // A tabela é a informação principal da tela e deve começar primeiro.
    // Os cadastros começam vazios e são consultados na planilha em paralelo.
    const fretesPromise = atualizar();
    void carregarCadastrosFretes({ background: true })
      .then(() => { fillModalSelectors(); window.NFFilialMovimentacao?.render(STATE.rows, DIRECTORY); })
      .catch((error) => console.error("[fretes] falha ao atualizar cadastros em segundo plano:", error));

    await fretesPromise;
    recordPerformance("inicializacao", initStartedAt);

    setTimeout(syncFloatingHorizontalBar, 200);
    setTimeout(syncFloatingHorizontalBar, 600);
  }

  window.addEventListener("DOMContentLoaded", () => {
    init().catch((e) => {
      console.error("[fretes] falha na inicialização:", e);
      setStatus(`❌ ${friendlySyncError(e)}`);
    });
  });
})();
