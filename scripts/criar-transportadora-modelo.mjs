#!/usr/bin/env node
/**
 * Create a new transportadora's isolated static URL entrypoints from
 * pages/modelo01. Never copies any existing company's data or credentials.
 *
 * Usage:
 *   node scripts/criar-transportadora-modelo.mjs <slug-publico> <tenant-id> [--dry-run]
 *
 * Example (synthetic IDs): node scripts/criar-transportadora-modelo.mjs empresa-exemplo empresa-02
 * Provision tenant, users, isolated Sheet and Apps Script in Super Admin first.
 */
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";

const [slug,id,option]=process.argv.slice(2);
const valid=value=>typeof value==="string"&&
 /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)&&value.length<=48;
const reserved=new Set(["gnova","modelo01","transportadora-teste","teste-01","nova-frota"]);
if(!valid(slug)||!valid(id)||reserved.has(slug)||reserved.has(id)||
 (option!==undefined&&option!=="--dry-run")){
 console.error("Uso: node scripts/criar-transportadora-modelo.mjs <slug-publico> <tenant-id> [--dry-run]");
 process.exitCode=2;
}else{
 const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
 const from=resolve(root,"pages","modelo01");
 const to=resolve(root,"pages",slug);
 // Derive the module list from pages/modelo01 itself instead of a fixed
 // list: a hardcoded list silently fell behind (49 of the current 56 pages)
 // when new modules were added to the model. Every .html in the model is
 // copied, and the placeholder/foreign-identifier checks below fail loudly
 // if a page is ever added without the __TENANT_ID__ placeholder.
 const modules=readdirSync(from)
  .filter(name=>name.endsWith(".html"))
  .map(name=>name.slice(0,-".html".length))
  .sort();
 if(!modules.length)throw Error("Modelo vazio: "+from);
 const entries=modules.map(name=>{
  const source=readFileSync(resolve(from,name+".html"),"utf8");
  const placeholder='data-tenant-id="__TENANT_ID__"';
  if(!source.includes(placeholder))throw Error("Modelo inválido: "+name);
  const result=source.replaceAll(placeholder,'data-tenant-id="'+id+'"');
  if(result.includes("__TENANT_ID__")||/GNOVA|teste-01|transportadora-teste/i.test(result))
    throw Error("Modelo contém identificador de outra transportadora: "+name);
  // No private identifiers, fiscal data, passwords or Apps Script URLs are
  // copied. Those are configured after tenant creation via the Super Admin.
  return {name,target:resolve(to,name+".html"),content:result};
 });
 if(existsSync(to)||entries.some(x=>existsSync(x.target))){
  throw Error("A pasta da transportadora já existe. Nada foi sobrescrito: "+to);
 }
 if(option!=="--dry-run"){
  mkdirSync(to,{recursive:false});
  for(const item of entries)writeFileSync(item.target,item.content,{flag:"wx"});
 }
 console.log((option==="--dry-run"?"DRY RUN: ":"")+"Preparadas "+
   entries.length+" páginas no slug "+slug+" para tenant "+id+
   ". Nenhum dado operacional, segredo ou planilha foi copiado.");
}
