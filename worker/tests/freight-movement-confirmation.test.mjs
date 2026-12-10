import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { confirmMovement, overlayMovementConfirmations, clearMovement } from "../src/services/freight-movement-confirmation.js";

function fixture(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  const migration = readFileSync(new URL("../migrations/0031_freight_movement_confirmation.sql", import.meta.url), "utf8");
  sql.exec(migration);
  sql.exec(migration);
  return { prepare(query) {
    const statement = sql.prepare(query);
    const bound = values => ({
      all: async () => ({ results: statement.all(...values) }),
      run: async () => statement.run(...values)
    });
    return { ...bound([]), bind: (...values) => bound(values) };
  } };
}
const tenant = "nova-frota", module = "fretes";
const row = { id: "teste-1", porta: 0, transito: 3, status: "LIBERADO" };
const params = { id: row.id, porta: "000", transito: "3" };
const now = 1_800_000_000;
test("persistência compartilhada aceita zero e não depende de preço, observação ou data geral", async t => {
  const db = fixture(t);
  const read = async () => ({ ok: true, data: { rows: [row] } });
  assert.deepEqual(await confirmMovement(db, tenant, module, params, read, () => now),
    { status: 200, data: { portaTransitoConfirmadoEm: now } });
  const later = { ...row, valorEmpresa: 99, obs: "editada", ultimaAlteracao: "nova data" };
  await overlayMovementConfirmations(db, tenant, module, { data: { fretes: [later] } });
  assert.equal(later.portaTransitoConfirmadoEm, now);
  assert.equal(row.portaTransitoConfirmadoEm, undefined);
  const observedChange = { ...later, transito: 4 };
  await overlayMovementConfirmations(db, tenant, module, [observedChange]);
  assert.equal(observedChange.portaTransitoConfirmadoEm, undefined);
  const refreshed = await confirmMovement(db, tenant, module, params, read, () => now + 100);
  assert.equal(refreshed.data.portaTransitoConfirmadoEm, now + 100);
  await confirmMovement(db, tenant, module, params, read, () => now + 10);
  await overlayMovementConfirmations(db, tenant, module, [later]);
  assert.equal(later.portaTransitoConfirmadoEm, now + 100);
  await clearMovement(db, tenant, module, row.id);
  await overlayMovementConfirmations(db, tenant, module, [later]);
  assert.equal(later.portaTransitoConfirmadoEm, undefined);
});
test("bloqueia sem valores, sem visibilidade, suspenso e dados divergentes", async t => {
  const db = fixture(t);
  const invoke = (next, data) => confirmMovement(db, tenant, module, next, async () => data);
  assert.equal((await invoke({ ...params, porta: "" }, [row])).status, 400);
  assert.equal((await invoke(params, [{ ...row, id: "outro" }])).status, 404);
  assert.equal((await invoke(params, [{ ...row, status: "SUSPENSO" }])).status, 409);
  assert.equal((await invoke(params, [{ ...row, status: "BLOQUEADO" }])).status, 409);
  assert.equal((await invoke(params, [{ ...row, transito: "8" }])).status, 409);
  const snapshot = { ...row };
  await overlayMovementConfirmations(db, tenant, module, [snapshot]);
  assert.equal(snapshot.portaTransitoConfirmadoEm, undefined);
});
test("isolamento de empresa e módulo, inclusive leitura de listas longas", async t => {
  const db = fixture(t);
  await confirmMovement(db, tenant, module, params, async () => [row], () => now);
  const list = [...Array.from({ length: 81 }, (_, i) => ({id: "outro-" + i})), { ...row }];
  await overlayMovementConfirmations(db, "outra", module, list);
  assert.equal(list.at(-1).portaTransitoConfirmadoEm, undefined);
  await overlayMovementConfirmations(db, tenant, "fretes2", list);
  assert.equal(list.at(-1).portaTransitoConfirmadoEm, undefined);
  await overlayMovementConfirmations(db, tenant, module, list);
  assert.equal(list.at(-1).portaTransitoConfirmadoEm, now);
});
