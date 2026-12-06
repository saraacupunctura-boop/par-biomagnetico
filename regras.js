/* Regras do protocolo (mesma lógica do nucleo.py da versão Mac; testadas em teste.html).
   Os valores clínicos (máximos, rins, etc.) vêm do protocolo do pacote clínico, não daqui. */
"use strict";

const Regras = (() => {
  const norm = (s) => String(s || "").toLowerCase().replace(/\./g, "").split(/\s+/).filter(Boolean).join(" ");

  /* Ímans físicos: 1 positivo serve até N negativos (N do protocolo); cada negativo é sempre um íman próprio.
     Só partilha o positivo quando o ponto positivo é exatamente o mesmo. É uma sugestão: decide a médica. */
  function planoImans(itens, regras) {
    const maxneg = Number(regras.negativos_por_positivo_max || 2);
    const positivos = [];
    let nNeg = 0;
    itens.forEach((it, i) => {
      if (it.ponto_negativo) nNeg++;
      const pp = norm(it.ponto_positivo);
      if (!pp) return;
      const alvo = positivos.find((g) => norm(g.ponto) === pp && g.itens.length < maxneg);
      if (alvo) alvo.itens.push(i);
      else positivos.push({ ponto: it.ponto_positivo, itens: [i] });
    });
    return { positivos, n_negativos: nNeg, n_positivos: positivos.length, total: nNeg + positivos.length };
  }

  /* Fenómeno tumoral: negativo no local do achado, positivo no rim escolhido.
     Se já houver positivo nesse rim com lugar livre, indica o índice do item para reaproveitar. */
  function sugerirDrenagem(achado, local, rim, itensAtuais, protocolo) {
    const et = protocolo.etapas.find((e) => e.id === "tumoral");
    const dren = et.drenagem;
    if (!dren.positivo_opcoes.includes(rim)) throw new Error("Rim inválido: " + rim);
    const item = { etapa: "tumoral", par_id: null, nome: `Drenagem — ${achado}` + (local ? ` (${local})` : ""),
      ponto_negativo: local || achado, ponto_positivo: rim, agente: "", diapositivos: "", notas: "", origem: "tumoral" };
    let reaproveitar = null;
    if (dren.reaproveitar_positivo_no_rim) {
      const maxneg = Number(protocolo.regras_polaridade.negativos_por_positivo_max);
      const g = planoImans(itensAtuais, protocolo.regras_polaridade).positivos
        .find((g) => norm(g.ponto) === norm(rim) && g.itens.length < maxneg);
      if (g) reaproveitar = g.itens[0];
    }
    return { item, reaproveitar_item: reaproveitar };
  }

  /* Comparar duas sessões pela combinação negativo/positivo */
  function comparar(a, b) {
    const chave = (it) => norm(it.ponto_negativo) + "|" + norm(it.ponto_positivo);
    const ka = new Set(a.itens.map(chave)), kb = new Set(b.itens.map(chave));
    return { so_a: a.itens.filter((i) => !kb.has(chave(i))), comuns: a.itens.filter((i) => kb.has(chave(i))),
             so_b: b.itens.filter((i) => !ka.has(chave(i))) };
  }

  /* Diapositivo n -> página do Atlas.pdf (regra verificada na Fase 1) */
  const paginaAtlas = (n) => Math.floor((n + 5) / 2);

  return { norm, planoImans, sugerirDrenagem, comparar, paginaAtlas };
})();
