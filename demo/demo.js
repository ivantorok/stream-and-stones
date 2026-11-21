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
  function formatLocalIsoDateTime(date) {
    return `${formatLocalIsoDate(date)}T${formatHHMM(date)}:00`;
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
     * Inserts a new thought at an explicit contextual position (e.g. next in Triage,
     * directly below the cursor in Agenda, or below the selected item in Later).
     */
    insertThought(rawTitle, placement, timestamp = /* @__PURE__ */ new Date()) {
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
      if (placement.target === "triage-next") {
        if (next.triageQueue.length === 0) {
          next.triageQueue.push(id);
        } else {
          next.triageQueue.splice(1, 0, id);
        }
      } else if (placement.target === "triage-end") {
        next.triageQueue.push(id);
      } else if (placement.target === "now-after") {
        if (placement.afterTaskId) {
          const idx = next.nowOrder.indexOf(placement.afterTaskId);
          if (idx !== -1) {
            next.nowOrder.splice(idx + 1, 0, id);
          } else {
            next.nowOrder.push(id);
          }
        } else if (placement.beforeTaskId) {
          const idx = next.nowOrder.indexOf(placement.beforeTaskId);
          if (idx !== -1) {
            next.nowOrder.splice(idx, 0, id);
          } else {
            next.nowOrder.push(id);
          }
        } else {
          next.nowOrder.push(id);
        }
      } else {
        if (placement.afterTaskId) {
          const idx = next.laterOrder.indexOf(placement.afterTaskId);
          if (idx !== -1) {
            next.laterOrder.splice(idx + 1, 0, id);
          } else {
            next.laterOrder.push(id);
          }
        } else {
          next.laterOrder.push(id);
        }
      }
      this.commit(next);
      return task;
    }
    /**
     * Quick-adds a new thought contextually (defaults to next in the Triage queue).
     */
    appendThought(rawTitle, timestamp = /* @__PURE__ */ new Date(), placement = { target: "triage-next" }) {
      return this.insertThought(rawTitle, placement, timestamp);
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
     * Anchors a task as a Stone at its current calculated position on the Agenda timeline
     * (`slot.start`, preserving the full calendar date across midnight rollovers) — never `now()`.
     */
    anchorAtCurrentPosition(taskId, currentTime) {
      const existing = this.current.tasks[taskId];
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const slots = this.getTimeline(currentTime);
      const slot = slots.find((s) => s.kind === "task" && s.task.id === taskId);
      if (!slot || slot.kind !== "task") {
        throw new Error(`Task "${taskId}" is not on the active Agenda timeline.`);
      }
      const dueIso = formatLocalIsoDateTime(slot.start);
      return this.setAnchored(taskId, true, dueIso);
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

  // src/adapters/persistent-engine.ts
  function areStringArraysEqual(a, b) {
    return a.length === b.length && a.every((item, idx) => item === b[idx]);
  }
  function areEngineStatesEqual(a, b) {
    if (a.phase !== b.phase || !areStringArraysEqual(a.triageQueue, b.triageQueue) || !areStringArraysEqual(a.nowOrder, b.nowOrder) || !areStringArraysEqual(a.laterOrder, b.laterOrder)) {
      return false;
    }
    const aIds = Object.keys(a.tasks);
    const bIds = Object.keys(b.tasks);
    if (aIds.length !== bIds.length) {
      return false;
    }
    return diffModifiedTasks(a, b).length === 0 && diffRemovedTaskIds(a, b).length === 0;
  }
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
      const prevState = this._machine.state;
      const [{ tasks, warnings }, meta] = await Promise.all([
        this.repository.loadTasks(),
        this.repository.loadWorkspaceMeta()
      ]);
      const nextMachine = CoreStateMachine.fromStorage(tasks, meta, this.machineOptions);
      const changed = !areEngineStatesEqual(prevState, nextMachine.state);
      if (changed) {
        this._machine = nextMachine;
      }
      return { state: this._machine.state, warnings, changed };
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
    async insertThought(rawTitle, placement, timestamp = /* @__PURE__ */ new Date()) {
      return this.run(() => this.machine.insertThought(rawTitle, placement, timestamp));
    }
    async appendThought(rawTitle, timestamp = /* @__PURE__ */ new Date(), placement = { target: "triage-next" }) {
      return this.run(() => this.machine.appendThought(rawTitle, timestamp, placement));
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
    async anchorAtCurrentPosition(taskId, currentTime) {
      return this.run(() => this.machine.anchorAtCurrentPosition(taskId, currentTime));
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
  var READ_CONCURRENCY = 16;
  var ObsidianVaultRepository = class {
    constructor(vault, tasksFolder) {
      this.vault = vault;
      this.tasksFolder = normalizeVaultFolder(tasksFolder);
    }
    vault;
    tasksFolder;
    idToPath = /* @__PURE__ */ new Map();
    activeWrites = /* @__PURE__ */ new Set();
    parsedCache = /* @__PURE__ */ new Map();
    readFileFast(file) {
      return this.vault.cachedRead ? this.vault.cachedRead(file) : this.vault.read(file);
    }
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
      const livePaths = /* @__PURE__ */ new Set();
      for (const file of files) {
        livePaths.add(file.path);
      }
      for (const cachedPath of this.parsedCache.keys()) {
        if (!livePaths.has(cachedPath)) {
          this.parsedCache.delete(cachedPath);
        }
      }
      for (let offset = 0; offset < files.length; offset += READ_CONCURRENCY) {
        const batch = files.slice(offset, offset + READ_CONCURRENCY);
        const batchResults = await Promise.all(
          batch.map(async (file) => {
            try {
              const content = await this.readFileFast(file);
              const cached = this.parsedCache.get(file.path);
              if (cached && cached.raw === content) {
                return { task: cached.task, path: file.path };
              }
              const task = parseTaskMarkdown(content);
              this.parsedCache.set(file.path, { raw: content, task });
              return { task, path: file.path };
            } catch (err) {
              this.parsedCache.delete(file.path);
              const message = err instanceof Error ? err.message : String(err);
              return { warning: `Skipped "${file.path}": ${message}`, path: file.path };
            }
          })
        );
        for (const result of batchResults) {
          if (result.task) {
            this.idToPath.set(result.task.id, result.path);
            tasks.push(result.task);
          } else if (result.warning) {
            warnings.push(result.warning);
          }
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
      this.parsedCache.set(targetPath, { raw: markdown, task });
    }
    async deleteTask(taskId) {
      const targetPath = this.getTaskPath(taskId);
      this.idToPath.delete(taskId);
      this.parsedCache.delete(targetPath);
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
    lastEmittedMinuteMs = null;
    lastEmittedState = null;
    subscribe(listener) {
      this.listeners.add(listener);
      const snapshot = this.getSnapshot();
      this.lastEmittedMinuteMs = snapshot.now.getTime();
      this.lastEmittedState = this.engine.state;
      listener(snapshot);
      return () => {
        this.listeners.delete(listener);
      };
    }
    emit() {
      const snapshot = this.getSnapshot();
      this.lastEmittedMinuteMs = snapshot.now.getTime();
      this.lastEmittedState = this.engine.state;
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
        const linkedTodoCount = slot.task.links.length > 0 ? getReachableTodoDescendants(slot.task.id, taskMap).length : 0;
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
    /**
     * Triggers a timeline recalculation for present-time primacy ticks.
     * Skips redundant work when the floored minute and engine state are unchanged,
     * eliminating ~92% of idle CPU/DOM churn on mobile and desktop.
     */
    tick() {
      const minuteMs = this.getNow().getTime();
      if (minuteMs === this.lastEmittedMinuteMs && this.engine.state === this.lastEmittedState) {
        return;
      }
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
    async appendThought(rawTitle, placement = { target: "triage-next" }) {
      const trimmed = rawTitle.trim();
      if (trimmed.length === 0) {
        return null;
      }
      const task = await this.engine.insertThought(trimmed, placement, this.nowFn());
      if (placement.target === "now-after") {
        this.setStatus(`Added "${task.title}" to Agenda.`);
      } else if (placement.target === "later-after") {
        this.setStatus(`Added "${task.title}" to Later.`);
      } else if (placement.target === "triage-next") {
        this.setStatus(`Added "${task.title}" next in Triage.`);
      } else {
        this.setStatus(`Appended "${task.title}" to Triage.`);
      }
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
    async anchorStoneAtCurrentPosition(taskId) {
      try {
        await this.engine.anchorAtCurrentPosition(taskId, this.getNow());
        const updated = this.engine.state.tasks[taskId];
        const title = updated?.title ?? taskId;
        const hhmm = updated?.due ? updated.due.slice(11, 16) : "";
        this.setStatus(`Anchored "${title}" as Stone at ${hhmm}.`);
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        throw err;
      }
      this.emit();
    }
    async anchorStone(taskId, rawDueInput, referenceDate) {
      try {
        const now = this.getNow();
        let refDate = referenceDate;
        if (!refDate) {
          const slot = this.engine.getTimeline(now).find((s) => s.kind === "task" && s.task.id === taskId);
          refDate = slot?.kind === "task" ? slot.start : now;
        }
        const dueIso = parseDueInput(rawDueInput, refDate);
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
    async reloadFromVault(options = {}) {
      const prevWarnings = this.warnings;
      const { warnings, changed } = await this.engine.reload();
      this.warnings = warnings;
      const warningsChanged = warnings.length !== prevWarnings.length || warnings.some((w, idx) => w !== prevWarnings[idx]);
      if (options.silentIfUnchanged && !changed && !warningsChanged) {
        return;
      }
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
          void this.viewModel.reloadFromVault({ silentIfUnchanged: true });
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
  function deleteLastWord(text) {
    return text.replace(/\s*\S+\s*$/, "");
  }
  function clearElement(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }
  function ghostKey(ghost) {
    return `${ghost.beforeStoneTaskId}:${ghost.beforeLiquidTaskId ?? ""}`;
  }
  function slotKey(slot) {
    return slot.kind === "task" ? `task:${slot.task.id}` : `ghost:${ghostKey(slot.ghost)}`;
  }
  function formatDurationBadge(slot) {
    if (slot.linkedTodoCount > 0 && slot.rollupDurationMinutes !== slot.ownDurationMinutes) {
      return `${slot.rollupDurationMinutes}m (${slot.ownDurationMinutes}m + ${slot.linkedTodoCount})`;
    }
    return `${slot.rollupDurationMinutes}m`;
  }
  function isEditableTarget(target) {
    if (!target) {
      return false;
    }
    const tag = target.tagName.toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }
  var PHASE_ORDER = ["dump", "triage", "agenda"];
  function getAltPhaseShortcut(ev) {
    if (!ev.altKey || ev.ctrlKey || ev.metaKey) {
      return null;
    }
    if (ev.key === "1" || ev.code === "Digit1") {
      return "dump";
    }
    if (ev.key === "2" || ev.code === "Digit2") {
      return "triage";
    }
    if (ev.key === "3" || ev.code === "Digit3") {
      return "agenda";
    }
    return null;
  }
  var StreamAndStonesViewRenderer = class {
    constructor(container, doc, viewModel, options = {}) {
      this.container = container;
      this.doc = doc;
      this.viewModel = viewModel;
      this.swipeThresholdPx = options.swipeThresholdPx ?? DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx;
      this.onOpenTask = options.onOpenTask;
      this.container.addEventListener("keydown", this.boundKeyDown);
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
    hasRenderedOnce = false;
    // Local transient UI state preserved across ViewModel ticks/updates
    selectedIndex = 0;
    selectedSlotKey = null;
    laterDrawerOpen = false;
    laterSelectedIndex = 0;
    helpOpen = false;
    appendOpen = false;
    searchOpen = false;
    dumpDraft = "";
    dumpNormalMode = false;
    appendDraft = "";
    appendPlacement = { target: "triage-next" };
    appendPlaceholder = "Add next in Triage\u2026";
    searchDraft = "";
    searchQuery = "";
    anchoringTaskId = null;
    anchorDraft = "";
    anchoringReferenceDate = null;
    renamingTaskId = null;
    renameDraft = "";
    materializingGhostKey = null;
    ghostDraft = "";
    pendingFocusTarget = null;
    // Live DOM references for zero-rebuild in-place selection, clock/dump updates & drag-safe rendering
    rootEl = null;
    clockEl = null;
    dumpPromptEl = null;
    dumpInputEl = null;
    dumpCountEl = null;
    footerStatusEl = null;
    triageTabEl = null;
    triageCountBadgeEl = null;
    laterToggleBtnEl = null;
    undoBtnEl = null;
    redoBtnEl = null;
    activeInlineInputEl = null;
    slotCardEls = [];
    slotTimeEls = [];
    renderedSlotKeys = [];
    renderedSlotDurations = [];
    laterItemEls = [];
    keyhintsEl = null;
    lastRenderedPhase = null;
    lastRenderedState = null;
    lastRenderedLaterOpen = false;
    lastRenderedHelpOpen = false;
    isDraggingCard = false;
    swipeRafId = null;
    deferredSnapshot = null;
    boundKeyDown = (ev) => {
      this.handleKeyDown(ev);
    };
    updateOptions(options) {
      if (options.swipeThresholdPx !== void 0) {
        this.swipeThresholdPx = options.swipeThresholdPx;
      }
      if ("onOpenTask" in options) {
        this.onOpenTask = options.onOpenTask;
      }
    }
    resetDomRefs() {
      this.rootEl = null;
      this.clockEl = null;
      this.dumpPromptEl = null;
      this.dumpInputEl = null;
      this.dumpCountEl = null;
      this.footerStatusEl = null;
      this.triageTabEl = null;
      this.triageCountBadgeEl = null;
      this.laterToggleBtnEl = null;
      this.undoBtnEl = null;
      this.redoBtnEl = null;
      this.activeInlineInputEl = null;
      this.slotCardEls = [];
      this.slotTimeEls = [];
      this.renderedSlotKeys = [];
      this.renderedSlotDurations = [];
      this.laterItemEls = [];
      this.keyhintsEl = null;
      this.lastRenderedPhase = null;
      this.lastRenderedState = null;
      this.lastRenderedLaterOpen = false;
      this.lastRenderedHelpOpen = false;
    }
    /**
     * Focuses the primary interactive element for the current phase (the Brain Dump input,
     * an open inline editor, or the keyboard-navigable root container).
     */
    focusPrimary() {
      if (this.disposed) {
        return;
      }
      if (this.activeInlineInputEl && this.activeInlineInputEl.isConnected !== false) {
        this.activeInlineInputEl.focus?.();
        return;
      }
      if (this.lastRenderedPhase === "dump" && !this.dumpNormalMode && !this.helpOpen && !this.laterDrawerOpen && this.dumpInputEl && this.dumpInputEl.isConnected !== false) {
        this.dumpInputEl.focus?.();
        return;
      }
      this.rootEl?.focus?.();
    }
    switchToPhase(phase) {
      this.laterDrawerOpen = false;
      this.clearInlineEditors();
      this.dumpNormalMode = false;
      this.pendingFocusTarget = phase === "dump" ? "dump" : "root";
      this.runAsync(() => this.viewModel.setPhase(phase));
    }
    cyclePhase(currentPhase, direction) {
      const idx = PHASE_ORDER.indexOf(currentPhase);
      const next = PHASE_ORDER[(idx + direction + PHASE_ORDER.length) % PHASE_ORDER.length];
      this.switchToPhase(next);
    }
    setDumpNormalMode(normal, snapshot) {
      this.dumpNormalMode = normal;
      if (!normal) {
        this.pendingFocusTarget = null;
      }
      if (this.dumpPromptEl) {
        this.dumpPromptEl.classList.toggle("is-normal", normal);
        this.dumpPromptEl.setAttribute("data-dump-mode", normal ? "normal" : "insert");
      }
      this.refreshKeyhintsInPlace(snapshot);
    }
    hasOpenInlineEditor() {
      return Boolean(
        this.appendOpen || this.searchOpen || this.anchoringTaskId || this.renamingTaskId || this.materializingGhostKey
      );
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
      this.clearInlineEditors();
      this.resetDomRefs();
      this.searchQuery = "";
      this.selectedIndex = 0;
      this.selectedSlotKey = null;
      this.laterSelectedIndex = 0;
      this.isDraggingCard = false;
      this.deferredSnapshot = null;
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
      this.isDraggingCard = false;
      if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(this.swipeRafId);
        this.swipeRafId = null;
      }
      this.deferredSnapshot = null;
      this.resetDomRefs();
      this.container.removeEventListener("keydown", this.boundKeyDown);
      if (this.unsubscribe) {
        this.unsubscribe();
        this.unsubscribe = null;
      }
      clearElement(this.container);
    }
    clearInlineEditors() {
      this.anchoringTaskId = null;
      this.anchorDraft = "";
      this.anchoringReferenceDate = null;
      this.renamingTaskId = null;
      this.renameDraft = "";
      this.materializingGhostKey = null;
      this.ghostDraft = "";
      this.appendOpen = false;
      this.appendDraft = "";
      this.searchOpen = false;
      this.searchDraft = "";
      this.activeInlineInputEl = null;
    }
    runAsync(operation) {
      void operation().catch(() => {
      });
    }
    syncSelection(snapshot) {
      const timeline = snapshot.timeline;
      if (timeline.length === 0) {
        this.selectedIndex = 0;
        this.selectedSlotKey = null;
      } else {
        if (this.selectedSlotKey) {
          const matchIdx = timeline.findIndex((s) => slotKey(s) === this.selectedSlotKey);
          if (matchIdx !== -1) {
            this.selectedIndex = matchIdx;
          }
        }
        this.selectedIndex = Math.max(0, Math.min(timeline.length - 1, this.selectedIndex));
        this.selectedSlotKey = slotKey(timeline[this.selectedIndex]);
      }
      if (snapshot.laterTasks.length === 0) {
        this.laterSelectedIndex = 0;
      } else {
        this.laterSelectedIndex = Math.max(
          0,
          Math.min(snapshot.laterTasks.length - 1, this.laterSelectedIndex)
        );
      }
    }
    refreshKeyhintsInPlace(snapshot) {
      if (!this.keyhintsEl) {
        return;
      }
      clearElement(this.keyhintsEl);
      for (const item of this.getContextualHints(snapshot)) {
        const pair = this.el("span", "sns-keyhint");
        pair.appendChild(this.el("kbd", "sns-kbd", item.key));
        pair.appendChild(this.el("span", void 0, item.label));
        this.keyhintsEl.appendChild(pair);
      }
    }
    selectSlotAt(index, snapshot) {
      if (snapshot.timeline.length === 0) {
        return;
      }
      const prev = this.selectedIndex;
      const clamped = Math.max(0, Math.min(snapshot.timeline.length - 1, index));
      this.selectedIndex = clamped;
      this.selectedSlotKey = slotKey(snapshot.timeline[clamped]);
      if (!this.laterDrawerOpen && this.slotCardEls.length === snapshot.timeline.length && this.slotCardEls[clamped]) {
        if (prev !== clamped && this.slotCardEls[prev]) {
          this.slotCardEls[prev].classList.remove("is-selected");
          this.slotCardEls[prev].setAttribute("data-selected", "false");
        }
        const nextCard = this.slotCardEls[clamped];
        nextCard.classList.add("is-selected");
        nextCard.setAttribute("data-selected", "true");
        nextCard.scrollIntoView?.({ block: "nearest" });
        this.refreshKeyhintsInPlace(snapshot);
        this.rootEl?.focus?.();
        return;
      }
      this.pendingFocusTarget = "root";
      this.render(snapshot);
    }
    selectLaterAt(index, snapshot) {
      if (snapshot.laterTasks.length === 0) {
        return;
      }
      const prev = this.laterSelectedIndex;
      const clamped = Math.max(0, Math.min(snapshot.laterTasks.length - 1, index));
      this.laterSelectedIndex = clamped;
      if (this.laterItemEls.length === snapshot.laterTasks.length && this.laterItemEls[clamped]) {
        if (prev !== clamped && this.laterItemEls[prev]) {
          this.laterItemEls[prev].classList.remove("is-selected");
          this.laterItemEls[prev].setAttribute("data-selected", "false");
        }
        const nextRow = this.laterItemEls[clamped];
        nextRow.classList.add("is-selected");
        nextRow.setAttribute("data-selected", "true");
        nextRow.scrollIntoView?.({ block: "nearest" });
        this.rootEl?.focus?.();
        return;
      }
      this.pendingFocusTarget = "root";
      this.render(snapshot);
    }
    openSearchEditor() {
      this.clearInlineEditors();
      this.searchOpen = true;
      this.searchDraft = this.searchQuery;
      this.pendingFocusTarget = "search";
      this.render(this.viewModel.getSnapshot());
    }
    findSearchMatches(snapshot, query) {
      const needle = query.trim().toLowerCase();
      if (needle.length === 0) {
        return [];
      }
      const matches = [];
      if (this.laterDrawerOpen) {
        for (let i = 0; i < snapshot.laterTasks.length; i++) {
          if (snapshot.laterTasks[i].title.toLowerCase().includes(needle)) {
            matches.push(i);
          }
        }
        return matches;
      }
      for (let i = 0; i < snapshot.timeline.length; i++) {
        const slot = snapshot.timeline[i];
        if (slot.kind === "task" && slot.task.title.toLowerCase().includes(needle)) {
          matches.push(i);
        } else if (slot.kind === "ghost" && "ghost gap".includes(needle)) {
          matches.push(i);
        }
      }
      return matches;
    }
    jumpToSearchMatch(snapshot, direction, includeCurrent = false) {
      const matches = this.findSearchMatches(snapshot, this.searchQuery);
      if (matches.length === 0) {
        return;
      }
      const current = this.laterDrawerOpen ? this.laterSelectedIndex : this.selectedIndex;
      let target;
      if (direction === 1) {
        target = matches.find((idx) => includeCurrent ? idx >= current : idx > current) ?? matches[0];
      } else {
        let prev;
        for (let i = matches.length - 1; i >= 0; i--) {
          if (includeCurrent ? matches[i] <= current : matches[i] < current) {
            prev = matches[i];
            break;
          }
        }
        target = prev ?? matches[matches.length - 1];
      }
      if (this.laterDrawerOpen) {
        this.selectLaterAt(target, snapshot);
      } else {
        this.selectSlotAt(target, snapshot);
      }
    }
    openAnchorEditor(slot) {
      this.clearInlineEditors();
      this.anchoringTaskId = slot.task.id;
      this.anchorDraft = slot.startFormatted;
      this.anchoringReferenceDate = slot.start;
      this.selectedSlotKey = `task:${slot.task.id}`;
      this.pendingFocusTarget = "anchor";
      this.render(this.viewModel.getSnapshot());
    }
    openRenameEditorForTask(task, selectAgendaSlot = false) {
      this.clearInlineEditors();
      this.renamingTaskId = task.id;
      this.renameDraft = task.title;
      if (selectAgendaSlot) {
        this.selectedSlotKey = `task:${task.id}`;
      }
      this.pendingFocusTarget = "rename";
      this.render(this.viewModel.getSnapshot());
    }
    openRenameEditor(slot) {
      this.openRenameEditorForTask(slot.task, true);
    }
    openGhostEditor(slot) {
      const key = ghostKey(slot.ghost);
      this.clearInlineEditors();
      this.materializingGhostKey = key;
      this.ghostDraft = "";
      this.selectedSlotKey = `ghost:${key}`;
      this.pendingFocusTarget = "ghost";
      this.render(this.viewModel.getSnapshot());
    }
    resolveAppendContext(snapshot) {
      if (this.laterDrawerOpen) {
        const selectedLater = snapshot.laterTasks[this.laterSelectedIndex];
        return {
          placement: { target: "later-after", afterTaskId: selectedLater?.id ?? null },
          placeholder: selectedLater ? "Add task below selected (Later)\u2026" : "Add task to Later\u2026"
        };
      }
      if (snapshot.phase === "triage") {
        return {
          placement: { target: "triage-next" },
          placeholder: "Add next in Triage\u2026"
        };
      }
      const selected = snapshot.timeline[this.selectedIndex];
      if (selected?.kind === "task" && !selected.anchored) {
        return {
          placement: { target: "now-after", afterTaskId: selected.task.id },
          placeholder: "Add task below cursor\u2026"
        };
      }
      if (selected) {
        const nextLiquid = snapshot.timeline.slice(this.selectedIndex + 1).find((s) => s.kind === "task" && !s.anchored);
        return {
          placement: nextLiquid ? { target: "now-after", beforeTaskId: nextLiquid.task.id } : { target: "now-after" },
          placeholder: "Add task below cursor\u2026"
        };
      }
      return {
        placement: { target: "now-after" },
        placeholder: "Add task to Agenda\u2026"
      };
    }
    openAppendEditor(snapshot = this.viewModel.getSnapshot()) {
      this.clearInlineEditors();
      const context = this.resolveAppendContext(snapshot);
      this.appendPlacement = context.placement;
      this.appendPlaceholder = context.placeholder;
      this.appendOpen = true;
      this.appendDraft = "";
      this.pendingFocusTarget = "append";
      this.render(snapshot);
    }
    handleKeyDown(ev) {
      if (this.disposed) {
        return;
      }
      if (isEditableTarget(ev.target)) {
        return;
      }
      const key = ev.key;
      const mod = Boolean(ev.ctrlKey || ev.metaKey);
      const snapshot = this.viewModel.getSnapshot();
      if (this.helpOpen) {
        if (key === "Escape" || key === "?") {
          ev.preventDefault();
          this.helpOpen = false;
          this.pendingFocusTarget = "root";
          this.render(snapshot);
        }
        return;
      }
      if (mod && key.toLowerCase() === "z") {
        ev.preventDefault();
        const canRun = ev.shiftKey ? snapshot.canRedo : snapshot.canUndo;
        if (canRun) {
          this.pendingFocusTarget = snapshot.phase === "dump" && !this.dumpNormalMode ? "dump" : "root";
          this.runAsync(() => ev.shiftKey ? this.viewModel.redo() : this.viewModel.undo());
        }
        return;
      }
      if (ev.ctrlKey && !ev.metaKey && !ev.altKey && key.toLowerCase() === "r") {
        ev.preventDefault();
        if (snapshot.canRedo) {
          this.pendingFocusTarget = snapshot.phase === "dump" && !this.dumpNormalMode ? "dump" : "root";
          this.runAsync(() => this.viewModel.redo());
        }
        return;
      }
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase && !this.helpOpen) {
        ev.preventDefault();
        this.switchToPhase(altPhase);
        return;
      }
      if (mod || ev.altKey) {
        return;
      }
      if (key === "Tab" && !this.hasOpenInlineEditor()) {
        ev.preventDefault();
        this.cyclePhase(snapshot.phase, ev.shiftKey ? -1 : 1);
        return;
      }
      if (key === "?") {
        ev.preventDefault();
        this.helpOpen = true;
        this.pendingFocusTarget = "root";
        this.render(snapshot);
        return;
      }
      if (key === "1") {
        ev.preventDefault();
        if (snapshot.phase === "dump" && !this.laterDrawerOpen && this.dumpNormalMode) {
          this.setDumpNormalMode(false, snapshot);
          this.dumpInputEl?.focus?.();
          return;
        }
        this.switchToPhase("dump");
        return;
      }
      if (key === "2") {
        ev.preventDefault();
        this.switchToPhase("triage");
        return;
      }
      if (key === "3") {
        ev.preventDefault();
        this.switchToPhase("agenda");
        return;
      }
      if (key === "u") {
        ev.preventDefault();
        if (snapshot.canUndo) {
          this.pendingFocusTarget = snapshot.phase === "dump" && !this.dumpNormalMode ? "dump" : "root";
          this.runAsync(() => this.viewModel.undo());
        }
        return;
      }
      if (key === "R") {
        ev.preventDefault();
        this.pendingFocusTarget = snapshot.phase === "dump" && !this.dumpNormalMode ? "dump" : "root";
        this.runAsync(() => this.viewModel.reloadFromVault());
        return;
      }
      if (key === "L") {
        ev.preventDefault();
        this.laterDrawerOpen = !this.laterDrawerOpen;
        this.pendingFocusTarget = "root";
        this.render(snapshot);
        return;
      }
      if (this.laterDrawerOpen) {
        if (key === "a") {
          ev.preventDefault();
          this.openAppendEditor(snapshot);
          return;
        }
        this.handleLaterKeyDown(ev, snapshot);
        return;
      }
      if (key === "a" && snapshot.phase !== "dump") {
        ev.preventDefault();
        this.openAppendEditor(snapshot);
        return;
      }
      if (snapshot.phase === "dump") {
        if (key === "Escape") {
          ev.preventDefault();
          this.dumpNormalMode = false;
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.finishDump());
        } else if (key === "i" || key === "a" || key === "Enter") {
          ev.preventDefault();
          this.setDumpNormalMode(false, snapshot);
          if (this.dumpInputEl && this.dumpInputEl.isConnected !== false) {
            this.dumpInputEl.focus?.();
          } else {
            this.pendingFocusTarget = "dump";
            this.render(snapshot);
          }
        }
        return;
      }
      if (snapshot.phase === "triage") {
        this.handleTriageKeyDown(ev, snapshot);
        return;
      }
      this.handleAgendaKeyDown(ev, snapshot);
    }
    handleLaterKeyDown(ev, snapshot) {
      const key = ev.key;
      const tasks = snapshot.laterTasks;
      if (key === "Escape") {
        ev.preventDefault();
        if (this.searchQuery.length > 0) {
          this.searchQuery = "";
          this.pendingFocusTarget = "root";
          this.render(snapshot);
          return;
        }
        this.laterDrawerOpen = false;
        this.pendingFocusTarget = "root";
        this.render(snapshot);
        return;
      }
      if (key === "/") {
        ev.preventDefault();
        this.openSearchEditor();
        return;
      }
      if (key === "n" && this.searchQuery.length > 0) {
        ev.preventDefault();
        this.jumpToSearchMatch(snapshot, 1, false);
        return;
      }
      if (key === "N" && this.searchQuery.length > 0) {
        ev.preventDefault();
        this.jumpToSearchMatch(snapshot, -1, false);
        return;
      }
      if (key === "j" || key === "ArrowDown") {
        ev.preventDefault();
        this.selectLaterAt(this.laterSelectedIndex + 1, snapshot);
        return;
      }
      if (key === "k" || key === "ArrowUp") {
        ev.preventDefault();
        this.selectLaterAt(this.laterSelectedIndex - 1, snapshot);
        return;
      }
      if (key === "g") {
        ev.preventDefault();
        this.selectLaterAt(0, snapshot);
        return;
      }
      if (key === "G") {
        ev.preventDefault();
        this.selectLaterAt(tasks.length - 1, snapshot);
        return;
      }
      const selected = tasks[this.laterSelectedIndex];
      if (!selected) {
        return;
      }
      if (key === "l" || key === "Enter") {
        ev.preventDefault();
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.promoteToNow(selected.id));
        return;
      }
      if (key === "x" || key === " ") {
        ev.preventDefault();
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.setTaskStatus(selected.id, "done"));
        return;
      }
      if (key === "r") {
        ev.preventDefault();
        this.openRenameEditorForTask(selected, false);
        return;
      }
      if (key === "o" && this.onOpenTask) {
        ev.preventDefault();
        this.runAsync(async () => this.onOpenTask(selected.id));
      }
    }
    handleTriageKeyDown(ev, snapshot) {
      const key = ev.key;
      if (key === "l" || key === "ArrowRight") {
        ev.preventDefault();
        if (snapshot.triageCard) {
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.triageDecision("now"));
        }
        return;
      }
      if (key === "h" || key === "ArrowLeft") {
        ev.preventDefault();
        if (snapshot.triageCard) {
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.triageDecision("later"));
        }
        return;
      }
      if (key === "A") {
        ev.preventDefault();
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.acceptAllTriage());
        return;
      }
      if (key === "r" && snapshot.triageCard) {
        ev.preventDefault();
        this.openRenameEditorForTask(snapshot.triageCard, false);
        return;
      }
      if (key === "o" && snapshot.triageCard && this.onOpenTask) {
        ev.preventDefault();
        this.runAsync(async () => this.onOpenTask(snapshot.triageCard.id));
        return;
      }
      if (key === "Enter" && !snapshot.triageCard) {
        ev.preventDefault();
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.setPhase("agenda"));
      }
    }
    handleAgendaKeyDown(ev, snapshot) {
      const key = ev.key;
      const timeline = snapshot.timeline;
      if (key === "Escape" && this.searchQuery.length > 0) {
        ev.preventDefault();
        this.searchQuery = "";
        this.pendingFocusTarget = "root";
        this.render(snapshot);
        return;
      }
      if (key === "/") {
        ev.preventDefault();
        this.openSearchEditor();
        return;
      }
      if (key === "n" && this.searchQuery.length > 0) {
        ev.preventDefault();
        this.jumpToSearchMatch(snapshot, 1, false);
        return;
      }
      if (key === "N" && this.searchQuery.length > 0) {
        ev.preventDefault();
        this.jumpToSearchMatch(snapshot, -1, false);
        return;
      }
      if (key === "j" || key === "ArrowDown" && !ev.shiftKey) {
        ev.preventDefault();
        this.selectSlotAt(this.selectedIndex + 1, snapshot);
        return;
      }
      if (key === "k" || key === "ArrowUp" && !ev.shiftKey) {
        ev.preventDefault();
        this.selectSlotAt(this.selectedIndex - 1, snapshot);
        return;
      }
      if (key === "g") {
        ev.preventDefault();
        this.selectSlotAt(0, snapshot);
        return;
      }
      if (key === "G") {
        ev.preventDefault();
        this.selectSlotAt(timeline.length - 1, snapshot);
        return;
      }
      const selected = timeline[this.selectedIndex];
      if (!selected) {
        return;
      }
      if (selected.kind === "ghost") {
        if (key === "m" || key === "Enter") {
          ev.preventDefault();
          this.openGhostEditor(selected);
        }
        return;
      }
      const task = selected.task;
      if (key === "J" || key === "ArrowDown" && ev.shiftKey) {
        ev.preventDefault();
        if (!selected.anchored && this.canReorderLiquid(snapshot, task.id, 1)) {
          this.selectedSlotKey = `task:${task.id}`;
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.reorderLiquid(task.id, 1));
        }
        return;
      }
      if (key === "K" || key === "ArrowUp" && ev.shiftKey) {
        ev.preventDefault();
        if (!selected.anchored && this.canReorderLiquid(snapshot, task.id, -1)) {
          this.selectedSlotKey = `task:${task.id}`;
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.reorderLiquid(task.id, -1));
        }
        return;
      }
      if (key === "+" || key === "=" || key === "]") {
        ev.preventDefault();
        this.selectedSlotKey = `task:${task.id}`;
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.stepDuration(task.id, "up"));
        return;
      }
      if (key === "-" || key === "[") {
        ev.preventDefault();
        this.selectedSlotKey = `task:${task.id}`;
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.stepDuration(task.id, "down"));
        return;
      }
      if (key === "S") {
        ev.preventDefault();
        this.openAnchorEditor(selected);
        return;
      }
      if (key === "s") {
        ev.preventDefault();
        this.selectedSlotKey = `task:${task.id}`;
        this.pendingFocusTarget = "root";
        if (selected.anchored) {
          this.runAsync(() => this.viewModel.unanchorStone(task.id));
        } else {
          this.runAsync(() => this.viewModel.anchorStoneAtCurrentPosition(task.id));
        }
        return;
      }
      if (key === "r") {
        ev.preventDefault();
        this.openRenameEditor(selected);
        return;
      }
      if (key === "x" || key === " ") {
        ev.preventDefault();
        this.selectedSlotKey = null;
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.setTaskStatus(task.id, "done"));
        return;
      }
      if (key === "d") {
        ev.preventDefault();
        this.selectedSlotKey = null;
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.deferToLater(task.id));
        return;
      }
      if (key === "o" || key === "Enter") {
        if (this.onOpenTask) {
          ev.preventDefault();
          this.runAsync(async () => this.onOpenTask(task.id));
        }
      }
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
    updateDumpPhaseInPlace(snapshot) {
      this.lastRenderedState = this.viewModel.engine.state;
      if (this.clockEl) {
        this.clockEl.textContent = snapshot.nowFormatted;
      }
      if (this.laterToggleBtnEl) {
        this.laterToggleBtnEl.textContent = snapshot.laterTasks.length > 0 ? `Later ${snapshot.laterTasks.length}` : "Later";
      }
      if (this.undoBtnEl) {
        this.undoBtnEl.disabled = !snapshot.canUndo;
      }
      if (this.redoBtnEl) {
        this.redoBtnEl.disabled = !snapshot.canRedo;
        this.redoBtnEl.classList.toggle("sns-is-hidden", !snapshot.canRedo);
      }
      if (this.triageTabEl) {
        if (snapshot.triageCount > 0) {
          if (!this.triageCountBadgeEl) {
            this.triageCountBadgeEl = this.el("span", "sns-tab-count", String(snapshot.triageCount));
            this.triageTabEl.appendChild(this.triageCountBadgeEl);
          } else {
            this.triageCountBadgeEl.textContent = String(snapshot.triageCount);
          }
        } else if (this.triageCountBadgeEl) {
          this.triageTabEl.removeChild(this.triageCountBadgeEl);
          this.triageCountBadgeEl = null;
        }
      }
      if (this.dumpCountEl) {
        this.dumpCountEl.textContent = snapshot.triageCount === 0 ? "" : `${snapshot.triageCount} queued`;
      }
      if (this.footerStatusEl) {
        clearElement(this.footerStatusEl);
        if (snapshot.statusMessage) {
          const toneClass = snapshot.statusTone === "error" ? "is-error" : "is-info";
          this.footerStatusEl.appendChild(
            this.el("span", `sns-status ${toneClass}`, snapshot.statusMessage, {
              "data-role": "status"
            })
          );
        }
      }
      const target = this.pendingFocusTarget;
      this.pendingFocusTarget = null;
      const dumpIsActivelyFocused = this.dumpInputEl !== null && this.doc.activeElement === this.dumpInputEl && !this.dumpNormalMode;
      if (target === "dump" && this.dumpInputEl) {
        this.dumpInputEl.focus?.();
      } else if (target === "root" && this.rootEl && !dumpIsActivelyFocused) {
        this.rootEl.focus?.();
      }
    }
    updateAgendaClockInPlace(snapshot) {
      if (this.slotCardEls.length === 0 || this.slotCardEls.length !== snapshot.timeline.length || this.slotTimeEls.length !== snapshot.timeline.length || this.renderedSlotKeys.length !== snapshot.timeline.length || this.renderedSlotDurations.length !== snapshot.timeline.length) {
        return false;
      }
      for (let i = 0; i < snapshot.timeline.length; i++) {
        const slot = snapshot.timeline[i];
        if (slotKey(slot) !== this.renderedSlotKeys[i]) {
          return false;
        }
        const duration = slot.kind === "ghost" ? slot.durationMinutes : slot.rollupDurationMinutes;
        if (duration !== this.renderedSlotDurations[i]) {
          return false;
        }
      }
      if (this.clockEl) {
        this.clockEl.textContent = snapshot.nowFormatted;
      }
      for (let i = 0; i < snapshot.timeline.length; i++) {
        const slot = snapshot.timeline[i];
        this.slotTimeEls[i].textContent = `${slot.startFormatted} \u2013 ${slot.endFormatted}`;
      }
      return true;
    }
    render(snapshot) {
      if (this.disposed) {
        return;
      }
      if (this.isDraggingCard) {
        this.deferredSnapshot = snapshot;
        return;
      }
      if (snapshot.phase !== "dump") {
        this.dumpNormalMode = false;
      }
      const engineState = this.viewModel.engine.state;
      const sameChrome = this.rootEl !== null && snapshot.phase === this.lastRenderedPhase && this.laterDrawerOpen === this.lastRenderedLaterOpen && this.helpOpen === this.lastRenderedHelpOpen;
      if (sameChrome && this.hasOpenInlineEditor() && this.activeInlineInputEl !== null && this.activeInlineInputEl.isConnected !== false && (this.pendingFocusTarget === null || this.pendingFocusTarget === "root")) {
        this.pendingFocusTarget = null;
        if (this.clockEl) {
          this.clockEl.textContent = snapshot.nowFormatted;
        }
        this.deferredSnapshot = snapshot;
        return;
      }
      if (sameChrome && this.clockEl !== null && engineState === this.lastRenderedState && snapshot.phase !== "agenda" && this.pendingFocusTarget === null) {
        this.clockEl.textContent = snapshot.nowFormatted;
        return;
      }
      if (sameChrome && this.clockEl !== null && engineState === this.lastRenderedState && snapshot.phase === "agenda" && !this.hasOpenInlineEditor() && this.pendingFocusTarget === null && this.updateAgendaClockInPlace(snapshot)) {
        return;
      }
      if (sameChrome && snapshot.phase === "dump" && !this.laterDrawerOpen && !this.helpOpen && this.dumpInputEl !== null && this.dumpInputEl.isConnected !== false) {
        this.updateDumpPhaseInPlace(snapshot);
        return;
      }
      const activeEl = this.doc.activeElement ?? null;
      const hadFocusInside = Boolean(activeEl && this.container.contains?.(activeEl));
      const preservedFocusKey = hadFocusInside ? activeEl?.getAttribute("data-focus-key") ?? null : null;
      const preservedSelStart = hadFocusInside ? activeEl?.selectionStart ?? null : null;
      const preservedSelEnd = hadFocusInside ? activeEl?.selectionEnd ?? null : null;
      if (!this.hasRenderedOnce) {
        this.hasRenderedOnce = true;
        if (this.pendingFocusTarget === null) {
          this.pendingFocusTarget = snapshot.phase === "dump" ? "dump" : "root";
        }
      }
      this.syncSelection(snapshot);
      if (this.anchoringTaskId) {
        const exists = snapshot.timeline.some(
          (slot) => slot.kind === "task" && slot.task.id === this.anchoringTaskId
        );
        if (!exists) {
          this.anchoringTaskId = null;
          this.anchorDraft = "";
          this.anchoringReferenceDate = null;
        }
      }
      if (this.renamingTaskId) {
        const existsInTimeline = snapshot.timeline.some(
          (slot) => slot.kind === "task" && slot.task.id === this.renamingTaskId
        );
        const existsInTriage = snapshot.triageCard?.id === this.renamingTaskId;
        const existsInLater = this.laterDrawerOpen && snapshot.laterTasks.some((task) => task.id === this.renamingTaskId);
        if (!existsInTimeline && !existsInTriage && !existsInLater) {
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
      this.resetDomRefs();
      this.deferredSnapshot = null;
      const focusTargets = /* @__PURE__ */ new Map();
      clearElement(this.container);
      const root = this.el("div", "sns-root", void 0, {
        "data-phase": snapshot.phase,
        tabindex: "-1"
      });
      root.tabIndex = -1;
      this.rootEl = root;
      focusTargets.set("root", root);
      const shell = this.el("div", "sns-shell");
      root.appendChild(shell);
      shell.appendChild(this.renderHeader(snapshot));
      const body = this.el("div", "sns-body");
      shell.appendChild(body);
      if (this.appendOpen && (snapshot.phase !== "dump" || this.laterDrawerOpen)) {
        const { bar, input } = this.renderQuickAppendBar();
        this.activeInlineInputEl = input;
        focusTargets.set("append", input);
        body.appendChild(bar);
      }
      if (this.searchOpen && snapshot.phase !== "dump") {
        const { bar, input } = this.renderSearchBar(snapshot);
        this.activeInlineInputEl = input;
        focusTargets.set("search", input);
        body.appendChild(bar);
      }
      if (snapshot.phase === "dump") {
        const { section, input } = this.renderDumpPhase(snapshot);
        this.dumpInputEl = input;
        focusTargets.set("dump", input);
        body.appendChild(section);
      } else if (snapshot.phase === "triage") {
        body.appendChild(this.renderTriagePhase(snapshot, focusTargets));
      } else {
        body.appendChild(this.renderAgendaPhase(snapshot, focusTargets));
      }
      if (this.laterDrawerOpen) {
        body.appendChild(this.renderLaterDrawer(snapshot.laterTasks, focusTargets));
      }
      shell.appendChild(this.renderFooter(snapshot));
      if (this.helpOpen) {
        root.appendChild(this.renderHelpOverlay(snapshot));
      }
      this.container.appendChild(root);
      this.lastRenderedPhase = snapshot.phase;
      this.lastRenderedState = engineState;
      this.lastRenderedLaterOpen = this.laterDrawerOpen;
      this.lastRenderedHelpOpen = this.helpOpen;
      const target = this.pendingFocusTarget;
      this.pendingFocusTarget = null;
      let resolvedFocusKey = null;
      if (target !== null) {
        resolvedFocusKey = target;
      } else if (hadFocusInside) {
        if (preservedFocusKey && focusTargets.has(preservedFocusKey)) {
          resolvedFocusKey = preservedFocusKey;
        } else if (snapshot.phase === "dump" && !this.dumpNormalMode && !this.helpOpen && !this.laterDrawerOpen) {
          resolvedFocusKey = "dump";
        } else {
          resolvedFocusKey = "root";
        }
      }
      if (resolvedFocusKey) {
        const focusEl = focusTargets.get(resolvedFocusKey);
        if (focusEl) {
          focusEl.focus?.();
          if (preservedFocusKey === resolvedFocusKey && preservedSelStart !== null && preservedSelEnd !== null && typeof focusEl.setSelectionRange === "function") {
            try {
              focusEl.setSelectionRange(preservedSelStart, preservedSelEnd);
            } catch {
            }
          }
        }
      }
    }
    renderHeader(snapshot) {
      const header = this.el("header", "sns-header");
      const tabs = this.el("nav", "sns-tabs", void 0, { "aria-label": "Workflow phases" });
      tabs.appendChild(
        this.renderPhaseTab("1", "Dump", snapshot.phase === "dump", "phase-dump", () => {
          this.switchToPhase("dump");
        }).button
      );
      const triageTab = this.renderPhaseTab(
        "2",
        "Triage",
        snapshot.phase === "triage",
        "phase-triage",
        () => {
          this.switchToPhase("triage");
        },
        snapshot.triageCount > 0 ? snapshot.triageCount : void 0
      );
      this.triageTabEl = triageTab.button;
      this.triageCountBadgeEl = triageTab.countEl;
      tabs.appendChild(triageTab.button);
      tabs.appendChild(
        this.renderPhaseTab("3", "Agenda", snapshot.phase === "agenda", "phase-agenda", () => {
          this.switchToPhase("agenda");
        }).button
      );
      header.appendChild(tabs);
      const toolbar = this.el("div", "sns-toolbar");
      const laterBtn = this.button(
        snapshot.laterTasks.length > 0 ? `Later ${snapshot.laterTasks.length}` : "Later",
        `sns-ghost-btn${this.laterDrawerOpen ? " is-active" : ""}`,
        "toggle-later",
        () => {
          this.laterDrawerOpen = !this.laterDrawerOpen;
          this.pendingFocusTarget = "root";
          this.render(this.viewModel.getSnapshot());
        },
        { title: "Toggle Later drawer (L)" }
      );
      this.laterToggleBtnEl = laterBtn;
      toolbar.appendChild(laterBtn);
      const undoBtn = this.button(
        "\u21B6",
        "sns-ghost-icon",
        "undo",
        () => {
          if (!this.viewModel.getSnapshot().canUndo) {
            return;
          }
          this.pendingFocusTarget = this.lastRenderedPhase === "dump" && !this.dumpNormalMode ? "dump" : "root";
          this.runAsync(() => this.viewModel.undo());
        },
        { disabled: !snapshot.canUndo, title: "Undo (u)" }
      );
      this.undoBtnEl = undoBtn;
      toolbar.appendChild(undoBtn);
      const redoBtn = this.button(
        "\u21B7",
        `sns-ghost-icon${snapshot.canRedo ? "" : " sns-is-hidden"}`,
        "redo",
        () => {
          if (!this.viewModel.getSnapshot().canRedo) {
            return;
          }
          this.pendingFocusTarget = this.lastRenderedPhase === "dump" && !this.dumpNormalMode ? "dump" : "root";
          this.runAsync(() => this.viewModel.redo());
        },
        { disabled: !snapshot.canRedo, title: "Redo (Ctrl+r)" }
      );
      this.redoBtnEl = redoBtn;
      toolbar.appendChild(redoBtn);
      toolbar.appendChild(
        this.button(
          "\u21BB",
          "sns-ghost-icon",
          "reload",
          () => {
            this.pendingFocusTarget = this.lastRenderedPhase === "dump" && !this.dumpNormalMode ? "dump" : "root";
            this.runAsync(() => this.viewModel.reloadFromVault());
          },
          { title: "Sync from Vault (R)" }
        )
      );
      toolbar.appendChild(
        this.button(
          "?",
          `sns-ghost-icon${this.helpOpen ? " is-active" : ""}`,
          "toggle-help",
          () => {
            this.helpOpen = !this.helpOpen;
            this.pendingFocusTarget = "root";
            this.render(this.viewModel.getSnapshot());
          },
          { title: "Keyboard shortcuts (?)" }
        )
      );
      const clockEl = this.el("span", "sns-clock", snapshot.nowFormatted, { "data-role": "clock" });
      this.clockEl = clockEl;
      toolbar.appendChild(clockEl);
      header.appendChild(toolbar);
      return header;
    }
    renderPhaseTab(shortcut, label, active, action, onClick, count) {
      const btn = this.el("button", `sns-tab${active ? " is-active" : ""}`, void 0, {
        "data-action": action
      });
      btn.type = "button";
      btn.title = `${label} (${shortcut})`;
      btn.appendChild(this.el("span", "sns-tab-key", shortcut));
      btn.appendChild(this.el("span", "sns-tab-label", label));
      let countEl = null;
      if (count !== void 0) {
        countEl = this.el("span", "sns-tab-count", String(count));
        btn.appendChild(countEl);
      }
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!this.disposed) {
          onClick();
        }
      });
      return { button: btn, countEl };
    }
    canReorderLiquid(snapshot, taskId, delta) {
      const liquidIds = snapshot.timeline.filter((s) => s.kind === "task" && !s.anchored).map((s) => s.task.id);
      const pos = liquidIds.indexOf(taskId);
      const nextPos = pos + delta;
      return pos !== -1 && nextPos >= 0 && nextPos < liquidIds.length;
    }
    renderDumpPhase(snapshot) {
      const section = this.el("div", "sns-dump-section", void 0, { "data-role": "dump-view" });
      const stage = this.el("div", "sns-dump-stage", void 0, { "data-role": "dump-stage" });
      const promptRow = this.el(
        "div",
        `sns-dump-prompt${this.dumpNormalMode ? " is-normal" : ""}`,
        void 0,
        {
          "data-role": "dump-prompt",
          "data-dump-mode": this.dumpNormalMode ? "normal" : "insert"
        }
      );
      this.dumpPromptEl = promptRow;
      const input = this.el("input", "sns-dump-input", void 0, {
        "data-role": "dump-input",
        "data-focus-key": "dump",
        enterkeyhint: "send"
      });
      input.type = "text";
      input.placeholder = "Write a thought\u2026";
      input.value = this.dumpDraft;
      const submit = () => {
        const value = input.value ?? "";
        const trimmed = value.trim();
        if (trimmed.length === 0) {
          return;
        }
        const isDone = trimmed.toLowerCase() === "done";
        this.dumpDraft = "";
        this.dumpNormalMode = false;
        input.value = "";
        this.pendingFocusTarget = isDone ? "root" : "dump";
        this.runAsync(() => this.viewModel.submitDumpLine(value));
      };
      input.addEventListener("focus", () => {
        this.pendingFocusTarget = null;
        if (this.dumpNormalMode && !this.disposed) {
          this.setDumpNormalMode(false, this.viewModel.getSnapshot());
        }
      });
      input.addEventListener("input", () => {
        this.pendingFocusTarget = null;
        this.dumpDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        const altPhase = getAltPhaseShortcut(ev);
        if (altPhase) {
          ev.preventDefault();
          ev.stopPropagation();
          this.switchToPhase(altPhase);
          return;
        }
        if (ev.key === "Tab" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
          ev.preventDefault();
          ev.stopPropagation();
          this.cyclePhase("dump", ev.shiftKey ? -1 : 1);
          return;
        }
        if (ev.key === "Enter") {
          ev.preventDefault();
          ev.stopPropagation();
          submit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          this.setDumpNormalMode(true, this.viewModel.getSnapshot());
          input.blur?.();
          this.rootEl?.focus?.();
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "u") {
          ev.preventDefault();
          ev.stopPropagation();
          this.dumpDraft = "";
          input.value = "";
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "w") {
          ev.preventDefault();
          ev.stopPropagation();
          this.dumpDraft = deleteLastWord(input.value ?? "");
          input.value = this.dumpDraft;
        }
      });
      promptRow.appendChild(input);
      stage.appendChild(promptRow);
      const metaRow = this.el("div", "sns-dump-meta");
      const countEl = this.el(
        "span",
        "sns-dump-count",
        snapshot.triageCount === 0 ? "" : `${snapshot.triageCount} queued`,
        { "data-role": "dump-queue-count" }
      );
      this.dumpCountEl = countEl;
      metaRow.appendChild(countEl);
      stage.appendChild(metaRow);
      section.addEventListener("click", () => {
        if (!this.disposed && !this.dumpNormalMode && this.doc.activeElement !== input) {
          input.focus?.();
        }
      });
      section.appendChild(stage);
      return { section, input };
    }
    renderQuickAppendBar() {
      const bar = this.el("div", "sns-quick-append", void 0, { "data-role": "append-bar" });
      bar.appendChild(this.el("span", "sns-prompt-glyph", "+"));
      const input = this.el("input", "sns-inline-input sns-append-input", void 0, {
        "data-role": "append-input",
        "data-focus-key": "append"
      });
      input.type = "text";
      input.placeholder = this.appendPlaceholder;
      input.value = this.appendDraft;
      const commit = () => {
        const value = input.value ?? "";
        const placement = this.appendPlacement;
        this.appendDraft = "";
        input.value = "";
        if (value.trim().length === 0) {
          this.appendOpen = false;
          this.pendingFocusTarget = "root";
          this.render(this.viewModel.getSnapshot());
          return;
        }
        this.appendOpen = false;
        this.pendingFocusTarget = "root";
        this.runAsync(async () => {
          const created = await this.viewModel.appendThought(value, placement);
          if (!created || this.disposed) {
            return;
          }
          const fresh = this.viewModel.getSnapshot();
          if (placement.target === "now-after") {
            const insertedIdx = fresh.timeline.findIndex(
              (slot) => slot.kind === "task" && slot.task.id === created.id
            );
            if (insertedIdx !== -1) {
              this.selectSlotAt(insertedIdx, fresh);
            }
          } else if (placement.target === "later-after") {
            const insertedIdx = fresh.laterTasks.findIndex((t) => t.id === created.id);
            if (insertedIdx !== -1) {
              this.selectLaterAt(insertedIdx, fresh);
            }
          }
        });
      };
      const cancel = () => {
        this.appendOpen = false;
        this.appendDraft = "";
        this.pendingFocusTarget = "root";
        this.render(this.viewModel.getSnapshot());
      };
      input.addEventListener("input", () => {
        this.appendDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          ev.stopPropagation();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "u") {
          ev.preventDefault();
          ev.stopPropagation();
          this.appendDraft = "";
          input.value = "";
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "w") {
          ev.preventDefault();
          ev.stopPropagation();
          this.appendDraft = deleteLastWord(input.value ?? "");
          input.value = this.appendDraft;
        }
      });
      bar.appendChild(input);
      bar.appendChild(
        this.button("Add", "sns-btn-primary sns-btn-compact", "triage-append", commit)
      );
      bar.appendChild(this.button("\xD7", "sns-ghost-icon", "append-cancel", cancel));
      return { bar, input };
    }
    renderSearchBar(snapshot) {
      const bar = this.el("div", "sns-search-bar", void 0, { "data-role": "search-bar" });
      bar.appendChild(this.el("span", "sns-prompt-glyph", "/"));
      const input = this.el("input", "sns-inline-input sns-append-input", void 0, {
        "data-role": "search-input",
        "data-focus-key": "search"
      });
      input.type = "text";
      input.placeholder = "Jump to task\u2026";
      input.value = this.searchDraft;
      const commit = () => {
        const value = (input.value ?? "").trim();
        this.searchOpen = false;
        this.searchDraft = "";
        this.searchQuery = value;
        this.pendingFocusTarget = "root";
        const fresh = this.viewModel.getSnapshot();
        this.render(fresh);
        if (value.length > 0) {
          this.jumpToSearchMatch(fresh, 1, true);
        }
      };
      const cancel = () => {
        this.searchOpen = false;
        this.searchDraft = "";
        this.pendingFocusTarget = "root";
        this.render(this.viewModel.getSnapshot());
      };
      input.addEventListener("input", () => {
        this.searchDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          ev.stopPropagation();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "u") {
          ev.preventDefault();
          ev.stopPropagation();
          this.searchDraft = "";
          input.value = "";
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "w") {
          ev.preventDefault();
          ev.stopPropagation();
          this.searchDraft = deleteLastWord(input.value ?? "");
          input.value = this.searchDraft;
        }
      });
      bar.appendChild(input);
      bar.appendChild(this.button("Jump", "sns-btn-primary sns-btn-compact", "search-confirm", commit));
      bar.appendChild(this.button("\xD7", "sns-ghost-icon", "search-cancel", cancel));
      return { bar, input };
    }
    renderTriagePhase(snapshot, focusTargets) {
      const section = this.el("div", "sns-triage-section", void 0, { "data-role": "triage-view" });
      if (!snapshot.triageCard) {
        const emptyWrap = this.el("div", "sns-empty-state");
        emptyWrap.appendChild(this.el("div", "sns-empty", "Queue clear."));
        emptyWrap.appendChild(
          this.button(
            "Open Agenda \u2192",
            "sns-ghost-btn is-accent",
            "phase-agenda",
            () => {
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.setPhase("agenda"));
            },
            { title: "Switch to Agenda (3 / Enter)" }
          )
        );
        section.appendChild(emptyWrap);
        return section;
      }
      section.appendChild(
        this.renderSwipeCard(snapshot.triageCard, snapshot.triageCount, focusTargets)
      );
      const controls = this.el("div", "sns-triage-actions");
      controls.appendChild(
        this.renderKeyedAction("h", "\u2190 Later", "sns-ghost-btn sns-btn-later", "triage-later", () => {
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.triageDecision("later"));
        })
      );
      controls.appendChild(
        this.renderKeyedAction("A", "Accept all", "sns-ghost-btn", "triage-accept-all", () => {
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.acceptAllTriage());
        })
      );
      controls.appendChild(
        this.renderKeyedAction("l", "Now \u2192", "sns-ghost-btn sns-btn-now", "triage-now", () => {
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.triageDecision("now"));
        })
      );
      section.appendChild(controls);
      if (snapshot.triageUpcoming.length > 0) {
        const upNext = this.el("div", "sns-triage-upcoming");
        const list = this.el("ul", "sns-quiet-list");
        for (const task of snapshot.triageUpcoming.slice(0, 4)) {
          list.appendChild(this.el("li", "sns-quiet-item", task.title));
        }
        upNext.appendChild(list);
        section.appendChild(upNext);
      }
      return section;
    }
    renderKeyedAction(shortcut, label, className, action, onClick) {
      const btn = this.el("button", className, void 0, { "data-action": action });
      btn.type = "button";
      btn.appendChild(this.el("kbd", "sns-kbd", shortcut));
      btn.appendChild(this.el("span", void 0, label));
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!this.disposed) {
          onClick();
        }
      });
      return btn;
    }
    renderSwipeCard(task, remainingCount, focusTargets) {
      const isRenaming = this.renamingTaskId === task.id;
      const card = this.el("div", `sns-triage-card${isRenaming ? " is-editing" : ""}`, void 0, {
        "data-role": "triage-card",
        "data-task-id": task.id
      });
      card.appendChild(
        this.el("div", "sns-triage-meta", `1 / ${remainingCount}  \xB7  ${task.duration}m`)
      );
      if (isRenaming) {
        const { form, input } = this.renderInlineRenameForm(task);
        this.activeInlineInputEl = input;
        focusTargets.set("rename", input);
        card.appendChild(form);
        return card;
      }
      card.appendChild(
        this.el("div", "sns-triage-title", task.title, { "data-role": "triage-title" })
      );
      let activePointerId = null;
      let startX = 0;
      let pendingDeltaX = 0;
      let swipeZone = 0;
      const applyDragFrame = (deltaX) => {
        const rotation = Math.max(-10, Math.min(10, deltaX / 20));
        card.style.transform = `translate3d(${deltaX}px, 0, 0) rotate(${rotation.toFixed(1)}deg)`;
        const nextZone = deltaX >= this.swipeThresholdPx ? 1 : deltaX <= -this.swipeThresholdPx ? -1 : 0;
        if (nextZone !== swipeZone) {
          swipeZone = nextZone;
          card.classList.toggle("swipe-now", nextZone === 1);
          card.classList.toggle("swipe-later", nextZone === -1);
        }
      };
      const cancelSwipeRaf = () => {
        if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
          globalThis.cancelAnimationFrame(this.swipeRafId);
          this.swipeRafId = null;
        }
      };
      const resetVisual = () => {
        cancelSwipeRaf();
        card.style.transform = "";
        swipeZone = 0;
        card.classList.remove("swipe-now", "swipe-later", "is-dragging");
      };
      card.addEventListener("pointerdown", (ev) => {
        if (ev.button !== void 0 && ev.button !== 0) {
          return;
        }
        activePointerId = ev.pointerId;
        startX = ev.clientX;
        pendingDeltaX = 0;
        swipeZone = 0;
        this.isDraggingCard = true;
        card.classList.add("is-dragging");
        card.setPointerCapture?.(ev.pointerId);
      });
      card.addEventListener("pointermove", (ev) => {
        if (activePointerId === null || ev.pointerId !== activePointerId) {
          return;
        }
        pendingDeltaX = ev.clientX - startX;
        if (typeof globalThis.requestAnimationFrame === "function") {
          if (this.swipeRafId === null) {
            this.swipeRafId = globalThis.requestAnimationFrame(() => {
              this.swipeRafId = null;
              if (!this.disposed && activePointerId !== null) {
                applyDragFrame(pendingDeltaX);
              }
            });
          }
        } else {
          applyDragFrame(pendingDeltaX);
        }
      });
      const finishDrag = (ev, cancelled) => {
        if (activePointerId === null || ev.pointerId !== activePointerId) {
          return;
        }
        const deltaX = cancelled ? 0 : ev.clientX - startX;
        const pointerId = activePointerId;
        activePointerId = null;
        this.isDraggingCard = false;
        card.releasePointerCapture?.(pointerId);
        resetVisual();
        const pending = this.deferredSnapshot;
        this.deferredSnapshot = null;
        const committed = !cancelled && Math.abs(deltaX) >= this.swipeThresholdPx;
        if (!cancelled && deltaX !== 0) {
          if (committed) {
            this.pendingFocusTarget = "root";
          }
          this.runAsync(() => this.viewModel.handleSwipeEnd(deltaX, this.swipeThresholdPx));
        }
        if (!committed && pending) {
          this.render(pending);
        }
      };
      card.addEventListener("pointerup", (ev) => finishDrag(ev, false));
      card.addEventListener("pointercancel", (ev) => finishDrag(ev, true));
      return card;
    }
    renderAgendaPhase(snapshot, focusTargets) {
      const section = this.el("div", "sns-agenda-section", void 0, { "data-role": "agenda-view" });
      if (snapshot.timeline.length === 0) {
        const emptyWrap = this.el("div", "sns-empty-state");
        emptyWrap.appendChild(this.el("div", "sns-empty", "Stream is clear."));
        emptyWrap.appendChild(
          this.button(
            "Capture a thought",
            "sns-ghost-btn is-accent",
            "phase-dump",
            () => {
              this.pendingFocusTarget = "dump";
              this.runAsync(() => this.viewModel.setPhase("dump"));
            },
            { title: "Switch to Brain Dump (1)" }
          )
        );
        section.appendChild(emptyWrap);
        return section;
      }
      const list = this.el("div", "sns-timeline-list", void 0, { "data-role": "timeline-list" });
      const liquidIds = snapshot.timeline.filter((s) => s.kind === "task" && !s.anchored).map((s) => s.task.id);
      for (let i = 0; i < snapshot.timeline.length; i++) {
        const slot = snapshot.timeline[i];
        const isSelected = !this.laterDrawerOpen && i === this.selectedIndex;
        let cardEl;
        if (slot.kind === "ghost") {
          cardEl = this.renderGhostCard(slot, i, isSelected, snapshot, focusTargets);
        } else {
          const liquidPos = liquidIds.indexOf(slot.task.id);
          cardEl = this.renderTaskCard(
            slot,
            i,
            isSelected,
            snapshot,
            {
              canMoveUp: liquidPos > 0,
              canMoveDown: liquidPos !== -1 && liquidPos < liquidIds.length - 1
            },
            focusTargets
          );
        }
        this.slotCardEls.push(cardEl);
        this.renderedSlotKeys.push(slotKey(slot));
        this.renderedSlotDurations.push(
          slot.kind === "ghost" ? slot.durationMinutes : slot.rollupDurationMinutes
        );
        list.appendChild(cardEl);
      }
      section.appendChild(list);
      return section;
    }
    renderTaskCard(slot, index, isSelected, snapshot, reorder, focusTargets) {
      const isEditing = this.anchoringTaskId === slot.task.id || this.renamingTaskId === slot.task.id;
      const isSearchMatch = this.searchQuery.length > 0 && slot.task.title.toLowerCase().includes(this.searchQuery.toLowerCase());
      const classes = [
        "sns-slot-card",
        slot.anchored ? "is-stone" : "is-liquid",
        isSelected ? "is-selected" : "",
        isEditing ? "is-editing" : "",
        isSearchMatch ? "is-search-match" : ""
      ].filter(Boolean).join(" ");
      const card = this.el("div", classes, void 0, {
        "data-slot-kind": "task",
        "data-task-id": slot.task.id,
        "data-anchored": String(slot.anchored),
        "data-selected": String(isSelected)
      });
      card.addEventListener("click", () => {
        if (!this.disposed && !isEditing && this.selectedIndex !== index) {
          this.selectSlotAt(index, this.viewModel.getSnapshot());
        }
      });
      const main = this.el("div", "sns-slot-main");
      const timeBtn = this.el(
        "button",
        "sns-slot-time",
        `${slot.startFormatted} \u2013 ${slot.endFormatted}`,
        {
          "data-role": "slot-time",
          "data-action": "reschedule-anchor",
          "data-task-id": slot.task.id
        }
      );
      this.slotTimeEls.push(timeBtn);
      timeBtn.type = "button";
      timeBtn.title = "Set / reschedule Stone time (S)";
      timeBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!this.disposed) {
          this.selectedIndex = index;
          const freshSlot = this.viewModel.getSnapshot().timeline[index];
          this.openAnchorEditor(freshSlot?.kind === "task" ? freshSlot : slot);
        }
      });
      main.appendChild(timeBtn);
      if (slot.anchored) {
        main.appendChild(this.el("span", "sns-badge-stone", "\u25C6", { title: "Anchored Stone (K\u0151)" }));
      }
      if (this.renamingTaskId === slot.task.id) {
        const { form, input } = this.renderInlineRenameForm(slot.task);
        this.activeInlineInputEl = input;
        focusTargets.set("rename", input);
        main.appendChild(form);
      } else {
        const titleBtn = this.el("button", "sns-slot-title", slot.task.title, {
          "data-action": "open-task",
          "data-task-id": slot.task.id
        });
        titleBtn.type = "button";
        titleBtn.title = `Open ${slot.task.id}.md (Enter / o)`;
        titleBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          this.selectedIndex = index;
          this.selectedSlotKey = `task:${slot.task.id}`;
          if (this.onOpenTask) {
            this.runAsync(async () => this.onOpenTask(slot.task.id));
          }
        });
        main.appendChild(titleBtn);
      }
      main.appendChild(
        this.el("span", "sns-slot-duration", formatDurationBadge(slot), {
          "data-role": "slot-duration"
        })
      );
      card.appendChild(main);
      const actions = this.el("div", "sns-slot-actions");
      if (this.anchoringTaskId === slot.task.id) {
        const { form, input } = this.renderInlineAnchorForm(slot.task);
        this.activeInlineInputEl = input;
        focusTargets.set("anchor", input);
        actions.appendChild(form);
      } else {
        actions.appendChild(
          this.button(
            "\u2713",
            "sns-icon-btn",
            "done",
            () => {
              this.selectedSlotKey = null;
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.setTaskStatus(slot.task.id, "done"));
            },
            { title: "Done (x)", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
        if (!slot.anchored) {
          actions.appendChild(
            this.button(
              "\u2191",
              "sns-icon-btn",
              "move-up",
              () => {
                this.selectedSlotKey = `task:${slot.task.id}`;
                this.pendingFocusTarget = "root";
                this.runAsync(() => this.viewModel.reorderLiquid(slot.task.id, -1));
              },
              {
                disabled: !reorder.canMoveUp,
                title: "Move up (K)",
                extraAttrs: { "data-task-id": slot.task.id }
              }
            )
          );
          actions.appendChild(
            this.button(
              "\u2193",
              "sns-icon-btn",
              "move-down",
              () => {
                this.selectedSlotKey = `task:${slot.task.id}`;
                this.pendingFocusTarget = "root";
                this.runAsync(() => this.viewModel.reorderLiquid(slot.task.id, 1));
              },
              {
                disabled: !reorder.canMoveDown,
                title: "Move down (J)",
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
            () => {
              this.selectedSlotKey = `task:${slot.task.id}`;
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.stepDuration(slot.task.id, "down"));
            },
            { title: "Shorter (-)", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
        actions.appendChild(
          this.button(
            "+",
            "sns-icon-btn",
            "dur-up",
            () => {
              this.selectedSlotKey = `task:${slot.task.id}`;
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.stepDuration(slot.task.id, "up"));
            },
            { title: "Longer (+)", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
        actions.appendChild(
          this.button(
            slot.anchored ? "\u25C7" : "\u25C6",
            "sns-icon-btn",
            "toggle-anchor",
            () => {
              this.selectedSlotKey = `task:${slot.task.id}`;
              this.pendingFocusTarget = "root";
              if (slot.anchored) {
                this.runAsync(() => this.viewModel.unanchorStone(slot.task.id));
              } else {
                this.runAsync(() => this.viewModel.anchorStoneAtCurrentPosition(slot.task.id));
              }
            },
            {
              title: slot.anchored ? "Unanchor back to Liquid (s)" : "Anchor as Stone at current position (s)",
              extraAttrs: { "data-task-id": slot.task.id }
            }
          )
        );
        actions.appendChild(
          this.button(
            "\u270E",
            "sns-icon-btn",
            "start-rename",
            () => this.openRenameEditor(slot),
            { title: "Rename (r)", extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
        actions.appendChild(
          this.button(
            "\u2192",
            "sns-icon-btn",
            "defer",
            () => {
              this.selectedSlotKey = null;
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.deferToLater(slot.task.id));
            },
            { title: "Defer to Later (d)", extraAttrs: { "data-task-id": slot.task.id } }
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
      const input = this.el("input", "sns-inline-input sns-time-input", void 0, {
        "data-role": "anchor-input",
        "data-task-id": task.id,
        "data-focus-key": "anchor"
      });
      input.type = "text";
      input.placeholder = "HH:MM";
      input.value = this.anchorDraft;
      const commit = () => {
        const value = input.value ?? "";
        const refDate = this.anchoringReferenceDate ?? void 0;
        this.anchoringTaskId = null;
        this.anchorDraft = "";
        this.anchoringReferenceDate = null;
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.anchorStone(task.id, value, refDate));
      };
      const cancel = () => {
        this.anchoringTaskId = null;
        this.anchorDraft = "";
        this.anchoringReferenceDate = null;
        this.pendingFocusTarget = "root";
        this.render(this.viewModel.getSnapshot());
      };
      input.addEventListener("input", () => {
        this.anchorDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          ev.stopPropagation();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "u") {
          ev.preventDefault();
          ev.stopPropagation();
          this.anchorDraft = "";
          input.value = "";
        }
      });
      form.appendChild(input);
      form.appendChild(
        this.button("Set", "sns-btn-primary sns-btn-compact", "anchor-confirm", commit)
      );
      form.appendChild(this.button("\xD7", "sns-ghost-icon", "anchor-cancel", cancel));
      return { form, input };
    }
    renderInlineRenameForm(task) {
      const form = this.el("div", "sns-inline-form", void 0, {
        "data-role": "rename-form",
        "data-task-id": task.id
      });
      const input = this.el("input", "sns-inline-input", void 0, {
        "data-role": "rename-input",
        "data-task-id": task.id,
        "data-focus-key": "rename"
      });
      input.type = "text";
      input.value = this.renameDraft;
      const commit = () => {
        const value = input.value ?? "";
        this.renamingTaskId = null;
        this.renameDraft = "";
        this.pendingFocusTarget = "root";
        this.runAsync(() => this.viewModel.renameTask(task.id, value));
      };
      const cancel = () => {
        this.renamingTaskId = null;
        this.renameDraft = "";
        this.pendingFocusTarget = "root";
        this.render(this.viewModel.getSnapshot());
      };
      input.addEventListener("input", () => {
        this.renameDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          ev.stopPropagation();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "u") {
          ev.preventDefault();
          ev.stopPropagation();
          this.renameDraft = "";
          input.value = "";
        } else if (ev.ctrlKey && ev.key.toLowerCase() === "w") {
          ev.preventDefault();
          ev.stopPropagation();
          this.renameDraft = deleteLastWord(input.value ?? "");
          input.value = this.renameDraft;
        }
      });
      form.appendChild(input);
      form.appendChild(
        this.button("Save", "sns-btn-primary sns-btn-compact", "rename-confirm", commit)
      );
      form.appendChild(this.button("\xD7", "sns-ghost-icon", "rename-cancel", cancel));
      return { form, input };
    }
    renderGhostCard(slot, index, isSelected, snapshot, focusTargets) {
      const key = ghostKey(slot.ghost);
      const isMaterializing = this.materializingGhostKey === key;
      const classes = [
        "sns-slot-card",
        "is-ghost",
        isSelected ? "is-selected" : "",
        isMaterializing ? "is-editing" : ""
      ].filter(Boolean).join(" ");
      const card = this.el("div", classes, void 0, {
        "data-slot-kind": "ghost",
        "data-ghost-key": key,
        "data-selected": String(isSelected)
      });
      const main = this.el("div", "sns-slot-main");
      const ghostTimeEl = this.el("span", "sns-slot-time", `${slot.startFormatted} \u2013 ${slot.endFormatted}`, {
        "data-role": "slot-time"
      });
      this.slotTimeEls.push(ghostTimeEl);
      main.appendChild(ghostTimeEl);
      if (isMaterializing) {
        const form = this.el("div", "sns-inline-form", void 0, { "data-role": "ghost-form" });
        const input = this.el("input", "sns-inline-input", void 0, {
          "data-role": "ghost-input",
          "data-ghost-key": key,
          "data-focus-key": "ghost"
        });
        input.type = "text";
        input.placeholder = `Fill ${slot.durationMinutes}m gap\u2026`;
        input.value = this.ghostDraft;
        const commit = () => {
          const title = (input.value ?? "").trim();
          if (title.length === 0) {
            return;
          }
          this.materializingGhostKey = null;
          this.ghostDraft = "";
          this.pendingFocusTarget = "root";
          this.runAsync(() => this.viewModel.materializeGhost(slot.ghost, title));
        };
        const cancel = () => {
          this.materializingGhostKey = null;
          this.ghostDraft = "";
          this.pendingFocusTarget = "root";
          this.render(this.viewModel.getSnapshot());
        };
        input.addEventListener("input", () => {
          this.ghostDraft = input.value ?? "";
        });
        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            ev.stopPropagation();
            commit();
          } else if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            cancel();
          } else if (ev.ctrlKey && ev.key.toLowerCase() === "u") {
            ev.preventDefault();
            ev.stopPropagation();
            this.ghostDraft = "";
            input.value = "";
          } else if (ev.ctrlKey && ev.key.toLowerCase() === "w") {
            ev.preventDefault();
            ev.stopPropagation();
            this.ghostDraft = deleteLastWord(input.value ?? "");
            input.value = this.ghostDraft;
          }
        });
        form.appendChild(input);
        form.appendChild(
          this.button("Fill", "sns-btn-primary sns-btn-compact", "ghost-confirm", commit)
        );
        form.appendChild(this.button("\xD7", "sns-ghost-icon", "ghost-cancel", cancel));
        main.appendChild(form);
        this.activeInlineInputEl = input;
        focusTargets.set("ghost", input);
      } else {
        main.appendChild(this.el("span", "sns-ghost-label", `${slot.durationMinutes}m gap`));
        card.addEventListener("click", () => {
          if (this.disposed) {
            return;
          }
          this.selectedIndex = index;
          const freshSlot = this.viewModel.getSnapshot().timeline[index];
          this.openGhostEditor(freshSlot?.kind === "ghost" ? freshSlot : slot);
        });
      }
      main.appendChild(
        this.el("span", "sns-slot-duration", `${slot.durationMinutes}m`, {
          "data-role": "slot-duration"
        })
      );
      card.appendChild(main);
      return card;
    }
    renderLaterDrawer(laterTasks, focusTargets) {
      const drawer = this.el("section", "sns-later-drawer", void 0, {
        "data-role": "later-drawer"
      });
      const head = this.el("div", "sns-later-header");
      head.appendChild(this.el("span", "sns-section-label", `Later \xB7 ${laterTasks.length}`));
      head.appendChild(
        this.button(
          "\xD7",
          "sns-ghost-icon",
          "close-later",
          () => {
            this.laterDrawerOpen = false;
            this.pendingFocusTarget = "root";
            this.render(this.viewModel.getSnapshot());
          },
          { title: "Close Later (L / Esc)" }
        )
      );
      drawer.appendChild(head);
      if (laterTasks.length === 0) {
        drawer.appendChild(this.el("div", "sns-empty", "Nothing deferred."));
        return drawer;
      }
      const list = this.el("div", "sns-later-list");
      const needle = this.searchQuery.toLowerCase();
      for (let i = 0; i < laterTasks.length; i++) {
        const task = laterTasks[i];
        const isSelected = i === this.laterSelectedIndex;
        const isRenaming = this.renamingTaskId === task.id;
        const isMatch = needle.length > 0 && task.title.toLowerCase().includes(needle);
        const rowClass = [
          "sns-later-item",
          isSelected ? "is-selected" : "",
          isRenaming ? "is-editing" : "",
          isMatch ? "is-search-match" : ""
        ].filter(Boolean).join(" ");
        const row = this.el("div", rowClass, void 0, {
          "data-task-id": task.id,
          "data-selected": String(isSelected)
        });
        this.laterItemEls.push(row);
        row.addEventListener("click", () => {
          if (!this.disposed && !isRenaming && this.laterSelectedIndex !== i) {
            this.selectLaterAt(i, this.viewModel.getSnapshot());
          }
        });
        if (isRenaming) {
          const { form, input } = this.renderInlineRenameForm(task);
          this.activeInlineInputEl = input;
          focusTargets.set("rename", input);
          row.appendChild(form);
        } else {
          const titleBtn = this.el("button", "sns-slot-title", task.title, {
            "data-action": "open-task",
            "data-task-id": task.id
          });
          titleBtn.type = "button";
          titleBtn.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this.laterSelectedIndex = i;
            if (this.onOpenTask) {
              this.runAsync(async () => this.onOpenTask(task.id));
            }
          });
          row.appendChild(titleBtn);
        }
        row.appendChild(this.el("span", "sns-slot-duration", `${task.duration}m`));
        const actions = this.el("div", "sns-later-actions");
        actions.appendChild(
          this.button(
            "\u2192 Now",
            "sns-ghost-btn",
            "promote",
            () => {
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.promoteToNow(task.id));
            },
            { title: "Promote to Now (l / Enter)", extraAttrs: { "data-task-id": task.id } }
          )
        );
        actions.appendChild(
          this.button(
            "\u2713",
            "sns-icon-btn",
            "done",
            () => {
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.setTaskStatus(task.id, "done"));
            },
            { title: "Done (x)", extraAttrs: { "data-task-id": task.id } }
          )
        );
        row.appendChild(actions);
        list.appendChild(row);
      }
      drawer.appendChild(list);
      return drawer;
    }
    getContextualHints(snapshot) {
      if (this.laterDrawerOpen) {
        return [
          { key: "j/k", label: "nav" },
          { key: "l", label: "now" },
          { key: "r", label: "rename" },
          { key: "x", label: "done" },
          { key: "Esc", label: "close" }
        ];
      }
      if (snapshot.phase === "dump") {
        if (this.dumpNormalMode) {
          return [
            { key: "i", label: "type" },
            { key: "2", label: "triage" },
            { key: "3", label: "agenda" },
            { key: "Tab", label: "next" },
            { key: "?", label: "keys" }
          ];
        }
        return [
          { key: "Enter", label: "capture" },
          { key: "Esc", label: "normal (2/3)" },
          { key: "Tab", label: "phase" },
          { key: "Alt+1-3", label: "jump" }
        ];
      }
      if (snapshot.phase === "triage") {
        return [
          { key: "h", label: "later" },
          { key: "l", label: "now" },
          { key: "A", label: "all" },
          { key: "r", label: "rename" },
          { key: "a", label: "add" },
          { key: "u", label: "undo" }
        ];
      }
      const selected = snapshot.timeline[this.selectedIndex];
      if (this.searchQuery) {
        return [
          { key: "n/N", label: "match" },
          { key: "Esc", label: "clear" },
          { key: "Enter", label: "open" }
        ];
      }
      if (selected?.kind === "ghost") {
        return [
          { key: "Enter", label: "fill gap" },
          { key: "j/k", label: "nav" },
          { key: "/", label: "find" },
          { key: "?", label: "keys" }
        ];
      }
      if (selected?.kind === "task" && selected.anchored) {
        return [
          { key: "j/k", label: "nav" },
          { key: "+/-", label: "dur" },
          { key: "S", label: "time" },
          { key: "s", label: "liquid" },
          { key: "x", label: "done" },
          { key: "?", label: "keys" }
        ];
      }
      return [
        { key: "j/k", label: "nav" },
        { key: "J/K", label: "move" },
        { key: "a", label: "add" },
        { key: "+/-", label: "dur" },
        { key: "s", label: "stone" },
        { key: "x", label: "done" },
        { key: "?", label: "keys" }
      ];
    }
    renderFooter(snapshot) {
      const footer = this.el("footer", "sns-footer");
      const statusWrap = this.el("div", "sns-footer-status");
      this.footerStatusEl = statusWrap;
      if (snapshot.statusMessage) {
        const toneClass = snapshot.statusTone === "error" ? "is-error" : "is-info";
        statusWrap.appendChild(
          this.el("span", `sns-status ${toneClass}`, snapshot.statusMessage, {
            "data-role": "status"
          })
        );
      }
      footer.appendChild(statusWrap);
      const hints = this.el("div", "sns-keyhints", void 0, { "data-role": "keyhints" });
      this.keyhintsEl = hints;
      this.refreshKeyhintsInPlace(snapshot);
      footer.appendChild(hints);
      return footer;
    }
    renderHelpOverlay(snapshot) {
      const backdrop = this.el("div", "sns-help-backdrop", void 0, {
        "data-role": "help-overlay"
      });
      backdrop.addEventListener("click", () => {
        if (!this.disposed) {
          this.helpOpen = false;
          this.pendingFocusTarget = "root";
          this.render(this.viewModel.getSnapshot());
        }
      });
      const dialog = this.el("div", "sns-help-dialog");
      dialog.addEventListener("click", (ev) => {
        ev.stopPropagation();
      });
      const head = this.el("div", "sns-help-header");
      head.appendChild(this.el("span", "sns-help-title", "Keyboard shortcuts"));
      head.appendChild(
        this.button(
          "\xD7",
          "sns-ghost-icon",
          "close-help",
          () => {
            this.helpOpen = false;
            this.pendingFocusTarget = "root";
            this.render(this.viewModel.getSnapshot());
          },
          { title: "Close (Esc / ?)" }
        )
      );
      dialog.appendChild(head);
      const groups = [
        {
          title: "Global",
          rows: [
            ["1 / 2 / 3", "Switch Dump / Triage / Agenda"],
            ["Alt+1/2/3", "Jump directly (even while typing)"],
            ["Tab / S-Tab", "Cycle phase forward / backward"],
            ["a", "Quick-add here (below cursor / next in Triage)"],
            ["L", "Toggle Later drawer"],
            ["u / ^r", "Undo / Redo"],
            ["R", "Sync from Vault"],
            ["?", "Toggle this guide"]
          ]
        },
        {
          title: "Brain Dump & Triage",
          rows: [
            ["Enter", 'Capture thought (type "done" to finish)'],
            ["Esc", "Exit input \u2192 Normal mode (then 2/3, i to type)"],
            ["Esc Esc", "Finish Dump \u2192 Triage / Agenda"],
            ["h / \u2190", "Triage \u2192 Later"],
            ["l / \u2192", "Triage \u2192 Now"],
            ["A / r / o", "Accept all / Rename / Open note"]
          ]
        },
        {
          title: "Agenda",
          rows: [
            ["j / k / g / G", "Move selection"],
            ["/  n / N", "Find task / Next & prev"],
            ["J / K", "Reorder liquid task"],
            ["+ / -", "Step duration"],
            ["s / S", "Toggle Stone at position / Set time"],
            ["r", "Rename task"],
            ["x / Space", "Mark done"],
            ["d", "Defer to Later"],
            ["Enter / o", "Open note / Materialize ghost"]
          ]
        }
      ];
      const grid = this.el("div", "sns-help-grid");
      for (const group of groups) {
        const col = this.el("div", "sns-help-group");
        col.appendChild(this.el("div", "sns-section-label", group.title));
        for (const [k, desc] of group.rows) {
          const row = this.el("div", "sns-help-row");
          row.appendChild(this.el("kbd", "sns-kbd", k));
          row.appendChild(this.el("span", "sns-help-desc", desc));
          col.appendChild(row);
        }
        grid.appendChild(col);
      }
      dialog.appendChild(grid);
      backdrop.appendChild(dialog);
      return backdrop;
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
    const vaultToggleBtn = document.getElementById("demo-vault-toggle");
    const demoGridEl = document.getElementById("demo-grid");
    const vaultPaneEl = document.getElementById("demo-pane-vault");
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
      themeBtn.textContent = next === "light" ? "Dark" : "Light";
    });
    vaultToggleBtn?.addEventListener("click", () => {
      if (!vaultPaneEl || !demoGridEl) {
        return;
      }
      const nextHidden = !vaultPaneEl.hidden;
      vaultPaneEl.hidden = nextHidden;
      demoGridEl.classList.toggle("is-solo", nextHidden);
      vaultToggleBtn.classList.toggle("is-active", !nextHidden);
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
