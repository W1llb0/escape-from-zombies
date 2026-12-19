import type { Item } from '../core/types';
import { h, modal } from './dom';
import { itemInfo } from './inv';

export interface MenuAction { label: string; run: () => void; cls?: string; disabled?: boolean }

/** Item popup: info + action buttons. */
export function itemMenu(it: Item, actions: MenuAction[]) {
  let close = () => {};
  const btns = h('div', { class: 'menu-actions' },
    ...actions.map(a => h('button', {
      class: 'btn ' + (a.cls ?? ''), disabled: a.disabled ? 'disabled' : undefined,
      onclick: () => { close(); a.run(); },
    }, a.label)),
    h('button', { class: 'btn ghost', onclick: () => close() }, 'Закрыть'));
  close = modal(h('div', { class: 'item-menu' }, itemInfo(it), btns));
  return close;
}
