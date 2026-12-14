/* 离线缓存 · 实时数据大屏
   版本号带日期，改页面资源时同步加一，旧缓存会在 activate 阶段清掉。 */
var VERSION = "20261214l";
var CACHE = "studio-board-" + VERSION;

var ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/style.css",
  "./assets/tool.css",
  "./assets/tool-board.css",
  "./assets/main.js",
  "./assets/store-board.js",
  "./assets/studio-store.js",
  "./assets/board.js",
  "./assets/app-icon-192.png",
  "./assets/app-icon-512.png"
];

self.addEventListener("install", function(e){
  e.waitUntil(
    caches.open(CACHE).then(function(c){
      // 单个资源失败不影响整体安装
      return Promise.all(ASSETS.map(function(u){
        return c.add(new Request(u, { cache: "reload" })).catch(function(){});
      }));
    }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        if (k !== CACHE && k.indexOf("studio-board-") === 0) return caches.delete(k);
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function(e){
  var req = e.request;
  if (req.method !== "GET") return;
  if (new URL(req.url).origin !== self.location.origin) return;
  // 接口请求不进缓存，否则 remote 模式会读到上一次的旧数据
  if (new URL(req.url).pathname.indexOf("/api/") === 0) return;

  // 页面导航：先走网络，断网时回落到缓存的入口页
  if (req.mode === "navigate"){
    e.respondWith(
      fetch(req).then(function(res){
        var copy = res.clone();
        caches.open(CACHE).then(function(c){ c.put(req, copy); });
        return res;
      }).catch(function(){
        return caches.match(req).then(function(hit){
          return hit || caches.match("./index.html");
        });
      })
    );
    return;
  }

  // 静态资源：缓存优先，命中后后台更新；带 ?v= 查询串也能命中
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function(hit){
      var net = fetch(req).then(function(res){
        if (res && res.ok){
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put(req, copy); });
        }
        return res;
      }).catch(function(){ return hit; });
      return hit || net;
    })
  );
});
