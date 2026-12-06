/* Guarda os ficheiros da app no telemóvel para funcionar SEM internet (domicílios).
   Só guarda o "esqueleto" da app; os dados clínicos e dos doentes estão no IndexedDB.
   Ao publicar uma versão nova, aumente o número da VERSAO. */
const VERSAO = "pb-v8";
const FICHEIROS = ["./", "index.html", "app.js", "bd.js", "regras.js", "pdf.js", "estilo.css", "manifest.webmanifest", "icone-180.png", "icone-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(FICHEIROS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Primeiro tenta a rede (para receber atualizações); sem rede usa a cópia guardada.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: "reload" }).then((r) => { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
