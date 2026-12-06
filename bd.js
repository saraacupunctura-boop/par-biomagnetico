/* Armazenamento LOCAL no telemóvel (IndexedDB do Safari). Nada é enviado para a internet.
   Lojas:
     pacote     "atual" -> catálogo (protocolo, pares, emoções, config, atlas sem imagens)
     imagens    n -> Blob JPEG do diapositivo n
     atlas_txt  n -> {texto_corrigido, revisto}   (correções feitas no telemóvel; sobrevivem à reimportação)
     doentes    id -> {id, nome, data_nascimento, contacto, notas, criado_em}
     consultas  id -> {id, doente_id, data, n_sessao, modalidade, contraindicacoes, confirmacoes, registos, notas, itens[] …}
*/
"use strict";

const BD = (() => {
  let ligacao = null;

  function abrir() {
    if (ligacao) return Promise.resolve(ligacao);
    return new Promise((ok, falha) => {
      const r = indexedDB.open("par_biomagnetico", 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore("pacote");
        db.createObjectStore("imagens");
        db.createObjectStore("atlas_txt");
        db.createObjectStore("doentes", { keyPath: "id", autoIncrement: true });
        db.createObjectStore("consultas", { keyPath: "id", autoIncrement: true }).createIndex("doente_id", "doente_id");
      };
      r.onsuccess = () => { ligacao = r.result; ok(ligacao); };
      r.onerror = () => falha(r.error);
    });
  }

  // Executa fn(lojas) numa transação e devolve o resultado quando a transação termina
  async function tx(nomes, modo, fn) {
    const db = await abrir();
    return new Promise((ok, falha) => {
      const t = db.transaction(nomes, modo);
      const lojas = Object.fromEntries([].concat(nomes).map((n) => [n, t.objectStore(n)]));
      let resultado;
      Promise.resolve(fn(lojas)).then((v) => (resultado = v), falha);
      t.oncomplete = () => ok(resultado);
      t.onerror = () => falha(t.error);
      t.onabort = () => falha(t.error || new Error("transação cancelada"));
    });
  }
  const pedido = (r) => new Promise((ok, falha) => { r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error); });

  const agora = () => new Date().toISOString().slice(0, 19);
  const hoje = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };

  return {
    agora, hoje,

    /* ---------- pacote clínico */
    async importarPacote(obj, progresso) {
      if (obj.tipo !== "pacote_clinico_par_biomagnetico") throw new Error("Este ficheiro não é um pacote clínico do Par Biomagnético.");
      const atlasSemImg = obj.atlas.map(({ img, ...resto }) => resto);
      const meta = { protocolo: obj.protocolo, pares: obj.pares, emocoes: obj.emocoes, config: obj.config, atlas: atlasSemImg,
                     criado_em: obj.criado_em, importado_em: agora() };
      // imagens em lotes (para não bloquear o telemóvel)
      for (let i = 0; i < obj.atlas.length; i += 40) {
        const lote = obj.atlas.slice(i, i + 40);
        await tx("imagens", "readwrite", (l) => {
          lote.forEach((a) => {
            const bin = atob(a.img), u8 = new Uint8Array(bin.length);
            for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
            l.imagens.put(new Blob([u8], { type: "image/jpeg" }), a.diapositivo);
          });
        });
        progresso && progresso(Math.min(i + 40, obj.atlas.length), obj.atlas.length);
      }
      await tx("pacote", "readwrite", (l) => l.pacote.put(meta, "atual"));
    },
    pacote: () => tx("pacote", "readonly", (l) => pedido(l.pacote.get("atual"))),
    imagem: (n) => tx("imagens", "readonly", (l) => pedido(l.imagens.get(n))),
    textoAtlas: (n) => tx("atlas_txt", "readonly", (l) => pedido(l.atlas_txt.get(n))),
    guardarTextoAtlas: (n, texto_corrigido, revisto) => tx("atlas_txt", "readwrite", (l) => l.atlas_txt.put({ texto_corrigido, revisto }, n)),

    /* ---------- doentes */
    doentes: () => tx("doentes", "readonly", (l) => pedido(l.doentes.getAll())),
    doente: (id) => tx("doentes", "readonly", (l) => pedido(l.doentes.get(id))),
    async criarDoente(d) {
      if (!(d.nome || "").trim()) throw new Error("O nome é obrigatório.");
      return tx("doentes", "readwrite", (l) => pedido(l.doentes.add({ ...d, nome: d.nome.trim(), criado_em: agora() })));
    },
    gravarDoente: (d) => tx("doentes", "readwrite", (l) => pedido(l.doentes.put(d))),
    consultasDe: (did) => tx("consultas", "readonly", (l) => pedido(l.consultas.index("doente_id").getAll(did))),

    /* ---------- consultas */
    consulta: (id) => tx("consultas", "readonly", (l) => pedido(l.consultas.get(id))),
    gravarConsulta: (k) => tx("consultas", "readwrite", (l) => pedido(l.consultas.put({ ...k, atualizada_em: agora() }))),
    apagarConsulta: (id) => tx("consultas", "readwrite", (l) => pedido(l.consultas.delete(id))),
    async novaConsulta(did, modalidade, copiarDe) {
      const ks = await this.consultasDe(did);
      const n = ks.reduce((m, k) => Math.max(m, k.n_sessao || 0), 0) + 1;
      let k = { doente_id: did, data: hoje(), n_sessao: n, modalidade: modalidade || "presencial", contraindicacoes: [],
                confirmacoes: {}, registos: {}, notas: "", etapa_atual: "", itens: [], criada_em: agora() };
      if (copiarDe) {
        const o = await this.consulta(copiarDe);
        k = { ...k, modalidade: o.modalidade, itens: JSON.parse(JSON.stringify(o.itens)),
              notas: `Duplicada da sessão n.º ${o.n_sessao} (${o.data}).` };
      }
      return tx("consultas", "readwrite", (l) => pedido(l.consultas.add({ ...k, atualizada_em: agora() })));
    },

    /* ---------- apagar tudo (a app não guarda histórico) */
    apagarTudo: () => tx(["doentes", "consultas"], "readwrite", (l) => { l.doentes.clear(); l.consultas.clear(); }),

    /* ---------- RGPD: exportar / apagar */
    async exportarDoente(did) {
      const d = await this.doente(did);
      return { ...d, consultas: await this.consultasDe(did), exportado_em: agora() };
    },
    async apagarDoente(did) {
      const ks = await this.consultasDe(did);
      await tx(["doentes", "consultas"], "readwrite", (l) => {
        ks.forEach((k) => l.consultas.delete(k.id));
        l.doentes.delete(did);
      });
    },

    /* ---------- cópia de segurança (todos os doentes + correções do Atlas; sem o pacote clínico) */
    async copiaSeguranca() {
      const [doentes, consultas, txt] = await tx(["doentes", "consultas", "atlas_txt"], "readonly", async (l) => {
        const chaves = await pedido(l.atlas_txt.getAllKeys()), valores = await pedido(l.atlas_txt.getAll());
        return [await pedido(l.doentes.getAll()), await pedido(l.consultas.getAll()), chaves.map((k, i) => [k, valores[i]])];
      });
      return { tipo: "copia_seguranca_par_biomagnetico", versao: 1, criada_em: agora(), doentes, consultas, atlas_txt: txt };
    },
    async restaurarCopia(obj) {
      if (obj.tipo !== "copia_seguranca_par_biomagnetico") throw new Error("Este ficheiro não é uma cópia de segurança do Par Biomagnético.");
      // Junta à base atual: registos com o mesmo id são substituídos pela versão da cópia. Nada é apagado.
      await tx(["doentes", "consultas", "atlas_txt"], "readwrite", (l) => {
        obj.doentes.forEach((d) => l.doentes.put(d));
        obj.consultas.forEach((k) => l.consultas.put(k));
        (obj.atlas_txt || []).forEach(([k, v]) => l.atlas_txt.put(v, k));
      });
    },
  };
})();
