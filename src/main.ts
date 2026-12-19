import './style.css';
import { showHub } from './ui/hub';
import { ensureGame } from './ui/raidui';
import { loadAssets } from './gfx/assets';
import { buildIcons } from './gfx/icons';
import { registerSW } from 'virtual:pwa-register';

// Prevent iOS double-tap zoom & pinch, keep the game feeling native.
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());
let lastTouch = 0;
document.addEventListener('touchend', e => { const now = Date.now(); if (now - lastTouch < 300 && !(e.target as HTMLElement).closest('input,textarea')) e.preventDefault(); lastTouch = now; }, { passive: false });
document.addEventListener('touchmove', e => { if (!(e.target as HTMLElement).closest('.scroll, .pbody, .pcol, .modal, textarea')) e.preventDefault(); }, { passive: false });

async function boot() {
  const el = document.createElement('div');
  el.id = 'boot';
  el.innerHTML = `<div class="blogo">МЁРТВАЯ ЗОНА</div><div class="bsub">эвакуация</div><div class="bbar"><i></i></div><div class="bmsg">Загрузка моделей…</div>`;
  document.body.append(el);
  const bar = el.querySelector('i') as HTMLElement, msg = el.querySelector('.bmsg') as HTMLElement;
  try {
    ensureGame();
    await loadAssets(p => { bar.style.width = Math.round(p * 100) + '%'; });
    msg.textContent = 'Готовим снаряжение…';
    await new Promise(r => setTimeout(r, 30));
    buildIcons();
    showHub();
    el.classList.add('out');
    setTimeout(() => el.remove(), 500);
  } catch (e) {
    console.error(e);
    msg.innerHTML = 'Не удалось загрузить игру. Проверь интернет.<br><button class="btn primary" onclick="location.reload()">Повторить</button>';
  }
}
boot();
registerSW({ immediate: true });
