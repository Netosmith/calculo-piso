import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const page = { window: {} };
vm.runInNewContext(readFileSync(new URL("../../assets/js/fretes-atualizacao.js", import.meta.url), "utf8"), page);
const { isStale } = page.window.NFFreteAtualizacao;
const cutoff = Date.parse("2026-12-10T19:00:00Z");
test("marca após 24 horas corridas de Brasília, inclusive ISO legado", () => {
  for (const date of ["09/12/2026 16:00", "09/12/26, 16:00:00", "2026-12-09T19:00:00Z",
    "2026-12-09T16:00:00-03:00", "2026-12-09T16:00:00"]) {
    assert.equal(isStale(date, "LIBERADO", cutoff), false, date);
    assert.equal(isStale(date, "LIBERADO", cutoff + 1), true, date);
  }
});
test("exclui suspensos e não inventa datas para valores inválidos ou ausentes", () => {
  for (const value of [undefined, "", 1796832000000, "31/11/2026 11:30", "29/02/2025 10:00",
    "2026-02-30T10:00:00Z", "10/12/2026 24:00", "10/12/2026 17:01", "invalid"]) {
    assert.equal(isStale(value, "LIBERADO", cutoff), false, String(value));
  }
  assert.equal(isStale("01/12/2026 12:00", " SUSPENSO ", cutoff), false);
  assert.equal(isStale("01/12/2026 12:00", "BLOQUEADO", cutoff), false);
  assert.equal(isStale("01/12/2026 12:00", "FINALIZANDO", cutoff), true);
});
test("data sem hora só vence depois de 24h do fim do dia", () => {
  assert.equal(isStale("09/12/2026", "LIBERADO", cutoff), false);
  assert.equal(isStale("09/12/2026", "LIBERADO", Date.parse("2026-12-11T03:00:00Z")), true);
});
