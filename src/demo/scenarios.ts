import {
  serializeTaskMarkdown,
  serializeWorkspaceMetaMarkdown,
  type TaskNode,
  type WorkspaceMeta,
} from '../core/index.js';
import { OBSIDIAN_META_FILENAME } from '../obsidian/types.js';
import { joinVaultPath } from '../obsidian/vault-repository.js';
import type { BrowserMemoryVault } from './browser-vault.js';

export type DemoScenarioId = 'showcase' | 'triage' | 'fresh' | 'collision';

export interface DemoScenario {
  readonly id: DemoScenarioId;
  readonly label: string;
  readonly description: string;
  /** Default simulated local clock ISO string (YYYY-MM-DDTHH:mm:ss). */
  readonly initialClockIso: string;
  readonly tasks: readonly TaskNode[];
  readonly meta: WorkspaceMeta;
}

export const DEMO_TASKS_FOLDER = 'StreamAndStones';

export const DEMO_SCENARIOS: readonly DemoScenario[] = [
  {
    id: 'showcase',
    label: 'Stream & Stones Showcase',
    description:
      'Complete Agenda demo at 17:23: Liquid tasks, a 7m Ghost gap before an 18:00 [STONE] meeting, a full stone jump, linked subtask rollup duration (20m + 2 subtasks = 50m), and a Later item.',
    initialClockIso: '2026-11-21T17:23:00',
    tasks: [
      {
        id: '2026-11-21-1701-a1b2-review-release-notes',
        title: 'Review release notes',
        status: 'todo',
        anchored: false,
        duration: 30,
        links: [],
        body: '# Review release notes\n\nCheck changelog highlights before publishing.',
      },
      {
        id: '2026-11-21-1702-c3d4-team-sync-meeting',
        title: 'Team sync meeting',
        status: 'todo',
        anchored: true,
        due: '2026-11-21T18:00:00',
        duration: 30,
        links: [],
        body: '# Team sync meeting\n\nAnchored Stone at 18:00. Liquid tasks flow around this without splitting.',
      },
      {
        id: '2026-11-21-1703-e5f6-ship-v1-announcement',
        title: 'Ship v1 announcement',
        status: 'todo',
        anchored: false,
        duration: 20,
        links: ['2026-11-21-1704-g7h8-record-demo-gif', '2026-11-21-1705-i9j0-verify-install-steps'],
        body: [
          '# Ship v1 announcement',
          '',
          'Parent task with two linked subtasks (BFS Rollup adds their todo durations automatically):',
          '- [[2026-11-21-1704-g7h8-record-demo-gif|Record demo GIF]]',
          '- [[2026-11-21-1705-i9j0-verify-install-steps|Verify install steps]]',
        ].join('\n'),
      },
      {
        id: '2026-11-21-1704-g7h8-record-demo-gif',
        title: 'Record demo GIF',
        status: 'todo',
        anchored: false,
        duration: 15,
        links: [],
        body: '# Record demo GIF\n\nSubtask linked from Ship v1 announcement (+15m rollup).',
      },
      {
        id: '2026-11-21-1705-i9j0-verify-install-steps',
        title: 'Verify install steps',
        status: 'todo',
        anchored: false,
        duration: 15,
        links: [],
        body: '# Verify install steps\n\nSubtask linked from Ship v1 announcement (+15m rollup).',
      },
      {
        id: '2026-11-21-1706-k1l2-clean-up-backlog',
        title: 'Clean up backlog ideas',
        status: 'todo',
        anchored: false,
        duration: 25,
        links: [],
        body: '# Clean up backlog ideas\n\nDeferred to Later — still stored in the exact same flat folder.',
      },
    ],
    meta: {
      version: 1,
      phase: 'agenda',
      triageQueue: [],
      nowOrder: [
        '2026-11-21-1701-a1b2-review-release-notes',
        '2026-11-21-1702-c3d4-team-sync-meeting',
        '2026-11-21-1703-e5f6-ship-v1-announcement',
      ],
      laterOrder: [
        '2026-11-21-1706-k1l2-clean-up-backlog',
        '2026-11-21-1704-g7h8-record-demo-gif',
        '2026-11-21-1705-i9j0-verify-install-steps',
      ],
    },
  },
  {
    id: 'triage',
    label: 'Swipe Triage Queue',
    description:
      '4 freshly captured thoughts waiting in Phase 2 Triage. Drag cards left (Later) or right (Now), or use the buttons.',
    initialClockIso: '2026-11-21T17:23:00',
    tasks: [
      {
        id: '2026-11-21-1710-t1a1-finish-slides',
        title: 'Finish demo slides for tomorrow',
        status: 'todo',
        anchored: false,
        duration: 30,
        links: [],
        body: '# Finish demo slides for tomorrow',
      },
      {
        id: '2026-11-21-1711-t2b2-buy-coffee-beans',
        title: 'Buy espresso coffee beans',
        status: 'todo',
        anchored: false,
        duration: 15,
        links: [],
        body: '# Buy espresso coffee beans',
      },
      {
        id: '2026-11-21-1712-t3c3-reply-to-alex',
        title: 'Reply to Alex about plugin feedback',
        status: 'todo',
        anchored: false,
        duration: 10,
        links: [],
        body: '# Reply to Alex about plugin feedback',
      },
      {
        id: '2026-11-21-1713-t4d4-plan-weekend-hike',
        title: 'Plan weekend hike route',
        status: 'todo',
        anchored: false,
        duration: 20,
        links: [],
        body: '# Plan weekend hike route',
      },
    ],
    meta: {
      version: 1,
      phase: 'triage',
      triageQueue: [
        '2026-11-21-1710-t1a1-finish-slides',
        '2026-11-21-1711-t2b2-buy-coffee-beans',
        '2026-11-21-1712-t3c3-reply-to-alex',
        '2026-11-21-1713-t4d4-plan-weekend-hike',
      ],
      nowOrder: [],
      laterOrder: [],
    },
  },
  {
    id: 'collision',
    label: 'Present-Time & Stone Collision',
    description:
      'Shows a past-due Stone (17:10) pushed forward by Present Time (17:23), colliding with and pushing a second Stone (17:35), followed by a liquid task.',
    initialClockIso: '2026-11-21T17:23:00',
    tasks: [
      {
        id: '2026-11-21-1700-p1a1-overdue-standup',
        title: 'Overdue standup (due 17:10)',
        status: 'todo',
        anchored: true,
        due: '2026-11-21T17:10:00',
        duration: 20,
        links: [],
        body: '# Overdue standup (due 17:10)\n\nBecause current time is 17:23, Present-Time Primacy pushes this Stone to 17:23–17:43.',
      },
      {
        id: '2026-11-21-1701-p2b2-client-call',
        title: 'Client check-in (due 17:35)',
        status: 'todo',
        anchored: true,
        due: '2026-11-21T17:35:00',
        duration: 15,
        links: [],
        body: '# Client check-in (due 17:35)\n\nPushed to 17:43–17:58 by Stone-Stone collision.',
      },
      {
        id: '2026-11-21-1702-p3c3-send-summary-email',
        title: 'Send summary email',
        status: 'todo',
        anchored: false,
        duration: 15,
        links: [],
        body: '# Send summary email\n\nFlows cleanly right after the two colliding Stones.',
      },
    ],
    meta: {
      version: 1,
      phase: 'agenda',
      triageQueue: [],
      nowOrder: [
        '2026-11-21-1700-p1a1-overdue-standup',
        '2026-11-21-1701-p2b2-client-call',
        '2026-11-21-1702-p3c3-send-summary-email',
      ],
      laterOrder: [],
    },
  },
  {
    id: 'fresh',
    label: 'Fresh Brain Dump',
    description:
      'Start from zero in Phase 1 Brain Dump. Type one thought per line and watch flat .md files appear immediately.',
    initialClockIso: '2026-11-21T17:23:00',
    tasks: [],
    meta: {
      version: 1,
      phase: 'dump',
      triageQueue: [],
      nowOrder: [],
      laterOrder: [],
    },
  },
];

export function getDemoScenario(id: DemoScenarioId): DemoScenario {
  return DEMO_SCENARIOS.find((s) => s.id === id) ?? DEMO_SCENARIOS[0]!;
}

export async function seedBrowserVault(
  vault: BrowserMemoryVault,
  scenario: DemoScenario,
  tasksFolder: string = DEMO_TASKS_FOLDER,
): Promise<void> {
  vault.clear();
  await vault.createFolder(tasksFolder);

  for (const task of scenario.tasks) {
    const path = joinVaultPath(tasksFolder, `${task.id}.md`);
    await vault.create(path, serializeTaskMarkdown(task));
  }

  const metaPath = joinVaultPath(tasksFolder, OBSIDIAN_META_FILENAME);
  await vault.adapter.write(metaPath, serializeWorkspaceMetaMarkdown(scenario.meta));
}
