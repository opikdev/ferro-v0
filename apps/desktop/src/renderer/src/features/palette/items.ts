import type { ProviderInfo, Agent, Project, Provider, Thread, WorktreeFile } from '@ferro/protocol'
import { Settings01Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'

import { matchPath } from '@/features/files/fuzzy'
import { revealFile } from '@/features/files/store'
import { choose, effortFor, usable } from '@/features/providers/store'
import { SETTINGS_INDEX } from '@/features/settings/settings-index'
import { PAGES } from '@/features/settings/sidebar-parts'
import { goToSetting, openSettings } from '@/features/settings/store'
import { oneLine } from '@/features/sidebar/truncated-title'
import { needOf, type Need } from '@/features/tasks/progress'
import { ago } from '@/features/threads/ago'
import { newThread, openThread, projectOf } from '@/features/threads/store'

import { type ActionContext, actions, newThreadIn } from './actions'
import { modeOf } from './modes'
import { type Match, match, spread, type Tier } from './rank'

export type Group =
  | 'Top'
  | 'Needs you'
  | 'Recent'
  | 'Threads'
  | 'Files'
  | 'Agents'
  | 'Actions'
  | 'Settings'

/** What leads a row: an icon, or what the row is about drawn as itself. */
export type Lead =
  | { type: 'icon'; icon: IconSvgElement }
  | { type: 'project'; project: Project | undefined }
  | { type: 'file'; name: string }
  | { type: 'agent'; agent: Agent }
  | { type: 'provider'; provider: Provider }

export interface Item {
  id: string
  group: Group
  label: string
  /** Dim text after the label, such as a file's folder. */
  detail?: string | undefined
  lead: Lead
  /** A thread's state, as the sidebar marks it; a waiting one's badge says what it needs. */
  state?: 'needsYou' | 'working' | undefined
  /** What a waiting thread needs from the user. */
  need?: Need | undefined
  /** Shown on the right, such as a thread's project or a file's change. */
  aside?: string | undefined
  /** The keys that run it, as the palette shows them. */
  keys?: string | undefined
  /** The label's characters the query matched. */
  positions?: readonly number[] | undefined
  run: () => void
  /** ⌘↵: a thread opens beside the one the user is in instead. */
  alt?: (() => void) | undefined
}

export interface Section {
  group: Group
  items: Item[]
}

/** The open thread's files, as far as they've been listed. */
export type Files =
  | { state: 'none' }
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; value: readonly WorktreeFile[] }

export interface Context extends ActionContext {
  /** The agents work in the anchor's project can go to. */
  agents: readonly Agent[]
  providers: readonly ProviderInfo[] | null
  files: Files
  /** Whether ferrod answers; without it there are no threads, files or agents to find. */
  connected: boolean
  /** Ids of what the user picked, newest first. */
  recent: readonly string[]
  now: number
}

/** Something the list shows besides its rows. */
export type Notice = 'offline' | 'noThread' | 'filesLoading' | 'filesFailed'

export interface Found {
  sections: Section[]
  notice: Notice | null
}

/** What an empty palette shows of the threads opened lately, and of the actions. */
const RECENT_SHOWN = 6
/** The sidebar and @thread list every waiting thread; the palette opens on the latest few. */
const WAITING_SHOWN = 5
const ACTIONS_SHOWN = 5
/** What a mixed search shows of files and settings; their own modes show more. */
const FILES_MIXED = 5
const FILES_SHOWN = 50
const SETTINGS_MIXED = 5
/** A file search waits for this many characters, since one matches every path. */
const FILES_FROM = 2

const FILE_STATUS: Record<NonNullable<WorktreeFile['status']>, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
}

function threadItem(
  thread: Thread,
  projects: readonly Project[],
  now: number,
  group: Group = 'Threads',
): Item {
  const project = projectOf(projects, thread.project)
  const waiting = thread.state === 'needsYou'
  return {
    id: `thread:${thread.id}`,
    group,
    label: oneLine(thread.title),
    lead: { type: 'project', project },
    state: waiting ? 'needsYou' : thread.state === 'running' ? 'working' : undefined,
    need: waiting ? needOf(thread) : undefined,
    aside: [project?.name, ago(thread.updatedAt, now)].filter(Boolean).join(' · '),
    run: () => openThread(thread.id),
    alt: () => openThread(thread.id, 'beside'),
  }
}

/** Each Settings page and row; picking a row opens its page and points it out. */
function settingItems(): Item[] {
  return SETTINGS_INDEX.map(({ page, row, label }) => {
    const shown = PAGES.find((each) => each.page === page)
    return {
      id: `setting:${page}:${row ?? ''}`,
      group: 'Settings' as const,
      label,
      lead: { type: 'icon' as const, icon: shown?.icon ?? Settings01Icon },
      aside: row === undefined ? undefined : shown?.label,
      run: () => (row === undefined ? openSettings(page) : goToSetting(page, row)),
    }
  })
}

function agentItems(context: Context): Item[] {
  const project = context.anchor?.project
  const agents = context.agents.map((agent): Item => ({
    id: `agent:${agent.name}`,
    group: 'Agents',
    label: agent.name,
    lead: { type: 'agent', agent },
    aside: 'Agent',
    run: () => newThread(project, agent.name),
  }))
  const models = usable(context.providers ?? []).flatMap((provider) =>
    provider.models.map((model): Item => ({
      id: `model:${provider.provider}:${model.id}`,
      group: 'Agents',
      label: model.name,
      lead: { type: 'provider', provider: provider.provider },
      run: () => {
        choose({
          provider: provider.provider,
          model: model.id,
          effort: effortFor(model, null),
        })
        newThread(project)
      },
    })),
  )
  return [...agents, ...models]
}

function fileItem(file: WorktreeFile, thread: Thread, found: readonly number[]): Item {
  const nameAt = file.path.lastIndexOf('/') + 1
  return {
    id: `file:${thread.id}:${file.path}`,
    group: 'Files',
    label: file.path.slice(nameAt),
    detail: nameAt > 0 ? file.path.slice(0, nameAt - 1) : undefined,
    lead: { type: 'file', name: file.path.slice(nameAt) },
    aside: file.status ? FILE_STATUS[file.status] : undefined,
    positions: found.filter((at) => at >= nameAt).map((at) => at - nameAt),
    run: () => revealFile(thread.id, file.path),
  }
}

/** The files that match `words`, best first; changed files first when nothing is typed. */
function fileItems(words: string, context: Context, limit: number): Item[] {
  const { anchor, files } = context
  if (!anchor || files.state !== 'ready') return []
  if (words.trim() === '') {
    return files.value
      .filter((file) => file.status !== null)
      .slice(0, limit)
      .map((file) => fileItem(file, anchor, []))
  }
  return files.value
    .flatMap((file) => {
      const found = matchPath(file.path, words)
      return found ? [{ file, found }] : []
    })
    .toSorted((a, b) => a.found.score - b.found.score)
    .slice(0, limit)
    .map(({ file, found }) => fileItem(file, anchor, found.positions))
}

interface Scored {
  item: Item
  found: Match
}

/** The items that match, best first, with the characters to highlight. */
function scored(words: string, items: readonly Item[], context: Context): Scored[] {
  const picked = (item: Item) => {
    const at = context.recent.indexOf(item.id)
    return at === -1 ? context.recent.length : at
  }
  return items
    .map((item, index) => ({ item, index, found: match(words, item.label) }))
    .filter((each): each is Scored & { index: number } => each.found !== null)
    .toSorted(
      (a, b) =>
        a.found.tier - b.found.tier ||
        Number(b.item.state === 'needsYou') - Number(a.item.state === 'needsYou') ||
        picked(a.item) - picked(b.item) ||
        spread(a.found) - spread(b.found) ||
        a.index - b.index,
    )
    .map(({ item, found }) => ({ item: { ...item, positions: found.positions }, found }))
}

const items = (list: readonly Scored[]) => list.map((each) => each.item)

/** Matches this good earn the Top row, above every group. */
const TOP_TIER: Tier = 1

/** The one best match across groups, taken out of its own; actions win a tie. */
function withTop(groups: Record<'Actions' | 'Threads' | 'Settings', Scored[]>): Section[] {
  const order = ['Actions', 'Threads', 'Settings'] as const
  const best = order
    .map((group) => ({ group, first: groups[group][0] }))
    .filter((each) => each.first !== undefined && each.first.found.tier <= TOP_TIER)
    .toSorted((a, b) => (a.first?.found.tier ?? 0) - (b.first?.found.tier ?? 0))
    .at(0)
  const top = best?.first
    ? [{ group: 'Top' as const, items: [{ ...best.first.item, group: 'Top' as const }] }]
    : []
  const shown = ['Threads', 'Actions', 'Settings'] as const
  const rest = shown.map((group) => ({
    group,
    items: items(group === best?.group ? groups[group].slice(1) : groups[group]),
  }))
  return [...top, ...rest]
}

function threadsOf(context: Context): Item[] {
  return context.threads
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .map((thread) => threadItem(thread, context.projects, context.now))
}

/** What an empty palette offers: what needs the user, what they opened lately, a few actions. */
function opening(context: Context): Section[] {
  const threads = context.connected
    ? context.threads.toSorted((a, b) => b.updatedAt - a.updatedAt)
    : []
  const shown = (group: Group) => (thread: Thread) =>
    threadItem(thread, context.projects, context.now, group)
  const waiting = threads.filter((thread) => thread.state === 'needsYou')
  const others = threads.filter((thread) => thread.state !== 'needsYou')
  const picked = context.recent.flatMap((id) =>
    others.filter((thread) => `thread:${thread.id}` === id),
  )
  const recent = [...picked, ...others.filter((thread) => !picked.includes(thread))].slice(
    0,
    RECENT_SHOWN,
  )
  const byUse = scored('', actions(context), context).slice(0, ACTIONS_SHOWN)
  return [
    { group: 'Needs you', items: waiting.slice(0, WAITING_SHOWN).map(shown('Needs you')) },
    { group: 'Recent', items: recent.map(shown('Recent')) },
    { group: 'Actions', items: items(byUse) },
  ]
}

function filesSection(words: string, context: Context, limit: number): Found {
  const { files, anchor } = context
  if (!anchor || files.state === 'none') return { sections: [], notice: 'noThread' }
  if (files.state === 'loading') return { sections: [], notice: 'filesLoading' }
  if (files.state === 'failed') return { sections: [], notice: 'filesFailed' }
  return { sections: [{ group: 'Files', items: fileItems(words, context, limit) }], notice: null }
}

const offline: Found = { sections: [], notice: 'offline' }

/** What the palette lists for `query`, in sections; empty ones are left out. */
export function search(query: string, context: Context): Found {
  const { mode, words } = modeOf(query)
  const typed = words.trim() !== ''
  const found = ((): Found => {
    switch (mode) {
      case 'threads': {
        if (!context.connected) return offline
        const threads = threadsOf(context)
        const listed = typed
          ? items(scored(words, threads, context))
          : [
              ...threads.filter((item) => item.state === 'needsYou'),
              ...threads.filter((item) => item.state !== 'needsYou'),
            ]
        return { sections: [{ group: 'Threads', items: listed }], notice: null }
      }
      case 'files':
        return context.connected ? filesSection(words, context, FILES_SHOWN) : offline
      case 'agents':
        if (!context.connected) return offline
        return {
          sections: [
            { group: 'Agents', items: items(scored(words, agentItems(context), context)) },
          ],
          notice: null,
        }
      case 'actions': {
        const offered = [...actions(context), ...(typed ? newThreadIn(context.projects) : [])]
        return {
          sections: [
            { group: 'Actions', items: items(scored(words, offered, context)) },
            {
              group: 'Settings',
              items: typed ? items(scored(words, settingItems(), context)) : [],
            },
          ],
          notice: context.connected ? null : 'offline',
        }
      }
      case 'all': {
        if (!typed)
          return { sections: opening(context), notice: context.connected ? null : 'offline' }
        const groups = {
          Actions: scored(words, [...actions(context), ...newThreadIn(context.projects)], context),
          Threads: context.connected ? scored(words, threadsOf(context), context) : [],
          Settings: scored(words, settingItems(), context).slice(0, SETTINGS_MIXED),
        }
        const sections = withTop(groups)
        const files =
          context.connected && words.trim().length >= FILES_FROM
            ? fileItems(words, context, FILES_MIXED)
            : []
        // Files go after threads: they're the third thing people look for.
        sections.splice(sections.findIndex((each) => each.group === 'Threads') + 1, 0, {
          group: 'Files',
          items: files,
        })
        return { sections, notice: context.connected ? null : 'offline' }
      }
    }
  })()
  return { ...found, sections: found.sections.filter((section) => section.items.length > 0) }
}
