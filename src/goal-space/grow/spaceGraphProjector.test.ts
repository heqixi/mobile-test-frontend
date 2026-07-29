/**
 * spaceGraphProjector 纯函数单测（node:test + tsx）。
 * 运行：cd mobile-test-frontend && npx --yes tsx --test src/goal-space/grow/spaceGraphProjector.test.ts
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { projectSpaceGraphViewModel } from './spaceGraphProjector.js';

describe('projectSpaceGraphViewModel', () => {
  it('uses draft as base graph', () => {
    const vm = projectSpaceGraphViewModel({
      runId: 'r1',
      draft: {
        groups: [{ id: 'g_default', label: '默认' }],
        states: [
          {
            id: 's_home',
            groupId: 'g_default',
            label: '首页',
            discriminators: ['AI'],
          },
        ],
        edges: [],
      },
      draftStats: { states: 1, edges: 0 },
      episode: { status: 'propose', caseCursor: { caseId: 'c1' } },
    });
    assert.ok(vm);
    assert.equal(vm!.states.length, 1);
    assert.equal(vm!.states[0]!.id, 's_home');
    assert.deepEqual(vm!.pendingStateIds, []);
  });

  it('overlays pending delta only in sample_verify', () => {
    const base = {
      runId: 'r1',
      draft: {
        groups: [{ id: 'g_default', label: '默认' }],
        states: [
          { id: 's_home', groupId: 'g_default', label: '首页' },
        ],
        edges: [],
      },
      draftStats: { states: 1, edges: 0 },
      episode: {
        status: 'sample_verify' as const,
        caseCursor: { caseId: 'c1' },
        pendingProposal: {
          delta: {
            states: [
              {
                id: 'pending_s1',
                groupId: 'g_default',
                label: '输入框',
              },
            ],
            edges: [
              {
                id: 'e1',
                fromStateId: 's_home',
                toStateId: 'pending_s1',
                action: '进入',
              },
            ],
          },
        },
      },
    };
    const vm = projectSpaceGraphViewModel(base);
    assert.equal(vm!.states.length, 2);
    assert.equal(vm!.edges.length, 1);
    assert.deepEqual(vm!.pendingStateIds, ['pending_s1']);
    assert.deepEqual(vm!.pendingEdgeIds, ['e1']);
  });

  it('ignores pending delta when not sample_verify', () => {
    const vm = projectSpaceGraphViewModel({
      draft: {
        groups: [{ id: 'g_default', label: '默认' }],
        states: [{ id: 's_home', groupId: 'g_default', label: '首页' }],
        edges: [],
      },
      draftStats: { states: 1, edges: 0 },
      episode: {
        status: 'propose',
        pendingProposal: {
          delta: {
            states: [
              { id: 'pending_s1', groupId: 'g_default', label: 'x' },
            ],
          },
        },
      },
    });
    assert.equal(vm!.states.length, 1);
    assert.deepEqual(vm!.pendingStateIds, []);
  });

  it('keeps committed nodes across case (draft accumulates)', () => {
    const vm = projectSpaceGraphViewModel({
      draft: {
        groups: [{ id: 'g_default', label: '默认' }],
        states: [
          { id: 's_a', groupId: 'g_default', label: 'A' },
          { id: 's_b', groupId: 'g_default', label: 'B' },
        ],
        edges: [
          {
            id: 'e1',
            fromStateId: 's_a',
            toStateId: 's_b',
            action: 'go',
          },
        ],
      },
      draftStats: { states: 2, edges: 1 },
      episode: {
        status: 'propose',
        caseCursor: { caseId: 'case-2' },
      },
    });
    assert.equal(vm!.states.length, 2);
    assert.equal(vm!.edges.length, 1);
    assert.equal(vm!.meta.caseId, 'case-2');
  });
});
