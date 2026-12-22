/* NjokaVibes — service worker PWA (19 déc. 2026)
   Stratégie prudente :
   - On ne met en cache QUE le shell statique (page d'accueil, manifest, icônes).
   - Navigations : network-first (toujours la version fraîche en ligne),
     repli sur le shell en cache hors ligne.
   - Jamais de cache pour : Supabase, Stripe, Google Fonts, CDN, API,
     données d'événements dynamiques, admin.html, ni les URL avec jetons.
     Toute requête cross-origin ou non-GET passe directement au réseau.
   Pour forcer une mise à jour du shell, incrémenter CACHE_VERSION. */
"use strict";

var CACHE_VERSION = "v2-21dec-maj-auto";
var CACHE_NAME = "njokavibes-shell-" + CACHE_VERSION;
var SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];
var SHELL_PATHS = SHELL.map(function (p) {
  return new URL(p, self.location.href).pathname;
});

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      // Ajout un par un : un fichier manquant ne doit pas tout faire échouer.
      return Promise.allSettled(
        SHELL.map(function (url) { return cache.add(url); })
      );
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key.indexOf("njokavibes-") === 0 && key !== CACHE_NAME) {
          return caches.delete(key);
        }
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function hasSensitiveParams(url) {
  var names = ["access_token", "refresh_token", "code", "token", "session_id"];
  return names.some(function (n) { return url.searchParams.has(n); });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;

  // Non-GET (POST Supabase/Stripe, etc.) : réseau direct, aucun cache.
  if (request.method !== "GET") return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }

  // Cross-origin (Supabase, Stripe, fonts, CDN, formulaires) : réseau direct.
  if (url.origin !== self.location.origin) return;

  // admin.html : jamais en cache, toujours frais depuis le réseau.
  if (/\/admin\.html$/.test(url.pathname)) return;

  // URL avec jeton (retour de connexion, paiement) : réseau direct.
  if (hasSensitiveParams(url)) return;

  // Navigations : network-first, repli shell hors ligne.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(function (response) {
        // On ne rafraîchit le shell que pour la page d'accueil publique.
        var isHome = url.pathname === "/" || /\/index\.html$/.test(url.pathname);
        if (isHome && response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put("./index.html", copy);
          });
        }
        return response;
      }).catch(function () {
        return caches.match("./index.html", { ignoreSearch: true });
      })
    );
    return;
  }

  // Fichiers du shell (manifest, icônes) : cache d'abord, mise à jour en fond.
  if (SHELL_PATHS.indexOf(url.pathname) !== -1) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then(function (cached) {
        var network = fetch(request).then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put(request, copy);
            });
          }
          return response;
        }).catch(function () { return cached; });
        return cached || network;
      })
    );
    return;
  }

  // Tout le reste en même origine : network-first, repli cache si présent.
  event.respondWith(
    fetch(request).catch(function () {
      return caches.match(request, { ignoreSearch: true });
    })
  );
});
