import type { TaskId } from '@ferro/protocol'
import { type DragEvent, useState } from 'react'
import { create } from 'zustand'

import type { Entry, Group } from './entries'
import { approveTask, moveTask, setTaskStatus } from './store'

const MIME = 'application/x-ferro-task'

/** The group of the task being dragged, which a drop target can't read until the drop. */
const useDragging = create<{ group: Group | null }>()(() => ({ group: null }))

/** Lets a task's row or card be picked up. */
export function dragTask(entry: Entry) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(MIME, entry.task.id)
      event.dataTransfer.effectAllowed = 'move'
      useDragging.setState({ group: entry.group })
    },
    onDragEnd: () => useDragging.setState({ group: null }),
  }
}

/**
 * What dropping `moving` into `group` does: reorder within its group, accept a Triage task into
 * Todo, or move between Todo and Backlog. Anything else isn't the user's to set by dragging.
 */
export function dropTask(moving: Entry, group: Group, before: TaskId | null): void {
  if (moving.task.id === before) return
  if (moving.group === 'triage' && group === 'todo') approveTask(moving.task.id)
  else if (moving.group !== group) {
    const between = new Set<Group>(['todo', 'backlog'])
    if (!between.has(moving.group) || !between.has(group)) return
    setTaskStatus(moving.task.id, group === 'todo' ? 'todo' : 'backlog')
  }
  moveTask(moving.task.id, before)
}

/** Whether `from` can be dropped in `to`, as `dropTask` would act on it. */
export function canDrop(from: Group, to: Group): boolean {
  if (from === to) return true
  if (from === 'triage') return to === 'todo'
  return (from === 'todo' && to === 'backlog') || (from === 'backlog' && to === 'todo')
}

/** A row, card or column that takes a dropped task, marked while one is over it. */
export function useDropTarget(entries: readonly Entry[], group: Group, before: TaskId | null) {
  const dragging = useDragging((state) => state.group)
  const [over, setOver] = useState(false)
  const takes = dragging !== null && canDrop(dragging, group)
  return {
    over: over && takes,
    handlers: {
      onDragOver: (event: DragEvent) => {
        if (!takes || !event.dataTransfer.types.includes(MIME)) return
        event.preventDefault()
        // A row inside a column takes the drop; the column doesn't mark itself too.
        event.stopPropagation()
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (event: DragEvent) => {
        setOver(false)
        const id = event.dataTransfer.getData(MIME)
        const moving = entries.find((entry) => entry.task.id === id)
        if (!moving) return
        event.preventDefault()
        event.stopPropagation()
        dropTask(moving, group, before)
      },
    },
  }
}
