/**
 * PROTOTYPE (branch prototype/plush-characters, never merged to main): the floating bar that
 * switches Character looks (?variant=) and animals (?animal=), and shows what each look costs.
 * Always shown: this branch only ever deploys to a Vercel preview, never to production.
 */
import { SPECIES, VARIANTS, VARIANT_LABELS, type AnimalChoice, type Variant } from './looks';
import { isEditable } from '../keys';

export interface LookChoice {
  readonly variant: Variant;
  readonly animal: AnimalChoice;
}

export function readLookChoice(): LookChoice {
  const params = new URLSearchParams(location.search);
  const v = params.get('variant');
  const a = params.get('animal');
  return {
    variant: (VARIANTS as readonly string[]).includes(v ?? '') ? (v as Variant) : 'toon',
    animal: a && (SPECIES as readonly string[]).includes(a) ? (a as AnimalChoice) : 'mixed',
  };
}

/** Switching reloads the page: the URL keeps the choice shareable and reload-stable. */
function go(changes: Partial<Record<'variant' | 'animal', string>>): void {
  const params = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(changes)) params.set(k, v);
  location.search = params.toString();
}

export interface RenderStats {
  readonly calls: number;
  readonly triangles: number;
}

export function mountLookSwitcher(choice: LookChoice, stats: () => RenderStats): void {
  const bar = document.createElement('div');
  bar.style.cssText =
    'position:fixed;left:50%;bottom:72px;transform:translateX(-50%);display:flex;gap:10px;align-items:center;' +
    'padding:8px 12px;border-radius:999px;background:#111;color:#fff;font:13px system-ui,sans-serif;' +
    'box-shadow:0 4px 18px rgb(0 0 0 / .35);z-index:10;user-select:none;white-space:nowrap';
  const button = (text: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.style.cssText = 'background:#333;color:#fff;border:0;border-radius:999px;width:28px;height:28px;cursor:pointer;font-size:14px';
    b.addEventListener('click', onClick);
    return b;
  };
  const index = VARIANTS.indexOf(choice.variant);
  const cycle = (step: number) => go({ variant: VARIANTS[(index + step + VARIANTS.length) % VARIANTS.length] ?? 'toon' });

  const label = document.createElement('span');
  label.textContent = VARIANT_LABELS[choice.variant];
  label.style.minWidth = '250px';
  label.style.textAlign = 'center';

  const animal = document.createElement('select');
  animal.style.cssText = 'background:#333;color:#fff;border:0;border-radius:6px;padding:4px';
  for (const option of ['mixed', ...SPECIES]) {
    const o = document.createElement('option');
    o.value = o.textContent = option;
    o.selected = option === choice.animal;
    animal.append(o);
  }
  animal.disabled = choice.variant === 'capsules';
  animal.addEventListener('change', () => go({ animal: animal.value }));

  const perf = document.createElement('span');
  perf.style.cssText = 'font-variant-numeric:tabular-nums;color:#9fe39f;min-width:190px';

  bar.append(button('◀', () => cycle(-1)), label, button('▶', () => cycle(1)), animal, perf);
  document.body.append(bar);

  window.addEventListener('keydown', (event) => {
    if (isEditable(event.target) || event.repeat) return;
    if (event.code === 'ArrowLeft') cycle(-1);
    else if (event.code === 'ArrowRight') cycle(1);
  });

  // Frame time averaged over half a second.
  let frames = 0;
  let since = performance.now();
  const tick = () => {
    frames++;
    const now = performance.now();
    if (now - since >= 500) {
      const fps = (frames * 1000) / (now - since);
      const { calls, triangles } = stats();
      perf.textContent = `${fps.toFixed(0)} fps · ${calls} draws · ${(triangles / 1000).toFixed(0)}k tris`;
      frames = 0;
      since = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
