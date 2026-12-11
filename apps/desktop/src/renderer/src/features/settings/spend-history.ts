import type { ProjectId, SpendDay } from '@ferro/protocol'

/** One project's week: what it spent each day, oldest first, and in all. */
export interface ProjectWeek {
  project: ProjectId
  days: number[]
  total: number
}

/** The week per project, biggest spender first; projects that spent nothing are left out. */
export function weekByProject(days: readonly SpendDay[]): ProjectWeek[] {
  const weeks = new Map<ProjectId, ProjectWeek>()
  days.forEach((day, index) => {
    for (const { project, micros } of day.projects) {
      const week = weeks.get(project) ?? { project, days: days.map(() => 0), total: 0 }
      week.days[index] = micros
      week.total += micros
      weeks.set(project, week)
    }
  })
  return [...weeks.values()].filter((week) => week.total > 0).toSorted((a, b) => b.total - a.total)
}
