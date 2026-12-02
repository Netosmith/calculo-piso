import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const bi = read("pages/bi.html");
const map = read("assets/js/bi-map.js");
const shell = read("assets/js/tenant-page.js");

test("Cabeçalhos de filiais do BI compartilhado usam o mesmo azul escuro em todas as transportadoras", () => {
  const header = bi.match(/\.mapGroupHead\{([^}]*)\}/)?.[1] || "";
  const name = bi.match(/\.mapGroupName\{([^}]*)\}/)?.[1] || "";
  const count = bi.match(/\.mapGroupTotal\{([^}]*)\}/)?.[1] || "";

  assert.match(header, /background:linear-gradient\(90deg,#10386e 0%,#16549e 100%\)/);
  assert.match(name, /color:#fff/);
  assert.match(count, /color:#e0edff/);
  assert.match(map, /class="mapGroupHead"/);
  assert.match(map, /class="mapGroupName"/);
  assert.match(map, /class="mapGroupTotal"/);
  // As cidades devem continuar claras, distintas do agrupador de filial.
  assert.match(bi, /\.mapCityRow\{[^}]*border-bottom:1px solid #f0f4f8/);
  assert.match(bi, /data-mode="MAPA"/);
});

test("GNOVA, TRANSVALE e MODELO01 carregam a mesma página BI, incluindo CSS", () => {
  for (const tenant of ["gnova", "transvale", "modelo01"]) {
    const page = read("pages/" + tenant + "/bi.html");
    assert.match(page, /data-shared-page="bi\.html"/, tenant);
    assert.match(page, /tenant-page\.js/, tenant);
    assert.doesNotMatch(page, /class="mapGroupHead"/);
  }
  assert.match(shell, /One shared source of truth: \/pages\/<module>\.html/);
  assert.match(shell, /new DOMParser\(\)\.parseFromString\(html,"text\/html"\)/);
  assert.match(shell, /document\.documentElement\.innerHTML=parsed\.documentElement\.innerHTML/);
  assert.match(shell, /"bi\.html"/);
  assert.doesNotMatch(shell, /remove.*mapGroupHead/);
});

test("MODELO02 segue a página GNOVA, com o mesmo destaque", () => {
  const page = read("pages/modelo02/bi.html");
  assert.match(page, /url=\/pages\/gnova\/bi\.html/);
  assert.match(page, /location\.replace\("\/pages\/gnova\/bi\.html"/);
});

test("JS do mapa e CSS do BI compartilhado permanecem válidos", () => {
  assert.doesNotThrow(() => new Script(map));
  for (const inline of bi.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    if (inline[1].trim()) assert.doesNotThrow(() => new Script(inline[1]));
  }
});
