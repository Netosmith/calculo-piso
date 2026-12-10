import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {Script} from "node:vm";
import {normalizedFields,TIPOS_SOLICITACAO,storedKind} from "../src/controllers/abertura-pedidos.js";
import {PEDIDOS_EXEC_KINDS,PEDIDOS_EXEC_LEGACY_KINDS} from "../src/services/pedidos-exec-access.js";

const read=path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8");

test("Dez tipos têm validações próprias e a abertura padrão não muda",()=>{
 assert.deepEqual(Object.keys(TIPOS_SOLICITACAO),[
  "PEDIDO","CORRECAO_PEDIDO","CTE_COMPLEMENTAR","CARTA_CORRECAO","PAGAMENTO","PAGAMENTO_GUIA","GR","PAGAMENTO_ESTADIA","DIVERSOS","ESTADIA"
 ]);
 assert.throws(()=>normalizedFields({tipoSolicitacao:"PEDIDO"}),/Campo obrigatório/);
 assert.equal(normalizedFields({tipoSolicitacao:"CORRECAO_PEDIDO",
  dadosEspecificos:{numeroPedidoCorrecao:"18942",textoCorrecao:"Trocar o tomador.\nRetificar a filial."}},"USUARIO").nomeSolicitante,"USUARIO");
 assert.equal(normalizedFields({tipoSolicitacao:"CORRECAO_PEDIDO",
  dadosEspecificos:{numeroPedidoCorrecao:"18942",textoCorrecao:"Trocar o tomador.\nRetificar a filial."}}).numeroPedidoOC,"18942");
 assert.equal(normalizedFields({tipoSolicitacao:"CTE_COMPLEMENTAR",
  dadosEspecificos:{numeroCte:"98765",descricaoComplemento:"Adicionar dados de ICMS."}}).tipoSolicitacao,"CTE_COMPLEMENTAR");
 assert.equal(normalizedFields({tipoSolicitacao:"CARTA_CORRECAO",
  dadosEspecificos:{documentoTipo:"MDFE",numeroDocumento:"12345",textoCarta:"Corrigir a observação."}}).dadosEspecificos.documentoTipo,"MDFE");
 assert.throws(()=>normalizedFields({tipoSolicitacao:"CARTA_CORRECAO",
  dadosEspecificos:{documentoTipo:"OUTRO",numeroDocumento:"12345",textoCarta:"Corrigir"}}),/CT-e ou MDF-e/);
 assert.throws(()=>normalizedFields({tipoSolicitacao:"CTE_COMPLEMENTAR",
  dadosEspecificos:{numeroCte:"98765",descricaoComplemento:""}}),/Campo obrigatório/);
 const pix={ctePagamento:"CT123",placaPagamento:"ABC1D23",nomeBeneficiario:"Motorista",
  cpfCnpjPagamento:"12345678901",formaPagamento:"PIX_IRIOM",etapaPagamento:"ADIANTAMENTO",pixPagamento:"email@pix.com",bancoPagamento:"Banco principal",agenciaPagamento:"0001",contaPagamento:"98765-0"};
 assert.equal(normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos:pix}).dadosEspecificos.pixPagamento,"email@pix.com");
 assert.equal(normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos:{...pix,formaPagamento:"PIX_IRION"}}).dadosEspecificos.formaPagamento,"PIX_IRIOM");
 assert.equal(normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos:pix}).dadosEspecificos.bancoPagamento,"Banco principal");
 assert.throws(()=>normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos:{...pix,bancoPagamento:""}}),/bancoPagamento/);
 const conjunto=normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos:{...pix,etapaPagamento:"ADIANTAMENTO_E_SALDO"}});
 assert.equal(conjunto.dadosEspecificos.etapaPagamento,"ADIANTAMENTO_E_SALDO");
 assert.throws(()=>normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos:{...pix,formaPagamento:"DEPOSITO",agenciaPagamento:""}}),/agenciaPagamento/);
 assert.equal(normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos:{...pix,formaPagamento:"DEPOSITO",bancoPagamento:"Banco",agenciaPagamento:"001",contaPagamento:"1234"}}).dadosEspecificos.contaPagamento,"1234");
 assert.equal(normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos:{...pix,formaPagamento:"DEPOSITO"}}).dadosEspecificos.pixPagamento,"");
 assert.equal(normalizedFields({tipoSolicitacao:"PAGAMENTO_GUIA",dadosEspecificos:{cteGuia:"CT1",nfGuia:"NF2"}}).tipoSolicitacao,"PAGAMENTO_GUIA");
 assert.throws(()=>normalizedFields({tipoSolicitacao:"PAGAMENTO_GUIA",dadosEspecificos:{cteGuia:"CT1"}}),/Campo obrigatório/);
 assert.throws(()=>normalizedFields({tipoSolicitacao:"X",dadosEspecificos:{}}),/Tipo de solicitação inválido/);
});

test("Migração D1 preserva protocolos, números e dados de pedidos existentes",()=>{
 const db=new DatabaseSync(":memory:");
 db.exec(read("worker/migrations/super-admin/0008_abertura_pedidos.sql"));
 const columns=["id","tenant_id","protocolo","solicitante_id","nome_solicitante",
  "telefone_whats","unidade_embarque","numero_pedido_oc","nfe_manifestada","tomador_cnpj",
  "coleta_ie","entrega_cnpj","entrega_ie","frete_empresa","frete_motorista",
  "adiantamento_pct","produto","especie","tag"];
 db.prepare("INSERT INTO portal_pedidos_tickets("+columns.join(",")+") VALUES("+columns.map(()=>"?").join(",")+")")
  .run("pedido-antigo","nova-frota","PED-ANTIGO-1","USUARIO",...columns.slice(4).map(()=>"VALOR"));
 const old=db.prepare("SELECT numero FROM portal_pedidos_tickets WHERE id='pedido-antigo'").get();
 assert.equal(old.numero,1);
 db.exec(read("worker/migrations/super-admin/0009_pedidos_tipos_solicitacao.sql"));
 db.exec(read("worker/migrations/super-admin/0010_chamados_financeiro.sql"));
 db.exec(read("worker/migrations/super-admin/0011_chamados_arquivamento.sql"));
 const preserved=db.prepare("SELECT tipo_solicitacao,dados_especificos_json,numero FROM portal_pedidos_tickets WHERE id='pedido-antigo'").get();
 assert.equal(preserved.tipo_solicitacao,"PEDIDO");
 assert.equal(preserved.dados_especificos_json,"{}");
 assert.equal(preserved.numero,1);
 db.prepare("UPDATE portal_pedidos_tickets SET tipo_solicitacao=?,dados_especificos_json=? WHERE id=?")
  .run("CORRECAO_PEDIDO",JSON.stringify({textoCorrecao:"Trocar o tomador"}),"pedido-antigo");
 const after=db.prepare("SELECT * FROM portal_pedidos_tickets WHERE id='pedido-antigo'").get();
 assert.equal(JSON.parse(after.dados_especificos_json).textoCorrecao,"Trocar o tomador");
 assert.equal(after.numero,1);
 assert.equal(after.categoria_chamado,"");
 assert.equal(after.excluido_em,"");
 db.prepare("UPDATE portal_pedidos_tickets SET excluido_em=CURRENT_TIMESTAMP,excluido_por=?,excluido_motivo=? WHERE id=?")
  .run("SUPERADMIN","Registro de teste","pedido-antigo");
 assert.equal(db.prepare("SELECT COUNT(*) AS qtd FROM portal_pedidos_tickets WHERE excluido_em=''").get().qtd,0);
 assert.equal(db.prepare("SELECT COUNT(*) AS qtd FROM portal_pedidos_tickets").get().qtd,1);
 assert.equal(db.prepare("SELECT numero FROM portal_pedidos_tickets WHERE id='pedido-antigo'").get().numero,1);
 db.prepare("UPDATE portal_pedidos_tickets SET excluido_em='',excluido_por='',excluido_motivo='' WHERE id=?").run("pedido-antigo");
 assert.equal(db.prepare("SELECT COUNT(*) AS qtd FROM portal_pedidos_tickets WHERE excluido_em=''").get().qtd,1);
 assert.equal(db.prepare("SELECT tipo_anexo FROM portal_pedidos_docs LIMIT 0").columns().length,1);
 assert.throws(()=>db.prepare("UPDATE portal_pedidos_tickets SET tipo_solicitacao='TIPO_FALSO' WHERE id='pedido-antigo'").run());
 db.close();
});

test("Tela tem seletor padrão Pedido e campos distintos com IDs únicos",()=>{
 const html=read("pages/solicitacao-pedidos.html");
 const exec=read("pages/execucao-pedidos.html");
 const js=read("assets/js/abertura-pedidos.js");
 const css=read("assets/css/abertura-pedidos.css");
 assert.match(html,/<select id="tnKindSelect"/);
 assert.match(html,/<option value="PEDIDO">/);
 for(const tipo of ["CORRECAO_PEDIDO","CTE_COMPLEMENTAR","CARTA_CORRECAO","PAGAMENTO","PAGAMENTO_GUIA"]){
  assert.ok(html.includes('data-kind-fields="'+tipo+'"'),tipo);
  assert.ok(css.includes('[data-kind="'+tipo+'"]'),tipo);
  assert.ok(js.includes(tipo),tipo);
 }
 for(const field of ["numeroPedidoCorrecao","textoCorrecao","numeroCte",
  "descricaoComplemento","documentoTipo","numeroDocumento","textoCarta"]){
  assert.ok(html.includes('name="'+field+'"'),field);
  assert.ok(js.includes(field),field);
 }
 assert.ok(html.includes('id="pedEtapaPagamento"'));
 assert.ok(html.includes('<option value="ADIANTAMENTO_E_SALDO">Adiantamento e Saldo</option>'));
 for(const campo of ["bancoPagamento","agenciaPagamento","contaPagamento"]){
  assert.ok(html.includes('name="'+campo+'"'),campo);
 }
 assert.ok(js.includes('label.dataset.pedPayment==="bank"||!deposit'));
 const paymentMarkup=html.match(/<select id="pedFormaPagamento"[^>]*>([\s\S]*?)<\/select>/)?.[1]||"";
 const paymentValues=[...paymentMarkup.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(paymentValues,["PIX_IRIOM","DEPOSITO"],
  "A seleção HTML deve utilizar os mesmos valores aceitos pela API.");
 assert.ok(!html.includes("PIX_IRION"),
  "O identificador incorreto PIX_IRION não pode aparecer no formulário.");
 assert.ok(js.includes('PIX_IRION:"PIX IRIOM"'),
  "Chamados antigos devem ser exibidos como PIX IRIOM.");
 for(const formaPagamento of paymentValues){
  const dadosEspecificos={
   ctePagamento:"32312",placaPagamento:"LFT7B43",nomeBeneficiario:"Motorista Teste",
   cpfCnpjPagamento:"04392439255",formaPagamento,etapaPagamento:"ADIANTAMENTO",
   pixPagamento:formaPagamento==="PIX_IRIOM"?"92528879":"",
   bancoPagamento:"BRASIL",agenciaPagamento:"3282-4",contaPagamento:"522548-4"
  };
  assert.equal(normalizedFields({tipoSolicitacao:"PAGAMENTO",dadosEspecificos}).dadosEspecificos.formaPagamento,formaPagamento);
 }
 assert.ok(css.includes('#pedFormaPagamento[data-method="PIX_IRIOM"]'));
 assert.ok(css.includes('#pedFormaPagamento[data-method="DEPOSITO"]'));
 assert.ok(css.includes('#pedEtapaPagamento[data-stage="ADIANTAMENTO_E_SALDO"]'));
  assert.ok(html.includes('id="pedidoComplementDoc"'));
 assert.ok(html.includes('data-slot="liberacao" required disabled'));
 assert.ok(html.includes('id="pedidoOriginalFields"'));
 assert.ok(exec.includes('id="tnDetailTipo"'));
 assert.ok(js.includes('form.elements.tipoSolicitacao.value=formKind'));
 assert.ok(js.includes('renderDocs(id,currentDocs,kind)'));
 assert.doesNotThrow(()=>new Script(js));
 for(const page of [html,exec]){
  for(const id of ["pedidosHistoric","tnHistorySearch","tnHistoryType","tnHistoryMore",
   "tnHistoryAll","tnHistoryRemoved","pedAdminActions","pedAdminProtocol","pedAdminEditSave"]){
    assert.ok(page.includes('id="'+id+'"'),id);
  }
 }
});

test("API obriga liberação do cliente no CT-e e só exige número de sistema no pedido original",()=>{
 const api=read("worker/src/controllers/abertura-pedidos.js");
 assert.ok(api.includes('row.tipo_solicitacao==="CTE_COMPLEMENTAR"'));
 assert.ok(api.includes("Anexe a liberação do cliente antes de enviar"));
 assert.ok(api.includes('row.tipo_solicitacao==="CORRECAO_PEDIDO"'));
 assert.ok(api.includes("INSERT INTO portal_pedidos_messages"));
 assert.ok(api.includes('effectiveKind(row)==="PEDIDO"&&!numeroPedidoSistema'));
 assert.ok(api.includes('slot:(proof||ESTADIA_SLOTS.includes(b.slot))?"liberacao":b.slot'));
 assert.ok(api.includes('(proof||ESTADIA_SLOTS.includes(b.slot))?b.slot:""'));
 assert.ok(api.includes('execView&&executor&&row.executor_id===p.user&&row.status==="FINALIZADO"'));
 assert.ok(api.includes('if(path==="/historico"&&req.method==="GET")'));
 assert.ok(api.includes('SELECT * FROM portal_pedidos_tickets WHERE '));
 assert.ok(api.includes('if(!p.ownerSupport)return err("Somente o Super Admin pode remover ou restaurar."'));
 assert.ok(api.includes('protocolo completo'));
 assert.ok(api.includes('excluido_em'));
 assert.ok(api.includes('hist(db,p,id,row.status,"Correção administrativa: "'));
});

test("GR, estadia e diversos: dados específicos, compatibilidade D1 e validação",()=>{
 const a=normalizedFields({tipoSolicitacao:"GR",dadosEspecificos:{placaGr:"ABC-1D23",descricaoGr:"Solicito liberação.\nRota GO."}});
 assert.deepEqual(a.dadosEspecificos,{placaGr:"ABC1D23",referenciaGr:"",descricaoGr:"Solicito liberação.\nRota GO."});
 const dados={placaEstadia:"ABC1234",localEstadia:"Pátio de teste",periodoEstadia:"9/12, 08h às 14h",valorEstadia:"1.234,50"};
 assert.equal(normalizedFields({tipoSolicitacao:"PAGAMENTO_ESTADIA",dadosEspecificos:dados}).dadosEspecificos.valorEstadia,"1234,50");
 for(const valorEstadia of ["0","-1","10x","1.000.1","1e6"]){
  assert.throws(()=>normalizedFields({tipoSolicitacao:"PAGAMENTO_ESTADIA",dadosEspecificos:{...dados,valorEstadia}}),/valor válido/);
 }
 assert.equal(normalizedFields({tipoSolicitacao:"DIVERSOS",dadosEspecificos:{assuntoDiversos:"Pátio",descricaoDiversos:"Teste"}}).dadosEspecificos.referenciaDiversos,"");
 const requester=read("pages/solicitacao-pedidos.html"),execution=read("pages/execucao-pedidos.html"),admin=read("pages/super-admin.html");
 for(const k of ["GR","PAGAMENTO_ESTADIA","DIVERSOS","ESTADIA"]){
  assert.deepEqual(storedKind(k),["PEDIDO",k]);
  assert.ok(PEDIDOS_EXEC_KINDS.includes(k));assert.ok(!PEDIDOS_EXEC_LEGACY_KINDS.includes(k));
  assert.ok(requester.includes('data-kind-fields="'+k+'"'));
  assert.ok(requester.includes('<option value="'+k+'" disabled>'));
  assert.ok(execution.includes('<option value="'+k+'">'));
  assert.ok(admin.includes('data-ped-exec-kind="'+k+'"'));
 }
});

test("seleção de base aceita só GO ou MT e preserva chamados antigos",()=>{
 const valid={tipoSolicitacao:"DIVERSOS",dadosEspecificos:{assuntoDiversos:"Exemplo",descricaoDiversos:"Registro de validação."}};
 for(const [input,expected] of [["go","GO"],["MT","MT"]]){
  const row=normalizedFields({...valid,baseExecucao:input});
  assert.equal(row.baseExecucao,expected);
  assert.equal(row.dadosEspecificos.baseExecucao,expected);
 }
 for(const baseExecucao of ["","TODOS","SP",null])assert.throws(()=>normalizedFields({...valid,baseExecucao}),/Selecione a base/);
 assert.equal(normalizedFields(valid).baseExecucao,undefined);
 assert.equal(normalizedFields({...valid,dadosEspecificos:{...valid.dadosEspecificos,baseExecucao:"MT"}}).dadosEspecificos.baseExecucao,undefined);
});

const stayFields={
 estadiaCliente:"Cliente de teste",estadiaPlaca:"abc-1d23",estadiaCte:"0005",estadiaNf:"0007",
 estadiaPeso:"33,550",estadiaMotorista:"Condutor Teste",estadiaInicio:"2026-12-10T08:10",estadiaFim:"2026-12-11T13:45",
 estadiaRetroacao:"Não se aplica",estadiaTh:"2,50",estadiaEstimativa:"2000.50"
};
test("Estadia registra os onze campos e exige a base e um período válido",()=>{
 const form={tipoSolicitacao:"ESTADIA",baseExecucao:"MT",dadosEspecificos:stayFields};
 const row=normalizedFields(form,"OPERADOR");
 assert.deepEqual(row.dadosEspecificos,{...stayFields,estadiaPlaca:"ABC1D23",estadiaEstimativa:"2000,50",baseExecucao:"MT"});
 for(const [key,bad] of [["estadiaNf",""],["estadiaFim","2026-12-10T08:10"],["estadiaFim","2026-02-30T00:00"],["estadiaPlaca","X"],["estadiaPeso","0"],["estadiaEstimativa","20,333"]]){
  assert.throws(()=>normalizedFields({...form,dadosEspecificos:{...stayFields,[key]:bad}}),Error,key);
 }
 assert.throws(()=>normalizedFields({tipoSolicitacao:"ESTADIA",dadosEspecificos:stayFields}),/Selecione a base/);
});
test("Estadia usa quatro anexos obrigatórios e uma liberação opcional",()=>{
 const html=read("pages/solicitacao-pedidos.html"),start=html.indexOf('id="pedidoEstadiaDocs"');
 const slots=[...html.slice(start,html.indexOf("</section>",start)).matchAll(/data-slot="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(slots,["estadia_nf","estadia_cte","estadia_liberacao","estadia_agendamento","estadia_comprovante"]);
 for(const key of Object.keys(stayFields))assert.match(html,new RegExp('name="'+key+'"[^>]+required'));
 const js=read("worker/src/controllers/abertura-pedidos.js");
 assert.match(js,/COALESCE\(NULLIF\(tipo_anexo,''\),slot\) AS slot FROM portal_pedidos_docs/);
 const env={};
 new Script(read("docs/CHAMADOS_PEDIDOS_SHEETS_APPS_SCRIPT.gs")+`
  ticket={ID:"ticket-1",TRANSPORTADORA:"x",TIPO:"ESTADIA",SOLICITANTE:"OP",STATUS:"RASCUNHO"};
  docs=[];
  cmGet_ = function(){return ticket};
  cmHist_ = function(){};
  cmPut_ = function(){};
  cmFile_ = function(){return docs};
  forward = function(){return cmOperation_({}, {tenant:"x",ticketId:"ticket-1",action:"chamados.enviar",context:{user:"OP",view:"solicitante"}})};
 `).runInNewContext(env);
 env.docs=slots.filter(x=>x!=="estadia_liberacao"&&x!=="estadia_cte").map(slot=>({slot}));
 assert.throws(()=>env.forward(),/Anexe NF, CT-e/);
 env.docs.push({slot:"estadia_cte"});
 assert.equal(env.forward().status,"FILA");
});
