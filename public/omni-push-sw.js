// Push only: no cache or fetch interception. Existing web app remains unchanged.
self.addEventListener("push", (event) => {
  let msg = {};
  try { msg = event.data?.json() ?? {}; } catch { /* show a generic alert */ }
  event.waitUntil(self.registration.showNotification("OmniAgenda", {
    body: typeof msg.body === "string" ? msg.body.slice(0,240) : "You have an agenda reminder.",
    icon: "/push-icon-192.png", badge: "/push-icon-192.png",
    tag: typeof msg.tag === "string" ? msg.tag : "omniagenda-reminder",
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:"window", includeUncontrolled:true});
    const current = windows.find((w) => new URL(w.url).origin === self.location.origin);
    if(current){ await current.navigate("/app"); return current.focus(); }
    return self.clients.openWindow("/app");
  })());
});
