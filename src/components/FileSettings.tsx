import type { Source } from '../../shared/model.ts'
import { DisplayFiles } from '../desktop/DisplayFiles.tsx'
import type { Workspace } from '../lib/store.ts'
import { WorkspaceFiles } from './WorkspaceFiles.tsx'

export default function FileSettings({
  source,
  onDisplay,
  w,
  onImport,
}: {
  source: Source
  onDisplay: () => void
  w: Workspace
  onImport: (patch: Partial<Workspace>) => void
}) {
  return (
    <>
      <DisplayFiles source={source} onApplied={onDisplay} />
      <WorkspaceFiles w={w} apply={onImport} source={source} />
    </>
  )
}
