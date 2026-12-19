import './style.css';
import { showHub } from './ui/hub';
import { ensureGame } from './ui/raidui';
import { registerSW } from 'virtual:pwa-register';

// Prevent iOS double-tap zoom & pinch, keep the game feeling native.
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());
let lastTouch = 0;
document.addEventListener('touchend', e => { const now = Date.now(); if (now - lastTouch < 300 && !(e.target as HTMLElement).closest('input,textarea')) e.preventDefault(); lastTouch = now; }, { passive: false });
document.addEventListener('touchmove', e => { if (!(e.target as HTMLElement).closest('.scroll, .pbody, .pcol, .modal, textarea')) e.preventDefault(); }, { passive: false });

ensureGame();
showHub();
registerSW({ immediate: true });
