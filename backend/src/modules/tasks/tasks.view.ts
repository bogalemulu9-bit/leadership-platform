// View: how tasks data is shaped for answers (DTOs, pages, documents).

export function taskDto(t: any, today: string) {
  return { ...t, overdue: t.status !== 'done' && t.dueDate < today };
}
