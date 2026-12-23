// ==UserScript==
// @name         Discord X-Super-Properties - 7xr
// @namespace    7xr
// @version      1.7
// @description  يستبدل x-super-properties في ريكوستات Discord API فقط، بأرقام نسخة محدّثة تلقائيًا، ويحظر science
// @match        *://*/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      cordapi.dolfi.es
// ==/UserScript==

(() => {
  'use strict';

  const page = unsafeWindow;

  // لو السكربت مضاف مرتين، النسخة الثانية توقف هنا
  const ATTACHED_KEY = '__7xrAttached';
  if (page[ATTACHED_KEY]) {
    console.warn(`[7xr] السكربت شغّال من قبل (نسخة ${page[ATTACHED_KEY]})، تجاهلت النسخة المكررة`);
    return;
  }
  // للقراءة فقط، عشان ما تتغير بالغلط
  Object.defineProperty(page, ATTACHED_KEY, { value: GM_info.script.version });

  const SUPER_NAME = 'x-super-properties';

  // ---------- أرقام النسخة ----------
  const VERSION_API = 'https://cordapi.dolfi.es/api/v2/properties/windows';
  const REFRESH_MS = 6 * 60 * 60_000; // يحدّث كل 6 ساعات
  const RETRY_MS = 10 * 60_000; // لو فشل يعيد بعد 10 دقائق

  // تُستخدم إلى أن يرد الـ API أول مرة
  const FALLBACK = {
    client_version: '1.0.9275',
    os_version: '10.0.26100',
    browser_user_agent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) discord/1.0.9275 Chrome/152.0.7977.169 Electron/44.13.2 Safari/537.36',
    browser_version: '44.13.2',
    client_build_number: 700444,
    native_build_number: 101988,
  };

  // ناخذ من الرد هذي الحقول فقط، وبعد التحقق من شكلها. غير كذا نرفضه كله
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
      anonymous: true, // بدون كوكيز
      timeout: 15_000,
      onload: (res) => {
        let version = null;
        try {
          if (res.status === 200) version = pickVersion(JSON.parse(res.responseText).properties);
        } catch {}
        if (!version) return console.warn('[7xr] رد غير متوقع من API النسخة، باقي على القيم السابقة');
        GM_setValue('version', version);
        GM_setValue('nextRefresh', Date.now() + REFRESH_MS);
        console.log(`[7xr] تحدّثت النسخة: ${version.client_version} / ${version.client_build_number}`);
      },
      onerror: () => console.warn('[7xr] ما قدرت أوصل لـ API النسخة، باقي على القيم السابقة'),
      ontimeout: () => console.warn('[7xr] تأخر API النسخة، باقي على القيم السابقة'),
    });
  };

  // ---------- معرّفات التشغيل: تثبت 12 ساعة وبعدها تتجدد ----------
  const LAUNCH_MS = 12 * 60 * 60_000;

  // crypto.randomUUID ما يشتغل في صفحات http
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

  // ---------- بناء القيمة: نفس ترتيب clientProperties في genrateHeaders.ts ----------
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

  // ---------- تحديد ريكوستات Discord API ----------
  // discord.com و ptb و canary و discordapp.com
  const DISCORD_HOST = /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/;

  const isDiscordApi = (rawUrl) => {
    try {
      const url = new URL(rawUrl, document.baseURI);
      return url.protocol === 'https:' && DISCORD_HOST.test(url.hostname) && url.pathname.startsWith('/api/');
    } catch {
      return false;
    }
  };

  // ---------- الحظر ----------
  // /api/science و /api/v9/science وأي رقم نسخة ثاني
  const BLOCKED_PATH = /^\/api\/(?:v\d+\/)?science\/?$/;

  const isBlocked = (rawUrl) => isDiscordApi(rawUrl) && BLOCKED_PATH.test(new URL(rawUrl, document.baseURI).pathname);

  const logBlocked = (type, url) => console.log(`%c[7xr] BLOCKED ${type} ${url}`, 'color:#d00;font-weight:bold');

  const replacement = (type, url) => {
    refreshVersion();
    console.log(`%c[7xr] ${type} ${url}`, 'color:#0a0;font-weight:bold');
    return superProperties();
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

    // لو نفس الـ XHR استُخدم مرة ثانية، نشيل الرد الوهمي السابق
    if (blockedXhr.delete(this)) for (const key of Object.keys(FAKE_REPLY)) delete this[key];
    if (isBlocked(url)) blockedXhr.set(this, { url });
    return open.apply(this, arguments);
  };

  // الريكوست المحظور ما يطلع من المتصفح، والصفحة تستلم رد 204 فاضي
  xhr.send = function () {
    const blocked = blockedXhr.get(this);
    if (!blocked) return send.apply(this, arguments);
    logBlocked('XHR', blocked.url);
    setTimeout(() => {
      if (blockedXhr.get(this) !== blocked) return; // انلغى أو انفتح من جديد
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

  // داخل Discord نحدّث الأرقام من أول ما تفتح الصفحة
  if (DISCORD_HOST.test(location.hostname)) refreshVersion();
})();
