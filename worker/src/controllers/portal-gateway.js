import { LEGACY_NOVA_FROTA, tenantIdForLegacySession } from "../config/transportadoras.js";
import { callAppsScript } from "../services/appscript.js";
import { getSession, readSessionId } from "../services/session.js";
import { hasModulePin } from "../services/module-pin.js";
import { canRunGatewayAction, MODULE_ACTIONS } from "../services/permissions.js";
import {isNovaFrotaModuleEnabled,readNovaFrotaModules} from "../services/nova-frota-modules.js";
import {modulesForProfile} from "../services/profile-access.js";
import {effectiveSolicRole} from "../services/solicitacoes-user-access.js";
import { getMaintenanceState, isAdministrator } from "../services/maintenance.js";
import { readJson } from "../utils/validation.js";
import { errorResponse, success } from "../utils/response.js";

const FREIGHT_READ_CACHE_PREFIX = "gateway:freights:v1:";
const FREIGHT_READ_CACHE_TTL_SECONDS = 6 * 60 * 60;
// Intervalo mínimo entre regravações do cache de fretes quando o conteúdo
// não mudou. Sem isso, cada leitura (poll de 60s da tela) consumia uma
// gravação do KV e estourava a cota diária gratuita.
const FREIGHT_READ_CACHE_MIN_REWRITE_MS = 5 * 60 * 1000;

function freightReadCacheKey(session, moduleName) {
  const estado = String(session?.estado || "GLOBAL").trim().toUpperCase() || "GLOBAL";
  return `${FREIGHT_READ_CACHE_PREFIX}${tenantIdForLegacySession(session)}:${moduleName}:${estado}`;
}

async function readFreightReadCache(env, session, moduleName) {
  if (!env?.SESSIONS) return null;
  try {
    const raw = await env.SESSIONS.get(freightReadCacheKey(session, moduleName));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.data) return null;
    return parsed;
  } catch (error) {
    console.warn("[FRETES CACHE] Falha ao ler cache", {
      moduleName,
      message: String(error?.message || error)
    });
    return null;
  }
}

// Decide se vale regravar o cache de fretes: só quando não há cache válido,
// quando passou o intervalo mínimo desde a última gravação ou quando o
// conteúdo mudou. A comparação é por JSON serializado; ordem de chaves
// diferente gera falso positivo (regrava), nunca falso negativo.
export function shouldRewriteFreightCache(cached, data, now = Date.now()) {
  if (!cached || typeof cached !== "object" || !cached.data) return true;
  const cachedAt = Number(cached.cachedAt || 0);
  if (!cachedAt || now - cachedAt >= FREIGHT_READ_CACHE_MIN_REWRITE_MS) return true;
  try {
    return JSON.stringify(cached.data) !== JSON.stringify(data);
  } catch {
    return true;
  }
}

// Agenda a gravação de cache fora do caminho da resposta quando o contexto
// do Worker está disponível; sem ctx (testes/ambientes sem waitUntil),
// aguarda a gravação para não perdê-la no encerramento do processo.
async function scheduleCacheWrite(ctx, writePromise) {
  if (ctx?.waitUntil) {
    ctx.waitUntil(writePromise);
    return;
  }
  await writePromise;
}

async function writeFreightReadCache(env, session, moduleName, data) {
  if (!env?.SESSIONS || data == null) return;
  try {
    await env.SESSIONS.put(
      freightReadCacheKey(session, moduleName),
      JSON.stringify({ cachedAt: Date.now(), data }),
      { expirationTtl: FREIGHT_READ_CACHE_TTL_SECONDS }
    );
  } catch (error) {
    console.warn("[FRETES CACHE] Falha ao salvar cache", {
      moduleName,
      message: String(error?.message || error)
    });
  }
}

function isFreightRead(moduleName, actionName) {
  return ["fretes", "fretes2"].includes(moduleName) && actionName === "read";
}

const HOME_METRICS_CACHE_PREFIX = "home:metrics:v2:";
// Frescor de 10 min: o poll da Home é de 60s; com 45s, praticamente todo
// poll disparava uma regravação no KV em background.
const HOME_METRICS_FRESH_MS = 10 * 60 * 1000;
const HOME_METRICS_STALE_MS = 12 * 60 * 60 * 1000;

function homeMetricsCacheKey(session) {
  const estado = String(session?.estado || "GLOBAL").trim().toUpperCase() || "GLOBAL";
  return `${HOME_METRICS_CACHE_PREFIX}${tenantIdForLegacySession(session)}:${estado}`;
}

async function readHomeMetricsCache(env, session) {
  if (!env?.SESSIONS) return null;
  try {
    const raw = await env.SESSIONS.get(homeMetricsCacheKey(session));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const cachedAt = Number(parsed?.cachedAt || 0);
    const data = parsed?.data;
    if (!cachedAt || !data || typeof data !== "object" || Array.isArray(data)) return null;
    return { cachedAt, ageMs: Math.max(0, Date.now() - cachedAt), data };
  } catch (error) {
    console.warn("[HOME] Falha ao ler cache de métricas", { message: String(error?.message || error) });
    return null;
  }
}

async function writeHomeMetricsCache(env, session, data) {
  if (!env?.SESSIONS || !data || typeof data !== "object" || Array.isArray(data)) return;
  try {
    await env.SESSIONS.put(
      homeMetricsCacheKey(session),
      JSON.stringify({ cachedAt: Date.now(), data }),
      { expirationTtl: 24 * 60 * 60 }
    );
  } catch (error) {
    console.warn("[HOME] Falha ao salvar cache de métricas", { message: String(error?.message || error) });
  }
}

async function requestHomeMetricsFromAppsScript(env, session, params) {
  const result = await callAppsScript(env, {
    action: "portal_gateway",
    method: "POST",
    params: {
      module: "home",
      action: "read",
      payload: params,
      auth: {
        usuario: session.usuario,
        nome: session.nome,
        perfil: session.perfil,
        estado: session.estado,
        estados: session.estados
      }
    }
  });

  if (!result?.ok) {
    throw new Error(result?.error || "O Apps Script recusou a leitura da Home.");
  }

  const data = result.data ?? result;
  await writeHomeMetricsCache(env, session, data);
  return data;
}

function extractGatewayRows(value, depth = 0) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object" || depth > 6) return [];

  const keys = ["data", "rows", "items", "fretes", "registros", "result"];
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
    const rows = extractGatewayRows(value[key], depth + 1);
    if (rows.length || Array.isArray(value[key])) return rows;
  }

  return [];
}

function firstGatewayValue(row, keys, fallback = "") {
  for (const key of keys) {
    if (
      row &&
      Object.prototype.hasOwnProperty.call(row, key) &&
      row[key] !== null &&
      row[key] !== undefined &&
      row[key] !== ""
    ) {
      return row[key];
    }
  }
  return fallback;
}

function sanitizeHomeMapFreight(row, source) {
  return {
    id: String(firstGatewayValue(row, ["id", "idFrete", "ID", "Id"])).trim(),
    source,
    regional: String(firstGatewayValue(row, ["regional", "Regional"])).trim(),
    filial: String(firstGatewayValue(row, ["filial", "Filial", "nomeFilial"])).trim(),
    origem: String(firstGatewayValue(row, ["origem", "Origem", "cidadeOrigem"])).trim(),
    coleta: String(firstGatewayValue(row, ["coleta", "Coleta", "localColeta"])).trim(),
    destino: String(firstGatewayValue(row, ["destino", "Destino", "cidadeDestino"])).trim(),
    descarga: String(firstGatewayValue(row, ["descarga", "Descarga", "localDescarga"])).trim(),
    produto: String(firstGatewayValue(row, ["produto", "Produto"])).trim(),
    contato: String(firstGatewayValue(row, [
      "contato", "Contato", "responsavel", "responsável", "Responsavel", "Responsável"
    ])).trim(),
    valorMotorista: firstGatewayValue(row, [
      "valorMotorista", "vlrMotorista", "freteMotorista",
      "valor_motorista", "Valor Motorista"
    ], ""),
    status: String(firstGatewayValue(row, ["status", "Status"], "LIBERADO")).trim()
  };
}

export async function requestGlobalHomeMapFreights(env, session) {
  const sources = [
    { module: "fretes", source: "FRETES", estado: "GO" },
    { module: "fretes2", source: "FRETES2", estado: "MT" }
  ];

  const results = await Promise.allSettled(
    sources.map(async ({ module, source, estado }) => {
      const result = await callAppsScript(env, {
        action: "portal_gateway",
        method: "POST",
        params: {
          module,
          action: "read",
          payload: {},
          // A leitura é feita pelo Worker em contexto interno e devolvida
          // sanitizada. O usuário não recebe acesso ao módulo completo.
          auth: {
            usuario: session.usuario,
            nome: session.nome,
            perfil: "ADMINISTRADOR",
            estado,
            estados: ["GO", "MT"]
          }
        }
      });

      if (!result?.ok) {
        throw new Error(result?.error || `Falha ao consultar ${module}.`);
      }

      return extractGatewayRows(result.data ?? result)
        .map((row) => sanitizeHomeMapFreight(row, source));
    })
  );

  const rows = results.flatMap((result) =>
    result.status === "fulfilled" ? result.value : []
  );

  if (!rows.length && results.every((result) => result.status === "rejected")) {
    const firstError = results.find((result) => result.status === "rejected");
    throw firstError?.reason || new Error("Não foi possível carregar os fretes da Home.");
  }

  return rows;
}

const ESTADIAS_PRECISION_PREFIX = "estadias:precision:v1:";
const ESTADIAS_PRECISION_FIELDS = [
  "dataHoraChegada",
  "dataHoraSaida",
  "tempoEspera",
  "tempoRetroativo",
  "horasPagar",
  "valorHora",
  "valorTotal",
  "pesoDestino"
];

const REGIONAL_BASE_PREFIX = "cadastros:regional-base:v1:";

const REGIONAL_BASE_DEFAULTS = Object.freeze({
  "GOIAS": "GO",
  "SAO PAULO": "GO",
  "MINAS": "GO",
  "MT SUL": "MT",
  "VALE DO ARAGUAIA": "MT",
  "MT OESTE": "MT",
  "BR163 SUL": "MT",
  "BR163 NORTE": "MT",
  "INDUSTRIAL": "MT",
  "FERTILIZANTES": "MT",
  "AGENCIA DANILO": "MT"
});

function normalizeRegionalBase(value) {
  const base = String(value || "").trim().toUpperCase();
  return base === "GO" || base === "MT" ? base : "";
}

function regionalName(value) {
  return String(
    value?.regional ||
    value?.Regional ||
    value?.nome ||
    value?.Nome ||
    ""
  ).trim().toUpperCase();
}

function regionalId(value) {
  return String(value?.id || value?.ID || "").trim();
}

function regionalBaseKvKeys(value) {
  const keys = [];
  const id = regionalId(value);
  const name = regionalName(value);

  if (id) keys.push(`${REGIONAL_BASE_PREFIX}id:${id}`);
  if (name) keys.push(`${REGIONAL_BASE_PREFIX}name:${encodeURIComponent(name)}`);

  return keys;
}

async function readRegionalBase(env, row) {
  const inline = normalizeRegionalBase(row?.base || row?.Base);
  if (inline) return inline;

  if (env?.SESSIONS) {
    for (const key of regionalBaseKvKeys(row)) {
      try {
        const stored = normalizeRegionalBase(await env.SESSIONS.get(key));
        if (stored) return stored;
      } catch (error) {
        console.warn("[CADASTROS] Falha ao ler base da regional no KV", {
          key,
          message: String(error?.message || error)
        });
      }
    }
  }

  return REGIONAL_BASE_DEFAULTS[regionalName(row)] || "";
}

async function writeRegionalBase(env, row, baseValue) {
  const base = normalizeRegionalBase(baseValue);
  if (!env?.SESSIONS || !base) return base;

  const keys = regionalBaseKvKeys(row);
  if (!keys.length) return base;

  await Promise.all(
    keys.map(async (key) => {
      try {
        await env.SESSIONS.put(key, base);
      } catch (error) {
        console.warn("[CADASTROS] Falha ao salvar base da regional no KV", {
          key,
          message: String(error?.message || error)
        });
      }
    })
  );

  return base;
}

async function overlayRegionalBase(env, data) {
  if (Array.isArray(data)) {
    await Promise.all(
      data.map(async (row) => {
        if (!row || typeof row !== "object" || Array.isArray(row)) return;
        const base = await readRegionalBase(env, row);
        if (base) row.base = base;
      })
    );
    return data;
  }

  if (data && typeof data === "object" && !Array.isArray(data)) {
    // O Apps Script pode responder a listagem como {data:[...]},
    // {rows:[...]} ou diretamente como array. Cobrimos os três formatos.
    let nested = false;

    if (Array.isArray(data.data)) {
      data.data = await overlayRegionalBase(env, data.data);
      nested = true;
    }

    if (Array.isArray(data.rows)) {
      data.rows = await overlayRegionalBase(env, data.rows);
      nested = true;
    }

    if (!nested) {
      const base = await readRegionalBase(env, data);
      if (base) data.base = base;
    }
  }

  return data;
}

function normalizeKey(value) {
  return String(value || "").trim().toLowerCase();
}

function safeParams(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value;
}

function gatewayErrorMessage(error) {
  const message = String(error?.message || error || "").trim();

  if (!message) {
    return "Falha na comunicação segura com o Apps Script.";
  }

  const lower = message.toLowerCase();
  const safePrefixes = [
    "tempo limite excedido",
    "resposta inválida do apps script",
    "apps script respondeu",
    "falha ao enviar",
    "arquivo"
  ];

  if (safePrefixes.some((prefix) => lower.startsWith(prefix))) {
    return message;
  }

  return "Falha na comunicação segura com o Apps Script.";
}

function estadiaId(value) {
  return String(value?.id || value?.ID || "").trim();
}

function estadiaPrecisionKey(id) {
  return `${ESTADIAS_PRECISION_PREFIX}${String(id || "").trim()}`;
}

function precisionFromParams(params) {
  const source = safeParams(params);
  const precision = {};

  for (const field of ESTADIAS_PRECISION_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(source, field)) {
      precision[field] = source[field];
    }
  }

  return precision;
}

async function readEstadiaPrecision(env, id) {
  if (!env?.SESSIONS || !id) return null;

  try {
    const raw = await env.SESSIONS.get(estadiaPrecisionKey(id));
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch (error) {
    console.warn("[ESTADIAS] Falha ao ler precisão de horário", {
      id,
      message: String(error?.message || error)
    });
    return null;
  }
}

async function writeEstadiaPrecision(env, id, params) {
  if (!env?.SESSIONS || !id) return null;

  const incoming = precisionFromParams(params);
  if (!Object.keys(incoming).length) return null;

  try {
    const current = (await readEstadiaPrecision(env, id)) || {};
    const merged = {
      ...current,
      ...incoming,
      precisionUpdatedAt: Date.now()
    };

    await env.SESSIONS.put(
      estadiaPrecisionKey(id),
      JSON.stringify(merged)
    );

    return merged;
  } catch (error) {
    console.warn("[ESTADIAS] Falha ao salvar precisão de horário", {
      id,
      message: String(error?.message || error)
    });
    return null;
  }
}

async function deleteEstadiaPrecision(env, id) {
  if (!env?.SESSIONS || !id) return;

  try {
    await env.SESSIONS.delete(estadiaPrecisionKey(id));
  } catch (error) {
    console.warn("[ESTADIAS] Falha ao remover precisão de horário", {
      id,
      message: String(error?.message || error)
    });
  }
}

function applyPrecision(record, precision) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return record;
  }

  if (!precision) return record;

  for (const field of ESTADIAS_PRECISION_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(precision, field)) {
      record[field] = precision[field];
    }
  }

  return record;
}

async function overlayEstadiasPrecision(env, data) {
  if (!env?.SESSIONS) return data;

  if (Array.isArray(data)) {
    // Antes era feito 1 KV.get para CADA estadia. Com dezenas/centenas de
    // registros isso acrescentava muita latência em toda abertura da tela.
    // Agora listamos somente as chaves que realmente possuem precisão salva
    // e lemos apenas esses poucos registros.
    const recordsById = new Map();

    for (const record of data) {
      const id = estadiaId(record);
      if (id) recordsById.set(id, record);
    }

    if (!recordsById.size) return data;

    try {
      const listed = await env.SESSIONS.list({
        prefix: ESTADIAS_PRECISION_PREFIX,
        limit: 1000
      });

      const keys = Array.isArray(listed?.keys) ? listed.keys : [];
      const precisionKeys = keys
        .map((entry) => String(entry?.name || ""))
        .filter((key) => key.startsWith(ESTADIAS_PRECISION_PREFIX))
        .filter((key) => {
          const id = key.slice(ESTADIAS_PRECISION_PREFIX.length);
          return recordsById.has(id);
        });

      await Promise.all(
        precisionKeys.map(async (key) => {
          const id = key.slice(ESTADIAS_PRECISION_PREFIX.length);
          const precision = await readEstadiaPrecision(env, id);
          applyPrecision(recordsById.get(id), precision);
        })
      );
    } catch (error) {
      // Precisão é uma camada complementar. Nunca deve atrasar ou impedir
      // a listagem principal das estadias.
      console.warn("[ESTADIAS] Overlay de precisão ignorado nesta leitura", {
        message: String(error?.message || error)
      });
    }

    return data;
  }

  const id = estadiaId(data);
  if (!id) return data;

  const precision = await readEstadiaPrecision(env, id);
  return applyPrecision(data, precision);
}

export async function portalGatewayController(request, env, ctx) {
  const sessionId = readSessionId(request);
  const session = await getSession(env, sessionId);

  if (!session) {
    return errorResponse("Sessão inválida ou expirada.", 401);
  }

  // A integração atual do Apps Script contém exclusivamente dados legados da Nova Frota.
  // Negar tenants adicionais até que haja roteamento e autorização por empresa.
  if (tenantIdForLegacySession(session) !== LEGACY_NOVA_FROTA.id) {
    return errorResponse("Integração desta transportadora ainda não provisionada.", 403);
  }

  const maintenance = await getMaintenanceState(env);
  if (maintenance.enabled && !isAdministrator(session)) {
    return errorResponse(
      maintenance.message || "Portal temporariamente indisponível para manutenção.",
      503,
      { maintenance: true, ...maintenance }
    );
  }

  if (!session.estado) {
    return errorResponse("Selecione um estado antes de acessar os módulos.", 409);
  }

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    return errorResponse(error.message, 400);
  }

  const moduleName = normalizeKey(body.module);
  const actionName = normalizeKey(body.action);
  const params = safeParams(body.params);
  const resourceName = normalizeKey(params.resource);

  if (!moduleName || !actionName) {
    return errorResponse("Informe módulo e ação.", 400);
  }

  if (!MODULE_ACTIONS[moduleName]) {
    console.warn("[GATEWAY] Módulo recusado", {
      usuario: session.usuario,
      perfil: session.perfil,
      estado: session.estado,
      moduleName,
      actionName
    });
    return errorResponse("Módulo não autorizado.", 403);
  }


  // Permissões configuráveis pelo proprietário, verificadas também no backend.
  // Solicitações da Home são operações limitadas, não acesso ao painel Administrativo.
  let profileModules;
  try{
    const global=await readNovaFrotaModules(env);
    const owner=Boolean(env.SUPER_ADMIN_USER)&&
      String(env.SUPER_ADMIN_USER).trim().toUpperCase()===String(session.usuario||"").trim().toUpperCase();
    profileModules=await modulesForProfile(env,LEGACY_NOVA_FROTA.id,await effectiveSolicRole(env,LEGACY_NOVA_FROTA.id,session.usuario,session.perfil),global.modules,owner,session.usuario);
  }catch{return errorResponse("Não foi possível verificar os acessos do perfil.",503);}
  const requestOnly=moduleName==="administrativo"&&actionName==="create"&&
    resourceName==="solicitacoes"&&String(session.perfil||"").toUpperCase()!=="PISO";
  if (!requestOnly && !canRunGatewayAction({...session,allowedModules:profileModules}, moduleName, actionName, params)) {
    console.warn("[GATEWAY] Ação recusada", {
      usuario: session.usuario,
      perfil: session.perfil,
      estado: session.estado,
      moduleName,
      actionName
    });
    return errorResponse("Ação não autorizada para este perfil.", 403);
  }

  if(moduleName==="custo-filial"&&!await hasModulePin(request,env,"custo-filial"))
    return errorResponse("Informe a senha de Custo / Filial para acessar este módulo.",403);

  // Liberação da transportadora E autorização histórica do perfil são independentes.
  try{
   if(!["home","home-map"].includes(moduleName)&&
      !await isNovaFrotaModuleEnabled(env,moduleName))
    return errorResponse("Módulo desativado pelo Super Admin da Nova Frota.",403);
  }catch{return errorResponse("Não foi possível validar as permissões da Nova Frota.",503);}

  // Abas antigas podem continuar abertas após a troca da regra. Não deixe
  // a ação desativada chegar à planilha como uma edição comum.
  if (moduleName === "fretes" && resourceName === "porta-transito-confirmacao") {
    return errorResponse("A confirmação manual foi removida. Atualize a página.", 410);
  }

  // Proteção crítica: versões antigas do frontend usavam DELETE para remover
  // anexos e o Apps Script interpretava isso como exclusão do embarque inteiro.
  // Nunca encaminhar DELETE de anexos. A remoção visual/segura é feita por UPDATE.
  if (
    moduleName === "embarques" &&
    actionName === "delete" &&
    ["itinerario", "comprovante", "liberacao"].includes(resourceName)
  ) {
    console.warn("[GATEWAY] DELETE de anexo bloqueado para proteger o embarque", {
      usuario: session.usuario,
      resourceName,
      id: params.id
    });
    return errorResponse(
      "Remoção direta de anexo bloqueada para proteger os dados do embarque. Atualize a página e tente novamente.",
      409
    );
  }

  try {
    if (moduleName === "home-map" && actionName === "read") {
      const rows = await requestGlobalHomeMapFreights(env, session);
      return success({
        module: moduleName,
        action: actionName,
        data: rows
      });
    }

    if (moduleName === "home" && actionName === "read") {
      const cached = await readHomeMetricsCache(env, session);

      if (cached && cached.ageMs <= HOME_METRICS_FRESH_MS) {
        return success({
          module: moduleName,
          action: actionName,
          data: {
            ...cached.data,
            _cache: { source: "worker", stale: false, ageMs: cached.ageMs }
          }
        });
      }

      if (cached && cached.ageMs <= HOME_METRICS_STALE_MS && ctx?.waitUntil) {
        ctx.waitUntil(
          requestHomeMetricsFromAppsScript(env, session, params).catch((error) => {
            console.warn("[HOME] Atualização em background falhou", {
              message: String(error?.message || error)
            });
          })
        );

        return success({
          module: moduleName,
          action: actionName,
          data: {
            ...cached.data,
            _cache: { source: "worker", stale: true, ageMs: cached.ageMs }
          }
        });
      }
    }

    const result = await callAppsScript(env, {
      action: "portal_gateway",
      method: "POST",
      params: {
        module: moduleName,
        action: actionName,
        payload: params,
        auth: {
          usuario: session.usuario,
          nome: session.nome,
          perfil: session.perfil,
          estado: session.estado,
          estados: session.estados
        }
      }
    });

    if (!result?.ok) {
      if (isFreightRead(moduleName, actionName)) {
        const cached = await readFreightReadCache(env, session, moduleName);
        if (cached?.data) {
          console.warn("[FRETES CACHE] Usando dados anteriores após falha do Apps Script", {
            moduleName,
            cachedAt: cached.cachedAt
          });

          return success({
            module: moduleName,
            action: actionName,
            data: cached.data,
            cache: {
              fallback: true,
              cachedAt: cached.cachedAt
            }
          });
        }
      }

      return errorResponse(
        result?.error || "O Apps Script recusou a operação.",
        Number(result?.status) || 502,
        result?.details
      );
    }

    if (isFreightRead(moduleName, actionName)) {
      const freightData = result.data ?? result;
      const cached = await readFreightReadCache(env, session, moduleName);
      if (shouldRewriteFreightCache(cached, freightData)) {
        await scheduleCacheWrite(
          ctx,
          writeFreightReadCache(env, session, moduleName, freightData)
        );
      }
    }

    if (moduleName === "home" && actionName === "read") {
      await scheduleCacheWrite(
        ctx,
        writeHomeMetricsCache(env, session, result.data ?? result)
      );
    }

    // O Apps Script legado normaliza datas de ESTADIAS em HH:mm e elimina
    // os segundos. Mantemos aqui uma camada de precisão no KV para que o
    // Portal preserve HH:mm:ss e os cálculos monetários exatos entre usuários.
    if (moduleName === "estadias") {
      if (actionName === "read") {
        result.data = await overlayEstadiasPrecision(env, result.data);
      }

      if (actionName === "create" || actionName === "update") {
        const id = String(params.id || estadiaId(result.data) || "").trim();

        if (id) {
          const precision = await writeEstadiaPrecision(env, id, params);
          applyPrecision(result.data, precision);
        }
      }

      if (actionName === "delete") {
        await deleteEstadiaPrecision(env, String(params.id || "").trim());
      }
    }

    // O Apps Script de Cadastros ainda trabalha com o esquema antigo de
    // REGIONAIS e pode não devolver a coluna "base" mesmo ela existindo
    // fisicamente na planilha. Mantemos a base GO/MT no gateway para que
    // Cadastro e B.I. recebam a informação completa sem perder compatibilidade.
    if (
      moduleName === "cadastros" &&
      resourceName === "regionais"
    ) {
      if (actionName === "read") {
        result.data = await overlayRegionalBase(env, result.data);
      }

      if (actionName === "create" || actionName === "update") {
        const base = normalizeRegionalBase(params.base);
        const reference = {
          ...(result.data && typeof result.data === "object" && !Array.isArray(result.data)
            ? result.data
            : {}),
          id: params.id || result.data?.id || result.data?.ID || "",
          regional:
            params.regional ||
            result.data?.regional ||
            result.data?.Regional ||
            ""
        };

        if (base) {
          await writeRegionalBase(env, reference, base);

          if (result.data && typeof result.data === "object" && !Array.isArray(result.data)) {
            result.data.base = base;
          }
        } else {
          result.data = await overlayRegionalBase(env, result.data);
        }
      }
    }

    return success({
      module: moduleName,
      action: actionName,
      data: result.data ?? result
    });
  } catch (error) {
    const message = gatewayErrorMessage(error);
    const isTimeout = message.toLowerCase().includes("tempo limite excedido");

    console.error("[GATEWAY] Falha ao chamar Apps Script", {
      moduleName,
      actionName,
      resource: resourceName,
      message: String(error?.message || error)
    });

    if (isFreightRead(moduleName, actionName)) {
      const cached = await readFreightReadCache(env, session, moduleName);
      if (cached?.data) {
        console.warn("[FRETES CACHE] Usando cache no catch do gateway", {
          moduleName,
          cachedAt: cached.cachedAt
        });

        return success({
          module: moduleName,
          action: actionName,
          data: cached.data,
          cache: {
            fallback: true,
            cachedAt: cached.cachedAt
          }
        });
      }
    }

    return errorResponse(
      message,
      isTimeout ? 504 : 502
    );
  }
}
