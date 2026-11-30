/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "141e18741be9e2b91499487f44954216"
  }, {
    "url": "pwa-512x512.png",
    "revision": "3d527b7b16815572558b2720d77cb37d"
  }, {
    "url": "pwa-192x192.png",
    "revision": "14eb805403ebe1304a0d26a36e9239bc"
  }, {
    "url": "og-image.png",
    "revision": "ae5a57e3b582ce023769014f872f05c6"
  }, {
    "url": "index.html",
    "revision": "87f4e2f30ffa7d95e2618eb3586435a5"
  }, {
    "url": "icon.svg",
    "revision": "c0a4d39124453235ab7efdf429e43c0c"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "69ffae0db1624933ec590e163692b9e2"
  }, {
    "url": "assets/web-DwM-ZYuM.js",
    "revision": null
  }, {
    "url": "assets/web-DRxBHzzI.js",
    "revision": null
  }, {
    "url": "assets/web-DLWMYcka.js",
    "revision": null
  }, {
    "url": "assets/web-Cwk2TwwC.js",
    "revision": null
  }, {
    "url": "assets/web-ChJ7YzNq.js",
    "revision": null
  }, {
    "url": "assets/three-BwcGyLjN.js",
    "revision": null
  }, {
    "url": "assets/index-DlEbX4UU.css",
    "revision": null
  }, {
    "url": "assets/index-CiuPjXeo.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "69ffae0db1624933ec590e163692b9e2"
  }, {
    "url": "icon.svg",
    "revision": "c0a4d39124453235ab7efdf429e43c0c"
  }, {
    "url": "pwa-192x192.png",
    "revision": "14eb805403ebe1304a0d26a36e9239bc"
  }, {
    "url": "pwa-512x512.png",
    "revision": "3d527b7b16815572558b2720d77cb37d"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "141e18741be9e2b91499487f44954216"
  }, {
    "url": "manifest.webmanifest",
    "revision": "407c72af12e0f6c5e303ce7c1b4ac3db"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/ws/, /^\/\.well-known\//, /^\/join$/, /^\/join\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
