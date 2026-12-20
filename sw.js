// Minimální service worker: jen kvůli tomu, aby šla appka nainstalovat (bez lišty prohlížeče).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {}); // nic necachuje, vše jde normálně ze sítě
