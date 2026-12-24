const TASK = /^(\s*- )\[([ xX])\]( .*)$/;
const PHASE = /^## Phase (\d+)\b/;
const CONVERGENCE = /^## Phase (\d+): Convergence\s*$/;
const CONVERGENCE_TASK =
  /^- \[ \] T(\d{3,}) \S.* per \S.* \((missing|partial|contradicts|unrequested)\)\s*$/;

/** Spec Kit ticks tasks with `[X]` and Prettier writes `[x]`: they mean the same. */
export const normalizeTicks = (text: string) =>
  text.replace(/^(\s*- )\[X\]( )/gm, '$1[x]$2');

function linesOf(text: string): string[] {
  const lines = normalizeTicks(text)
    .split('\n')
    .map((line) => line.trimEnd());
  while (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Everything but ticks from `[ ]` to `[x]` that changed in tasks.md. */
export function tickProblems(before: string, after: string): string[] {
  const old = linesOf(before);
  const now = linesOf(after);
  const problems = old.flatMap((line, i) => {
    if (i >= now.length) return [`line ${i + 1} was removed: ${line}`];
    const task = TASK.exec(line);
    const ticked = task && task[2] === ' ' ? `${task[1]}[x]${task[3]}` : line;
    return now[i] === line || now[i] === ticked
      ? []
      : [`line ${i + 1} changed:\n  - ${line}\n  + ${now[i]}`];
  });
  if (now.length > old.length)
    problems.push(`lines were added, starting: ${now[old.length]}`);
  return problems;
}

/** Everything that changed in tasks.md other than one new Convergence phase at the end, in Spec Kit's format. */
export function convergenceProblems(before: string, after: string): string[] {
  const old = linesOf(before);
  const now = linesOf(after);
  const problems = old.flatMap((line, i) =>
    now[i] === line
      ? []
      : [`line ${i + 1} changed:\n  - ${line}\n  + ${now[i] ?? '(removed)'}`],
  );
  if (problems.length > 0) return problems;
  const added = now.slice(old.length).filter((line) => line !== '');
  if (added.length === 0) return [];

  const highest = (pattern: RegExp) =>
    Math.max(0, ...old.map((line) => Number(pattern.exec(line)?.[1] ?? 0)));
  const phase = highest(PHASE) + 1;
  const [heading = '', ...tasks] = added;
  if (Number(CONVERGENCE.exec(heading)?.[1]) !== phase)
    problems.push(
      `expected "## Phase ${phase}: Convergence" but got: ${heading}`,
    );
  if (tasks.length === 0) problems.push('the Convergence phase has no tasks');
  let id = Math.max(
    0,
    ...[...before.matchAll(/\bT(\d{3,})\b/g)].map((match) => Number(match[1])),
  );
  for (const task of tasks) {
    id += 1;
    if (Number(CONVERGENCE_TASK.exec(task)?.[1]) !== id)
      problems.push(
        `expected "- [ ] T${String(id).padStart(3, '0')} <description> per <source> (<gap type>)" but got: ${task}`,
      );
  }
  return problems;
}

export const openTasks = (text: string) =>
  linesOf(text).filter((line) => TASK.exec(line)?.[2] === ' ');

/** IDs of the tasks that are ticked in `after` and weren't in `before`. */
export function newlyTicked(before: string, after: string): string[] {
  const ticked = (text: string) =>
    linesOf(text).flatMap((line) => {
      const task = TASK.exec(line);
      const id = task && /\bT\d{3,}\b/.exec(task[3] ?? '');
      return task?.[2] === 'x' && id ? [id[0]] : [];
    });
  const old = new Set(ticked(before));
  return ticked(after).filter((id) => !old.has(id));
}
