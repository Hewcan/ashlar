export function slugify(title: string, max = 50): string {
  return title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, max)
    .replace(/^-+|-+$/g, '');
}

export function branchName(
  template: string,
  task: { board: string; number: number; title: string },
): string {
  const values: Record<string, string> = {
    key: `${task.board}-${task.number}`,
    number: String(task.number),
    board: task.board,
    slug: slugify(task.title),
  };
  return template
    .replace(/\{(key|number|board|slug)\}/g, (_, name: string) => values[name]!)
    .replace(/[-/.]+$/, '');
}
