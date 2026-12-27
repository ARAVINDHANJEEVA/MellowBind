import type { ToastTone } from '../types';
import { stripUnsafeText } from '../utils/format';

const MAX_TOAST_DURATION_MS = 60_000;
const MOBILE_BAR_GAP_PX = 12;

let container: HTMLDivElement | null = null;
let activeToast: HTMLDivElement | null = null;
let activeTimer = 0;
let exitTimer = 0;

function ensureContainer(): HTMLDivElement {
  if (container && document.body.contains(container)) return container;
  container = document.createElement('div');
  container.id = 'toast-root';
  container.setAttribute('aria-live', 'polite');
  container.setAttribute('aria-atomic', 'true');
  container.className = [
    'fixed z-50 flex flex-col items-end pointer-events-none',
    'bottom-[max(1.25rem,env(safe-area-inset-bottom))]',
    'right-[max(1rem,env(safe-area-inset-right))] sm:right-[max(1.5rem,env(safe-area-inset-right))]',
    'w-[min(23rem,calc(100vw-2rem-env(safe-area-inset-left)-env(safe-area-inset-right)))]',
  ].join(' ');
  document.body.append(container);
  return container;
}

function updateContainerOffset(root: HTMLDivElement): void {
  const mobileBar = document.querySelector<HTMLElement>('.mobile-selection-bar');
  if (!mobileBar || mobileBar.classList.contains('hidden')) {
    root.style.bottom = '';
    return;
  }
  const rect = mobileBar.getBoundingClientRect();
  if (
    rect.height <= 0 ||
    rect.bottom <= 0 ||
    rect.top >= window.innerHeight ||
    rect.top < window.innerHeight * 0.45
  ) {
    root.style.bottom = '';
    return;
  }
  const clearance = Math.ceil(window.innerHeight - rect.top + MOBILE_BAR_GAP_PX);
  root.style.bottom = `max(${clearance}px, env(safe-area-inset-bottom))`;
}

const TONE_STYLES: Record<
  ToastTone,
  { wrap: string; iconWrap: string; icon: string; bar: string }
> = {
  info: {
    wrap: 'border-[#474039] bg-[#2B2622] text-[#F9F6F0]',
    iconWrap: 'bg-[#3D3630] text-[#B7D5C9]',
    icon: '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
    bar: 'bg-[#86B3A1]',
  },
  success: {
    wrap: 'border-[#1F564A]/60 bg-[#1F312B] text-[#F7FAF8]',
    iconWrap: 'bg-[#335246] text-[#A2DFC7]',
    icon: '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    bar: 'bg-[#74BFA2]',
  },
  warning: {
    wrap: 'border-[#B5853E]/50 bg-[#352B20] text-[#FDF8F1]',
    iconWrap: 'bg-[#544028] text-[#E6C38A]',
    icon: '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/></svg>',
    bar: 'bg-[#D6A65F]',
  },
  error: {
    wrap: 'border-[#C46042]/55 bg-[#36221C] text-[#FDF5F2]',
    iconWrap: 'bg-[#5A3429] text-[#E8AE98]',
    icon: '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    bar: 'bg-[#D48A6E]',
  },
};

export function showToast(message: string, tone: ToastTone = 'info', durationMs = 4200): void {
  const root = ensureContainer();

  // Strictly show one alert at a time — clear any active or exiting toast immediately.
  if (activeTimer) {
    window.clearTimeout(activeTimer);
    activeTimer = 0;
  }
  if (exitTimer) {
    window.clearTimeout(exitTimer);
    exitTimer = 0;
  }
  activeToast = null;
  root.replaceChildren();
  updateContainerOffset(root);

  const style = TONE_STYLES[tone] ?? TONE_STYLES.info;
  const isError = tone === 'error';
  root.setAttribute('aria-live', isError ? 'assertive' : 'polite');

  const el = document.createElement('div');
  el.role = isError ? 'alert' : 'status';
  el.className = [
    'toast-enter pointer-events-auto relative overflow-hidden w-full flex items-center gap-3 rounded-xl border px-3.5 py-3',
    'shadow-[0_14px_34px_rgba(18,29,25,0.28)] text-[13px] font-medium leading-snug backdrop-blur-md',
    style.wrap,
  ].join(' ');

  const iconEl = document.createElement('span');
  iconEl.className = `flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${style.iconWrap}`;
  iconEl.innerHTML = style.icon;

  const text = document.createElement('p');
  text.className = 'flex-1 min-w-0 break-words [overflow-wrap:anywhere]';
  text.textContent = stripUnsafeText(message).replace(/[\r\n\t]+/g, ' ');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.ariaLabel = 'Dismiss notification';
  closeBtn.className =
    '-mr-1 flex h-7 w-7 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-lg text-white/60 hover:text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white/80 focus-visible:outline-offset-1 transition-colors cursor-pointer';
  closeBtn.innerHTML =
    '<svg class="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';

  const dismiss = () => {
    if (activeToast !== el) return;
    if (activeTimer) {
      window.clearTimeout(activeTimer);
      activeTimer = 0;
    }
    activeToast = null;
    el.classList.add('toast-exit');
    exitTimer = window.setTimeout(() => {
      exitTimer = 0;
      el.remove();
    }, 200);
  };

  closeBtn.addEventListener('click', dismiss);
  el.append(iconEl, text, closeBtn);

  const safeDuration =
    Number.isFinite(durationMs) && durationMs > 0
      ? Math.min(durationMs, MAX_TOAST_DURATION_MS)
      : 0;
  if (safeDuration > 0) {
    const progress = document.createElement('span');
    progress.className = `toast-progress absolute bottom-0 left-0 h-[2.5px] w-full origin-left ${style.bar}`;
    progress.style.animationDuration = `${safeDuration}ms`;
    el.append(progress);
    activeTimer = window.setTimeout(dismiss, safeDuration);
  }

  activeToast = el;
  root.append(el);
}
