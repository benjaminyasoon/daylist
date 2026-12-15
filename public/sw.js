self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Daylist</title><body style="font-family:system-ui;margin:3rem"><h1>Daylist is offline</h1><p>Connect to the office network and reload to see your tasks.</p><a href="/">Reload Daylist</a></body></html>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  )))
})
