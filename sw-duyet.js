/**
 * Service worker của app Phê duyệt trên điện thoại (duyet.html)
 * Chỉ để điện thoại cho "Thêm vào màn hình chính" như 1 app. Luôn lấy bản mới từ mạng (không dùng bản cũ trong
 * bộ nhớ đệm khi có mạng) -> push code mới lên là điện thoại nhận ngay. Mất mạng thì mở bản đã lưu lần trước.
 * Dữ liệu duyệt vẫn đi thẳng Firebase (service worker không đụng tới).
 */
const SW_CACHE = 'qc-duyet-v1';

self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('qc-duyet-') && k !== SW_CACHE).map(k => caches.delete(k))))
        .then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
    let req = e.request;
    if (req.method !== 'GET') return;
    let url = new URL(req.url);
    if (url.origin !== self.location.origin) return;   // Firebase, CDN, ảnh Drive: để trình duyệt tự xử lý
    e.respondWith(
        fetch(req).then(res => {
            if (res && res.ok) { let c = res.clone(); caches.open(SW_CACHE).then(cache => cache.put(req, c)).catch(() => {}); }
            return res;
        }).catch(() => caches.match(req).then(r => r || caches.match('./duyet.html')))
    );
});
