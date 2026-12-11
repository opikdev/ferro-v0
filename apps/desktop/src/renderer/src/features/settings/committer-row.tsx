import type { GitIdentity, Project } from '@ferro/protocol'
import { useState } from 'react'

import { useFetched } from '@/features/daemon/use-fetched'
import { attempt } from '@/features/threads/store'

import { Field, Row } from './parts'

/** Who the project's commits are made as, which Ferro filled in if git had no one. */
export function CommitterRow({ project }: { project: Project }) {
  const [saved, setSaved] = useState(0)
  const fetched = useFetched(
    project.id,
    () => window.ferro.request('project.committer', { project: project.id }),
    saved,
  )
  if (fetched.state !== 'ready') return null
  const committer: GitIdentity = fetched.value ?? { name: '', email: '' }
  const save = async (next: GitIdentity) => {
    const done = await attempt(() =>
      window.ferro.request('project.setCommitter', { project: project.id, ...next }),
    )
    if (done) setSaved(saved + 1)
  }
  return (
    <Row title="Commits as" detail="The name and email on every change saved here">
      <Field
        label="Name"
        value={committer.name}
        placeholder="Name"
        onSave={(name) => void save({ ...committer, name })}
        className="w-32"
      />
      <Field
        label="Email"
        value={committer.email}
        placeholder="Email"
        onSave={(email) => void save({ ...committer, email })}
        className="w-48"
      />
    </Row>
  )
}
