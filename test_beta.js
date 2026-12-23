// ==UserScript==
// @name         Discord X-Super-Properties + Euiz botId - 7xr
// @namespace    7xr
// @version      2.0
// @description  Replaces x-super-properties on Discord API requests with up-to-date values, blocks science, and grabs botId on service.euizhost.com
// @match        *://*/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @connect      cordapi.dolfi.es
// ==/UserScript==

(() => {
  'use strict';

  const page = unsafeWindow;

  const ATTACHED_KEY = '__7xrAttached';
  if (page[ATTACHED_KEY]) {
    console.warn(`[7xr] Already running (version ${page[ATTACHED_KEY]}), ignoring the duplicate`);
    return;
  }
  Object.defineProperty(page, ATTACHED_KEY, { value: GM_info.script.version });

  const SUPER_NAME = 'x-super-properties';

  const VERSION_API = 'https://cordapi.dolfi.es/api/v2/properties/windows';
  const REFRESH_MS = 6 * 60 * 60_000;
  const RETRY_MS = 10 * 60_000;

  const FALLBACK = {
    client_version: '1.0.9275',
    os_version: '10.0.26100',
    browser_user_agent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) discord/1.0.9275 Chrome/152.0.7977.169 Electron/44.13.2 Safari/537.36',
    browser_version: '44.13.2',
    client_build_number: 700444,
    native_build_number: 101988,
  };

  const pickVersion = (p) => {
    const text = (v, re) => typeof v === 'string' && re.test(v);
    const number = (v) => Number.isSafeInteger(v) && v > 0;
    const ok =
      p &&
      text(p.client_version, /^\d+\.\d+\.\d+$/) &&
      text(p.os_version, /^\d+\.\d+\.\d+$/) &&
      text(p.browser_version, /^\d+\.\d+\.\d+$/) &&
      text(p.browser_user_agent, /^Mozilla\/5\.0 [\x20-\x7e]{20,400}$/) &&
      number(p.client_build_number) &&
      number(p.native_build_number);
    return ok ? Object.fromEntries(Object.keys(FALLBACK).map((k) => [k, p[k]])) : null;
  };

  const currentVersion = () => pickVersion(GM_getValue('version', null)) ?? FALLBACK;

  const refreshVersion = () => {
    if (GM_getValue('nextRefresh', 0) > Date.now()) return;
    GM_setValue('nextRefresh', Date.now() + RETRY_MS);
    GM_xmlhttpRequest({
      method: 'POST',
      url: VERSION_API,
      anonymous: true,
      timeout: 15_000,
      onload: (res) => {
        let version = null;
        try {
          if (res.status === 200) version = pickVersion(JSON.parse(res.responseText).properties);
        } catch { }
        if (!version) return console.warn('[7xr] Unexpected reply from the version API, keeping the previous values');
        GM_setValue('version', version);
        GM_setValue('nextRefresh', Date.now() + REFRESH_MS);
        console.log(`[7xr] Version updated: ${version.client_version} / ${version.client_build_number}`);
      },
      onerror: () => console.warn('[7xr] Could not reach the version API, keeping the previous values'),
      ontimeout: () => console.warn('[7xr] The version API timed out, keeping the previous values'),
    });
  };

  const LAUNCH_MS = 12 * 60 * 60_000;

  const uuid = () => {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
  };

  const currentLaunch = () => {
    let launch = GM_getValue('launch', null);
    if (!launch || !(launch.until > Date.now())) {
      launch = { launchId: uuid(), launchSignature: uuid(), heartbeatSessionId: uuid(), until: Date.now() + LAUNCH_MS };
      GM_setValue('launch', launch);
    }
    return launch;
  };

  const superProperties = () => {
    const version = currentVersion();
    const launch = currentLaunch();
    return btoa(
      JSON.stringify({
        os: 'Windows',
        browser: 'Discord Client',
        release_channel: 'stable',
        client_version: version.client_version,
        os_version: version.os_version,
        os_arch: 'x64',
        app_arch: 'x64',
        system_locale: 'en-US',
        has_client_mods: false,
        client_launch_id: launch.launchId,
        browser_user_agent: version.browser_user_agent,
        browser_version: version.browser_version,
        os_sdk_version: version.os_version.split('.').pop(),
        client_build_number: version.client_build_number,
        native_build_number: version.native_build_number,
        client_event_source: null,
        launch_signature: launch.launchSignature,
        client_heartbeat_session_id: launch.heartbeatSessionId,
        client_app_state: 'focused',
      })
    );
  };

  const DISCORD_HOST = /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/;

  const isDiscordApi = (rawUrl) => {
    try {
      const url = new URL(rawUrl, document.baseURI);
      return url.protocol === 'https:' && DISCORD_HOST.test(url.hostname) && url.pathname.startsWith('/api/');
    } catch {
      return false;
    }
  };

  const BLOCKED_PATH = /^\/api\/(?:v\d+\/)?science\/?$/;

  const isBlocked = (rawUrl) => isDiscordApi(rawUrl) && BLOCKED_PATH.test(new URL(rawUrl, document.baseURI).pathname);

  const logBlocked = (type, url) => console.log(`%c[7xr] BLOCKED ${type} ${url}`, 'color:#d00;font-weight:bold');

  const replacement = (type, url) => {
    refreshVersion();
    console.log(`%c[7xr] ${type} ${url}`, 'color:#0a0;font-weight:bold');
    return superProperties();
  };

  // ---------- Euiz botId ----------
  // Which request to catch. Full URL (e.g. https://service.euizhost.com/api/bots/lists)
  // or just a path (e.g. /api/bots/lists) both work.
  const TARGET = [
    "https://discord.com/api/v9/auth/mfa/totp",
    "https://discord.com/api/v9/auth/login",
    // يمكنك إضافة مسارات فقط أيضاً مثل: "/api/v9/users/@me"
  ];

  // What the page gets instead of the real reply
  const EMPTY_RESPONSE = "{}";

  // The script runs on every site, so this part is limited to the Euiz page
  const BOT_PAGE = location.hostname === "discord.com";

  const targetList = Array.isArray(TARGET) ? TARGET : [TARGET];

  const isTarget = (rawUrl) => {
    if (!BOT_PAGE) return false;
    try {
      const url = new URL(rawUrl, document.baseURI);

      return targetList.some((entry) => {
        if (!entry) return false;
        const target = new URL(entry, document.baseURI);
        // With a host in entry, match host + path; with a path only, match the path.
        const hasHost = /^https?:\/\//i.test(entry);
        return hasHost
          ? url.origin === target.origin && url.pathname === target.pathname
          : url.pathname === target.pathname;
      });
    } catch {
      return false;
    }
  };

  // Pull botId out of their reply
  const readToken = (text) => {
    try {
      return JSON.parse(text)?.token ?? null;
    } catch {
      return null;
    }
  };

  // ---------- copy UI ----------
  const copyToClipboard = (value) => {
    try {
      GM_setClipboard(value, 'text');
      return Promise.resolve(true);
    } catch { }
    try {
      return page.navigator.clipboard.writeText(value).then(() => true, () => false);
    } catch {
      return Promise.resolve(false);
    }
  };

  const showBox = (botId) => {
    const doc = page.document;
    const box = doc.createElement('div');
    box.setAttribute('style', [
      'position:fixed', 'top:16px', 'right:16px', 'z-index:2147483647',
      'background:#1e1f22', 'color:#fff', 'padding:14px 16px', 'border-radius:10px',
      'box-shadow:0 8px 24px rgba(0,0,0,.5)', 'font:14px/1.4 sans-serif',
      'max-width:360px', 'direction:ltr',
    ].join(';'));

    const title = doc.createElement('div');
    title.textContent = '[7xr] botId';
    title.setAttribute('style', 'font-weight:bold;margin-bottom:6px;color:#00d26a');

    const code = doc.createElement('div');
    code.textContent = botId;
    code.setAttribute('style', 'font-family:monospace;word-break:break-all;background:#2b2d31;padding:8px;border-radius:6px;margin-bottom:10px');

    const row = doc.createElement('div');
    row.setAttribute('style', 'display:flex;gap:8px');
    const btn = (label, bg) => {
      const b = doc.createElement('button');
      b.textContent = label;
      b.setAttribute('style', `flex:1;padding:7px;border:0;border-radius:6px;cursor:pointer;color:#fff;background:${bg}`);
      return b;
    };
    const copy = btn('Copy', '#5865f2');
    const close = btn('Close', '#4e5058');

    copy.addEventListener('click', async () => {
      copy.textContent = (await copyToClipboard(botId)) ? 'Copied!' : 'Copy failed';
      setTimeout(() => (copy.textContent = 'Copy'), 1500);
    });
    close.addEventListener('click', () => box.remove());

    row.append(copy, close);
    box.append(title, code, row);
    (doc.body || doc.documentElement).append(box);
  };

  // Returns the botId when the reply has one, else null (captcha or anything else -> leave it alone)
  const handle = (text, who) => {
    const token = readToken(text);
    if (token == null) {
      console.log('%c[7xr] no botId, passing the real reply ' + who, 'color:#d80;font-weight:bold');
      return null;
    }
    console.log('%c[7xr] captured ' + who, 'color:#0a0;font-weight:bold', { token: token });
    showBox(String(token));
    return token;
  };

  const grabFromFetch = async (promise, url) => {
    const res = await promise;
    let text;
    try {
      text = await res.clone().text();
    } catch {
      return res; // could not read it, leave the real reply
    }
    if (handle(text, 'fetch ' + url) == null) return res; // no botId -> give the page the real reply
    return new page.Response(EMPTY_RESPONSE, { status: res.status, statusText: res.statusText, headers: res.headers });
  };

  const realText = Object.getOwnPropertyDescriptor(page.XMLHttpRequest.prototype, 'responseText');
  const realResp = Object.getOwnPropertyDescriptor(page.XMLHttpRequest.prototype, 'response');
  const watchedXhr = new WeakSet();

  // Called on every open(), so a reused XHR never keeps the previous request's result
  const watchXhr = (req, url) => {
    if (watchedXhr.delete(req)) {
      delete req.responseText;
      delete req.response;
    }
    if (!isTarget(url)) return;
    watchedXhr.add(req);

    let decided = null; // true = had a botId (empty it), false = no botId / captcha (leave it)
    const define = (key, real, empty) =>
      Object.defineProperty(req, key, {
        configurable: true,
        get() {
          const value = real.get.call(this);
          if (this.readyState === 4 && this.status >= 200 && this.status < 300 && value != null && value !== '') {
            decided ??= handle(typeof value === 'string' ? value : JSON.stringify(value), 'XHR ' + url) != null;
            if (decided) return empty(value);
          }
          return value;
        },
      });
    define('responseText', realText, () => EMPTY_RESPONSE);
    define('response', realResp, (value) => (typeof value === 'object' ? JSON.parse(EMPTY_RESPONSE) : EMPTY_RESPONSE));
  };

  // ---------- fetch ----------
  const origFetch = page.fetch;
  page.fetch = function (input, init) {
    const isRequest = input instanceof page.Request;
    const url = isRequest ? input.url : String(input);
    if (isBlocked(url)) {
      logBlocked('fetch', url);
      return page.Promise.resolve(new page.Response(null, { status: 204 }));
    }
    if (isTarget(url)) return grabFromFetch(origFetch.apply(this, arguments), url);
    if (!isDiscordApi(url)) return origFetch.apply(this, arguments);

    const headers = new page.Headers(init?.headers ?? (isRequest ? input.headers : undefined));
    if (!headers.has(SUPER_NAME)) return origFetch.apply(this, arguments);

    headers.set(SUPER_NAME, replacement('fetch', url));
    return origFetch.call(this, input, { ...init, headers });
  };

  // ---------- XHR ----------
  const xhr = page.XMLHttpRequest.prototype;
  const { open, send, abort, setRequestHeader } = xhr;
  const discordXhr = new WeakMap();
  const blockedXhr = new WeakMap();
  const FAKE_REPLY = { readyState: 4, status: 204, statusText: 'No Content' };

  xhr.open = function (method, url) {
    if (isDiscordApi(url)) discordXhr.set(this, url);
    else discordXhr.delete(this);

    if (blockedXhr.delete(this)) for (const key of Object.keys(FAKE_REPLY)) delete this[key];
    if (isBlocked(url)) blockedXhr.set(this, { url });
    watchXhr(this, url);
    return open.apply(this, arguments);
  };

  xhr.send = function () {
    const blocked = blockedXhr.get(this);
    if (!blocked) return send.apply(this, arguments);
    logBlocked('XHR', blocked.url);
    setTimeout(() => {
      if (blockedXhr.get(this) !== blocked) return;
      for (const [key, value] of Object.entries(FAKE_REPLY)) {
        Object.defineProperty(this, key, { value, configurable: true });
      }
      this.dispatchEvent(new page.Event('readystatechange'));
      this.dispatchEvent(new page.ProgressEvent('load'));
      this.dispatchEvent(new page.ProgressEvent('loadend'));
    });
  };

  xhr.abort = function () {
    if (blockedXhr.delete(this)) for (const key of Object.keys(FAKE_REPLY)) delete this[key];
    return abort.apply(this, arguments);
  };

  xhr.setRequestHeader = function (name, value) {
    if (discordXhr.has(this) && String(name).toLowerCase() === SUPER_NAME) {
      return setRequestHeader.call(this, name, replacement('XHR', discordXhr.get(this)));
    }
    return setRequestHeader.apply(this, arguments);
  };

  // ---------- sendBeacon ----------
  const nav = page.Navigator.prototype;
  const { sendBeacon } = nav;
  nav.sendBeacon = function (url) {
    if (!isBlocked(url)) return sendBeacon.apply(this, arguments);
    logBlocked('beacon', url);
    return true;
  };

  if (DISCORD_HOST.test(location.hostname)) refreshVersion();
})();
