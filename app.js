/* Par Biomagnético — versão telemóvel (funciona sem internet; dados só no telemóvel).
   Ecrãs (pelo endereço após #):
     #/                     início: doentes
     #/definicoes           pacote clínico, cópia de segurança
     #/doente/ID            ficha do doente e histórico
     #/consulta/ID/ETAPA    assistente passo a passo
     #/comparar/A/B         comparar duas sessões
   Toda a decisão é da médica: a app apenas lista, sugere e regista. */
"use strict";

const TIPOS = { V: "Vírus", B: "Bactéria", F: "Fungo", P: "Parasita", D: "Disfunção", E: "Especial/Emocional", C: "Complexo" };
const SUBCAT = { especial: "Especiais", complexo: "Complexos", temporal: "Temporais", orgao: "Disfunção de órgãos", psicoemocional: "Psicoemocionais" };
let CAT = null;          // pacote clínico (protocolo, pares, emoções, config, atlas)
let ATLAS = {};          // n -> dados do diapositivo
let K = null;            // consulta aberta
let filtroTexto = "";
const subAtiva = {};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dataPT = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const sem = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function erro(e) { alert("Erro: " + (e.message || e)); console.error(e); }

/* Descarregar um ficheiro (no iPhone abre a folha de partilha / "Guardar em Ficheiros") */
function descarregar(nome, obj) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 1)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: nome });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function lerFicheiroJSON(input) {
  return new Promise((ok, falha) => {
    const f = input.files[0];
    if (!f) return falha(new Error("Nenhum ficheiro escolhido."));
    const r = new FileReader();
    r.onload = () => { try { ok(JSON.parse(r.result)); } catch (e) { falha(new Error("Ficheiro inválido.")); } };
    r.onerror = () => falha(r.error);
    r.readAsText(f);
  });
}

/* ------------------------------------------------------------------ arranque e router */
window.addEventListener("hashchange", rota);
window.addEventListener("load", async () => {
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();   // pede ao Safari para não apagar os dados
  await carregarCatalogo();
  rota();
});

async function carregarCatalogo() {
  CAT = await BD.pacote();
  ATLAS = {};
  if (CAT) CAT.atlas.forEach((a) => (ATLAS[a.diapositivo] = a));
}

async function rota() {
  const p = location.hash.replace(/^#\/?/, "").split("/");
  $("#contexto").innerHTML = "";
  window.scrollTo(0, 0);
  try {
    if (p[0] === "definicoes" || !CAT) return await ecraDefinicoes();
    if (p[0] === "doente") return await ecraDoente(+p[1]);
    if (p[0] === "consulta") return await ecraConsulta(+p[1], p[2] || "preparacao");
    if (p[0] === "comparar") return await ecraComparar(+p[1], +p[2]);
    K = null;
    return await ecraInicio();
  } catch (e) { erro(e); }
}

/* ------------------------------------------------------------------ definições: pacote clínico e cópias */
async function ecraDefinicoes() {
  const semPacote = !CAT;
  $("#app").innerHTML = `
    <h1>${semPacote ? "Primeira utilização" : "Definições"}</h1>
    <div class="cartao"><h3>Pacote clínico</h3>
      ${semPacote ? `<p>Para começar, importe o ficheiro <b>PacoteClinico_ParBiomagnetico.json</b> (gerado no Mac e enviado por AirDrop).</p>`
        : `<p class="fonte">Pacote de ${esc(CAT.criado_em.replace("T", " "))}, importado em ${esc(CAT.importado_em.replace("T", " "))} · ${CAT.pares.length} pares · ${CAT.atlas.length} diapositivos.</p>
           <p class="fonte">Para atualizar (depois de mudar o catálogo no Mac), importe o novo pacote. Os doentes e as correções de texto mantêm-se.</p>`}
      <input type="file" id="f-pacote" accept=".json,application/json">
      <div id="prog" class="fonte"></div>
    </div>
    ${semPacote ? "" : `
    <div class="cartao"><h3>Cópia de segurança</h3>
      <p class="fonte">Os registos só existem neste telemóvel. Faça uma cópia regularmente e guarde-a no Mac (AirDrop) ou em Ficheiros.</p>
      <button class="prim" id="b-copia">Fazer cópia de segurança</button>
      <h3>Restaurar cópia</h3>
      <p class="fonte">Junta os registos da cópia aos que já existem (não apaga nada).</p>
      <input type="file" id="f-copia" accept=".json,application/json">
    </div>
    <a class="botao" href="#/">◀ Voltar aos doentes</a>`}`;
  $("#f-pacote").onchange = async (e) => {
    try {
      $("#prog").textContent = "A ler o ficheiro…";
      const obj = await lerFicheiroJSON(e.target);
      await BD.importarPacote(obj, (i, n) => ($("#prog").textContent = `A guardar diapositivos ${i}/${n}…`));
      await carregarCatalogo();
      alert("Pacote clínico importado.");
      location.hash = "#/"; rota();
    } catch (x) { $("#prog").textContent = ""; erro(x); }
  };
  if (!semPacote) {
    $("#b-copia").onclick = async () => descarregar(`CopiaSeguranca_ParBiomagnetico_${BD.hoje()}.json`, await BD.copiaSeguranca());
    $("#f-copia").onchange = async (e) => {
      try {
        const obj = await lerFicheiroJSON(e.target);
        if (!confirm(`Restaurar a cópia de ${obj.criada_em || "?"} com ${obj.doentes?.length || 0} doentes?`)) return;
        await BD.restaurarCopia(obj); alert("Cópia restaurada."); location.hash = "#/";
      } catch (x) { erro(x); }
    };
  }
}

/* ------------------------------------------------------------------ início */
async function ecraInicio() {
  const ds = await BD.doentes();
  const ks = await Promise.all(ds.map((d) => BD.consultasDe(d.id)));
  ds.forEach((d, i) => { d.n = ks[i].length; d.ultima = ks[i].map((k) => k.data).sort().pop(); });
  ds.sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
  $("#app").innerHTML = `
    <h1>Doentes</h1>
    <input type="search" id="q" placeholder="Procurar por nome…">
    <div class="lista" id="lista"></div>
    <div class="cartao"><h3>Novo doente</h3>
      <div class="coluna">
        <input type="text" id="n-nome" placeholder="Nome completo" autocomplete="off">
        <label class="fonte">Data de nascimento <input type="date" id="n-dn"></label>
        <input type="text" id="n-cont" placeholder="Contacto (opcional)" autocomplete="off">
        <button class="prim" id="n-criar">Criar ficha</button>
      </div>
    </div>
    <a class="botao" href="#/definicoes">Definições e cópia de segurança</a>`;
  const listar = () => {
    const t = sem($("#q").value);
    const l = ds.filter((d) => sem(d.nome).includes(t));
    $("#lista").innerHTML = l.length ? l.map((d) => `<a class="item" href="#/doente/${d.id}"><b>${esc(d.nome)}</b>
      <div class="sub">${d.data_nascimento ? "Nasc. " + dataPT(d.data_nascimento) + " · " : ""}${d.n} sessões${d.ultima ? " · última " + dataPT(d.ultima) : ""}</div></a>`).join("")
      : `<p class="fonte">Sem doentes.</p>`;
  };
  $("#q").oninput = listar;
  $("#n-criar").onclick = async () => {
    try {
      const id = await BD.criarDoente({ nome: $("#n-nome").value, data_nascimento: $("#n-dn").value, contacto: $("#n-cont").value, notas: "" });
      location.hash = "#/doente/" + id;
    } catch (e) { erro(e); }
  };
  listar();
}

/* ------------------------------------------------------------------ ficha do doente + histórico */
async function ecraDoente(id) {
  const d = await BD.doente(id);
  if (!d) { location.hash = "#/"; return; }
  const ks = (await BD.consultasDe(id)).sort((a, b) => (b.data + b.id).localeCompare(a.data + a.id));
  $("#contexto").innerHTML = `<a href="#/">Doentes</a> › ${esc(d.nome)}`;
  $("#app").innerHTML = `
    <h1>${esc(d.nome)}</h1>
    <div class="linha"><button class="prim" id="nova-p">Nova consulta presencial</button>
      <button id="nova-d">Nova consulta à distância</button></div>
    <h2>Histórico</h2>
    ${ks.length ? `<div class="lista">${ks.map((k) => `<div class="item">
        <label class="linha" style="margin:0"><input type="checkbox" class="chk cmp-chk" value="${k.id}">
          <b>Sessão n.º ${k.n_sessao}</b> · ${dataPT(k.data)} · ${k.modalidade === "distancia" ? "à distância" : "presencial"} · ${k.itens.length} pares</label>
        <div class="linha"><a class="botao prim" href="#/consulta/${k.id}/preparacao">Abrir</a>
          <a class="botao" href="#/consulta/${k.id}/pdf">PDF</a>
          <button data-dup="${k.id}">Duplicar</button>
          <button class="perigo pequeno" data-apagar="${k.id}" data-n="${k.n_sessao}">Apagar</button></div></div>`).join("")}</div>
      <button id="comparar">Comparar as 2 sessões assinaladas</button>` : `<p class="fonte">Ainda sem consultas.</p>`}
    <h2>Ficha</h2>
    <div class="coluna">
      <input type="text" id="d-nome" value="${esc(d.nome)}">
      <label class="fonte">Data de nascimento <input type="date" id="d-dn" value="${esc(d.data_nascimento)}"></label>
      <input type="text" id="d-cont" value="${esc(d.contacto)}" placeholder="Contacto">
      <textarea id="d-notas" rows="2" placeholder="Notas gerais do doente">${esc(d.notas)}</textarea>
      <button id="d-gravar">Gravar ficha</button>
    </div>
    <h2>Dados do doente (RGPD)</h2>
    <div class="coluna">
      <button id="exportar">Exportar todos os dados deste doente</button>
      <button class="perigo" id="apagar-doente">Apagar doente e todos os dados…</button>
    </div>`;
  $("#d-gravar").onclick = async () => {
    if (!$("#d-nome").value.trim()) return alert("O nome é obrigatório.");
    await BD.gravarDoente({ ...d, nome: $("#d-nome").value.trim(), data_nascimento: $("#d-dn").value, contacto: $("#d-cont").value, notas: $("#d-notas").value });
    rota();
  };
  const nova = async (modalidade, copiar) => {
    const kid = await BD.novaConsulta(id, modalidade, copiar);
    location.hash = `#/consulta/${kid}/${copiar ? "tratamento" : "preparacao"}`;
  };
  $("#nova-p").onclick = () => nova("presencial").catch(erro);
  $("#nova-d").onclick = () => nova("distancia").catch(erro);
  $$("[data-dup]").forEach((b) => (b.onclick = () => nova(null, +b.dataset.dup).catch(erro)));
  $$("[data-apagar]").forEach((b) => (b.onclick = async () => {
    if (!confirm(`Apagar a sessão n.º ${b.dataset.n}? Esta ação não pode ser desfeita.`)) return;
    await BD.apagarConsulta(+b.dataset.apagar); rota();
  }));
  const bc = $("#comparar");
  if (bc) bc.onclick = () => {
    const s = $$(".cmp-chk:checked").map((x) => x.value);
    if (s.length !== 2) return alert("Assinale exatamente 2 sessões.");
    location.hash = `#/comparar/${s[1]}/${s[0]}`;
  };
  $("#exportar").onclick = async () => descarregar(`Doente_${d.nome.replace(/[^\p{L}\p{N}]+/gu, "_")}.json`, await BD.exportarDoente(id));
  $("#apagar-doente").onclick = async () => {
    const n = prompt(`Para apagar DEFINITIVAMENTE ${d.nome} e todas as consultas, escreva o nome exatamente:`);
    if (n === null) return;
    if (n.trim() !== d.nome) return alert("Nome diferente — nada foi apagado.");
    await BD.apagarDoente(id); alert("Dados apagados."); location.hash = "#/";
  };
}

/* ------------------------------------------------------------------ comparar sessões */
async function ecraComparar(a, b) {
  const [ka, kb] = [await BD.consulta(a), await BD.consulta(b)];
  const r = Regras.comparar(ka, kb);
  const lista = (xs) => xs.length ? `<ul>${xs.map((i) => `<li><span class="neg">${esc(i.ponto_negativo)}</span> – <span class="pos">${esc(i.ponto_positivo)}</span><br><span class="fonte">${esc(i.agente)}</span></li>`).join("")}</ul>` : "<p class='fonte'>—</p>";
  $("#contexto").innerHTML = `<a href="#/doente/${ka.doente_id}">Voltar à ficha</a>`;
  $("#app").innerHTML = `<h1>Comparar sessões</h1><div class="cmp">
    <div class="cartao"><h3>Só na sessão n.º ${ka.n_sessao} (${dataPT(ka.data)})</h3>${lista(r.so_a)}</div>
    <div class="cartao"><h3>Em ambas</h3>${lista(r.comuns)}</div>
    <div class="cartao"><h3>Só na sessão n.º ${kb.n_sessao} (${dataPT(kb.data)})</h3>${lista(r.so_b)}</div></div>`;
}

/* ------------------------------------------------------------------ consulta */
function etapasConsulta() {
  return [{ id: "preparacao", titulo: "Preparação e contraindicações" }, ...CAT.protocolo.etapas,
          { id: "tratamento", titulo: "Tratamento final" }, { id: "pdf", titulo: "PDF / imprimir" }];
}
function paresDaEtapa(et) { return CAT.pares.filter((p) => Object.entries(et.filtro || {}).every(([k, v]) => p[k] === v)); }
function sufixoEtapa(e) {   // regulares: regiões; outras etapas de pares: total do catálogo
  if (e.id === "regulares") return " (cabeça/pescoço; tórax; abdómen; coluna e extremidades)";
  return e.tipo === "pares" ? ` (${paresDaEtapa(e).length})` : "";
}

let tGravar = null;
function gravar() {   // gravação automática
  $("#estado-gravacao").textContent = "a gravar…";
  clearTimeout(tGravar);
  tGravar = setTimeout(gravarJa, 500);
}
async function gravarJa() {
  clearTimeout(tGravar);
  try { await BD.gravarConsulta(K); $("#estado-gravacao").textContent = "gravado ✓"; }
  catch (e) { $("#estado-gravacao").textContent = "ERRO ao gravar"; erro(e); }
}
window.addEventListener("pagehide", () => K && BD.gravarConsulta(K));

function parParaItem(p, etapa) {
  return { etapa, par_id: p.id, nome: p.nome, ponto_negativo: p.ponto_negativo, ponto_positivo: p.ponto_positivo,
    agente: [TIPOS[p.agente_tipo], p.agente_nome].filter(Boolean).join(": "), diapositivos: p.diapositivos,
    tempo_min: CAT.protocolo.tempo_aplicacao_min, notas: p.notas_colocacao || "", origem: "catalogo" };
}
function rotuloContexto() { const a = $('#contexto a[data-trat]'); if (a) a.textContent = `Tratamento (${K.itens.length})`; }

async function ecraConsulta(id, etapaId) {
  if (!K || K.id !== id) { K = await BD.consulta(id); K.doente = await BD.doente(K.doente_id); filtroTexto = ""; }
  const etapas = etapasConsulta();
  const i = Math.max(0, etapas.findIndex((e) => e.id === etapaId));
  const et = etapas[i];
  if (K.etapa_atual !== et.id) { K.etapa_atual = et.id; gravar(); }
  $("#contexto").innerHTML = `<a href="#/doente/${K.doente_id}">${esc(K.doente.nome)}</a> · sessão n.º ${K.n_sessao} · ${dataPT(K.data)}
    ${K.modalidade === "distancia" ? " · <b>à distância</b>" : ""} · <a data-trat href="#/consulta/${id}/tratamento">Tratamento (${K.itens.length})</a>`;
  const n = (e) => K.itens.filter((x) => x.etapa === e.id).length;
  $("#app").innerHTML = `
    <select id="sel-etapa" class="nao-imprimir">${etapas.map((e, j) => `<option value="${e.id}" ${j === i ? "selected" : ""}>${j}. ${esc(e.titulo)}${esc(sufixoEtapa(e))}${n(e) ? ` — ${n(e)} ✓` : ""}</option>`).join("")}</select>
    <h1 class="nao-imprimir">${esc(et.titulo)}${esc(sufixoEtapa(et))}</h1>
    ${et.porque ? `<p class="porque nao-imprimir">${esc(et.porque)}</p>` : ""}${et.fonte ? `<p class="fonte nao-imprimir">Fonte: ${esc(et.fonte)}</p>` : ""}
    <div id="conteudo"></div>
    <nav class="navetapa">
      ${i > 0 ? `<a class="botao" href="#/consulta/${id}/${etapas[i - 1].id}">◀ Anterior</a>` : "<span></span>"}
      ${i < etapas.length - 1 ? `<a class="botao prim" href="#/consulta/${id}/${etapas[i + 1].id}">Seguinte ▶</a>` : `<a class="botao prim" id="terminar" href="#/doente/${K.doente_id}">✔ Terminar consulta</a>`}
    </nav>`;
  $("#sel-etapa").onchange = (e) => (location.hash = `#/consulta/${id}/${e.target.value}`);
  if ($("#terminar")) $("#terminar").onclick = async () => { await gravarJa(); };
  const c = $("#conteudo");
  if (et.id === "preparacao") return passoPreparacao(c);
  if (et.id === "tratamento") return passoTratamento(c);
  if (et.id === "pdf") return passoPDF(c);
  if (et.tipo === "confirmacao") return passoConfirmacao(c, et);
  if (et.tipo === "pares") return passoPares(c, et);
  if (et.tipo === "tumoral") return passoTumoral(c, et);
  if (et.tipo === "registo_emocoes") return passoEmocoes(c);
  if (et.tipo === "registo_livre") return passoToxicos(c);
}

function passoPreparacao(c) {
  const P = CAT.protocolo, dist = P.tratamento_a_distancia;
  c.innerHTML = `
    <div class="linha"><label class="fonte" style="flex:1">Data <input type="date" id="k-data" value="${esc(K.data)}"></label>
      <label class="fonte" style="flex:1">Modalidade <select id="k-mod"><option value="presencial">presencial</option><option value="distancia">à distância</option></select></label></div>
    ${K.modalidade === "distancia" ? `<div class="aviso"><b>${esc(dist.nome)}</b><ol>${dist.inicio.map((t) => `<li>${esc(t)}</li>`).join("")}</ol></div>` : ""}
    <h3>Contraindicações <span class="fonte">(Protocolo p.2)</span></h3>
    ${P.contraindicacoes.map((x) => `<label class="opcao"><input type="checkbox" class="chk ci" value="${x.id}" ${K.contraindicacoes.includes(x.id) ? "checked" : ""}>
       <span><b>${x.tipo === "absoluta" ? "Absoluta" : "Relativa"}:</b> ${esc(x.nome)}${x.aviso ? `<br><span class="porque">${esc(x.aviso)}</span>` : ""}</span></label>`).join("")}
    <p class="fonte">${esc(P.nota_proteses)}</p><div id="ci-alerta"></div>`;
  $("#k-mod").value = K.modalidade;
  const alerta = () => {
    const abs = P.contraindicacoes.filter((x) => x.tipo === "absoluta" && K.contraindicacoes.includes(x.id));
    $("#ci-alerta").innerHTML = abs.length ? `<div class="alerta"><b>Contraindicação absoluta assinalada.</b> ${abs.map((x) => esc(x.nome)).join("; ")}. A decisão de prosseguir é sua.</div>` : "";
  };
  alerta();
  $("#k-data").onchange = (e) => { K.data = e.target.value; gravar(); };
  $("#k-mod").onchange = (e) => { K.modalidade = e.target.value; gravar(); rota(); };
  $$(".ci", c).forEach((x) => (x.onchange = () => { K.contraindicacoes = $$(".ci:checked", c).map((y) => y.value); alerta(); gravar(); }));
}

function passoConfirmacao(c, et) {
  c.innerHTML = `<label class="opcao"><input type="checkbox" class="chk" id="conf" ${K.confirmacoes[et.id] ? "checked" : ""}> Feito</label>`;
  $("#conf").onchange = (e) => { K.confirmacoes[et.id] = e.target.checked; gravar(); };
}

function cartaoPar(p) {
  const sel = K.itens.some((x) => x.par_id === p.id);
  return `<div class="par ${sel ? "escolhido" : ""}">
    <label class="cab"><input type="checkbox" class="chk par-chk" data-id="${esc(p.id)}" ${sel ? "checked" : ""}>
      <div class="pontos">${p.n_protocolo ? `<span class="fonte">${esc(p.n_protocolo)}.</span> ` : ""}<span class="neg">${esc(p.ponto_negativo) || "—"}</span> – <span class="pos">${esc(p.ponto_positivo) || "—"}</span>
        <div class="agente">${p.agente_tipo ? `<b>${esc(p.agente_tipo)}</b> ` : ""}${esc(p.agente_nome || (p.categoria === "especial" ? p.nome : ""))}
        ${p.categoria === "especial" && p.subcategoria ? ` <span class="fonte">· ${esc(SUBCAT[p.subcategoria] || p.subcategoria)}</span>` : ""}</div></div></label>
    ${p.descricao || p.notas_colocacao ? `<div class="desc">${esc(p.descricao)}${p.notas_colocacao ? `<br><i>${esc(p.notas_colocacao)}</i>` : ""}</div>` : ""}
    <div class="acoes">${p.diapositivos_lista.map((n) => `<button class="pequeno" data-diap="${n}">diap. ${n}</button>`).join("")}
      ${p.revisto !== "sim" ? `<span class="selo">não revisto</span>` : ""}</div></div>`;
}

function passoPares(c, et) {
  const pares = paresDaEtapa(et);
  const subs = et.subetapas || (et.id === "especiais" ? Object.entries(SUBCAT).map(([id, titulo]) => ({ id, titulo })) : null);
  const campo = et.subetapas ? "regiao" : "subcategoria";
  if (subs && subAtiva[et.id] === undefined) subAtiva[et.id] = et.id === "especiais" ? "" : subs[0].id;
  const desenhar = () => {
    let l = pares;
    if (filtroTexto) {
      const t = sem(filtroTexto);
      l = l.filter((p) => sem([p.ponto_negativo, p.ponto_positivo, p.agente_nome, p.nome, p.descricao, p.diapositivos].join(" ")).includes(t));
    } else if (subs && subAtiva[et.id]) l = l.filter((p) => p[campo] === subAtiva[et.id]);
    $("#lista-pares").innerHTML = l.map(cartaoPar).join("") + `<p class="fonte">${l.length} pares</p>`;
    $$(".par-chk").forEach((x) => (x.onchange = () => {
      const p = CAT.pares.find((y) => y.id === x.dataset.id);
      if (x.checked) K.itens.push(parParaItem(p, et.id)); else K.itens = K.itens.filter((y) => y.par_id !== p.id);
      x.closest(".par").classList.toggle("escolhido", x.checked);
      gravar(); rotuloContexto();
    }));
    $$("[data-diap]").forEach((b) => (b.onclick = () => abrirDiapositivo(+b.dataset.diap)));
  };
  c.innerHTML = `
    ${et.id === "especiais" ? `<div class="aviso">Última opção: pares para tratar sintomas.</div>` : ""}
    <input type="search" id="filtro" placeholder="Procurar (ponto, agente, sintoma, n.º diap.)…" value="${esc(filtroTexto)}">
    ${subs ? `<div class="abas">${et.id === "especiais" ? `<button data-sub="" class="${!subAtiva[et.id] ? "ativa" : ""}">Todos</button>` : ""}
      ${subs.map((s) => `<button data-sub="${s.id}" class="${subAtiva[et.id] === s.id ? "ativa" : ""}">${esc(s.titulo)} (${pares.filter((p) => p[campo] === s.id).length})</button>`).join("")}</div>` : ""}
    <p class="fonte">Assinale os pares que testaram positivo: entram no tratamento.</p>
    <div id="lista-pares"></div>`;
  $("#filtro").oninput = (e) => { filtroTexto = e.target.value; desenhar(); };
  $$("[data-sub]", c).forEach((b) => (b.onclick = () => { subAtiva[et.id] = b.dataset.sub; filtroTexto = ""; passoPares(c, et); }));
  desenhar();
}

function passoTumoral(c, et) {
  K.registos.tumoral = K.registos.tumoral || [];
  const dren = et.drenagem;
  let escolhido = null;
  c.innerHTML = `
    <h3>Hipóteses</h3>
    ${et.achados.map((a, j) => `<label class="opcao"><input type="radio" name="achado" value="${j}" class="chk"> <b>${j + 1}.</b> ${esc(a.nome)}</label>`).join("")}
    <div id="t-locais"></div>
    <label class="fonte">Local (se não estiver na lista) <input type="text" id="t-local" placeholder="local do achado"></label>
    <h3>Positivo no:</h3>
    <div class="grelha">${dren.positivo_opcoes.map((r, j) => `<label class="opcao"><input type="radio" name="rim" class="chk" value="${esc(r)}" ${j === 0 ? "checked" : ""}> ${esc(r)}</label>`).join("")}</div>
    <p class="porque">Drenagem: negativo ${esc(dren.negativo)}; positivo no rim (perguntar qual).</p>
    <button class="prim" id="t-add" disabled style="width:100%">Adicionar drenagem ao tratamento</button>
    <div id="t-msg"></div>
    <h3>Registado nesta consulta</h3>
    <ul>${K.registos.tumoral.map((t, j) => `<li>${esc(t)} <button class="pequeno perigo" data-rm="${j}">remover</button></li>`).join("") || "<li class='fonte'>—</li>"}</ul>
    <details><summary>Apoio (Livro p.124–135)</summary><ul>${(et.informacao || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>`;
  $$("[name=achado]", c).forEach((r) => (r.onchange = () => {
    escolhido = +r.value;
    const locais = et.achados[escolhido].locais || [];
    $("#t-locais").innerHTML = locais.length ? `<h3>Local — ${esc(et.achados[escolhido].nome)}</h3><div class="grelha">${locais.map((l) =>
      `<label class="opcao"><input type="radio" name="local" class="chk" value="${esc(l)}"> ${esc(l)}</label>`).join("")}</div>` : "";
    $("#t-local").value = ""; $("#t-add").disabled = false;
  }));
  $$("[data-rm]", c).forEach((b) => (b.onclick = () => { K.registos.tumoral.splice(+b.dataset.rm, 1); gravar(); passoTumoral(c, et); }));
  $("#t-add").onclick = () => {
    const achado = et.achados[escolhido].nome, marcado = $("[name=local]:checked", c);
    const local = $("#t-local").value.trim() || (marcado ? marcado.value : "");
    const rim = $("[name=rim]:checked", c).value;
    try {
      const r = Regras.sugerirDrenagem(achado, local, rim, K.itens, CAT.protocolo);
      r.item.tempo_min = CAT.protocolo.tempo_aplicacao_min;
      let msg = "";
      if (r.reaproveitar_item !== null) {
        const ex = K.itens[r.reaproveitar_item];
        msg = `Já existe positivo em ${esc(rim)} (par "${esc(ex.nome)}"). Pode ser o mesmo íman (1 positivo serve até 2 negativos).`;
        r.item.notas = `Positivo partilhado com o par "${ex.nome}".`;
      }
      K.itens.push(r.item);
      K.registos.tumoral.push(`${achado}${local ? " — " + local : ""} → drenagem para ${rim}`);
      gravar(); passoTumoral(c, et); rotuloContexto();
      $("#t-msg").innerHTML = `<div class="aviso">Adicionado. ${msg}</div>`;
    } catch (e) { erro(e); }
  };
}

function passoEmocoes(c) {
  K.registos.emocoes = K.registos.emocoes || [];
  c.innerHTML = `<p class="fonte">Apenas registo (não gera pares).</p>
    ${CAT.emocoes.map((f) => `<div class="cartao"><b>${esc(f.fila)}</b> <span class="fonte">${esc(f.orgaos)}</span>
      ${["coluna_a", "coluna_b"].map((col) => `<h3>Coluna ${col === "coluna_a" ? "A" : "B"}</h3><div class="grelha">${f[col].map((em) => {
        const v = `${f.fila} ${col === "coluna_a" ? "A" : "B"}: ${em}`;
        return `<label class="opcao"><input type="checkbox" class="chk emo" value="${esc(v)}" ${K.registos.emocoes.includes(v) ? "checked" : ""}> ${esc(em)}</label>`;
      }).join("")}</div>`).join("")}</div>`).join("")}
    <h3>Emoção:</h3>
    <div class="grelha">${["Própria", "Herdada"].map((o) => `<label class="opcao"><input type="radio" name="emo-origem" class="chk" value="${o}" ${K.registos.emocoes_origem === o ? "checked" : ""}> ${o}</label>`).join("")}</div>
    <textarea id="emo-notas" rows="2" placeholder="Notas sobre emoções" style="margin-top:8px">${esc(K.registos.emocoes_notas || "")}</textarea>`;
  $$(".emo", c).forEach((x) => (x.onchange = () => { K.registos.emocoes = $$(".emo:checked", c).map((y) => y.value); gravar(); }));
  $$("[name=emo-origem]", c).forEach((x) => (x.onchange = () => { K.registos.emocoes_origem = x.value; gravar(); }));
  $("#emo-notas").oninput = (e) => { K.registos.emocoes_notas = e.target.value; gravar(); };
}

function passoToxicos(c) {
  c.innerHTML = `<p class="fonte">Apenas registo (texto livre).</p><textarea id="tox" rows="6" placeholder="Tóxicos, carências…">${esc(K.registos.toxicos || "")}</textarea>`;
  $("#tox").oninput = (e) => { K.registos.toxicos = e.target.value; gravar(); };
}

/* ------------------------------------------------------------------ tratamento final */
const diapsDe = (it) => String(it.diapositivos || "").split(/[;,]/).map((x) => parseInt(x)).filter((n) => n > 0);
async function textoAtlas(n) {
  const cor = await BD.textoAtlas(n), a = ATLAS[n] || {};
  return { texto: (cor && cor.texto_corrigido) || a.texto_corrigido || a.texto_ocr || "", revisto: cor ? cor.revisto : !!a.revisto };
}

function passoTratamento(c) {
  const plano = Regras.planoImans(K.itens, CAT.protocolo.regras_polaridade);
  const partilha = {};
  plano.positivos.forEach((g) => g.itens.length > 1 && g.itens.forEach((ix) => (partilha[ix] = g.itens)));
  c.innerHTML = `
    ${K.modalidade === "distancia" ? `<div class="aviso"><b>${CAT.protocolo.tratamento_a_distancia.fim.map(esc).join(" ")}</b></div>` : ""}
    <p>Ímans: <b>${plano.n_negativos}</b> negativos + <b>${plano.n_positivos}</b> positivos = <b>${plano.total}</b><br>
      <span class="fonte">1 positivo pode servir 2 negativos; 1 negativo só serve 1 positivo — sugestão, decide a médica.</span></p>
    ${K.itens.map((it, j) => `<div class="item-trat">
      <div class="linha" style="justify-content:space-between"><b>${j + 1}.</b>
        <span><button class="pequeno" data-sobe="${j}" ${j ? "" : "disabled"}>▲</button>
        <button class="pequeno" data-desce="${j}" ${j < K.itens.length - 1 ? "" : "disabled"}>▼</button>
        <button class="pequeno perigo" data-rm="${j}">remover</button></span></div>
      <div class="dois">
        <label>Negativo (−)<input type="text" data-campo="ponto_negativo" data-i="${j}" value="${esc(it.ponto_negativo)}"></label>
        <label>Positivo (+)<input type="text" data-campo="ponto_positivo" data-i="${j}" value="${esc(it.ponto_positivo)}"></label></div>
      ${partilha[j] ? `<span class="selo ok">positivo partilhado com #${partilha[j].filter((x) => x !== j).map((x) => x + 1).join(", #")}</span>` : ""}
      <label>Par / motivo<input type="text" data-campo="nome" data-i="${j}" value="${esc(it.nome)}"></label>
      <div class="fonte">${esc(it.agente)}</div>
      <div class="dois"><label>Tempo (min)<input type="number" inputmode="numeric" data-campo="tempo_min" data-i="${j}" value="${esc(it.tempo_min)}"></label>
        <label>Diapositivo(s)<input type="text" data-campo="diapositivos" data-i="${j}" value="${esc(it.diapositivos)}"></label></div>
      <label>Notas<textarea data-campo="notas" data-i="${j}" rows="2">${esc(it.notas)}</textarea></label>
      <div class="acoes linha">${diapsDe(it).map((n) => `<button class="pequeno" data-diap="${n}">ver diap. ${n}</button>`).join("")}</div>
      ${diapsDe(it).length ? `<div class="texto-doente texto-curto" id="tx-${j}"></div>` : ""}
    </div>`).join("")}
    <div class="cartao"><h3>Adicionar par</h3>
      <input type="search" id="add-q" placeholder="Procurar no catálogo…">
      <div id="add-res"></div>
      <h3>ou par livre</h3>
      <div class="coluna"><input type="text" id="lv-neg" placeholder="Negativo"><input type="text" id="lv-pos" placeholder="Positivo">
        <input type="text" id="lv-nome" placeholder="Nome / motivo"><button id="lv-add">Adicionar</button></div>
    </div>
    <h3>Notas da consulta</h3><textarea id="k-notas" rows="3">${esc(K.notas)}</textarea>`;
  K.itens.forEach(async (it, j) => {
    const ns = diapsDe(it); if (!ns.length) return;
    const t = await textoAtlas(ns[0]);
    const el = $("#tx-" + j);
    if (el) el.innerHTML = `${esc(t.texto)} ${t.revisto ? "" : '<span class="selo">texto não revisto</span>'}`;
  });
  const redesenha = () => { gravar(); passoTratamento(c); rotuloContexto(); };
  $$("[data-campo]", c).forEach((x) => (x.onchange = () => {
    const it = K.itens[+x.dataset.i];
    it[x.dataset.campo] = x.dataset.campo === "tempo_min" ? +x.value : x.value;
    if (["ponto_positivo", "diapositivos"].includes(x.dataset.campo)) redesenha(); else gravar();
  }));
  $$("[data-rm]", c).forEach((b) => (b.onclick = () => { if (confirm("Remover este par do tratamento?")) { K.itens.splice(+b.dataset.rm, 1); redesenha(); } }));
  $$("[data-sobe]", c).forEach((b) => (b.onclick = () => { const j = +b.dataset.sobe; [K.itens[j - 1], K.itens[j]] = [K.itens[j], K.itens[j - 1]]; redesenha(); }));
  $$("[data-desce]", c).forEach((b) => (b.onclick = () => { const j = +b.dataset.desce; [K.itens[j + 1], K.itens[j]] = [K.itens[j], K.itens[j + 1]]; redesenha(); }));
  $$("[data-diap]", c).forEach((b) => (b.onclick = () => abrirDiapositivo(+b.dataset.diap)));
  $("#k-notas").oninput = (e) => { K.notas = e.target.value; gravar(); };
  $("#add-q").oninput = (e) => {
    const t = sem(e.target.value);
    if (t.length < 2) return ($("#add-res").innerHTML = "");
    const r = CAT.pares.filter((p) => sem([p.ponto_negativo, p.ponto_positivo, p.agente_nome, p.nome, p.diapositivos].join(" ")).includes(t)).slice(0, 15);
    $("#add-res").innerHTML = r.map((p) => `<div class="opcao"><button class="pequeno" data-add="${esc(p.id)}">+</button>
      <span><span class="neg">${esc(p.ponto_negativo)}</span> – <span class="pos">${esc(p.ponto_positivo)}</span><br><span class="fonte">${esc(p.agente_nome || p.nome)} · diap. ${esc(p.diapositivos)}</span></span></div>`).join("");
    $$("[data-add]", c).forEach((b) => (b.onclick = () => {
      const p = CAT.pares.find((y) => y.id === b.dataset.add);
      const etapa = { regular: "regulares", reservatorio: "reservatorios", disfuncional: "glandulares", especial: "especiais" }[p.categoria];
      K.itens.push(parParaItem(p, etapa)); redesenha();
    }));
  };
  $("#lv-add").onclick = () => {
    K.itens.push({ etapa: "manual", par_id: null, nome: $("#lv-nome").value || "Par adicionado pela médica", ponto_negativo: $("#lv-neg").value,
      ponto_positivo: $("#lv-pos").value, agente: "", diapositivos: "", tempo_min: CAT.protocolo.tempo_aplicacao_min, notas: "", origem: "manual" });
    redesenha();
  };
}

/* ------------------------------------------------------------------ PDF (folha A4 para imprimir / guardar como PDF) */
async function passoPDF(c) {
  await gravarJa();
  c.innerHTML = `
    <div class="nao-imprimir">
      <label class="opcao"><input type="checkbox" class="chk" id="mini"> incluir miniatura dos diapositivos</label>
      <button class="prim" id="imprimir" style="width:100%">Imprimir / guardar PDF</button>
      <button id="partilhar" style="width:100%;margin-top:8px">Partilhar folha (se o botão acima não abrir nada)</button>
      <p class="fonte">No iPhone: na janela de impressão, afaste dois dedos sobre a pré-visualização (ou toque em Partilhar) e escolha "Guardar em Ficheiros". Se nada abrir (acontece na app do ecrã principal), use "Partilhar folha": escolha "Guardar em Ficheiros", abra o ficheiro no Safari e imprima a partir daí.</p>
    </div>
    <div id="folha" class="folha"></div>`;
  const desenhar = async () => ($("#folha").innerHTML = await htmlFolha($("#mini").checked));
  $("#mini").onchange = desenhar;
  $("#imprimir").onclick = () => { try { window.print(); } catch (e) { alert("Não foi possível imprimir aqui. Use «Partilhar folha»."); } };
  $("#partilhar").onclick = partilharFolha;
  await desenhar();
}

/* Folha autónoma (HTML) para partilhar/guardar; abre e imprime-se no Safari. */
async function partilharFolha() {
  try {
    const corpo = await htmlFolha(false);
    const css = "body{font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:10pt;margin:12px;color:#000}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:3pt;vertical-align:top;font-size:9pt;text-align:left}th{background:#e6e6e6}h1{font-size:14pt}h2{font-size:11pt;border-bottom:1px solid #000;margin:10pt 0 3pt}.bloco{break-inside:avoid}.txt{white-space:pre-wrap}@page{size:A4;margin:14mm}";
    const html = `<!DOCTYPE html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Par Biomagnético</title><style>${css}</style></head><body>${corpo}</body></html>`;
    const nome = `Tratamento_${(K.doente.nome || "doente").replace(/[^\p{L}\p{N}]+/gu, "_")}_${K.data}.html`;
    const ficheiro = new File([html], nome, { type: "text/html" });
    if (navigator.canShare && navigator.canShare({ files: [ficheiro] })) { await navigator.share({ files: [ficheiro], title: nome }); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(ficheiro); a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  } catch (e) { if (e && e.name !== "AbortError") erro(e); }
}

async function htmlFolha(miniaturas) {
  const P = CAT.protocolo, d = K.doente, reg = K.registos || {};
  const plano = Regras.planoImans(K.itens, P.regras_polaridade);
  const h = [];
  h.push(`<div class="cabecalho">Data: ${dataPT(K.data)} &nbsp; · &nbsp; Doente: ${esc(d.nome)} &nbsp; · &nbsp; Sessão n.º ${K.n_sessao} &nbsp; · &nbsp; ${esc(CAT.config.nome_medica || "")}</div>`);
  h.push(`<h1>Tratamento — Par Biomagnético</h1>`);
  if (K.modalidade === "distancia") h.push(`<p><b>Modalidade:</b> tratamento à distância (CORPO ANTENA).</p>`);
  const ci = P.contraindicacoes.filter((x) => K.contraindicacoes.includes(x.id));
  if (ci.length) h.push(`<p><b>Contraindicações assinaladas:</b> ${ci.map((x) => esc(x.nome) + (x.aviso ? " — " + esc(x.aviso) : "")).join("; ")}</p>`);
  h.push(`<h2>Pares a aplicar (${K.itens.length})</h2><table><tr><th>#</th><th>Negativo (−)</th><th>Positivo (+)</th><th>Par / agente</th><th>Tempo</th><th>Diap.</th><th>Notas</th></tr>`);
  K.itens.forEach((it, i) => h.push(`<tr><td>${i + 1}</td><td>${esc(it.ponto_negativo)}</td><td>${esc(it.ponto_positivo)}</td>
    <td>${esc(it.nome)}<br><small>${esc(it.agente)}</small></td><td>${esc(it.tempo_min)} min</td><td>${esc(it.diapositivos)}</td><td>${esc(it.notas)}</td></tr>`));
  h.push(`</table><p><small>Ímans: ${plano.n_negativos} negativos + ${plano.n_positivos} positivos = ${plano.total}.` +
    plano.positivos.filter((g) => g.itens.length > 1).map((g) => ` Positivo partilhado em ${esc(g.ponto)}: pares ${g.itens.map((x) => x + 1).join(", ")}.`).join("") + `</small></p>`);
  if (reg.tumoral?.length) h.push(`<h2>Fenómeno tumoral / pré-tumoral</h2><p>${reg.tumoral.map(esc).join("<br>")}</p>`);
  if (reg.emocoes?.length) h.push(`<h2>Emoções reprimidas (registo)</h2><p>${reg.emocoes.map(esc).join("; ")}${reg.emocoes_origem ? `<br><b>Emoção:</b> ${esc(reg.emocoes_origem)}` : ""}${reg.emocoes_notas ? "<br>" + esc(reg.emocoes_notas) : ""}</p>`);
  if (reg.toxicos) h.push(`<h2>Problemas tóxicos e carências (registo)</h2><p>${esc(reg.toxicos)}</p>`);
  if (K.notas) h.push(`<h2>Notas</h2><p class="txt">${esc(K.notas)}</p>`);
  h.push(`<h2>Recomendações</h2><p>${(P.recomendacoes || []).map((r) => "• " + esc(r)).join("<br>")}</p>`);
  h.push(`<h2>Explicação dos pares (texto do Atlas)</h2>`);
  for (const [i, it] of K.itens.entries()) {
    const ns = diapsDe(it);
    h.push(`<div class="bloco"><p><b>${i + 1}. ${esc(it.nome)}</b>${ns.length ? " — diap. " + ns.join(", ") : ""}</p>`);
    for (const n of ns.slice(0, 2)) {
      if (miniaturas) { const b = await BD.imagem(n); if (b) h.push(`<p><img class="mini" src="${URL.createObjectURL(b)}"></p>`); }
      const t = await textoAtlas(n);
      if (t.texto) h.push(`<p class="txt">${esc(t.texto)}${t.revisto ? "" : " <small>[texto não revisto]</small>"}</p>`);
    }
    h.push(`</div>`);
  }
  h.push(`<div class="rodape-impr">${esc(CAT.config.rodape_pdf || "Apoio ao raciocínio clínico; a decisão é da médica.")}</div>`);
  return h.join("");
}

/* ------------------------------------------------------------------ diapositivo em ecrã inteiro */
let diapAtual = null, urlImg = null;
async function abrirDiapositivo(n) {
  if (!ATLAS[n]) return;
  diapAtual = n;
  const a = ATLAS[n], b = await BD.imagem(n), t = await textoAtlas(n);
  if (urlImg) URL.revokeObjectURL(urlImg);
  urlImg = b ? URL.createObjectURL(b) : "";
  $("#painel").hidden = false;
  document.body.style.overflow = "hidden";
  $("#painel-titulo").textContent = `Diapositivo ${n}`;
  $("#painel-img").src = urlImg;
  $("#painel-txt").textContent = t.texto;
  $("#painel-selo").innerHTML = t.revisto ? '<span class="selo ok">revisto</span>' : '<span class="selo">texto OCR não revisto</span>';
  $("#painel-edicao").hidden = true;
  $("#painel-area").value = t.texto;
  $("#painel-revisto").checked = !!t.revisto;
  $(".painel-corpo").scrollTop = 0;
}
$("#painel-fechar").onclick = () => { $("#painel").hidden = true; document.body.style.overflow = ""; };
$("#painel-ant").onclick = () => abrirDiapositivo(diapAtual - 1);
$("#painel-seg").onclick = () => abrirDiapositivo(diapAtual + 1);
$("#painel-editar").onclick = () => ($("#painel-edicao").hidden = !$("#painel-edicao").hidden);
$("#painel-guardar").onclick = async () => {
  await BD.guardarTextoAtlas(diapAtual, $("#painel-area").value, $("#painel-revisto").checked).catch(erro);
  abrirDiapositivo(diapAtual);
};
