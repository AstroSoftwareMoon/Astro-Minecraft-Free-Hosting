// API + realtime client
export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export async function api(method, url, body, opts = {}) {
  const headers = { 'X-Astro': '1' };
  let payload = body;
  if (body !== undefined && !(body instanceof Blob) && !(body instanceof File)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin', ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth') && !url.startsWith('/api/status')) {
      window.dispatchEvent(new CustomEvent('astro:logout'));
    }
    throw new ApiError(data.error || `HTTP ${res.status}`, res.status);
  }
  return data;
}

export const GET = (u) => api('GET', u);
export const POST = (u, b = {}) => api('POST', u, b);
export const PUT = (u, b = {}) => api('PUT', u, b);
export const PATCH = (u, b = {}) => api('PATCH', u, b);
export const DELETE = (u, b) => api('DELETE', u, b);

/** Upload a file with progress (XHR gives us upload progress events). */
export function upload(url, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('X-Astro', '1');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* empty */ }
      xhr.status < 300 ? resolve(data) : reject(new ApiError(data.error || `HTTP ${xhr.status}`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError('Error de red'));
    xhr.send(file);
  });
}

// ---------------- WebSocket with auto-reconnect ----------------
class Live extends EventTarget {
  constructor() { super(); this.ws = null; this.subs = new Set(); this.retry = 800; this.closedByUser = false; }
  connect() {
    this.closedByUser = false;
    if (this.ws && this.ws.readyState <= 1) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 800;
      this.dispatchEvent(new CustomEvent('open'));
      for (const id of this.subs) this.send({ type: 'subscribe', server: id });
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      this.dispatchEvent(new CustomEvent(msg.type, { detail: msg }));
      this.dispatchEvent(new CustomEvent('any', { detail: msg }));
    };
    ws.onclose = () => {
      this.dispatchEvent(new CustomEvent('close'));
      if (this.closedByUser) return;
      setTimeout(() => this.connect(), this.retry);
      this.retry = Math.min(this.retry * 1.7, 10000);
    };
  }
  send(obj) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  subscribe(id) { this.subs.add(id); this.send({ type: 'subscribe', server: id }); }
  unsubscribe(id) { this.subs.delete(id); this.send({ type: 'unsubscribe', server: id }); }
  close() { this.closedByUser = true; this.ws?.close(); }
  on(type, fn) { const h = (e) => fn(e.detail); this.addEventListener(type, h); return () => this.removeEventListener(type, h); }
}

export const live = new Live();
