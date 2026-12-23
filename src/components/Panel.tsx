import { Component, Suspense, type ReactNode } from 'react'
import { Dialog } from './Core.tsx'

interface Props {
  name: string
  children: ReactNode
  scope?: string
  close?: () => void
  owner?: Document
  loading?: ReactNode
}

// A failed dynamic import stays rejected for this document. Never refresh
// the workstation automatically or expose the exception in a failure panel.
// Keep other views, feeds and unsaved drafts mounted until the user is ready.
export class Panel extends Component<Props, { failed: boolean; scope?: string }> {
  state = { failed: false, scope: this.props.scope }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  static getDerivedStateFromProps(props: Props, state: { scope?: string }) {
    return props.scope === state.scope ? null : { failed: false, scope: props.scope }
  }
  render() {
    const { name, loading, close, owner, children } = this.props
    if (this.state.failed) {
      const message = (
        <div className="error-panel" role="alert">
          <span>
            {name} couldn’t open. You can use other tools. Save any open work before reloading Orbit.
          </span>
        </div>
      )
      return close ? (
        <Dialog title={name} close={close} owner={owner}>
          {message}
        </Dialog>
      ) : (
        message
      )
    }
    const fallback = loading ?? <span role="status">Opening {name}…</span>
    return <Suspense fallback={fallback}>{children}</Suspense>
  }
}
