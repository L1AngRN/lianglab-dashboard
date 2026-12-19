import { commitOrder, type OrderType } from './orders';

interface DragState {
  type: OrderType;
  axis: 'y' | 'grid';
  list: HTMLElement;
  item: HTMLElement;
  ghost: HTMLElement;
  offsetX: number;
  offsetY: number;
  original: Element[];
  startOrder: string[];
  moved: boolean;
}

const ORDER_TYPES: OrderType[] = ['assets', 'servers', 'apps'];

function asOrderType(value: string | undefined): OrderType | null {
  return value && (ORDER_TYPES as string[]).includes(value) ? (value as OrderType) : null;
}

export function bindSortableDrag(): void {
  let drag: DragState | null = null;
  let rafId = 0;
  let lastX = 0;
  let lastY = 0;
  let suppressClickUntil = 0;

  function cleanup(d: DragState): void {
    if (d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
    d.item.classList.remove('drag-src');
    document.body.classList.remove('is-dragging');
  }

  function position(d: DragState, x: number, y: number): void {
    d.ghost.style.left = `${x - d.offsetX}px`;
    d.ghost.style.top = `${y - d.offsetY}px`;
    const { list, item, axis } = d;
    const siblings = Array.from(list.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el !== item && el.hasAttribute('data-drag-item'));
    if (!siblings.length) return;
    if (axis === 'y') {
      let ref: HTMLElement | null = null;
      for (const el of siblings) {
        const r = el.getBoundingClientRect();
        if (y < r.top + r.height / 2) {
          ref = el;
          break;
        }
      }
      if (ref) {
        if (item.nextElementSibling !== ref) {
          list.insertBefore(item, ref);
          d.moved = true;
        }
      } else if (list.lastElementChild !== item) {
        list.appendChild(item);
        d.moved = true;
      }
      return;
    }
    // 网格中把被拖拽项自身也纳入最近落点判断：当拖拽项已跟随指针移动到目标格时，
    // 若仍排除自身，指针所在格的最近兄弟会落到下一行，导致项被弹到行尾。
    let best: HTMLElement | null = null;
    let bestDist = Infinity;
    let before = true;
    for (const el of Array.from(list.children)) {
      if (!(el instanceof HTMLElement) || !el.hasAttribute('data-drag-item')) continue;
      const r = el.getBoundingClientRect();
      const dx = x - (r.left + r.width / 2);
      const dy = y - (r.top + r.height / 2);
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = el;
        const ratio = r.height ? r.width / r.height : 1;
        if (Math.abs(dx) >= Math.abs(dy) * ratio) before = dx < 0;
        else before = dy < 0;
      }
    }
    if (!best || best === item) return;
    if (before) {
      if (item.nextElementSibling !== best) {
        list.insertBefore(item, best);
        d.moved = true;
      }
    } else if (best.nextElementSibling !== item) {
      list.insertBefore(item, best.nextElementSibling);
      d.moved = true;
    }
  }

  function autoScroll(): void {
    rafId = 0;
    if (!drag) return;
    const speed = lastY < 64 ? -12 : lastY > window.innerHeight - 64 ? 12 : 0;
    if (!speed) return;
    const before = window.scrollY;
    window.scrollBy(0, speed);
    if (window.scrollY === before) return;
    position(drag, lastX, lastY);
    rafId = requestAnimationFrame(autoScroll);
  }

  function finish(commit: boolean): void {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    let changed = false;
    let ids: string[] = [];
    if (!commit) {
      d.list.append(...d.original);
    } else {
      ids = Array.from(d.list.children)
        .filter((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-drag-item'))
        .map((el) => el.dataset.dragItem ?? '')
        .filter(Boolean);
      changed = ids.join('|') !== d.startOrder.join('|');
    }
    suppressClickUntil = Date.now() + 250;
    cleanup(d);
    if (changed) void commitOrder(d.type, ids);
  }

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    if (e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : null;
    const handle = target?.closest('[data-drag-handle]') ?? null;
    if (!handle) return;
    if (window.innerWidth <= 699) return;
    if (window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches) return;
    const item = handle.closest<HTMLElement>('[data-drag-item]');
    const list = handle.closest<HTMLElement>('[data-drag-list]');
    if (!item || !list || drag) return;
    const type = asOrderType(list.dataset.dragList);
    if (!type) return;
    e.preventDefault();
    const rect = item.getBoundingClientRect();
    const ghost = item.cloneNode(true) as HTMLElement;
    ghost.classList.add('drag-ghost');
    ghost.classList.remove('drag-src');
    ghost.removeAttribute('data-drag-item');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.tabIndex = -1;
    ghost.querySelectorAll('[data-drag-handle]').forEach((h) => h.remove());
    ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    ghost.querySelectorAll('a, button, input, select, textarea').forEach((el) => {
      if (el instanceof HTMLElement) el.tabIndex = -1;
    });
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    document.body.appendChild(ghost);
    item.classList.add('drag-src');
    document.body.classList.add('is-dragging');
    drag = {
      type,
      axis: list.dataset.dragAxis === 'y' ? 'y' : 'grid',
      list,
      item,
      ghost,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      original: Array.from(list.children),
      startOrder: Array.from(list.children)
        .filter((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-drag-item'))
        .map((el) => el.dataset.dragItem ?? ''),
      moved: false,
    };
    lastX = e.clientX;
    lastY = e.clientY;
  });

  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (e.pointerType && e.pointerType !== 'mouse') return;
    if (e.buttons === 0) {
      finish(true);
      return;
    }
    lastX = e.clientX;
    lastY = e.clientY;
    position(drag, lastX, lastY);
    if (!rafId && (lastY < 64 || lastY > window.innerHeight - 64)) rafId = requestAnimationFrame(autoScroll);
  });
  document.addEventListener('pointerup', () => {
    if (drag) finish(true);
  });
  document.addEventListener('pointercancel', () => {
    if (drag) finish(false);
  });
  window.addEventListener('blur', () => {
    if (drag) finish(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) finish(false);
  });
  document.addEventListener(
    'click',
    (e) => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-drag-handle]') || target?.closest('.drag-ghost')) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
}
