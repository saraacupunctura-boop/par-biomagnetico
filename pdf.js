/* Gerador mínimo de PDF (A4; texto em Helvetica; imagens JPEG), sem bibliotecas e sem internet.
   Lê a "folha" que está no ecrã (#folha) e escreve um PDF verdadeiro, que o iPhone deixa guardar, imprimir ou enviar. */
"use strict";

const PDFFolha = (() => {
  const PW = 595.28, PH = 841.89, M = 40, LW = PW - 2 * M, RODAPE = 28;
  const WIN = { 0x20AC: 0x80, 0x201A: 0x82, 0x2026: 0x85, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2122: 0x99 };
  const REV = Object.fromEntries(Object.entries(WIN).map(([u, c]) => [c, String.fromCharCode(+u)]));

  /* Converte para os caracteres que o PDF (WinAnsi) sabe escrever */
  function norm(s) {
    s = String(s ?? "").replace(/→/g, "->").replace(/←/g, "<-").replace(/[−‐‑]/g, "-")
      .replace(/[    ]/g, " ").replace(/[​️]/g, "").replace(/[✓✔]/g, "v").replace(/\r/g, "");
    let o = "";
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (c === 10) o += "\n";
      else if (c < 256 && !(c >= 0x80 && c <= 0x9F)) o += ch;
      else o += WIN[c] ? String.fromCharCode(WIN[c]) : "?";
    }
    return o;
  }
  const esc = (t) => t.replace(/[\\()]/g, (m) => "\\" + m);
  const enc = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };

  function infoJPEG(b) {
    if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xFF) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xC0 || m === 0xC1 || m === 0xC2) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comp: b[i + 9] };
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return null;
  }

  async function gerar(raiz) {
    const ctx = document.createElement("canvas").getContext("2d");
    const medir = (t, neg, sz) => {
      ctx.font = `${neg ? "bold " : ""}${sz}px Helvetica, Arial, sans-serif`;
      return ctx.measureText([...t].map((ch) => REV[ch.charCodeAt(0)] || ch).join("")).width;
    };
    const paginas = [], imgs = [];
    let ops, y;
    const nova = () => { ops = []; paginas.push(ops); y = M; };
    const espaco = (h) => { if (y + h > PH - M - RODAPE) nova(); };
    const txt = (x, yb, t, neg, sz) => ops.push(`BT /${neg ? "F2" : "F1"} ${sz} Tf ${x.toFixed(2)} ${(PH - yb).toFixed(2)} Td (${esc(t)}) Tj ET`);
    nova();

    const tokens = (runs) => {
      const r = [];
      for (const { t, neg } of runs) {
        norm(t).split("\n").forEach((p, i) => {
          if (i) r.push({ nl: true });
          p.split(/ +/).filter(Boolean).forEach((w) => r.push({ t: w, neg }));
        });
      }
      return r;
    };
    const quebrar = (toks, larg, sz) => {
      const esp = medir(" ", false, sz), linhas = [[]];
      let x = 0;
      for (const k of toks) {
        if (k.nl) { linhas.push([]); x = 0; continue; }
        let partes = [k.t];
        if (medir(k.t, k.neg, sz) > larg) {   // palavra maior que a linha: parte em bocados
          partes = []; let cur = "";
          for (const ch of k.t) { if (cur && medir(cur + ch, k.neg, sz) > larg) { partes.push(cur); cur = ""; } cur += ch; }
          if (cur) partes.push(cur);
        }
        for (const p of partes) {
          const w = medir(p, k.neg, sz); let L = linhas[linhas.length - 1];
          if (L.length && x + esp + w > larg) { linhas.push([]); x = 0; L = linhas[linhas.length - 1]; }
          const dx = L.length ? x + esp : 0;
          L.push({ t: p, neg: k.neg, dx }); x = dx + w;
        }
      }
      return linhas;
    };
    const paragrafo = (runs, sz, o = {}) => {
      const { x = M, larg = LW, lh = sz * 1.32, antes = 0, depois = 3 } = o;
      y += antes;
      for (const L of quebrar(tokens(runs), larg, sz)) {
        espaco(lh);
        for (const k of L) txt(x + k.dx, y + sz, k.t, k.neg, sz);
        y += lh;
      }
      y += depois;
    };
    const regua = () => { espaco(6); ops.push(`0.5 w ${M} ${(PH - y).toFixed(2)} m ${PW - M} ${(PH - y).toFixed(2)} l S`); y += 4; };

    const runsDe = (el, neg = false) => {
      const r = [];
      el.childNodes.forEach((n) => {
        if (n.nodeType === 3) r.push({ t: n.textContent, neg });
        else if (n.tagName === "BR") r.push({ t: "\n", neg });
        else if (n.tagName !== "IMG") r.push(...runsDe(n, neg || ["B", "STRONG"].includes(n.tagName)));
      });
      return r;
    };

    const tabela = (tb) => {
      const rows = [...tb.rows], nc = rows[0].cells.length;
      const fr = nc === 7 ? [.04, .16, .16, .26, .08, .08, .22] : Array(nc).fill(1 / nc);
      const cols = fr.map((f) => f * LW), sz = 8.5, pad = 3, lh = 10.8;
      const prep = (tr) => [...tr.cells].map((td, j) => quebrar(tokens([{ t: td.innerText, neg: td.tagName === "TH" }]), cols[j] - 2 * pad, sz));
      const desenhar = (tr, cel, cab) => {
        const h = Math.max(...cel.map((l) => l.length)) * lh + 2 * pad;
        espaco(h);
        let x = M;
        cel.forEach((linhas, j) => {
          const yb = (PH - y - h).toFixed(2);
          if (cab) ops.push(`0.9 g ${x.toFixed(2)} ${yb} ${cols[j].toFixed(2)} ${h.toFixed(2)} re f 0 g`);
          ops.push(`0.5 w ${x.toFixed(2)} ${yb} ${cols[j].toFixed(2)} ${h.toFixed(2)} re S`);
          linhas.forEach((L, i) => L.forEach((k) => txt(x + pad + k.dx, y + pad + i * lh + sz, k.t, k.neg, sz)));
          x += cols[j];
        });
        y += h;
      };
      const cab = prep(rows[0]);
      rows.forEach((tr, i) => {
        const cel = i ? prep(tr) : cab;
        const h = Math.max(...cel.map((l) => l.length)) * lh + 2 * pad;
        if (i && y + h > PH - M - RODAPE) { nova(); desenhar(rows[0], cab, true); }
        desenhar(tr, cel, i === 0);
      });
      y += 6;
    };

    const imagem = async (el) => {
      const b = new Uint8Array(await (await fetch(el.src)).arrayBuffer());
      const inf = infoJPEG(b);
      if (!inf) return;
      const w = Math.min(190, LW), h = w * inf.h / inf.w;
      espaco(h + 4);
      const n = imgs.push({ ...inf, b });
      ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${M} ${(PH - y - h).toFixed(2)} cm /Im${n} Do Q`);
      y += h + 4;
    };

    let rodape = "";
    const percorrer = async (no) => {
      for (const el of no.children) {
        const tag = el.tagName;
        if (el.classList.contains("rodape-impr")) rodape = el.innerText;
        else if (el.classList.contains("cabecalho")) { paragrafo(runsDe(el), 9.5, { depois: 2 }); regua(); }
        else if (tag === "H1") paragrafo([{ t: el.textContent, neg: true }], 14, { antes: 4 });
        else if (tag === "H2") { paragrafo([{ t: el.textContent, neg: true }], 11, { antes: 8, depois: 1 }); regua(); }
        else if (tag === "TABLE") tabela(el);
        else if (tag === "IMG") await imagem(el);
        else if (tag === "P") {
          const peq = el.firstElementChild && el.firstElementChild.tagName === "SMALL" && el.children.length === 1;
          paragrafo(runsDe(el), peq ? 8.5 : el.classList.contains("txt") ? 9.5 : 10);
          for (const im of el.querySelectorAll("img")) await imagem(im);
        } else await percorrer(el);
      }
    };
    await percorrer(raiz);

    /* rodapé e numeração em todas as páginas */
    const rod = norm(rodape);
    paginas.forEach((o, i) => {
      ops = o;
      o.push(`0.5 w ${M} ${PH - (PH - M - 14)} m ${PW - M} ${PH - (PH - M - 14)} l S`);
      txt(M, PH - M - 4, rod, false, 8);
      const num = `${i + 1}/${paginas.length}`;
      txt(PW - M - medir(num, false, 8), PH - M - 4, num, false, 8);
    });

    /* montagem do ficheiro */
    const I = imgs.length, partes = [], offs = [];
    let pos = 0;
    const add = (u) => { partes.push(u); pos += u.length; };
    const obj = (n, cab, corpo) => {
      offs[n] = pos;
      add(enc(`${n} 0 obj\n${cab}`));
      if (corpo) { add(enc("\nstream\n")); add(corpo); add(enc("\nendstream")); }
      add(enc("\nendobj\n"));
    };
    add(enc("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"));
    const resX = imgs.map((_, i) => `/Im${i + 1} ${5 + i} 0 R`).join(" ");
    const res = `<< /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${resX} >> >>`;
    const pg = (i) => 6 + I + 2 * i;
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, `<< /Type /Pages /Kids [${paginas.map((_, i) => pg(i) + " 0 R").join(" ")}] /Count ${paginas.length} >>`);
    obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    imgs.forEach((im, i) => obj(5 + i,
      `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.comp === 1 ? "DeviceGray" : im.comp === 4 ? "DeviceCMYK" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode${im.comp === 4 ? " /Decode [1 0 1 0 1 0 1 0]" : ""} /Length ${im.b.length} >>`, im.b));
    paginas.forEach((o, i) => {
      const c = enc(o.join("\n"));
      obj(5 + I + 2 * i, `<< /Length ${c.length} >>`, c);
      obj(pg(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources ${res} /Contents ${5 + I + 2 * i} 0 R >>`);
    });
    const n = 6 + I + 2 * paginas.length - 2;   // último número de objeto
    const xref = pos;
    let x = `xref\n0 ${n + 1}\n0000000000 65535 f \n`;
    for (let k = 1; k <= n; k++) x += String(offs[k]).padStart(10, "0") + " 00000 n \n";
    x += `trailer\n<< /Size ${n + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    add(enc(x));
    return new Blob(partes, { type: "application/pdf" });
  }

  return { gerar };
})();
