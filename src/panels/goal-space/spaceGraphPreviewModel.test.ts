import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveSpaceGraphPreview } from './spaceGraphPreviewModel.js';
import type { SpaceGraphViewModel } from '../../goal-space/grow/spaceGraphProjector.js';

function vm(
  partial: Partial<SpaceGraphViewModel> &
    Pick<SpaceGraphViewModel, 'states' | 'edges'>,
): SpaceGraphViewModel {
  return {
    groups: partial.groups ?? [{ id: 'g_default', label: '默认分区' }],
    states: partial.states,
    edges: partial.edges,
    pendingStateIds: partial.pendingStateIds ?? [],
    pendingEdgeIds: partial.pendingEdgeIds ?? [],
    meta: partial.meta ?? {
      draftStats: {
        states: partial.states.length,
        edges: partial.edges.length,
      },
    },
  };
}

describe('resolveSpaceGraphPreview', () => {
  it('prefers grow.viewModel and uses fit', () => {
    const r = resolveSpaceGraphPreview({
      growViewModel: vm({
        states: [
          {
            id: 's1',
            groupId: 'g_default',
            label: 'A',
          },
          {
            id: 's2',
            groupId: 'g_default',
            label: 'B',
          },
        ],
        edges: [
          {
            id: 'e1',
            fromStateId: 's1',
            toStateId: 's2',
            action: 'go',
          },
        ],
      }),
      sessionLogic: {
        states: [{ id: 'old', groupId: 'g_default', label: 'old' }],
        edges: [],
      },
      keyframeGraph: null,
    });
    assert.equal(r.logicSource, 'grow.viewModel');
    assert.equal(r.focusMode, 'fit');
    assert.deepEqual(r.debug.logicStateIds, ['s1', 's2']);
    assert.equal(r.projectionSource?.logicStates?.length, 2);
  });

  it('falls back to sessionLogic with center when no grow', () => {
    const r = resolveSpaceGraphPreview({
      growViewModel: null,
      sessionLogic: {
        states: [{ id: 's1', groupId: 'g_default', label: 'A' }],
        edges: [],
      },
      keyframeGraph: {
        keyframes: [],
        transitions: [],
      },
    });
    assert.equal(r.logicSource, 'session-fallback');
    assert.equal(r.focusMode, 'center');
  });

  it('attaches keyframes and prefers logic when both present', () => {
    const r = resolveSpaceGraphPreview({
      growViewModel: vm({
        states: [{ id: 's1', groupId: 'g_default', label: 'A' }],
        edges: [],
      }),
      sessionLogic: null,
      keyframeGraph: {
        keyframes: [
          {
            keyframeId: 'kf1',
            screenName: 'shot',
            caption: '',
          },
        ],
        transitions: [],
        cursorKeyframeId: 'kf1',
      },
    });
    assert.equal(r.focusMode, 'fit');
    assert.equal(r.projectionSource?.keyframes.length, 1);
    assert.equal(r.projectionSource?.logicStates?.[0]?.id, 's1');
  });
});
