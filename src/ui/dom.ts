export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function toast(msg: string, kind: 'ok' | 'bad' | 'info' = 'info', ms = 2200) {
  let box = document.getElementById('toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: 'toast ' + kind }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

export function modal(content: HTMLElement, opts: { onClose?: () => void; cls?: string } = {}): () => void {
  const back = h('div', { class: 'modal-back ' + (opts.cls ?? '') });
  const box = h('div', { class: 'modal' }, content);
  back.append(box);
  const close = () => { back.remove(); opts.onClose?.(); };
  back.addEventListener('pointerdown', e => { if (e.target === back) close(); });
  document.body.append(back);
  return close;
}

export function confirmBox(text: string, yes: string, onYes: () => void, no = 'Отмена') {
  let close = () => {};
  const c = h('div', { class: 'confirm' },
    h('p', {}, text),
    h('div', { class: 'row gap' },
      h('button', { class: 'btn', onclick: () => close() }, no),
      h('button', { class: 'btn primary', onclick: () => { close(); onYes(); } }, yes)));
  close = modal(c);
}

export const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');
export const money = (n: number) => `${fmt(n)} 🎫`;
export function fmtTime(sec: number) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
