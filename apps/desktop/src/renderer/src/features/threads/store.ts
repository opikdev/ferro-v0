import type {
  AgentRequest,
  Answer,
  Attachment,
  CreateThread,
  Notice,
  Project,
  ProjectId,
  PromptId,
  SendMode,
  Thread,
  ThreadId,
} from '@ferro/protocol'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { useDaemonStatus } from '@/features/daemon/status'
import type { Placement } from '@/features/layout/columns'
import { useLayout, visibleThreads } from '@/features/layout/store'
import { showError } from '@/features/notices/show'

import { dropThreadDraft } from './drafts'
import {
  applyDelta,
  applyEvent,
  applyEvents,
  EMPTY_TRANSCRIPT,
  type Transcript,
} from './transcript'

interface ThreadsState {
  projects: Project[]
  threads: Thread[]
  /** Only for threads that have been opened. */
  transcripts: Partial<Record<ThreadId, Transcript>>
  /** The project a new thread starts in, when the user picked one; else the last used. */
  composeProject: ProjectId | null
  /** The named agent the new thread goes to, by name; `null` for none. */
  composeAgent: string | null
  /** When each thread was last looked at, to mark finished ones the user hasn't seen. */
  seen: Partial<Record<ThreadId, number>>
  /** The first list has arrived; until then the sidebar shows placeholders. */
  loaded: boolean
}

const STORAGE_KEY = 'ferro.threads'

export const useThreads = create<ThreadsState>()(
  persist(
    (): ThreadsState => ({
      projects: [],
      threads: [],
      transcripts: {},
      composeProject: null,
      composeAgent: null,
      seen: {},
      loaded: false,
    }),
    {
      name: STORAGE_KEY,
      // So a thread that finished while Ferro was closed still shows as new.
      partialize: ({ seen }): Pick<ThreadsState, 'seen'> => ({ seen }),
    },
  ),
)

export function useThread(id: ThreadId | null): Thread | undefined {
  return useThreads((state) => state.threads.find((thread) => thread.id === id))
}

export function projectOf(projects: readonly Project[], id: ProjectId): Project | undefined {
  return projects.find((project) => project.id === id)
}

/** Keeps the store in step with ferrod; returns a function that stops. */
export function syncThreads(): () => void {
  const stopNotices = window.ferro.onNotice(receive)
  const stopStatus = useDaemonStatus.subscribe((status, previous) => {
    if (status.state === 'connected' && previous.state !== 'connected') void attempt(refresh)
  })
  if (useDaemonStatus.getState().state === 'connected') void attempt(refresh)
  const stopShown = useLayout.subscribe((layout, previous) => {
    if (layout.columns !== previous.columns || layout.shown !== previous.shown) look()
  })
  look()
  return () => {
    stopNotices()
    stopStatus()
    stopShown()
  }
}

/** The threads the columns showed last time the layout changed. */
let lastShown: readonly ThreadId[] = []

/** Marks threads that came on screen seen, and loads any whose transcript isn't here yet. */
function look(): void {
  const shown = visibleThreads(useLayout.getState())
  const arrived = shown.filter((id) => !lastShown.includes(id))
  lastShown = shown
  const { seen, transcripts, threads, loaded } = useThreads.getState()
  if (arrived.length > 0) {
    const now = Date.now()
    useThreads.setState({
      seen: { ...seen, ...Object.fromEntries(arrived.map((id) => [id, now])) },
    })
  }
  // Until the first list arrives, `refresh` loads what is on screen.
  if (!loaded) return
  for (const id of shown) {
    if (!transcripts[id] && threads.some((thread) => thread.id === id))
      void attempt(() => loadEvents(id))
  }
}

/**
 * Opens the new-thread composer in `project`, or else in the project last used, for the named
 * agent `agent` when given.
 */
export function newThread(project?: ProjectId, agent?: string): void {
  useThreads.setState({ composeProject: project ?? null, composeAgent: agent ?? null })
  useLayout.getState().newScreen()
}

export function chooseComposeAgent(agent: string | null): void {
  useThreads.setState({ composeAgent: agent })
}

export function chooseComposeProject(project: ProjectId): void {
  useThreads.setState({ composeProject: project })
}

export function closeNewThread(): void {
  useLayout.getState().closeNewScreen()
}

/** Shows thread `id`, by default in place of the thread the user is in, or `'beside'` it. */
export function openThread(id: ThreadId, where?: Placement): void {
  useThreads.setState((state) => ({ seen: { ...state.seen, [id]: Date.now() } }))
  useLayout.getState().openThread(id, where)
}

/** Starts a thread in `project`, or with no project when `null`. */
export async function createThread(
  project: ProjectId | null,
  prompt: string,
  choice: Pick<
    CreateThread,
    | 'provider'
    | 'model'
    | 'effort'
    | 'workflow'
    | 'kind'
    | 'workIn'
    | 'from'
    | 'branchName'
    | 'agent'
  >,
  attachments: readonly Attachment[] = [],
): Promise<boolean> {
  const thread = await attempt(() =>
    window.ferro.request('thread.create', {
      project,
      prompt,
      ...choice,
      attachments: attachments.map((each) => each.id),
    }),
  )
  if (!thread) return false
  upsertThread(thread)
  useLayout.getState().bindNewScreen(thread.id)
  return true
}

export async function sendTurn(
  thread: ThreadId,
  prompt: string,
  mode: SendMode = 'now',
  attachments: readonly Attachment[] = [],
): Promise<boolean> {
  const sent = await attempt(() =>
    window.ferro.request('turn.send', {
      thread,
      prompt,
      mode,
      attachments: attachments.map((each) => each.id),
    }),
  )
  return sent !== undefined
}

export function editQueued(thread: ThreadId, id: PromptId, prompt: string): void {
  void attempt(() => window.ferro.request('queue.edit', { thread, id, prompt }))
}

export function removeQueued(thread: ThreadId, id: PromptId): void {
  void attempt(() => window.ferro.request('queue.remove', { thread, id }))
}

export function sendQueuedNow(thread: ThreadId, id: PromptId): void {
  void attempt(() => window.ferro.request('queue.sendNow', { thread, id }))
}

export function resumeQueue(thread: ThreadId): void {
  void attempt(() => window.ferro.request('queue.resume', { thread }))
}

export function interruptTurn(thread: ThreadId): void {
  void attempt(() => window.ferro.request('turn.interrupt', { thread }))
}

export function answerRequest(thread: ThreadId, request: AgentRequest, answer: Answer): void {
  void attempt(() =>
    window.ferro.request('request.answer', { thread, request: request.id, answer }),
  )
}

async function refresh(): Promise<void> {
  const [projects, threads] = await Promise.all([
    window.ferro.request('project.list', null),
    window.ferro.request('thread.list', null),
  ])
  // Transcripts off screen may have missed events while disconnected; they reload when shown.
  const shown = visibleThreads(useLayout.getState()).filter((id) =>
    threads.some((thread) => thread.id === id),
  )
  useThreads.setState((state) => ({
    projects,
    threads,
    loaded: true,
    // Threads from before this session count as seen, so only new finishes stand out.
    seen: Object.fromEntries(
      threads.map((thread) => [thread.id, state.seen[thread.id] ?? thread.updatedAt]),
    ),
    transcripts: Object.fromEntries(
      shown.flatMap((id) => {
        const kept = state.transcripts[id]
        return kept ? [[id, kept]] : []
      }),
    ),
  }))
  // Threads that are gone leave the screen, and tools kept for them, or long unopened, go.
  useLayout.getState().pruneTools((id) => threads.some((thread) => thread.id === id))
  await Promise.all(shown.map((id) => loadEvents(id)))
}

/** Fetches what the transcript is missing, or all of it when it has a gap. */
async function loadEvents(thread: ThreadId): Promise<void> {
  const known = useThreads.getState().transcripts[thread] ?? EMPTY_TRANSCRIPT
  const events = await window.ferro.request('thread.events', { thread, after: known.seq })
  const applied = applyEvents(known, events)
  if (applied === 'gap') {
    const all = await window.ferro.request('thread.events', { thread, after: 0 })
    const fresh = applyEvents(EMPTY_TRANSCRIPT, all)
    if (fresh !== 'gap' && fresh !== 'seen') setTranscript(thread, fresh.transcript)
    return
  }
  if (applied !== 'seen') setTranscript(thread, applied.transcript)
}

function receive(notice: Notice): void {
  switch (notice.method) {
    case 'thread.updated':
      upsertThread(notice.params)
      return
    case 'thread.removed':
      dropThread(notice.params.thread)
      dropThreadDraft(notice.params.thread)
      return
    case 'thread.event': {
      const { thread } = notice.params
      const transcript = useThreads.getState().transcripts[thread]
      if (!transcript) return
      const applied = applyEvent(transcript, notice.params)
      if (applied === 'gap') void attempt(() => loadEvents(thread))
      else if (applied !== 'seen') setTranscript(thread, applied.transcript)
      return
    }
    case 'thread.delta': {
      const { thread } = notice.params
      const transcript = useThreads.getState().transcripts[thread]
      if (transcript) setTranscript(thread, applyDelta(transcript, notice.params))
      return
    }
    case 'project.updated': {
      const project = notice.params
      useThreads.setState((state) => {
        const index = state.projects.findIndex((each) => each.id === project.id)
        return {
          projects: index < 0 ? [...state.projects, project] : state.projects.with(index, project),
        }
      })
      return
    }
    case 'project.removed': {
      const { project } = notice.params
      useThreads.setState((state) => ({
        projects: state.projects.filter((each) => each.id !== project),
        composeProject: state.composeProject === project ? null : state.composeProject,
      }))
      return
    }
    case 'project.cloneProgress':
    case 'speech.updated':
    case 'terminal.output':
    case 'terminal.updated':
    case 'task.updated':
    case 'task.removed':
    case 'settings.updated':
    case 'spend.updated':
    case 'budget.warned':
    case 'setup.output':
      return
  }
}

export function upsertThread(thread: Thread): void {
  // An archived thread leaves every live list; the sidebar's Archived view fetches its own.
  if (thread.archivedAt !== null) {
    dropThread(thread.id)
    return
  }
  useThreads.setState((state) => {
    // A thread joining the list (new, or restored from the archive) isn't news until it changes.
    const shown = visibleThreads(useLayout.getState()).includes(thread.id)
    const looked = shown || state.seen[thread.id] === undefined
    const seen = looked ? { ...state.seen, [thread.id]: thread.updatedAt } : state.seen
    const others = state.threads.filter((each) => each.id !== thread.id)
    return { threads: [...others, thread], seen }
  })
}

export function dropThread(id: ThreadId): void {
  // Archived or deleted anywhere, it leaves the screen as it does when archived here.
  useLayout.getState().releaseThreads([id])
  useThreads.setState((state) => {
    const { [id]: _transcript, ...transcripts } = state.transcripts
    const { [id]: _seen, ...seen } = state.seen
    return {
      threads: state.threads.filter((thread) => thread.id !== id),
      transcripts,
      seen,
    }
  })
}

function setTranscript(thread: ThreadId, transcript: Transcript): void {
  useThreads.setState((state) => ({ transcripts: { ...state.transcripts, [thread]: transcript } }))
}

/** Runs a request, showing its error instead of throwing. */
export async function attempt<T>(request: () => Promise<T>): Promise<T | undefined> {
  try {
    return await request()
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error))
    return undefined
  }
}

/** Whether the thread's project is a plain folder outside git: no branches, changes or rewind. */
export function useInPlainFolder(thread: Pick<Thread, 'project'> | undefined): boolean {
  return useThreads(
    (state) =>
      state.projects.find((project) => project.id === thread?.project)?.defaultBranch === null,
  )
}
