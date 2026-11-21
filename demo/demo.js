"use strict";
(() => {
  // src/core/types.ts
  var DEFAULT_DURATION_MINUTES = 30;
  var DURATION_STEPS_MINUTES = [
    1,
    2,
    5,
    10,
    15,
    20,
    25,
    30,
    45,
    50,
    60,
    90,
    120,
    180,
    240,
    300
  ];
  function stepDurationUp(currentMinutes) {
    for (const step of DURATION_STEPS_MINUTES) {
      if (step > currentMinutes) {
        return step;
      }
    }
    return DURATION_STEPS_MINUTES[DURATION_STEPS_MINUTES.length - 1];
  }
  function stepDurationDown(currentMinutes) {
    for (let i = DURATION_STEPS_MINUTES.length - 1; i >= 0; i--) {
      const step = DURATION_STEPS_MINUTES[i];
      if (step < currentMinutes) {
        return step;
      }
    }
    return DURATION_STEPS_MINUTES[0];
  }
  var SLUG_MAX_LENGTH = 60;
  var RANDOM_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
  function sanitizeSlug(rawText) {
    const normalized = rawText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, SLUG_MAX_LENGTH).replace(/-+$/g, "");
    return normalized.length > 0 ? normalized : "untitled";
  }
  function pad2(value) {
    return String(value).padStart(2, "0");
  }
  function generateRandomSuffix(length = 4, randomFn = Math.random) {
    let result = "";
    for (let i = 0; i < length; i++) {
      const idx = Math.floor(randomFn() * RANDOM_ALPHABET.length) % RANDOM_ALPHABET.length;
      result += RANDOM_ALPHABET[idx];
    }
    return result;
  }
  function generateTaskId(rawText, timestamp, suffix) {
    const yyyy = String(timestamp.getFullYear());
    const mm = pad2(timestamp.getMonth() + 1);
    const dd = pad2(timestamp.getDate());
    const hh = pad2(timestamp.getHours());
    const min = pad2(timestamp.getMinutes());
    const code = suffix ?? generateRandomSuffix(4);
    const slug = sanitizeSlug(rawText);
    return `${yyyy}-${mm}-${dd}-${hh}${min}-${code}-${slug}`;
  }
  function toFilename(taskId) {
    return taskId.endsWith(".md") ? taskId : `${taskId}.md`;
  }
  function normalizeDuration(duration) {
    if (duration === void 0 || !Number.isFinite(duration) || duration < 0) {
      return DEFAULT_DURATION_MINUTES;
    }
    return duration;
  }

  // src/core/graph.ts
  function toTaskMap(tasks) {
    if (tasks instanceof Map) {
      return tasks;
    }
    const map = /* @__PURE__ */ new Map();
    for (const task of tasks) {
      map.set(task.id, task);
    }
    return map;
  }
  function calculateRollupDuration(rootId, tasks) {
    const taskMap = toTaskMap(tasks);
    const root = taskMap.get(rootId);
    if (!root) {
      return 0;
    }
    let total = normalizeDuration(root.duration);
    const visited = /* @__PURE__ */ new Set([root.id]);
    const queue = [];
    for (const link of root.links) {
      if (!visited.has(link)) {
        queue.push(link);
      }
    }
    let head = 0;
    while (head < queue.length) {
      const currentId = queue[head++];
      if (visited.has(currentId)) {
        continue;
      }
      visited.add(currentId);
      const node = taskMap.get(currentId);
      if (!node) {
        continue;
      }
      if (node.status !== "todo") {
        continue;
      }
      total += normalizeDuration(node.duration);
      for (const nextLink of node.links) {
        if (!visited.has(nextLink)) {
          queue.push(nextLink);
        }
      }
    }
    return total;
  }
  function getReachableTodoDescendants(rootId, tasks) {
    const taskMap = toTaskMap(tasks);
    const root = taskMap.get(rootId);
    if (!root) {
      return [];
    }
    const visited = /* @__PURE__ */ new Set([root.id]);
    const descendants = [];
    const queue = [...root.links];
    let head = 0;
    while (head < queue.length) {
      const currentId = queue[head++];
      if (visited.has(currentId)) {
        continue;
      }
      visited.add(currentId);
      const node = taskMap.get(currentId);
      if (!node || node.status !== "todo") {
        continue;
      }
      descendants.push(node.id);
      for (const nextLink of node.links) {
        if (!visited.has(nextLink)) {
          queue.push(nextLink);
        }
      }
    }
    return descendants;
  }

  // src/core/timeline.ts
  var MS_PER_MINUTE = 6e4;
  function parseStoneDueMs(task) {
    if (!task.due) {
      throw new Error(`Anchored task "${task.id}" is missing a required "due" timestamp.`);
    }
    const parsed = Date.parse(task.due);
    if (Number.isNaN(parsed)) {
      throw new Error(`Anchored task "${task.id}" has an invalid "due" timestamp: "${task.due}".`);
    }
    return parsed;
  }
  function createTaskSlot(task, startMs, endMs, durationMinutes) {
    return {
      kind: "task",
      task,
      start: new Date(startMs),
      end: new Date(endMs),
      durationMinutes,
      anchored: task.anchored
    };
  }
  function createGhostSlot(startMs, endMs, beforeStoneTaskId, beforeLiquidTaskId) {
    const durationMinutes = Math.round((endMs - startMs) / MS_PER_MINUTE);
    const slot = {
      kind: "ghost",
      start: new Date(startMs),
      end: new Date(endMs),
      durationMinutes,
      beforeStoneTaskId
    };
    if (beforeLiquidTaskId !== void 0) {
      slot.beforeLiquidTaskId = beforeLiquidTaskId;
    }
    return slot;
  }
  function calculateTimeline(tasks, currentTime, taskLookup) {
    const nowMs = currentTime.getTime();
    if (Number.isNaN(nowMs)) {
      throw new Error("Invalid currentTime provided to calculateTimeline.");
    }
    const lookupMap = toTaskMap(taskLookup ?? tasks);
    const activeTasks = tasks.filter((task) => task.status === "todo");
    const rawStones = [];
    const liquidTasks = [];
    for (let i = 0; i < activeTasks.length; i++) {
      const task = activeTasks[i];
      if (task.anchored) {
        rawStones.push({ task, dueMs: parseStoneDueMs(task), index: i });
      } else {
        const durationMinutes = calculateRollupDuration(task.id, lookupMap);
        liquidTasks.push({ task, durationMinutes });
      }
    }
    rawStones.sort((a, b) => a.dueMs !== b.dueMs ? a.dueMs - b.dueMs : a.index - b.index);
    const resolvedStones = [];
    let stoneCursorMs = nowMs;
    for (const entry of rawStones) {
      const durationMinutes = calculateRollupDuration(entry.task.id, lookupMap);
      const startMs = Math.max(entry.dueMs, stoneCursorMs);
      const endMs = startMs + durationMinutes * MS_PER_MINUTE;
      resolvedStones.push({
        task: entry.task,
        startMs,
        endMs,
        durationMinutes
      });
      stoneCursorMs = endMs;
    }
    const slots = [];
    let cursorMs = nowMs;
    let stoneIdx = 0;
    for (const liquid of liquidTasks) {
      const liquidDurationMs = liquid.durationMinutes * MS_PER_MINUTE;
      while (stoneIdx < resolvedStones.length) {
        const stone = resolvedStones[stoneIdx];
        if (cursorMs >= stone.startMs) {
          slots.push(createTaskSlot(stone.task, stone.startMs, stone.endMs, stone.durationMinutes));
          cursorMs = stone.endMs;
          stoneIdx++;
          continue;
        }
        const gapMs = stone.startMs - cursorMs;
        if (liquidDurationMs <= gapMs) {
          break;
        }
        slots.push(createGhostSlot(cursorMs, stone.startMs, stone.task.id, liquid.task.id));
        slots.push(createTaskSlot(stone.task, stone.startMs, stone.endMs, stone.durationMinutes));
        cursorMs = stone.endMs;
        stoneIdx++;
      }
      const endMs = cursorMs + liquidDurationMs;
      slots.push(createTaskSlot(liquid.task, cursorMs, endMs, liquid.durationMinutes));
      cursorMs = endMs;
    }
    while (stoneIdx < resolvedStones.length) {
      const stone = resolvedStones[stoneIdx];
      if (cursorMs < stone.startMs) {
        slots.push(createGhostSlot(cursorMs, stone.startMs, stone.task.id));
      }
      slots.push(createTaskSlot(stone.task, stone.startMs, stone.endMs, stone.durationMinutes));
      cursorMs = stone.endMs;
      stoneIdx++;
    }
    return slots;
  }

  // src/core/parser.ts
  var WIKILINK_REGEX = /\[\[([^[\]]+)\]\]/g;
  function extractWikilinks(markdownBody) {
    const seen = /* @__PURE__ */ new Set();
    const links = [];
    for (const match of markdownBody.matchAll(WIKILINK_REGEX)) {
      const raw = match[1];
      if (!raw) {
        continue;
      }
      const withoutAlias = raw.split("|")[0] ?? "";
      const target = (withoutAlias.split("#")[0] ?? "").trim();
      if (target.length > 0 && !seen.has(target)) {
        seen.add(target);
        links.push(target);
      }
    }
    return links;
  }
  function deduplicate(items) {
    const seen = /* @__PURE__ */ new Set();
    const result = [];
    for (const item of items) {
      const trimmed = item.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
    return result;
  }
  function unquoteYamlString(raw) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
    return trimmed;
  }
  function stripInlineComment(raw) {
    let inDouble = false;
    let inSingle = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '"' && !inSingle && raw[i - 1] !== "\\") {
        inDouble = !inDouble;
      } else if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch === "#" && !inDouble && !inSingle) {
        if (i === 0 || raw[i - 1] === " " || raw[i - 1] === "	") {
          return raw.slice(0, i).trim();
        }
      }
    }
    return raw.trim();
  }
  function parseInlineArray(raw) {
    const inner = raw.slice(1, -1).trim();
    if (inner.length === 0) {
      return [];
    }
    const items = [];
    let current = "";
    let inDouble = false;
    let inSingle = false;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (ch === '"' && !inSingle && inner[i - 1] !== "\\") {
        inDouble = !inDouble;
        current += ch;
      } else if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
        current += ch;
      } else if (ch === "," && !inDouble && !inSingle) {
        const value = unquoteYamlString(current);
        if (value.length > 0) {
          items.push(value);
        }
        current = "";
      } else {
        current += ch;
      }
    }
    const tail = unquoteYamlString(current);
    if (tail.length > 0) {
      items.push(tail);
    }
    return items;
  }
  function parseYamlBlock(yamlText) {
    const lines = yamlText.split(/\r?\n/);
    const result = {};
    let currentListKey = null;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (trimmed.length === 0 || trimmed.startsWith("#")) {
        continue;
      }
      if (currentListKey !== null && /^\s*-\s+/.test(rawLine)) {
        const itemText = stripInlineComment(rawLine.replace(/^\s*-\s+/, ""));
        const list = result[currentListKey];
        if (Array.isArray(list)) {
          list.push(unquoteYamlString(itemText));
        }
        continue;
      }
      currentListKey = null;
      const colonIdx = rawLine.indexOf(":");
      if (colonIdx === -1) {
        throw new Error(`Invalid YAML frontmatter line: "${rawLine}"`);
      }
      const key = rawLine.slice(0, colonIdx).trim();
      const rawValue = stripInlineComment(rawLine.slice(colonIdx + 1));
      if (rawValue === "") {
        result[key] = [];
        currentListKey = key;
      } else if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
        result[key] = parseInlineArray(rawValue);
      } else {
        result[key] = rawValue;
      }
    }
    return result;
  }
  function parseBoolean(value, field) {
    if (typeof value !== "string") {
      throw new Error(`Frontmatter field "${field}" must be a boolean.`);
    }
    if (value === "true") {
      return true;
    }
    if (value === "false") {
      return false;
    }
    throw new Error(`Frontmatter field "${field}" must be "true" or "false", got "${value}".`);
  }
  function parseStatus(value) {
    if (typeof value !== "string") {
      throw new Error('Frontmatter field "status" is required.');
    }
    const unquoted = unquoteYamlString(value);
    if (unquoted === "todo" || unquoted === "done") {
      return unquoted;
    }
    throw new Error(`Frontmatter field "status" must be "todo" or "done", got "${unquoted}".`);
  }
  function parseTaskMarkdown(markdown) {
    const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
    if (!match) {
      throw new Error('Markdown content is missing valid YAML frontmatter delimited by "---".');
    }
    const yamlText = match[1];
    const body = (match[2] ?? "").replace(/^\r?\n/, "");
    const fields = parseYamlBlock(yamlText);
    if (typeof fields.id !== "string" || unquoteYamlString(fields.id).length === 0) {
      throw new Error('Frontmatter field "id" is required.');
    }
    if (typeof fields.title !== "string" || unquoteYamlString(fields.title).length === 0) {
      throw new Error('Frontmatter field "title" is required.');
    }
    const id = unquoteYamlString(fields.id);
    const title = unquoteYamlString(fields.title);
    const status = parseStatus(fields.status);
    const anchored = fields.anchored === void 0 ? false : parseBoolean(fields.anchored, "anchored");
    let due;
    if (typeof fields.due === "string" && fields.due.length > 0 && fields.due !== "null") {
      due = unquoteYamlString(fields.due);
      if (Number.isNaN(Date.parse(due))) {
        throw new Error(`Frontmatter field "due" is not a valid ISO timestamp: "${due}".`);
      }
    }
    if (anchored && !due) {
      throw new Error(`Frontmatter field "due" is required when "anchored" is true (task "${id}").`);
    }
    let duration = DEFAULT_DURATION_MINUTES;
    if (typeof fields.duration === "string" && fields.duration.length > 0) {
      const parsedDuration = Number(fields.duration);
      if (!Number.isFinite(parsedDuration) || parsedDuration < 0) {
        throw new Error(`Frontmatter field "duration" must be a non-negative number, got "${fields.duration}".`);
      }
      duration = parsedDuration;
    }
    const bodyLinks = extractWikilinks(body);
    const frontmatterLinks = Array.isArray(fields.links) ? deduplicate(fields.links) : [];
    const links = bodyLinks.length > 0 ? bodyLinks : frontmatterLinks;
    const node = {
      id,
      title,
      status,
      anchored,
      duration,
      links,
      body
    };
    if (due !== void 0) {
      node.due = due;
    }
    return node;
  }
  function escapeYamlString(value) {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
  }
  function serializeTaskMarkdown(task) {
    if (task.anchored && !task.due) {
      throw new Error(`Cannot serialize anchored task "${task.id}" without a "due" timestamp.`);
    }
    if (task.status !== "todo" && task.status !== "done") {
      throw new Error(`Invalid status "${String(task.status)}" on task "${task.id}".`);
    }
    const body = task.body !== void 0 && task.body.length > 0 ? task.body : `# ${task.title}
`;
    const bodyLinks = extractWikilinks(body);
    const effectiveLinks = bodyLinks.length > 0 ? bodyLinks : deduplicate(task.links);
    const lines = [
      "---",
      `id: "${escapeYamlString(task.id)}"`,
      `title: "${escapeYamlString(task.title)}"`,
      `status: ${task.status}`,
      `anchored: ${task.anchored}`
    ];
    if (task.due !== void 0) {
      lines.push(`due: "${escapeYamlString(task.due)}"`);
    }
    lines.push(`duration: ${task.duration}`);
    if (effectiveLinks.length === 0) {
      lines.push("links: []");
    } else {
      const serializedItems = effectiveLinks.map((link) => `"${escapeYamlString(link)}"`).join(", ");
      lines.push(`links: [${serializedItems}]`);
    }
    lines.push("---", "", body);
    return lines.join("\n");
  }

  // src/core/ports.ts
  function isValidPhase(value) {
    return value === "dump" || value === "triage" || value === "agenda";
  }
  function reconcileEngineState(tasks, meta) {
    const taskRecord = {};
    for (const task of tasks) {
      taskRecord[task.id] = { ...task, links: [...task.links] };
    }
    const assigned = /* @__PURE__ */ new Set();
    const nowOrder = [];
    const laterOrder = [];
    const triageQueue = [];
    if (meta) {
      for (const id of meta.nowOrder) {
        if (taskRecord[id] && !assigned.has(id)) {
          nowOrder.push(id);
          assigned.add(id);
        }
      }
      for (const id of meta.laterOrder) {
        if (taskRecord[id] && !assigned.has(id)) {
          laterOrder.push(id);
          assigned.add(id);
        }
      }
      for (const id of meta.triageQueue) {
        if (taskRecord[id] && !assigned.has(id)) {
          triageQueue.push(id);
          assigned.add(id);
        }
      }
    }
    const unindexed = tasks.filter((t) => !assigned.has(t.id) && t.status === "todo").sort((a, b) => a.id.localeCompare(b.id));
    for (const task of unindexed) {
      triageQueue.push(task.id);
      assigned.add(task.id);
    }
    let phase;
    if (meta && isValidPhase(meta.phase)) {
      phase = meta.phase;
      if (phase === "triage" && triageQueue.length === 0) {
        phase = nowOrder.length > 0 || laterOrder.length > 0 ? "agenda" : "dump";
      }
    } else if (nowOrder.length > 0) {
      phase = "agenda";
    } else if (triageQueue.length > 0) {
      phase = "triage";
    } else {
      phase = "dump";
    }
    return {
      phase,
      tasks: taskRecord,
      triageQueue,
      nowOrder,
      laterOrder
    };
  }
  function extractWorkspaceMeta(state) {
    return {
      version: 1,
      phase: state.phase,
      triageQueue: [...state.triageQueue],
      nowOrder: [...state.nowOrder],
      laterOrder: [...state.laterOrder]
    };
  }
  function diffModifiedTasks(prev, next) {
    const modified = [];
    for (const [id, nextTask] of Object.entries(next.tasks)) {
      const prevTask = prev.tasks[id];
      if (!prevTask || !areTasksEqual(prevTask, nextTask)) {
        modified.push(nextTask);
      }
    }
    return modified;
  }
  function diffRemovedTaskIds(prev, next) {
    const removed = [];
    for (const id of Object.keys(prev.tasks)) {
      if (!(id in next.tasks)) {
        removed.push(id);
      }
    }
    return removed;
  }
  function areTasksEqual(a, b) {
    if (a.id !== b.id || a.title !== b.title || a.status !== b.status || a.anchored !== b.anchored || a.due !== b.due || a.duration !== b.duration || a.body !== b.body || a.links.length !== b.links.length) {
      return false;
    }
    for (let i = 0; i < a.links.length; i++) {
      if (a.links[i] !== b.links[i]) {
        return false;
      }
    }
    return true;
  }

  // src/core/state.ts
  function cloneState(state) {
    const clonedTasks = {};
    for (const [id, task] of Object.entries(state.tasks)) {
      clonedTasks[id] = { ...task, links: [...task.links] };
    }
    return {
      phase: state.phase,
      tasks: clonedTasks,
      triageQueue: [...state.triageQueue],
      nowOrder: [...state.nowOrder],
      laterOrder: [...state.laterOrder]
    };
  }
  function createEmptyState() {
    return {
      phase: "dump",
      tasks: {},
      triageQueue: [],
      nowOrder: [],
      laterOrder: []
    };
  }
  var CoreStateMachine = class _CoreStateMachine {
    current;
    undoStack = [];
    redoStack = [];
    idGenerator;
    constructor(options = {}) {
      this.current = options.initialState ? cloneState(options.initialState) : createEmptyState();
      this.idGenerator = options.idGenerator ?? ((title, timestamp) => generateTaskId(title, timestamp));
    }
    static fromStorage(tasks, meta, options = {}) {
      return new _CoreStateMachine({
        ...options,
        initialState: reconcileEngineState(tasks, meta)
      });
    }
    get state() {
      return this.current;
    }
    getWorkspaceMeta() {
      return extractWorkspaceMeta(this.current);
    }
    get canUndo() {
      return this.undoStack.length > 0;
    }
    get canRedo() {
      return this.redoStack.length > 0;
    }
    commit(next) {
      this.undoStack.push(this.current);
      this.redoStack = [];
      this.current = next;
      return this.current;
    }
    undo() {
      const previous = this.undoStack.pop();
      if (!previous) {
        return this.current;
      }
      this.redoStack.push(this.current);
      this.current = previous;
      return this.current;
    }
    redo() {
      const next = this.redoStack.pop();
      if (!next) {
        return this.current;
      }
      this.undoStack.push(this.current);
      this.current = next;
      return this.current;
    }
    /**
     * Phase 1 (Brain Dump): 1 line = 1 thought. Immediately creates a TaskNode and enqueues it for Triage.
     */
    captureThought(rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Cannot capture an empty thought.");
      }
      const id = this.idGenerator(title, timestamp);
      const body = `# ${title}
`;
      const task = {
        id,
        title,
        status: "todo",
        anchored: false,
        duration: DEFAULT_DURATION_MINUTES,
        links: extractWikilinks(body),
        body
      };
      const next = cloneState(this.current);
      next.tasks[id] = task;
      next.triageQueue.push(id);
      this.commit(next);
      return task;
    }
    /**
     * Switches workflow phase explicitly (e.g. from TUI or Obsidian view tabs).
     */
    setPhase(phase) {
      if (this.current.phase === phase) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.phase = phase;
      return this.commit(next);
    }
    /**
     * Transitions from Brain Dump to Triage (or directly to Agenda if triageQueue is empty).
     */
    finishDump() {
      const next = cloneState(this.current);
      next.phase = next.triageQueue.length > 0 ? "triage" : "agenda";
      return this.commit(next);
    }
    /**
     * Appends a new thought directly into the triage queue while in Triage or Agenda.
     */
    appendThought(rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      return this.captureThought(rawTitle, timestamp);
    }
    /**
     * Phase 2 (Triage): Swipe right -> Now, swipe left -> Later.
     */
    triageNext(decision) {
      if (this.current.triageQueue.length === 0) {
        return this.current;
      }
      const next = cloneState(this.current);
      const taskId = next.triageQueue.shift();
      if (decision === "now") {
        next.nowOrder.push(taskId);
      } else {
        next.laterOrder.push(taskId);
      }
      if (next.triageQueue.length === 0) {
        next.phase = "agenda";
      }
      return this.commit(next);
    }
    /**
     * Phase 2 (Triage): Accept all remaining triage items into "Now" and move to Agenda.
     */
    acceptAllTriage() {
      if (this.current.triageQueue.length === 0) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.nowOrder.push(...next.triageQueue);
      next.triageQueue.length = 0;
      next.phase = "agenda";
      return this.commit(next);
    }
    /**
     * Phase 3 (Agenda): Reorders a task within `nowOrder`.
     */
    reorderNow(taskId, toIndex) {
      const fromIndex = this.current.nowOrder.indexOf(taskId);
      if (fromIndex === -1) {
        throw new Error(`Task "${taskId}" is not in the Now agenda.`);
      }
      const clampedTarget = Math.max(0, Math.min(toIndex, this.current.nowOrder.length - 1));
      if (fromIndex === clampedTarget) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.nowOrder.splice(fromIndex, 1);
      next.nowOrder.splice(clampedTarget, 0, taskId);
      return this.commit(next);
    }
    /**
     * Adjusts a task's duration using the discrete Checkpoint v1 stepping scale.
     */
    stepTaskDuration(taskId, direction) {
      const existing = this.current.tasks[taskId];
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const nextDuration = direction === "up" ? stepDurationUp(existing.duration) : stepDurationDown(existing.duration);
      if (nextDuration === existing.duration) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.tasks[taskId] = {
        ...existing,
        links: [...existing.links],
        duration: nextDuration
      };
      return this.commit(next);
    }
    /**
     * Moves a task from `nowOrder` to `laterOrder`.
     */
    deferNowToLater(taskId) {
      const idx = this.current.nowOrder.indexOf(taskId);
      if (idx === -1) {
        throw new Error(`Task "${taskId}" is not in the Now agenda.`);
      }
      const next = cloneState(this.current);
      next.nowOrder.splice(idx, 1);
      if (!next.laterOrder.includes(taskId)) {
        next.laterOrder.push(taskId);
      }
      return this.commit(next);
    }
    /**
     * Moves a task from `laterOrder` back into `nowOrder`.
     */
    promoteLaterToNow(taskId) {
      const idx = this.current.laterOrder.indexOf(taskId);
      if (idx === -1) {
        throw new Error(`Task "${taskId}" is not in the Later list.`);
      }
      const next = cloneState(this.current);
      next.laterOrder.splice(idx, 1);
      if (!next.nowOrder.includes(taskId)) {
        next.nowOrder.push(taskId);
      }
      return this.commit(next);
    }
    /**
     * Updates a task's title cleanly.
     */
    updateTaskTitle(taskId, rawTitle) {
      const existing = this.current.tasks[taskId];
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Task title cannot be empty.");
      }
      if (existing.title === title) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.tasks[taskId] = {
        ...existing,
        links: [...existing.links],
        title
      };
      return this.commit(next);
    }
    /**
     * Updates a task's Markdown body and recomputes deduplicated wikilinks.
     */
    updateTaskBody(taskId, body) {
      const existing = this.current.tasks[taskId];
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const links = extractWikilinks(body);
      if (existing.body === body && existing.links.length === links.length && existing.links.every((l, i) => l === links[i])) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.tasks[taskId] = {
        ...existing,
        body,
        links
      };
      return this.commit(next);
    }
    /**
     * Anchors a task as a Stone (`anchored: true` + `due`) or unanchors it back to Liquid.
     */
    setAnchored(taskId, anchored, due) {
      const existing = this.current.tasks[taskId];
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      if (anchored) {
        if (!due) {
          throw new Error(`Setting anchored=true on task "${taskId}" requires a "due" timestamp.`);
        }
        if (Number.isNaN(Date.parse(due))) {
          throw new Error(`Invalid "due" timestamp for task "${taskId}": "${due}".`);
        }
      }
      const next = cloneState(this.current);
      const updated = {
        ...existing,
        links: [...existing.links],
        anchored
      };
      if (anchored && due) {
        updated.due = due;
      } else if (!anchored) {
        delete updated.due;
      }
      next.tasks[taskId] = updated;
      return this.commit(next);
    }
    /**
     * Marks a task as 'done' or 'todo'.
     */
    setStatus(taskId, status) {
      const existing = this.current.tasks[taskId];
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      if (existing.status === status) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.tasks[taskId] = {
        ...existing,
        links: [...existing.links],
        status
      };
      return this.commit(next);
    }
    /**
     * Materializes an ephemeral Ghost slot into a concrete liquid TaskNode
     * inserted right before the task that jumped over the stone.
     */
    materializeGhost(ghost, rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Cannot materialize a Ghost slot with an empty title.");
      }
      const id = this.idGenerator(title, timestamp);
      const body = `# ${title}
`;
      const task = {
        id,
        title,
        status: "todo",
        anchored: false,
        duration: ghost.durationMinutes,
        links: extractWikilinks(body),
        body
      };
      const next = cloneState(this.current);
      next.tasks[id] = task;
      if (ghost.beforeLiquidTaskId !== void 0) {
        const idx = next.nowOrder.indexOf(ghost.beforeLiquidTaskId);
        if (idx !== -1) {
          next.nowOrder.splice(idx, 0, id);
        } else {
          next.nowOrder.push(id);
        }
      } else {
        next.nowOrder.push(id);
      }
      this.commit(next);
      return task;
    }
    /**
     * Computes the current Agenda timeline from `nowOrder` using all tasks for graph rollup lookup.
     */
    getTimeline(currentTime) {
      const agendaTasks = [];
      for (const id of this.current.nowOrder) {
        const task = this.current.tasks[id];
        if (task) {
          agendaTasks.push(task);
        }
      }
      const allTasks = Object.values(this.current.tasks);
      return calculateTimeline(agendaTasks, currentTime, allTasks);
    }
  };

  // src/core/time.ts
  function pad22(value) {
    return String(value).padStart(2, "0");
  }
  function floorToMinute(date) {
    return new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
      0,
      0
    );
  }
  function formatHHMM(date) {
    return `${pad22(date.getHours())}:${pad22(date.getMinutes())}`;
  }
  function formatLocalIsoDate(date) {
    return `${date.getFullYear()}-${pad22(date.getMonth() + 1)}-${pad22(date.getDate())}`;
  }
  function parseDueInput(raw, referenceDate) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new Error("Due time cannot be empty. Use HH:MM (e.g. 18:00) or ISO format.");
    }
    const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})$/);
    if (hhmmMatch) {
      const hours = Number(hhmmMatch[1]);
      const minutes = Number(hhmmMatch[2]);
      if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
        throw new Error(`Invalid time "${trimmed}". Hours must be 00-23 and minutes 00-59.`);
      }
      return `${formatLocalIsoDate(referenceDate)}T${pad22(hours)}:${pad22(minutes)}:00`;
    }
    if (Number.isNaN(Date.parse(trimmed))) {
      throw new Error(`Invalid due timestamp "${trimmed}". Use HH:MM (e.g. 18:00) or ISO format.`);
    }
    return trimmed;
  }

  // src/adapters/persistent-engine.ts
  var PersistentEngine = class _PersistentEngine {
    constructor(machine, repository, machineOptions = {}) {
      this.repository = repository;
      this._machine = machine;
      this.machineOptions = machineOptions;
    }
    repository;
    writeQueue = Promise.resolve();
    _machine;
    machineOptions;
    get machine() {
      return this._machine;
    }
    static async open(repository, options = {}) {
      const [{ tasks, warnings }, meta] = await Promise.all([
        repository.loadTasks(),
        repository.loadWorkspaceMeta()
      ]);
      const machine = CoreStateMachine.fromStorage(tasks, meta, options);
      const engine = new _PersistentEngine(machine, repository, options);
      return { engine, warnings };
    }
    /**
     * Waits for any in-flight persistence writes to finish, then reloads all Markdown files
     * and workspace metadata from storage, reconciling external edits cleanly.
     */
    async reload() {
      await this.writeQueue;
      const [{ tasks, warnings }, meta] = await Promise.all([
        this.repository.loadTasks(),
        this.repository.loadWorkspaceMeta()
      ]);
      this._machine = CoreStateMachine.fromStorage(tasks, meta, this.machineOptions);
      return { state: this._machine.state, warnings };
    }
    get state() {
      return this.machine.state;
    }
    get canUndo() {
      return this.machine.canUndo;
    }
    get canRedo() {
      return this.machine.canRedo;
    }
    getTimeline(currentTime) {
      return this.machine.getTimeline(currentTime);
    }
    async persistDiff(prev, next) {
      if (prev === next) {
        return;
      }
      const modified = diffModifiedTasks(prev, next);
      const removedIds = diffRemovedTaskIds(prev, next);
      const meta = this.machine.getWorkspaceMeta();
      const task = async () => {
        for (const node of modified) {
          await this.repository.saveTask(node);
        }
        if (this.repository.deleteTask) {
          for (const removedId of removedIds) {
            await this.repository.deleteTask(removedId);
          }
        }
        await this.repository.saveWorkspaceMeta(meta);
      };
      const nextQueued = this.writeQueue.then(task, task);
      this.writeQueue = nextQueued.catch(() => {
      });
      await nextQueued;
    }
    async run(mutate) {
      const prev = this.machine.state;
      const result = mutate();
      const next = this.machine.state;
      await this.persistDiff(prev, next);
      return result;
    }
    async captureThought(rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      return this.run(() => this.machine.captureThought(rawTitle, timestamp));
    }
    async appendThought(rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      return this.run(() => this.machine.appendThought(rawTitle, timestamp));
    }
    async finishDump() {
      return this.run(() => this.machine.finishDump());
    }
    async setPhase(phase) {
      return this.run(() => this.machine.setPhase(phase));
    }
    async triageNext(decision) {
      return this.run(() => this.machine.triageNext(decision));
    }
    async acceptAllTriage() {
      return this.run(() => this.machine.acceptAllTriage());
    }
    async reorderNow(taskId, toIndex) {
      return this.run(() => this.machine.reorderNow(taskId, toIndex));
    }
    async deferNowToLater(taskId) {
      return this.run(() => this.machine.deferNowToLater(taskId));
    }
    async promoteLaterToNow(taskId) {
      return this.run(() => this.machine.promoteLaterToNow(taskId));
    }
    async stepTaskDuration(taskId, direction) {
      return this.run(() => this.machine.stepTaskDuration(taskId, direction));
    }
    async setAnchored(taskId, anchored, due) {
      return this.run(() => this.machine.setAnchored(taskId, anchored, due));
    }
    async setStatus(taskId, status) {
      return this.run(() => this.machine.setStatus(taskId, status));
    }
    async updateTaskTitle(taskId, rawTitle) {
      return this.run(() => this.machine.updateTaskTitle(taskId, rawTitle));
    }
    async updateTaskBody(taskId, body) {
      return this.run(() => this.machine.updateTaskBody(taskId, body));
    }
    async materializeGhost(ghost, rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      return this.run(() => this.machine.materializeGhost(ghost, rawTitle, timestamp));
    }
    async undo() {
      return this.run(() => this.machine.undo());
    }
    async redo() {
      return this.run(() => this.machine.redo());
    }
  };

  // src/obsidian/types.ts
  var OBSIDIAN_META_FILENAME = ".stream-and-stones.json";
  var DEFAULT_OBSIDIAN_SETTINGS = {
    tasksFolder: "StreamAndStones",
    tickIntervalMs: 5e3,
    swipeThresholdPx: 72
  };

  // src/obsidian/vault-repository.ts
  function normalizeVaultFolder(folder) {
    return folder.trim().replace(/^\/+|\/+$/g, "");
  }
  function joinVaultPath(folder, filename) {
    const normalized = normalizeVaultFolder(folder);
    return normalized.length > 0 ? `${normalized}/${filename}` : filename;
  }
  function isDirectChildInFolder(filePath, folder) {
    const normalizedFolder = normalizeVaultFolder(folder);
    const cleanPath = filePath.replace(/^\/+/, "");
    if (normalizedFolder.length === 0) {
      return !cleanPath.includes("/");
    }
    const prefix = `${normalizedFolder}/`;
    if (!cleanPath.startsWith(prefix)) {
      return false;
    }
    const remainder = cleanPath.slice(prefix.length);
    return remainder.length > 0 && !remainder.includes("/");
  }
  function isTFile(file) {
    return file !== null && "extension" in file;
  }
  function isRecord(value) {
    return typeof value === "object" && value !== null;
  }
  function isStringArray(value) {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
  }
  function parseWorkspaceMeta(raw) {
    try {
      const parsed = JSON.parse(raw);
      if (!isRecord(parsed)) {
        return null;
      }
      const phase = parsed.phase;
      if (phase !== "dump" && phase !== "triage" && phase !== "agenda") {
        return null;
      }
      if (!isStringArray(parsed.triageQueue) || !isStringArray(parsed.nowOrder) || !isStringArray(parsed.laterOrder)) {
        return null;
      }
      return {
        version: 1,
        phase,
        triageQueue: [...parsed.triageQueue],
        nowOrder: [...parsed.nowOrder],
        laterOrder: [...parsed.laterOrder]
      };
    } catch {
      return null;
    }
  }
  var ObsidianVaultRepository = class {
    constructor(vault, tasksFolder) {
      this.vault = vault;
      this.tasksFolder = normalizeVaultFolder(tasksFolder);
    }
    vault;
    tasksFolder;
    idToPath = /* @__PURE__ */ new Map();
    activeWrites = /* @__PURE__ */ new Set();
    getTaskPath(taskId) {
      return this.idToPath.get(taskId) ?? joinVaultPath(this.tasksFolder, toFilename(taskId));
    }
    getMetaPath() {
      return joinVaultPath(this.tasksFolder, OBSIDIAN_META_FILENAME);
    }
    isManagedMarkdownPath(path) {
      const clean = path.replace(/^\/+/, "");
      if (!clean.endsWith(".md")) {
        return false;
      }
      const filename = clean.includes("/") ? clean.slice(clean.lastIndexOf("/") + 1) : clean;
      if (filename.startsWith(".")) {
        return false;
      }
      return isDirectChildInFolder(clean, this.tasksFolder);
    }
    isSelfWrite(path) {
      return this.activeWrites.has(path.replace(/^\/+/, ""));
    }
    async ensureFolderExists() {
      if (this.tasksFolder.length === 0) {
        return;
      }
      const segments = this.tasksFolder.split("/").filter((s) => s.length > 0);
      let current = "";
      for (const segment of segments) {
        current = current.length > 0 ? `${current}/${segment}` : segment;
        const existing = this.vault.getAbstractFileByPath(current);
        if (!existing) {
          await this.vault.createFolder(current);
        }
      }
    }
    async withSelfWriteGuard(path, operation) {
      const clean = path.replace(/^\/+/, "");
      this.activeWrites.add(clean);
      try {
        return await operation();
      } finally {
        this.activeWrites.delete(clean);
      }
    }
    async loadTasks() {
      const tasks = [];
      const warnings = [];
      this.idToPath.clear();
      const files = this.vault.getMarkdownFiles().filter((file) => this.isManagedMarkdownPath(file.path)).sort((a, b) => a.path.localeCompare(b.path));
      for (const file of files) {
        try {
          const content = await this.vault.read(file);
          const task = parseTaskMarkdown(content);
          this.idToPath.set(task.id, file.path);
          tasks.push(task);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          warnings.push(`Skipped "${file.path}": ${message}`);
        }
      }
      return { tasks, warnings };
    }
    async saveTask(task) {
      await this.ensureFolderExists();
      const targetPath = this.getTaskPath(task.id);
      this.idToPath.set(task.id, targetPath);
      const markdown = serializeTaskMarkdown(task);
      await this.withSelfWriteGuard(targetPath, async () => {
        const existing = this.vault.getAbstractFileByPath(targetPath);
        if (isTFile(existing)) {
          await this.vault.modify(existing, markdown);
        } else {
          await this.vault.create(targetPath, markdown);
        }
      });
    }
    async deleteTask(taskId) {
      const targetPath = this.getTaskPath(taskId);
      this.idToPath.delete(taskId);
      const existing = this.vault.getAbstractFileByPath(targetPath);
      if (!existing) {
        return;
      }
      await this.withSelfWriteGuard(targetPath, async () => {
        await this.vault.delete(existing);
      });
    }
    async loadWorkspaceMeta() {
      const metaPath = this.getMetaPath();
      const exists = await this.vault.adapter.exists(metaPath);
      if (!exists) {
        return null;
      }
      const raw = await this.vault.adapter.read(metaPath);
      return parseWorkspaceMeta(raw);
    }
    async saveWorkspaceMeta(meta) {
      await this.ensureFolderExists();
      const metaPath = this.getMetaPath();
      const json = JSON.stringify(meta, null, 2) + "\n";
      await this.withSelfWriteGuard(metaPath, async () => {
        await this.vault.adapter.write(metaPath, json);
      });
    }
  };

  // src/obsidian/view-model.ts
  function resolveSwipeDecision(deltaX, thresholdPx = DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx) {
    if (deltaX >= thresholdPx) {
      return "now";
    }
    if (deltaX <= -thresholdPx) {
      return "later";
    }
    return null;
  }
  var ObsidianViewModel = class {
    constructor(engine, options = {}) {
      this.engine = engine;
      this.nowFn = options.nowFn ?? (() => /* @__PURE__ */ new Date());
      this.warnings = options.initialWarnings ?? [];
      if (this.warnings.length > 0) {
        this.statusMessage = `Loaded with ${this.warnings.length} skipped file(s).`;
        this.statusTone = "error";
      }
    }
    engine;
    listeners = /* @__PURE__ */ new Set();
    nowFn;
    warnings;
    statusMessage = null;
    statusTone = "info";
    subscribe(listener) {
      this.listeners.add(listener);
      listener(this.getSnapshot());
      return () => {
        this.listeners.delete(listener);
      };
    }
    emit() {
      const snapshot = this.getSnapshot();
      for (const listener of this.listeners) {
        listener(snapshot);
      }
    }
    setStatus(message, tone = "info") {
      this.statusMessage = message;
      this.statusTone = tone;
    }
    getNow() {
      return floorToMinute(this.nowFn());
    }
    getSnapshot() {
      const state = this.engine.state;
      const now = this.getNow();
      const rawSlots = this.engine.getTimeline(now);
      const taskMap = toTaskMap(Object.values(state.tasks));
      const timeline = rawSlots.map((slot) => {
        if (slot.kind === "ghost") {
          return {
            kind: "ghost",
            ghost: slot,
            start: slot.start,
            end: slot.end,
            startFormatted: formatHHMM(slot.start),
            endFormatted: formatHHMM(slot.end),
            durationMinutes: slot.durationMinutes
          };
        }
        const linkedTodoCount = getReachableTodoDescendants(slot.task.id, taskMap).length;
        return {
          kind: "task",
          task: slot.task,
          start: slot.start,
          end: slot.end,
          startFormatted: formatHHMM(slot.start),
          endFormatted: formatHHMM(slot.end),
          ownDurationMinutes: slot.task.duration,
          rollupDurationMinutes: slot.durationMinutes,
          linkedTodoCount,
          anchored: slot.anchored
        };
      });
      const topTriageId = state.triageQueue[0];
      const triageCard = topTriageId ? state.tasks[topTriageId] ?? null : null;
      const triageUpcoming = [];
      for (const id of state.triageQueue.slice(1, 6)) {
        const task = state.tasks[id];
        if (task) {
          triageUpcoming.push(task);
        }
      }
      const laterTasks = [];
      for (const id of state.laterOrder) {
        const task = state.tasks[id];
        if (task && task.status === "todo") {
          laterTasks.push(task);
        }
      }
      return {
        phase: state.phase,
        now,
        nowFormatted: formatHHMM(now),
        triageCard,
        triageCount: state.triageQueue.length,
        triageUpcoming,
        timeline,
        laterTasks,
        canUndo: this.engine.canUndo,
        canRedo: this.engine.canRedo,
        warnings: this.warnings,
        statusMessage: this.statusMessage,
        statusTone: this.statusTone
      };
    }
    /** Triggers a timeline recalculation for present-time primacy ticks. */
    tick() {
      this.emit();
    }
    async submitDumpLine(rawLine) {
      const trimmed = rawLine.trim();
      if (trimmed.length === 0) {
        return null;
      }
      if (trimmed.toLowerCase() === "done") {
        await this.finishDump();
        return null;
      }
      const task = await this.engine.captureThought(trimmed, this.nowFn());
      this.setStatus(`Captured "${task.title}" \u2192 ${task.id}.md`);
      this.emit();
      return task;
    }
    async finishDump() {
      await this.engine.finishDump();
      this.setStatus(
        this.engine.state.phase === "triage" ? `Entered Triage (${this.engine.state.triageQueue.length} item(s)).` : "Entered Agenda."
      );
      this.emit();
    }
    async setPhase(phase) {
      await this.engine.setPhase(phase);
      this.emit();
    }
    async triageDecision(decision) {
      const topId = this.engine.state.triageQueue[0];
      if (!topId) {
        return;
      }
      const title = this.engine.state.tasks[topId]?.title ?? topId;
      await this.engine.triageNext(decision);
      this.setStatus(decision === "now" ? `\u2192 Now: "${title}"` : `\u2190 Later: "${title}"`);
      this.emit();
    }
    async handleSwipeEnd(deltaX, thresholdPx = DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx) {
      const decision = resolveSwipeDecision(deltaX, thresholdPx);
      if (decision) {
        await this.triageDecision(decision);
      }
      return decision;
    }
    async acceptAllTriage() {
      const count = this.engine.state.triageQueue.length;
      if (count === 0) {
        await this.engine.setPhase("agenda");
      } else {
        await this.engine.acceptAllTriage();
        this.setStatus(`Accepted all ${count} item(s) into Now.`);
      }
      this.emit();
    }
    async appendThought(rawTitle) {
      const trimmed = rawTitle.trim();
      if (trimmed.length === 0) {
        return null;
      }
      const task = await this.engine.appendThought(trimmed, this.nowFn());
      this.setStatus(`Appended "${task.title}" to Triage.`);
      this.emit();
      return task;
    }
    async reorderLiquid(taskId, delta) {
      const state = this.engine.state;
      const target = state.tasks[taskId];
      if (!target || target.anchored || target.status !== "todo") {
        return;
      }
      const liquidIndices = [];
      for (let i = 0; i < state.nowOrder.length; i++) {
        const id = state.nowOrder[i];
        const task = state.tasks[id];
        if (task && task.status === "todo" && !task.anchored) {
          liquidIndices.push(i);
        }
      }
      const pos = liquidIndices.findIndex((idx) => state.nowOrder[idx] === taskId);
      const nextPos = pos + delta;
      if (pos === -1 || nextPos < 0 || nextPos >= liquidIndices.length) {
        return;
      }
      await this.engine.reorderNow(taskId, liquidIndices[nextPos]);
      this.setStatus(`Moved "${target.title}" ${delta > 0 ? "down" : "up"}.`);
      this.emit();
    }
    async stepDuration(taskId, direction) {
      await this.engine.stepTaskDuration(taskId, direction);
      const updated = this.engine.state.tasks[taskId];
      if (updated) {
        this.setStatus(`Duration of "${updated.title}" \u2192 ${updated.duration}m.`);
      }
      this.emit();
    }
    async anchorStone(taskId, rawDueInput) {
      try {
        const dueIso = parseDueInput(rawDueInput, this.getNow());
        await this.engine.setAnchored(taskId, true, dueIso);
        const title = this.engine.state.tasks[taskId]?.title ?? taskId;
        this.setStatus(`Anchored "${title}" as Stone at ${dueIso.slice(11, 16)}.`);
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        throw err;
      }
      this.emit();
    }
    async unanchorStone(taskId) {
      await this.engine.setAnchored(taskId, false);
      const title = this.engine.state.tasks[taskId]?.title ?? taskId;
      this.setStatus(`Unanchored "${title}" back to Liquid.`);
      this.emit();
    }
    async materializeGhost(ghost, rawTitle) {
      const task = await this.engine.materializeGhost(ghost, rawTitle, this.nowFn());
      this.setStatus(`Materialized Ghost (${task.duration}m) \u2192 "${task.title}".`);
      this.emit();
      return task;
    }
    async setTaskStatus(taskId, status) {
      const title = this.engine.state.tasks[taskId]?.title ?? taskId;
      await this.engine.setStatus(taskId, status);
      this.setStatus(status === "done" ? `Marked "${title}" done.` : `Reopened "${title}".`);
      this.emit();
    }
    async deferToLater(taskId) {
      const title = this.engine.state.tasks[taskId]?.title ?? taskId;
      await this.engine.deferNowToLater(taskId);
      this.setStatus(`Deferred "${title}" to Later.`);
      this.emit();
    }
    async promoteToNow(taskId) {
      const title = this.engine.state.tasks[taskId]?.title ?? taskId;
      await this.engine.promoteLaterToNow(taskId);
      this.setStatus(`Promoted "${title}" to Now.`);
      this.emit();
    }
    async renameTask(taskId, rawTitle) {
      await this.engine.updateTaskTitle(taskId, rawTitle);
      this.setStatus(`Renamed task \u2192 "${rawTitle.trim()}".`);
      this.emit();
    }
    async updateTaskBody(taskId, body) {
      await this.engine.updateTaskBody(taskId, body);
      this.emit();
    }
    async undo() {
      if (!this.engine.canUndo) {
        return;
      }
      await this.engine.undo();
      this.setStatus("Undid last action.");
      this.emit();
    }
    async redo() {
      if (!this.engine.canRedo) {
        return;
      }
      await this.engine.redo();
      this.setStatus("Redid action.");
      this.emit();
    }
    async reloadFromVault() {
      const { warnings } = await this.engine.reload();
      this.warnings = warnings;
      if (warnings.length > 0) {
        this.setStatus(`Synced from Vault (${warnings.length} skipped file(s)).`, "error");
      } else {
        this.setStatus("Synced with Obsidian Vault.");
      }
      this.emit();
    }
  };

  // src/obsidian/vault-sync.ts
  var VaultSyncController = class {
    constructor(vault, repository, viewModel, options = {}) {
      this.vault = vault;
      this.repository = repository;
      this.viewModel = viewModel;
      this.debounceMs = options.debounceMs ?? 150;
    }
    vault;
    repository;
    viewModel;
    eventRefs = [];
    debounceMs;
    timer = null;
    disposed = false;
    start() {
      if (this.eventRefs.length > 0 || this.disposed) {
        return;
      }
      const handleFileEvent = (file) => {
        if (this.repository.isSelfWrite(file.path)) {
          return;
        }
        if (!this.repository.isManagedMarkdownPath(file.path)) {
          return;
        }
        this.scheduleReload();
      };
      this.eventRefs.push(
        this.vault.on("create", handleFileEvent),
        this.vault.on("modify", handleFileEvent),
        this.vault.on("delete", handleFileEvent),
        this.vault.on("rename", (file, oldPath) => {
          if (this.repository.isSelfWrite(file.path) || this.repository.isSelfWrite(oldPath)) {
            return;
          }
          if (this.repository.isManagedMarkdownPath(file.path) || this.repository.isManagedMarkdownPath(oldPath)) {
            this.scheduleReload();
          }
        })
      );
    }
    scheduleReload() {
      if (this.disposed) {
        return;
      }
      if (this.timer !== null) {
        clearTimeout(this.timer);
      }
      this.timer = setTimeout(() => {
        this.timer = null;
        if (!this.disposed) {
          void this.viewModel.reloadFromVault();
        }
      }, this.debounceMs);
    }
    dispose() {
      if (this.disposed) {
        return;
      }
      this.disposed = true;
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      for (const ref of this.eventRefs) {
        this.vault.offref(ref);
      }
      this.eventRefs.length = 0;
    }
  };

  // src/obsidian/renderer.ts
  function clearElement(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }
  function ghostKey(ghost) {
    return `${ghost.beforeStoneTaskId}:${ghost.beforeLiquidTaskId ?? ""}`;
  }
  function formatDurationBadge(slot) {
    if (slot.linkedTodoCount > 0 && slot.rollupDurationMinutes !== slot.ownDurationMinutes) {
      return `${slot.rollupDurationMinutes}m (${slot.ownDurationMinutes}m + ${slot.linkedTodoCount})`;
    }
    return `${slot.rollupDurationMinutes}m`;
  }
  var StreamAndStonesViewRenderer = class {
    constructor(container, doc, viewModel, options = {}) {
      this.container = container;
      this.doc = doc;
      this.viewModel = viewModel;
      this.swipeThresholdPx = options.swipeThresholdPx ?? DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx;
      this.onOpenTask = options.onOpenTask;
      this.unsubscribe = this.viewModel.subscribe((snapshot) => {
        this.render(snapshot);
      });
    }
    container;
    doc;
    viewModel;
    unsubscribe = null;
    swipeThresholdPx;
    onOpenTask;
    disposed = false;
    // Local transient UI state preserved across ViewModel ticks/updates
    laterDrawerOpen = false;
    dumpDraft = "";
    appendDraft = "";
    anchoringTaskId = null;
    anchorDraft = "";
    renamingTaskId = null;
    renameDraft = "";
    materializingGhostKey = null;
    ghostDraft = "";
    activeFocusKey = null;
    updateOptions(options) {
      if (options.swipeThresholdPx !== void 0) {
        this.swipeThresholdPx = options.swipeThresholdPx;
      }
      if ("onOpenTask" in options) {
        this.onOpenTask = options.onOpenTask;
      }
    }
    /**
     * Rebinds this mounted view to a new ObsidianViewModel (e.g. after changing `tasksFolder`).
     */
    rebindViewModel(nextViewModel) {
      if (this.disposed) {
        return;
      }
      if (this.unsubscribe) {
        this.unsubscribe();
        this.unsubscribe = null;
      }
      this.anchoringTaskId = null;
      this.renamingTaskId = null;
      this.materializingGhostKey = null;
      this.viewModel = nextViewModel;
      this.unsubscribe = this.viewModel.subscribe((snapshot) => {
        this.render(snapshot);
      });
    }
    dispose() {
      if (this.disposed) {
        return;
      }
      this.disposed = true;
      if (this.unsubscribe) {
        this.unsubscribe();
        this.unsubscribe = null;
      }
      clearElement(this.container);
    }
    runAsync(operation) {
      void operation().catch(() => {
      });
    }
    el(tag, className, text, attrs) {
      const node = this.doc.createElement(tag);
      if (className) {
        node.className = className;
      }
      if (text !== void 0) {
        node.textContent = text;
      }
      if (attrs) {
        for (const [key, value] of Object.entries(attrs)) {
          node.setAttribute(key, value);
        }
      }
      return node;
    }
    button(label, className, action, onClick, options = {}) {
      const btn = this.el("button", className, label, {
        "data-action": action,
        ...options.extraAttrs
      });
      btn.type = "button";
      if (options.disabled) {
        btn.disabled = true;
      }
      if (options.title) {
        btn.title = options.title;
      }
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!btn.disabled && !this.disposed) {
          onClick();
        }
      });
      return btn;
    }
    render(snapshot) {
      if (this.disposed) {
        return;
      }
      if (this.anchoringTaskId) {
        const exists = snapshot.timeline.some(
          (slot) => slot.kind === "task" && slot.task.id === this.anchoringTaskId
        );
        if (!exists) {
          this.anchoringTaskId = null;
          this.anchorDraft = "";
        }
      }
      if (this.renamingTaskId) {
        const exists = snapshot.timeline.some(
          (slot) => slot.kind === "task" && slot.task.id === this.renamingTaskId
        );
        if (!exists) {
          this.renamingTaskId = null;
          this.renameDraft = "";
        }
      }
      if (this.materializingGhostKey) {
        const exists = snapshot.timeline.some(
          (slot) => slot.kind === "ghost" && ghostKey(slot.ghost) === this.materializingGhostKey
        );
        if (!exists) {
          this.materializingGhostKey = null;
          this.ghostDraft = "";
        }
      }
      clearElement(this.container);
      const root = this.el("div", "sns-root", void 0, { "data-phase": snapshot.phase });
      this.container.appendChild(root);
      root.appendChild(this.renderHeader(snapshot));
      if (snapshot.statusMessage) {
        const toneClass = snapshot.statusTone === "error" ? "is-error" : "is-info";
        const statusEl = this.el("div", `sns-status ${toneClass}`, snapshot.statusMessage, {
          "data-role": "status"
        });
        root.appendChild(statusEl);
      }
      const body = this.el("div", "sns-body");
      root.appendChild(body);
      if (snapshot.phase === "dump") {
        body.appendChild(this.renderDumpPhase(snapshot));
      } else if (snapshot.phase === "triage") {
        body.appendChild(this.renderTriagePhase(snapshot));
      } else {
        body.appendChild(this.renderAgendaPhase(snapshot));
      }
      if (this.laterDrawerOpen) {
        root.appendChild(this.renderLaterDrawer(snapshot.laterTasks));
      }
    }
    renderHeader(snapshot) {
      const header = this.el("div", "sns-header");
      const tabs = this.el("div", "sns-tabs");
      tabs.appendChild(
        this.button(
          "1. Dump",
          `sns-tab${snapshot.phase === "dump" ? " is-active" : ""}`,
          "phase-dump",
          () => this.runAsync(() => this.viewModel.setPhase("dump"))
        )
      );
      tabs.appendChild(
        this.button(
          `2. Triage (${snapshot.triageCount})`,
          `sns-tab${snapshot.phase === "triage" ? " is-active" : ""}`,
          "phase-triage",
          () => this.runAsync(() => this.viewModel.setPhase("triage"))
        )
      );
      tabs.appendChild(
        this.button(
          "3. Agenda",
          `sns-tab${snapshot.phase === "agenda" ? " is-active" : ""}`,
          "phase-agenda",
          () => this.runAsync(() => this.viewModel.setPhase("agenda"))
        )
      );
      header.appendChild(tabs);
      const toolbar = this.el("div", "sns-toolbar");
      toolbar.appendChild(this.el("span", "sns-clock", snapshot.nowFormatted, { "data-role": "clock" }));
      toolbar.appendChild(
        this.button(
          `Later (${snapshot.laterTasks.length})`,
          `sns-btn${this.laterDrawerOpen ? " is-active" : ""}`,
          "toggle-later",
          () => {
            this.laterDrawerOpen = !this.laterDrawerOpen;
            this.render(this.viewModel.getSnapshot());
          }
        )
      );
      toolbar.appendChild(
        this.button(
          "Undo",
          "sns-btn",
          "undo",
          () => this.runAsync(() => this.viewModel.undo()),
          { disabled: !snapshot.canUndo }
        )
      );
      toolbar.appendChild(
        this.button(
          "Redo",
          "sns-btn",
          "redo",
          () => this.runAsync(() => this.viewModel.redo()),
          { disabled: !snapshot.canRedo }
        )
      );
      toolbar.appendChild(
        this.button(
          "Sync",
          "sns-btn",
          "reload",
          () => this.runAsync(() => this.viewModel.reloadFromVault())
        )
      );
      header.appendChild(toolbar);
      return header;
    }
    renderDumpPhase(snapshot) {
      const section = this.el("div", "sns-dump-section", void 0, { "data-role": "dump-view" });
      section.appendChild(
        this.el(
          "p",
          "sns-hint",
          '1 line = 1 thought. Every Enter immediately creates a flat Markdown file. Type "done" to move to Triage.'
        )
      );
      const row = this.el("div", "sns-input-row");
      const input = this.el("input", "sns-input", void 0, {
        "data-role": "dump-input",
        "data-focus-key": "dump-input"
      });
      input.type = "text";
      input.placeholder = "Capture a thought...";
      input.value = this.dumpDraft;
      const submit = () => {
        const value = input.value ?? "";
        this.dumpDraft = "";
        input.value = "";
        this.activeFocusKey = "dump-input";
        this.runAsync(() => this.viewModel.submitDumpLine(value));
      };
      input.addEventListener("input", () => {
        this.dumpDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          submit();
        }
      });
      row.appendChild(input);
      row.appendChild(this.button("Capture", "sns-btn sns-btn-primary", "dump-submit", submit));
      row.appendChild(
        this.button("Done \u2192 Triage", "sns-btn", "finish-dump", () => {
          this.activeFocusKey = null;
          this.runAsync(() => this.viewModel.finishDump());
        })
      );
      section.appendChild(row);
      if (this.activeFocusKey === "dump-input") {
        input.focus?.();
      }
      const summary = this.el(
        "div",
        "sns-dump-queue",
        `Queued for Triage: ${snapshot.triageCount}`,
        { "data-role": "dump-queue-count" }
      );
      section.appendChild(summary);
      const previewItems = [];
      if (snapshot.triageCard) {
        previewItems.push(snapshot.triageCard);
      }
      previewItems.push(...snapshot.triageUpcoming);
      if (previewItems.length > 0) {
        const list = this.el("ul", "sns-mini-list");
        for (const task of previewItems) {
          list.appendChild(this.el("li", "sns-mini-item", task.title));
        }
        section.appendChild(list);
      }
      return section;
    }
    renderTriagePhase(snapshot) {
      const section = this.el("div", "sns-triage-section", void 0, { "data-role": "triage-view" });
      if (!snapshot.triageCard) {
        section.appendChild(
          this.el("div", "sns-empty", "Triage queue is empty. Everything has been sorted.")
        );
        section.appendChild(
          this.button(
            "Go to Agenda \u2192",
            "sns-btn sns-btn-primary",
            "phase-agenda",
            () => this.runAsync(() => this.viewModel.setPhase("agenda"))
          )
        );
      } else {
        const card = this.renderSwipeCard(snapshot.triageCard, snapshot.triageCount);
        section.appendChild(card);
        const controls = this.el("div", "sns-triage-actions");
        controls.appendChild(
          this.button(
            "\u2190 Later",
            "sns-btn sns-btn-later",
            "triage-later",
            () => this.runAsync(() => this.viewModel.triageDecision("later"))
          )
        );
        controls.appendChild(
          this.button(
            "Accept All",
            "sns-btn",
            "triage-accept-all",
            () => this.runAsync(() => this.viewModel.acceptAllTriage())
          )
        );
        controls.appendChild(
          this.button(
            "Now \u2192",
            "sns-btn sns-btn-now",
            "triage-now",
            () => this.runAsync(() => this.viewModel.triageDecision("now"))
          )
        );
        section.appendChild(controls);
        if (snapshot.triageUpcoming.length > 0) {
          const upNext = this.el("div", "sns-triage-upcoming");
          upNext.appendChild(this.el("div", "sns-section-label", "Up next"));
          const list = this.el("ul", "sns-mini-list");
          for (const task of snapshot.triageUpcoming) {
            list.appendChild(this.el("li", "sns-mini-item", task.title));
          }
          upNext.appendChild(list);
          section.appendChild(upNext);
        }
      }
      const appendRow = this.el("div", "sns-input-row sns-append-row");
      const appendInput = this.el("input", "sns-input", void 0, {
        "data-role": "append-input"
      });
      appendInput.type = "text";
      appendInput.placeholder = "Append another thought to Triage...";
      appendInput.value = this.appendDraft;
      const submitAppend = () => {
        const value = appendInput.value ?? "";
        this.appendDraft = "";
        appendInput.value = "";
        this.runAsync(() => this.viewModel.appendThought(value));
      };
      appendInput.addEventListener("input", () => {
        this.appendDraft = appendInput.value ?? "";
      });
      appendInput.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          submitAppend();
        }
      });
      appendRow.appendChild(appendInput);
      appendRow.appendChild(this.button("Append", "sns-btn", "triage-append", submitAppend));
      section.appendChild(appendRow);
      return section;
    }
    renderSwipeCard(task, remainingCount) {
      const card = this.el("div", "sns-triage-card", void 0, {
        "data-role": "triage-card",
        "data-task-id": task.id
      });
      card.appendChild(
        this.el("div", "sns-triage-meta", `Card 1 of ${remainingCount} \xB7 ${task.duration}m`)
      );
      card.appendChild(this.el("div", "sns-triage-title", task.title, { "data-role": "triage-title" }));
      card.appendChild(
        this.el("div", "sns-triage-hint", "Swipe \u2190 Later   |   Swipe \u2192 Now")
      );
      let activePointerId = null;
      let startX = 0;
      let currentDeltaX = 0;
      const resetVisual = () => {
        card.style.transform = "";
        card.classList.remove("swipe-now", "swipe-later", "is-dragging");
      };
      card.addEventListener("pointerdown", (ev) => {
        if (ev.button !== void 0 && ev.button !== 0) {
          return;
        }
        activePointerId = ev.pointerId;
        startX = ev.clientX;
        currentDeltaX = 0;
        card.classList.add("is-dragging");
        card.setPointerCapture?.(ev.pointerId);
      });
      card.addEventListener("pointermove", (ev) => {
        if (activePointerId === null || ev.pointerId !== activePointerId) {
          return;
        }
        currentDeltaX = ev.clientX - startX;
        const rotation = Math.max(-12, Math.min(12, currentDeltaX / 18));
        card.style.transform = `translateX(${currentDeltaX}px) rotate(${rotation.toFixed(1)}deg)`;
        card.classList.toggle("swipe-now", currentDeltaX >= this.swipeThresholdPx);
        card.classList.toggle("swipe-later", currentDeltaX <= -this.swipeThresholdPx);
      });
      const finishDrag = (ev, cancelled) => {
        if (activePointerId === null || ev.pointerId !== activePointerId) {
          return;
        }
        const deltaX = cancelled ? 0 : ev.clientX - startX;
        const pointerId = activePointerId;
        activePointerId = null;
        currentDeltaX = 0;
        card.releasePointerCapture?.(pointerId);
        resetVisual();
        if (!cancelled && deltaX !== 0) {
          this.runAsync(() => this.viewModel.handleSwipeEnd(deltaX, this.swipeThresholdPx));
        }
      };
      card.addEventListener("pointerup", (ev) => finishDrag(ev, false));
      card.addEventListener("pointercancel", (ev) => finishDrag(ev, true));
      return card;
    }
    renderAgendaPhase(snapshot) {
      const section = this.el("div", "sns-agenda-section", void 0, { "data-role": "agenda-view" });
      if (snapshot.timeline.length === 0) {
        section.appendChild(
          this.el(
            "div",
            "sns-empty",
            "Agenda is empty. Capture thoughts in Brain Dump or promote items from Later."
          )
        );
        return section;
      }
      const list = this.el("div", "sns-timeline-list", void 0, { "data-role": "timeline-list" });
      const liquidIds = snapshot.timeline.filter((s) => s.kind === "task" && !s.anchored).map((s) => s.task.id);
      for (const slot of snapshot.timeline) {
        if (slot.kind === "ghost") {
          list.appendChild(this.renderGhostCard(slot));
        } else {
          const liquidPos = liquidIds.indexOf(slot.task.id);
          list.appendChild(
            this.renderTaskCard(slot, {
              canMoveUp: liquidPos > 0,
              canMoveDown: liquidPos !== -1 && liquidPos < liquidIds.length - 1
            })
          );
        }
      }
      section.appendChild(list);
      return section;
    }
    renderTaskCard(slot, reorder) {
      const classes = slot.anchored ? "sns-slot-card is-stone" : "sns-slot-card is-liquid";
      const card = this.el("div", classes, void 0, {
        "data-slot-kind": "task",
        "data-task-id": slot.task.id,
        "data-anchored": String(slot.anchored)
      });
      const left = this.el("div", "sns-slot-main");
      left.appendChild(
        this.el("span", "sns-slot-time", `${slot.startFormatted} \u2013 ${slot.endFormatted}`, {
          "data-role": "slot-time"
        })
      );
      if (slot.anchored) {
        left.appendChild(this.el("span", "sns-badge-stone", "[K\u0150]"));
      }
      if (this.renamingTaskId === slot.task.id) {
        left.appendChild(this.renderInlineRenameForm(slot.task));
      } else {
        const titleBtn = this.el("button", "sns-slot-title", slot.task.title, {
          "data-action": "open-task",
          "data-task-id": slot.task.id
        });
        titleBtn.type = "button";
        titleBtn.title = `Open ${slot.task.id}.md`;
        titleBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          if (this.onOpenTask) {
            this.runAsync(async () => this.onOpenTask(slot.task.id));
          }
        });
        left.appendChild(titleBtn);
      }
      left.appendChild(
        this.el("span", "sns-slot-duration", formatDurationBadge(slot), {
          "data-role": "slot-duration"
        })
      );
      card.appendChild(left);
      const actions = this.el("div", "sns-slot-actions");
      if (this.anchoringTaskId === slot.task.id) {
        actions.appendChild(this.renderInlineAnchorForm(slot.task));
      } else {
        actions.appendChild(
          this.button(
            "\u2713",
            "sns-icon-btn",
            "done",
            () => this.runAsync(() => this.viewModel.setTaskStatus(slot.task.id, "done")),
            { title: "Mark done", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
        if (!slot.anchored) {
          actions.appendChild(
            this.button(
              "\u2191",
              "sns-icon-btn",
              "move-up",
              () => this.runAsync(() => this.viewModel.reorderLiquid(slot.task.id, -1)),
              {
                disabled: !reorder.canMoveUp,
                title: "Move up",
                extraAttrs: { "data-task-id": slot.task.id }
              }
            )
          );
          actions.appendChild(
            this.button(
              "\u2193",
              "sns-icon-btn",
              "move-down",
              () => this.runAsync(() => this.viewModel.reorderLiquid(slot.task.id, 1)),
              {
                disabled: !reorder.canMoveDown,
                title: "Move down",
                extraAttrs: { "data-task-id": slot.task.id }
              }
            )
          );
        }
        actions.appendChild(
          this.button(
            "\u2212",
            "sns-icon-btn",
            "dur-down",
            () => this.runAsync(() => this.viewModel.stepDuration(slot.task.id, "down")),
            { title: "Decrease duration", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
        actions.appendChild(
          this.button(
            "+",
            "sns-icon-btn",
            "dur-up",
            () => this.runAsync(() => this.viewModel.stepDuration(slot.task.id, "up")),
            { title: "Increase duration", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
        actions.appendChild(
          this.button(
            slot.anchored ? "Unanchor" : "\u2693",
            "sns-icon-btn",
            "toggle-anchor",
            () => {
              if (slot.anchored) {
                this.runAsync(() => this.viewModel.unanchorStone(slot.task.id));
              } else {
                this.anchoringTaskId = slot.task.id;
                this.anchorDraft = slot.startFormatted;
                this.renamingTaskId = null;
                this.materializingGhostKey = null;
                this.activeFocusKey = `anchor:${slot.task.id}`;
                this.render(this.viewModel.getSnapshot());
              }
            },
            {
              title: slot.anchored ? "Unanchor back to Liquid" : "Anchor as Stone (HH:MM)",
              extraAttrs: { "data-task-id": slot.task.id }
            }
          )
        );
        actions.appendChild(
          this.button(
            "\u270E",
            "sns-icon-btn",
            "start-rename",
            () => {
              this.renamingTaskId = slot.task.id;
              this.renameDraft = slot.task.title;
              this.anchoringTaskId = null;
              this.materializingGhostKey = null;
              this.activeFocusKey = `rename:${slot.task.id}`;
              this.render(this.viewModel.getSnapshot());
            },
            { title: "Rename task", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
        actions.appendChild(
          this.button(
            "Later",
            "sns-icon-btn",
            "defer",
            () => this.runAsync(() => this.viewModel.deferToLater(slot.task.id)),
            { title: "Defer to Later", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
      }
      card.appendChild(actions);
      return card;
    }
    renderInlineAnchorForm(task) {
      const form = this.el("div", "sns-inline-form", void 0, {
        "data-role": "anchor-form",
        "data-task-id": task.id
      });
      const input = this.el("input", "sns-inline-input", void 0, {
        "data-role": "anchor-input",
        "data-task-id": task.id
      });
      input.type = "text";
      input.placeholder = "HH:MM";
      input.value = this.anchorDraft;
      const commit = () => {
        const value = input.value ?? "";
        this.anchoringTaskId = null;
        this.anchorDraft = "";
        this.activeFocusKey = null;
        this.runAsync(() => this.viewModel.anchorStone(task.id, value));
      };
      const cancel = () => {
        this.anchoringTaskId = null;
        this.anchorDraft = "";
        this.activeFocusKey = null;
        this.render(this.viewModel.getSnapshot());
      };
      input.addEventListener("input", () => {
        this.anchorDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          cancel();
        }
      });
      form.appendChild(input);
      form.appendChild(this.button("Set", "sns-btn sns-btn-primary", "anchor-confirm", commit));
      form.appendChild(this.button("\xD7", "sns-icon-btn", "anchor-cancel", cancel));
      if (this.activeFocusKey === `anchor:${task.id}`) {
        input.focus?.();
      }
      return form;
    }
    renderInlineRenameForm(task) {
      const form = this.el("div", "sns-inline-form", void 0, {
        "data-role": "rename-form",
        "data-task-id": task.id
      });
      const input = this.el("input", "sns-inline-input", void 0, {
        "data-role": "rename-input",
        "data-task-id": task.id
      });
      input.type = "text";
      input.value = this.renameDraft;
      const commit = () => {
        const value = input.value ?? "";
        this.renamingTaskId = null;
        this.renameDraft = "";
        this.activeFocusKey = null;
        this.runAsync(() => this.viewModel.renameTask(task.id, value));
      };
      const cancel = () => {
        this.renamingTaskId = null;
        this.renameDraft = "";
        this.activeFocusKey = null;
        this.render(this.viewModel.getSnapshot());
      };
      input.addEventListener("input", () => {
        this.renameDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          cancel();
        }
      });
      form.appendChild(input);
      form.appendChild(this.button("Save", "sns-btn sns-btn-primary", "rename-confirm", commit));
      form.appendChild(this.button("\xD7", "sns-icon-btn", "rename-cancel", cancel));
      if (this.activeFocusKey === `rename:${task.id}`) {
        input.focus?.();
      }
      return form;
    }
    renderGhostCard(slot) {
      const key = ghostKey(slot.ghost);
      const isMaterializing = this.materializingGhostKey === key;
      const card = this.el("div", "sns-slot-card is-ghost", void 0, {
        "data-slot-kind": "ghost",
        "data-ghost-key": key
      });
      const left = this.el("div", "sns-slot-main");
      left.appendChild(
        this.el("span", "sns-slot-time", `${slot.startFormatted} \u2013 ${slot.endFormatted}`, {
          "data-role": "slot-time"
        })
      );
      if (isMaterializing) {
        const form = this.el("div", "sns-inline-form", void 0, { "data-role": "ghost-form" });
        const input = this.el("input", "sns-inline-input", void 0, {
          "data-role": "ghost-input",
          "data-ghost-key": key
        });
        input.type = "text";
        input.placeholder = `Fill ${slot.durationMinutes}m gap...`;
        input.value = this.ghostDraft;
        const commit = () => {
          const title = (input.value ?? "").trim();
          if (title.length === 0) {
            return;
          }
          this.materializingGhostKey = null;
          this.ghostDraft = "";
          this.activeFocusKey = null;
          this.runAsync(() => this.viewModel.materializeGhost(slot.ghost, title));
        };
        const cancel = () => {
          this.materializingGhostKey = null;
          this.ghostDraft = "";
          this.activeFocusKey = null;
          this.render(this.viewModel.getSnapshot());
        };
        input.addEventListener("input", () => {
          this.ghostDraft = input.value ?? "";
        });
        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            commit();
          } else if (ev.key === "Escape") {
            ev.preventDefault();
            cancel();
          }
        });
        form.appendChild(input);
        form.appendChild(this.button("Create", "sns-btn sns-btn-primary", "ghost-confirm", commit));
        form.appendChild(this.button("\xD7", "sns-icon-btn", "ghost-cancel", cancel));
        left.appendChild(form);
        if (this.activeFocusKey === `ghost:${key}`) {
          input.focus?.();
        }
      } else {
        left.appendChild(
          this.el("span", "sns-ghost-label", `Ghost (${slot.durationMinutes}m) \u2014 click to fill`)
        );
        card.addEventListener("click", () => {
          if (this.disposed) {
            return;
          }
          this.materializingGhostKey = key;
          this.ghostDraft = "";
          this.anchoringTaskId = null;
          this.renamingTaskId = null;
          this.activeFocusKey = `ghost:${key}`;
          this.render(this.viewModel.getSnapshot());
        });
      }
      card.appendChild(left);
      card.appendChild(
        this.el("span", "sns-slot-duration", `${slot.durationMinutes}m`, {
          "data-role": "slot-duration"
        })
      );
      return card;
    }
    renderLaterDrawer(laterTasks) {
      const drawer = this.el("div", "sns-later-drawer", void 0, { "data-role": "later-drawer" });
      drawer.appendChild(
        this.el("div", "sns-section-label", `Later (${laterTasks.length})`)
      );
      if (laterTasks.length === 0) {
        drawer.appendChild(this.el("div", "sns-empty", "No deferred tasks."));
        return drawer;
      }
      const list = this.el("div", "sns-later-list");
      for (const task of laterTasks) {
        const row = this.el("div", "sns-later-item", void 0, { "data-task-id": task.id });
        row.appendChild(this.el("span", "sns-later-title", `${task.title} (${task.duration}m)`));
        const actions = this.el("div", "sns-slot-actions");
        actions.appendChild(
          this.button(
            "\u2192 Now",
            "sns-btn",
            "promote",
            () => this.runAsync(() => this.viewModel.promoteToNow(task.id)),
            { extraAttrs: { "data-task-id": task.id } }
          )
        );
        actions.appendChild(
          this.button(
            "\u2713",
            "sns-icon-btn",
            "done",
            () => this.runAsync(() => this.viewModel.setTaskStatus(task.id, "done")),
            { title: "Mark done", extraAttrs: { "data-task-id": task.id } }
          )
        );
        row.appendChild(actions);
        list.appendChild(row);
      }
      drawer.appendChild(list);
      return drawer;
    }
  };

  // src/demo/browser-vault.ts
  function normalizePath(path) {
    return path.replace(/^\/+|\/+$/g, "").replace(/\/+/g, "/");
  }
  function makeTFile(path) {
    const clean = normalizePath(path);
    const slashIdx = clean.lastIndexOf("/");
    const name = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
    const dotIdx = name.lastIndexOf(".");
    const extension = dotIdx === -1 ? "" : name.slice(dotIdx + 1);
    const basename = dotIdx === -1 ? name : name.slice(0, dotIdx);
    return { path: clean, name, extension, basename };
  }
  var BrowserMemoryVault = class {
    files = /* @__PURE__ */ new Map();
    folders = /* @__PURE__ */ new Set();
    eventListeners = /* @__PURE__ */ new Map();
    changeListeners = /* @__PURE__ */ new Set();
    nextEventId = 1;
    adapter;
    constructor() {
      this.adapter = {
        exists: async (normalizedPath) => {
          return this.files.has(normalizePath(normalizedPath));
        },
        read: async (normalizedPath) => {
          const clean = normalizePath(normalizedPath);
          const content = this.files.get(clean);
          if (content === void 0) {
            throw new Error(`File not found: ${clean}`);
          }
          return content;
        },
        write: async (normalizedPath, data) => {
          const clean = normalizePath(normalizedPath);
          this.ensureParentFolders(clean);
          this.files.set(clean, data);
          this.notifyChange();
        }
      };
    }
    onChange(listener) {
      this.changeListeners.add(listener);
      return () => {
        this.changeListeners.delete(listener);
      };
    }
    notifyChange() {
      for (const listener of this.changeListeners) {
        listener();
      }
    }
    emit(name, file, oldPath) {
      const map = this.eventListeners.get(name);
      if (!map) {
        return;
      }
      for (const listener of map.values()) {
        listener(file, oldPath);
      }
    }
    ensureParentFolders(filePath) {
      const parts = filePath.split("/");
      let current = "";
      for (let i = 0; i < parts.length - 1; i++) {
        current = current ? `${current}/${parts[i]}` : parts[i];
        this.folders.add(current);
      }
    }
    clear() {
      this.files.clear();
      this.folders.clear();
      this.notifyChange();
    }
    listAllFiles() {
      return [...this.files.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([path, content]) => {
        const slashIdx = path.lastIndexOf("/");
        const name = slashIdx === -1 ? path : path.slice(slashIdx + 1);
        return {
          path,
          name,
          content,
          isMeta: name.startsWith(".")
        };
      });
    }
    readRaw(path) {
      return this.files.get(normalizePath(path));
    }
    /**
     * Simulates an external edit (e.g., editing the `.md` file in Obsidian or Vim),
     * triggering Obsidian's `create` or `modify` Vault event.
     */
    async writeExternalFile(path, data) {
      const clean = normalizePath(path);
      const existed = this.files.has(clean);
      this.ensureParentFolders(clean);
      this.files.set(clean, data);
      const file = makeTFile(clean);
      this.emit(existed ? "modify" : "create", file);
      this.notifyChange();
      return file;
    }
    getMarkdownFiles() {
      const result = [];
      for (const path of this.files.keys()) {
        if (path.endsWith(".md")) {
          result.push(makeTFile(path));
        }
      }
      return result;
    }
    getAbstractFileByPath(path) {
      const clean = normalizePath(path);
      if (this.files.has(clean)) {
        return makeTFile(clean);
      }
      if (this.folders.has(clean)) {
        const slashIdx = clean.lastIndexOf("/");
        const name = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
        return { path: clean, name };
      }
      return null;
    }
    async read(file) {
      const clean = normalizePath(file.path);
      const content = this.files.get(clean);
      if (content === void 0) {
        throw new Error(`File not found: ${clean}`);
      }
      return content;
    }
    async create(path, data) {
      const clean = normalizePath(path);
      this.ensureParentFolders(clean);
      this.files.set(clean, data);
      const file = makeTFile(clean);
      this.emit("create", file);
      this.notifyChange();
      return file;
    }
    async modify(file, data) {
      const clean = normalizePath(file.path);
      this.files.set(clean, data);
      this.emit("modify", file);
      this.notifyChange();
    }
    async delete(file) {
      const clean = normalizePath(file.path);
      this.files.delete(clean);
      this.emit("delete", file);
      this.notifyChange();
    }
    async createFolder(path) {
      const clean = normalizePath(path);
      if (clean.length > 0) {
        this.folders.add(clean);
      }
    }
    on(name, callback) {
      let map = this.eventListeners.get(name);
      if (!map) {
        map = /* @__PURE__ */ new Map();
        this.eventListeners.set(name, map);
      }
      const id = this.nextEventId++;
      map.set(id, callback);
      return { id };
    }
    offref(ref) {
      if (typeof ref.id !== "number") {
        return;
      }
      for (const map of this.eventListeners.values()) {
        map.delete(ref.id);
      }
    }
  };

  // src/demo/scenarios.ts
  var DEMO_TASKS_FOLDER = "StreamAndStones";
  var DEMO_SCENARIOS = [
    {
      id: "showcase",
      label: "Stream & Stones Showcase",
      description: "Complete Agenda demo at 17:23: Liquid tasks, a 7m Ghost gap before an 18:00 [K\u0150] Stone meeting, a full stone jump, linked subtask rollup duration (20m + 2 subtasks = 50m), and a Later item.",
      initialClockIso: "2026-11-21T17:23:00",
      tasks: [
        {
          id: "2026-11-21-1701-a1b2-review-release-notes",
          title: "Review release notes",
          status: "todo",
          anchored: false,
          duration: 30,
          links: [],
          body: "# Review release notes\n\nCheck changelog highlights before publishing."
        },
        {
          id: "2026-11-21-1702-c3d4-team-sync-meeting",
          title: "Team sync meeting",
          status: "todo",
          anchored: true,
          due: "2026-11-21T18:00:00",
          duration: 30,
          links: [],
          body: "# Team sync meeting\n\nAnchored Stone at 18:00. Liquid tasks flow around this without splitting."
        },
        {
          id: "2026-11-21-1703-e5f6-ship-v1-announcement",
          title: "Ship v1 announcement",
          status: "todo",
          anchored: false,
          duration: 20,
          links: ["2026-11-21-1704-g7h8-record-demo-gif", "2026-11-21-1705-i9j0-verify-install-steps"],
          body: [
            "# Ship v1 announcement",
            "",
            "Parent task with two linked subtasks (BFS Rollup adds their todo durations automatically):",
            "- [[2026-11-21-1704-g7h8-record-demo-gif|Record demo GIF]]",
            "- [[2026-11-21-1705-i9j0-verify-install-steps|Verify install steps]]"
          ].join("\n")
        },
        {
          id: "2026-11-21-1704-g7h8-record-demo-gif",
          title: "Record demo GIF",
          status: "todo",
          anchored: false,
          duration: 15,
          links: [],
          body: "# Record demo GIF\n\nSubtask linked from Ship v1 announcement (+15m rollup)."
        },
        {
          id: "2026-11-21-1705-i9j0-verify-install-steps",
          title: "Verify install steps",
          status: "todo",
          anchored: false,
          duration: 15,
          links: [],
          body: "# Verify install steps\n\nSubtask linked from Ship v1 announcement (+15m rollup)."
        },
        {
          id: "2026-11-21-1706-k1l2-clean-up-backlog",
          title: "Clean up backlog ideas",
          status: "todo",
          anchored: false,
          duration: 25,
          links: [],
          body: "# Clean up backlog ideas\n\nDeferred to Later \u2014 still stored in the exact same flat folder."
        }
      ],
      meta: {
        version: 1,
        phase: "agenda",
        triageQueue: [],
        nowOrder: [
          "2026-11-21-1701-a1b2-review-release-notes",
          "2026-11-21-1702-c3d4-team-sync-meeting",
          "2026-11-21-1703-e5f6-ship-v1-announcement"
        ],
        laterOrder: [
          "2026-11-21-1706-k1l2-clean-up-backlog",
          "2026-11-21-1704-g7h8-record-demo-gif",
          "2026-11-21-1705-i9j0-verify-install-steps"
        ]
      }
    },
    {
      id: "triage",
      label: "Swipe Triage Queue",
      description: "4 freshly captured thoughts waiting in Phase 2 Triage. Drag cards left (Later) or right (Now), or use the buttons.",
      initialClockIso: "2026-11-21T17:23:00",
      tasks: [
        {
          id: "2026-11-21-1710-t1a1-finish-slides",
          title: "Finish demo slides for tomorrow",
          status: "todo",
          anchored: false,
          duration: 30,
          links: [],
          body: "# Finish demo slides for tomorrow"
        },
        {
          id: "2026-11-21-1711-t2b2-buy-coffee-beans",
          title: "Buy espresso coffee beans",
          status: "todo",
          anchored: false,
          duration: 15,
          links: [],
          body: "# Buy espresso coffee beans"
        },
        {
          id: "2026-11-21-1712-t3c3-reply-to-alex",
          title: "Reply to Alex about plugin feedback",
          status: "todo",
          anchored: false,
          duration: 10,
          links: [],
          body: "# Reply to Alex about plugin feedback"
        },
        {
          id: "2026-11-21-1713-t4d4-plan-weekend-hike",
          title: "Plan weekend hike route",
          status: "todo",
          anchored: false,
          duration: 20,
          links: [],
          body: "# Plan weekend hike route"
        }
      ],
      meta: {
        version: 1,
        phase: "triage",
        triageQueue: [
          "2026-11-21-1710-t1a1-finish-slides",
          "2026-11-21-1711-t2b2-buy-coffee-beans",
          "2026-11-21-1712-t3c3-reply-to-alex",
          "2026-11-21-1713-t4d4-plan-weekend-hike"
        ],
        nowOrder: [],
        laterOrder: []
      }
    },
    {
      id: "collision",
      label: "Present-Time & Stone Collision",
      description: "Shows a past-due Stone (17:10) pushed forward by Present Time (17:23), colliding with and pushing a second Stone (17:35), followed by a liquid task.",
      initialClockIso: "2026-11-21T17:23:00",
      tasks: [
        {
          id: "2026-11-21-1700-p1a1-overdue-standup",
          title: "Overdue standup (due 17:10)",
          status: "todo",
          anchored: true,
          due: "2026-11-21T17:10:00",
          duration: 20,
          links: [],
          body: "# Overdue standup (due 17:10)\n\nBecause current time is 17:23, Present-Time Primacy pushes this Stone to 17:23\u201317:43."
        },
        {
          id: "2026-11-21-1701-p2b2-client-call",
          title: "Client check-in (due 17:35)",
          status: "todo",
          anchored: true,
          due: "2026-11-21T17:35:00",
          duration: 15,
          links: [],
          body: "# Client check-in (due 17:35)\n\nPushed to 17:43\u201317:58 by Stone-Stone collision."
        },
        {
          id: "2026-11-21-1702-p3c3-send-summary-email",
          title: "Send summary email",
          status: "todo",
          anchored: false,
          duration: 15,
          links: [],
          body: "# Send summary email\n\nFlows cleanly right after the two colliding Stones."
        }
      ],
      meta: {
        version: 1,
        phase: "agenda",
        triageQueue: [],
        nowOrder: [
          "2026-11-21-1700-p1a1-overdue-standup",
          "2026-11-21-1701-p2b2-client-call",
          "2026-11-21-1702-p3c3-send-summary-email"
        ],
        laterOrder: []
      }
    },
    {
      id: "fresh",
      label: "Fresh Brain Dump",
      description: "Start from zero in Phase 1 Brain Dump. Type one thought per line and watch flat .md files appear immediately.",
      initialClockIso: "2026-11-21T17:23:00",
      tasks: [],
      meta: {
        version: 1,
        phase: "dump",
        triageQueue: [],
        nowOrder: [],
        laterOrder: []
      }
    }
  ];
  function getDemoScenario(id) {
    return DEMO_SCENARIOS.find((s) => s.id === id) ?? DEMO_SCENARIOS[0];
  }
  async function seedBrowserVault(vault, scenario, tasksFolder = DEMO_TASKS_FOLDER) {
    vault.clear();
    await vault.createFolder(tasksFolder);
    for (const task of scenario.tasks) {
      const path = joinVaultPath(tasksFolder, `${task.id}.md`);
      await vault.create(path, serializeTaskMarkdown(task));
    }
    const metaPath = joinVaultPath(tasksFolder, OBSIDIAN_META_FILENAME);
    await vault.adapter.write(metaPath, JSON.stringify(scenario.meta, null, 2) + "\n");
  }

  // src/demo/app.ts
  function parseLocalIso(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(iso.trim());
    if (!match) {
      return new Date(2026, 10, 21, 17, 23, 0, 0);
    }
    return new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      Number(match[6] ?? "0"),
      0
    );
  }
  async function bootstrap() {
    const params = new URLSearchParams(window.location.search);
    const initialScenarioParam = params.get("scenario") ?? "showcase";
    const initialTheme = params.get("theme") === "light" ? "light" : "dark";
    const initialBanner = params.get("banner");
    document.documentElement.dataset.theme = initialTheme;
    const pluginMount = document.getElementById("sns-plugin-mount");
    const scenarioSelect = document.getElementById("demo-scenario-select");
    const scenarioDesc = document.getElementById("demo-scenario-desc");
    const clockReadout = document.getElementById("demo-clock-readout");
    const fileListEl = document.getElementById("vault-file-list");
    const fileCountEl = document.getElementById("vault-file-count");
    const fileEditorEl = document.getElementById("vault-file-editor");
    const fileSelectedPathEl = document.getElementById("vault-selected-path");
    const saveExternalBtn = document.getElementById("vault-save-external");
    const externalStatusEl = document.getElementById("vault-external-status");
    const bannerEl = document.getElementById("demo-caption-banner");
    const themeBtn = document.getElementById("demo-theme-btn");
    if (!pluginMount) {
      throw new Error("Missing #sns-plugin-mount element");
    }
    const vault = new BrowserMemoryVault();
    let simulatedNow = parseLocalIso(getDemoScenario(initialScenarioParam).initialClockIso);
    let liveClockTimer = null;
    let currentScenarioId = getDemoScenario(initialScenarioParam).id;
    let selectedFilePath = null;
    let repo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
    let viewModel;
    let syncController = null;
    let renderer = null;
    const setBanner = (text) => {
      if (!bannerEl) {
        return;
      }
      if (!text) {
        bannerEl.hidden = true;
        bannerEl.textContent = "";
      } else {
        bannerEl.hidden = false;
        bannerEl.textContent = text;
      }
    };
    setBanner(initialBanner);
    const updateClockReadout = () => {
      if (clockReadout) {
        clockReadout.textContent = `${formatHHMM(simulatedNow)}${liveClockTimer !== null ? " (live)" : " (sim)"}`;
      }
    };
    const renderVaultInspector = () => {
      const entries = vault.listAllFiles();
      const mdEntries = entries.filter((e) => !e.isMeta);
      if (fileCountEl) {
        fileCountEl.textContent = `${mdEntries.length} flat .md file${mdEntries.length === 1 ? "" : "s"} \xB7 0 subfolders`;
      }
      if (!selectedFilePath || !entries.some((e) => e.path === selectedFilePath) || selectedFilePath.endsWith(".json") && mdEntries.length > 0) {
        selectedFilePath = mdEntries[mdEntries.length - 1]?.path ?? entries[0]?.path ?? null;
      }
      if (fileListEl) {
        fileListEl.innerHTML = "";
        if (entries.length === 0) {
          const empty = document.createElement("div");
          empty.className = "vault-empty";
          empty.textContent = "No files yet. Capture a thought in Phase 1 Brain Dump!";
          fileListEl.appendChild(empty);
        } else {
          for (const entry of entries) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `vault-file-item${entry.path === selectedFilePath ? " is-selected" : ""}${entry.isMeta ? " is-meta" : ""}`;
            btn.textContent = entry.name;
            btn.title = entry.path;
            btn.addEventListener("click", () => {
              selectedFilePath = entry.path;
              renderVaultInspector();
            });
            fileListEl.appendChild(btn);
          }
        }
      }
      if (fileSelectedPathEl) {
        fileSelectedPathEl.textContent = selectedFilePath ?? "No file selected";
      }
      if (fileEditorEl) {
        const content = selectedFilePath ? vault.readRaw(selectedFilePath) ?? "" : "";
        fileEditorEl.value = content;
        fileEditorEl.disabled = !selectedFilePath;
      }
      if (saveExternalBtn) {
        saveExternalBtn.disabled = !selectedFilePath;
      }
    };
    vault.onChange(() => {
      renderVaultInspector();
    });
    const loadScenario = async (id) => {
      const scenario = getDemoScenario(id);
      currentScenarioId = scenario.id;
      simulatedNow = parseLocalIso(scenario.initialClockIso);
      if (liveClockTimer !== null) {
        window.clearInterval(liveClockTimer);
        liveClockTimer = null;
      }
      syncController?.dispose();
      await seedBrowserVault(vault, scenario, DEMO_TASKS_FOLDER);
      repo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
      const { engine, warnings } = await PersistentEngine.open(repo);
      viewModel = new ObsidianViewModel(engine, {
        nowFn: () => simulatedNow,
        initialWarnings: warnings
      });
      if (!renderer) {
        renderer = new StreamAndStonesViewRenderer(
          pluginMount,
          document,
          viewModel,
          {
            onOpenTask: (taskId) => {
              selectedFilePath = repo.getTaskPath(taskId);
              renderVaultInspector();
            }
          }
        );
      } else {
        renderer.rebindViewModel(viewModel);
        renderer.updateOptions({
          onOpenTask: (taskId) => {
            selectedFilePath = repo.getTaskPath(taskId);
            renderVaultInspector();
          }
        });
      }
      syncController = new VaultSyncController(vault, repo, viewModel, { debounceMs: 80 });
      syncController.start();
      if (scenarioSelect) {
        scenarioSelect.value = scenario.id;
      }
      if (scenarioDesc) {
        scenarioDesc.textContent = scenario.description;
      }
      selectedFilePath = null;
      updateClockReadout();
      renderVaultInspector();
    };
    if (scenarioSelect) {
      scenarioSelect.innerHTML = "";
      for (const sc of DEMO_SCENARIOS) {
        const opt = document.createElement("option");
        opt.value = sc.id;
        opt.textContent = sc.label;
        scenarioSelect.appendChild(opt);
      }
      scenarioSelect.addEventListener("change", () => {
        void loadScenario(scenarioSelect.value);
      });
    }
    const advanceMinutes = (delta) => {
      if (liveClockTimer !== null) {
        window.clearInterval(liveClockTimer);
        liveClockTimer = null;
      }
      simulatedNow = new Date(simulatedNow.getTime() + delta * 6e4);
      updateClockReadout();
      viewModel.tick();
    };
    document.getElementById("clock-minus-5")?.addEventListener("click", () => advanceMinutes(-5));
    document.getElementById("clock-plus-1")?.addEventListener("click", () => advanceMinutes(1));
    document.getElementById("clock-plus-5")?.addEventListener("click", () => advanceMinutes(5));
    document.getElementById("clock-plus-15")?.addEventListener("click", () => advanceMinutes(15));
    document.getElementById("clock-live")?.addEventListener("click", () => {
      if (liveClockTimer !== null) {
        window.clearInterval(liveClockTimer);
        liveClockTimer = null;
      } else {
        simulatedNow = /* @__PURE__ */ new Date();
        liveClockTimer = window.setInterval(() => {
          simulatedNow = /* @__PURE__ */ new Date();
          updateClockReadout();
          viewModel.tick();
        }, 5e3);
      }
      updateClockReadout();
      viewModel.tick();
    });
    document.getElementById("demo-reset-btn")?.addEventListener("click", () => {
      void loadScenario(currentScenarioId);
    });
    themeBtn?.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      themeBtn.textContent = next === "light" ? "Dark Theme" : "Light Theme";
    });
    saveExternalBtn?.addEventListener("click", async () => {
      if (!selectedFilePath || !fileEditorEl) {
        return;
      }
      await vault.writeExternalFile(selectedFilePath, fileEditorEl.value);
      if (externalStatusEl) {
        externalStatusEl.textContent = `Saved external edit to ${selectedFilePath} \u2014 VaultSync auto-reloaded!`;
      }
    });
    await loadScenario(currentScenarioId);
    const clockParam = params.get("clock");
    if (clockParam) {
      simulatedNow = parseLocalIso(clockParam);
      updateClockReadout();
      viewModel.tick();
    }
    const selectParam = params.get("selectFile");
    if (selectParam) {
      selectedFilePath = selectParam;
      renderVaultInspector();
    }
    window.__SNS_DEMO__ = {
      loadScenario,
      setClockIso: (iso) => {
        simulatedNow = parseLocalIso(iso);
        updateClockReadout();
        viewModel.tick();
      },
      advanceMinutes,
      setTheme: (theme) => {
        document.documentElement.dataset.theme = theme;
      },
      selectFile: (path) => {
        selectedFilePath = path;
        renderVaultInspector();
      },
      setBanner,
      getViewModel: () => viewModel,
      getVault: () => vault
    };
  }
  void bootstrap();
})();
