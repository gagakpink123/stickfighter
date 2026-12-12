import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  captureScrollSnapshot,
  clampScrollOffset,
  PRESERVED_SCROLL_SELECTORS,
  restoreScrollSnapshot,
  shouldPreserveScroll,
  type ScrollableElementLike,
  type ScrollQueryRoot,
} from './scrollPreserve';

function createMockRoot(
  map: Record<string, ScrollableElementLike[]>
): ScrollQueryRoot {
  return {
    querySelectorAll(selector: string) {
      return map[selector] ?? [];
    },
  };
}

describe('scrollPreserve', () => {
  it('preserves scroll only when re-rendering the same screen', () => {
    assert.equal(shouldPreserveScroll(null, 'char_stage_select'), false);
    assert.equal(shouldPreserveScroll('mode_select', 'char_stage_select'), false);
    assert.equal(shouldPreserveScroll('char_stage_select', 'playing'), false);
    assert.equal(shouldPreserveScroll('char_stage_select', 'char_stage_select'), true);
    assert.equal(shouldPreserveScroll('online_lobby', 'online_lobby'), true);
  });

  it('clamps scroll offsets safely against container bounds', () => {
    assert.equal(clampScrollOffset(-15, 1000, 400), 0);
    assert.equal(clampScrollOffset(Number.NaN, 1000, 400), 0);
    assert.equal(clampScrollOffset(280, 1000, 400), 280);
    assert.equal(clampScrollOffset(820, 900, 400), 500);
    assert.equal(clampScrollOffset(320, 300, 400), 0);
    assert.equal(clampScrollOffset(245), 245);
  });

  it('captures and restores mobile overlay and desktop column scroll offsets', () => {
    const oldRoot = createMockRoot({
      '.sf-screen-overlay': [{ scrollTop: 640, scrollLeft: 0, scrollHeight: 1600, clientHeight: 800 }],
      '.sf-select-col': [
        { scrollTop: 215, scrollLeft: 0, scrollHeight: 900, clientHeight: 500 },
        { scrollTop: 48, scrollLeft: 0, scrollHeight: 650, clientHeight: 500 },
        { scrollTop: 0, scrollLeft: 0, scrollHeight: 500, clientHeight: 500 },
      ],
      '.sf-stage-wrap': [{ scrollTop: 310, scrollLeft: 0, scrollHeight: 820, clientHeight: 420 }],
    });

    const snapshot = captureScrollSnapshot(oldRoot, PRESERVED_SCROLL_SELECTORS);

    const newOverlay = { scrollTop: 0, scrollLeft: 0, scrollHeight: 1600, clientHeight: 800 };
    const newCol1 = { scrollTop: 0, scrollLeft: 0, scrollHeight: 860, clientHeight: 500 };
    const newCol2 = { scrollTop: 0, scrollLeft: 0, scrollHeight: 650, clientHeight: 500 };
    const newCol3 = { scrollTop: 0, scrollLeft: 0, scrollHeight: 500, clientHeight: 500 };
    const newStageWrap = { scrollTop: 0, scrollLeft: 0, scrollHeight: 820, clientHeight: 420 };

    const newRoot = createMockRoot({
      '.sf-screen-overlay': [newOverlay],
      '.sf-select-col': [newCol1, newCol2, newCol3],
      '.sf-stage-wrap': [newStageWrap],
    });

    restoreScrollSnapshot(newRoot, snapshot);

    assert.equal(newOverlay.scrollTop, 640);
    assert.equal(newCol1.scrollTop, 215);
    assert.equal(newCol2.scrollTop, 48);
    assert.equal(newCol3.scrollTop, 0);
    assert.equal(newStageWrap.scrollTop, 310);
  });

  it('clamps to new max scroll when a rebuilt column becomes slightly shorter', () => {
    const oldRoot = createMockRoot({
      '.sf-select-col': [{ scrollTop: 400, scrollLeft: 0, scrollHeight: 900, clientHeight: 500 }],
    });
    const snapshot = captureScrollSnapshot(oldRoot);

    const rebuiltCol = { scrollTop: 0, scrollLeft: 0, scrollHeight: 860, clientHeight: 500 };
    const newRoot = createMockRoot({
      '.sf-select-col': [rebuiltCol],
    });

    restoreScrollSnapshot(newRoot, snapshot);
    assert.equal(rebuiltCol.scrollTop, 360);
  });
});
