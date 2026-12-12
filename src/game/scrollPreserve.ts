export interface ScrollOffset {
  scrollTop: number;
  scrollLeft: number;
}

export type ScrollSnapshot = Record<string, ScrollOffset[]>;

export interface ScrollableElementLike {
  scrollTop: number;
  scrollLeft: number;
  scrollHeight?: number;
  clientHeight?: number;
  scrollWidth?: number;
  clientWidth?: number;
}

export interface ScrollQueryRoot {
  querySelectorAll(selector: string): ArrayLike<ScrollableElementLike> | Iterable<ScrollableElementLike>;
}

export const PRESERVED_SCROLL_SELECTORS = [
  '.sf-screen-overlay',
  '.sf-select-col',
  '.sf-stage-wrap',
  '.sf-active-rooms-list',
  '.sf-leaderboard-list',
  '.sf-match-history-list',
  '.sf-admin-list',
  '.sf-modal-card',
] as const;

export function shouldPreserveScroll<TScreen extends string>(
  prevScreen: TScreen | null,
  nextScreen: TScreen
): boolean {
  return prevScreen !== null && prevScreen === nextScreen;
}

export function clampScrollOffset(saved: number, scrollSize?: number, clientSize?: number): number {
  if (!Number.isFinite(saved) || saved <= 0) return 0;
  if (
    typeof scrollSize === 'number' &&
    Number.isFinite(scrollSize) &&
    typeof clientSize === 'number' &&
    Number.isFinite(clientSize)
  ) {
    const maxOffset = Math.max(0, scrollSize - clientSize);
    return Math.min(saved, maxOffset);
  }
  return saved;
}

export function captureScrollSnapshot(
  root: ScrollQueryRoot | null | undefined,
  selectors: readonly string[] = PRESERVED_SCROLL_SELECTORS
): ScrollSnapshot {
  const snapshot: ScrollSnapshot = {};
  if (!root) return snapshot;

  for (const selector of selectors) {
    const matches = Array.from(root.querySelectorAll(selector));
    if (matches.length === 0) continue;
    snapshot[selector] = matches.map((el) => ({
      scrollTop: Number.isFinite(el.scrollTop) ? Math.max(0, el.scrollTop) : 0,
      scrollLeft: Number.isFinite(el.scrollLeft) ? Math.max(0, el.scrollLeft) : 0,
    }));
  }

  return snapshot;
}

export function restoreScrollSnapshot(
  root: ScrollQueryRoot | null | undefined,
  snapshot: ScrollSnapshot | null | undefined
): void {
  if (!root || !snapshot) return;

  for (const [selector, offsets] of Object.entries(snapshot)) {
    if (!offsets || offsets.length === 0) continue;
    const matches = Array.from(root.querySelectorAll(selector));
    const count = Math.min(matches.length, offsets.length);
    for (let i = 0; i < count; i++) {
      const el = matches[i];
      const offset = offsets[i];
      if (!el || !offset) continue;
      const targetTop = clampScrollOffset(offset.scrollTop, el.scrollHeight, el.clientHeight);
      const targetLeft = clampScrollOffset(offset.scrollLeft, el.scrollWidth, el.clientWidth);
      if (targetTop > 0 || el.scrollTop !== 0) {
        el.scrollTop = targetTop;
      }
      if (targetLeft > 0 || el.scrollLeft !== 0) {
        el.scrollLeft = targetLeft;
      }
    }
  }
}
