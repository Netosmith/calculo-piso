export const MOVEMENT_RESOURCE = "porta-transito-confirmacao";

function textValue(value, { limit = 128 } = {}) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  if (typeof value === "number" && !Number.isFinite(value)) return "";
  const text = String(value).trim();
  return text.length <= limit ? text : "";
}

function quantity(value) {
  const text = textValue(value);
  return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, "") : text;
}

export function movementOf(row) {
  return [quantity(row?.porta), quantity(row?.transito)];
}

function rowsIn(data, depth = 0) {
  if (Array.isArray(data)) return data.filter(row => row && typeof row === "object" && !Array.isArray(row));
  if (!data || typeof data !== "object" || depth > 6) return [];
  for (const key of ["data", "rows", "fretes", "items", "registros", "result"]) {
    const list = rowsIn(data[key], depth + 1);
    if (list.length) return list;
  }
  return [];
}

export async function overlayMovementConfirmations(db, tenant, module, data) {
  const rows = rowsIn(data);
  for (const row of rows) delete row.portaTransitoConfirmadoEm;
  const ids = [...new Set(rows.map(row => textValue(row.id)).filter(Boolean))];
  if (!ids.length) {
    // Validate the storage even for an empty list before advertising support.
    await db.prepare("SELECT confirmed_at FROM freight_movement_confirmations LIMIT 0").all();
    return;
  }
  const stored = new Map();
  for (let i = 0; i < ids.length; i += 80) {
    const slice = ids.slice(i, i + 80);
    const { results } = await db.prepare(
      `SELECT freight_id, porta, transito, confirmed_at FROM freight_movement_confirmations
       WHERE tenant_id = ? AND module_id = ? AND freight_id IN (${slice.map(() => "?").join(",")})`
    ).bind(tenant, module, ...slice).all();
    for (const item of results) stored.set(item.freight_id, item);
  }
  for (const row of rows) {
    const item = stored.get(textValue(row.id));
    const [porta, transito] = movementOf(row);
    const timestamp = Number(item?.confirmed_at);
    if (item && porta && transito && porta === item.porta && transito === item.transito &&
        Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp <= Date.now()) {
      row.portaTransitoConfirmadoEm = timestamp;
    }
  }
}

export async function confirmMovement(db, tenant, module, params, readFreights, now = Date.now) {
  const id = textValue(params.id);
  const [porta, transito] = movementOf(params);
  if (!id || !porta || !transito) {
    return { status: 400, error: "Preencha Porta e Trânsito. Se não houver veículos, use 0." };
  }
  // Restrict the write to a row the current user can actually read from the
  // same Apps Script gateway, and confirm only the values shown to the user.
  const row = rowsIn(await readFreights()).find(item => textValue(item.id) === id);
  if (!row) return { status: 404, error: "Frete não encontrado nesta base." };
  const status = String(row.status ?? "").trim().toUpperCase();
  const [currentPorta, currentTransito] = movementOf(row);
  if (["SUSPENSO", "BLOQUEADO"].includes(status) || porta !== currentPorta || transito !== currentTransito) {
    return { status: 409, error: "O frete mudou. Atualize a lista e confira Porta e Trânsito novamente." };
  }
  const confirmedAt = now();
  await db.prepare(
    `INSERT INTO freight_movement_confirmations (tenant_id, module_id, freight_id, porta, transito, confirmed_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, module_id, freight_id) DO UPDATE
       SET porta = excluded.porta, transito = excluded.transito, confirmed_at = excluded.confirmed_at
       WHERE excluded.confirmed_at >= freight_movement_confirmations.confirmed_at`
  ).bind(tenant, module, id, porta, transito, confirmedAt).run();
  return { status: 200, data: { portaTransitoConfirmadoEm: confirmedAt } };
}

export async function clearMovement(db, tenant, module, value) {
  const id = textValue(value);
  if (!id) return;
  await db.prepare(
    "DELETE FROM freight_movement_confirmations WHERE tenant_id = ? AND module_id = ? AND freight_id = ?"
  ).bind(tenant, module, id).run();
}
