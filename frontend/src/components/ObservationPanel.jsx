// <!-- Lucian UX/UI Prompt #044 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#044 -->
import { ChartSkeleton } from './LoadingSkeleton'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import './ObservationPanel.css'

const ObsTrendChart = lazy(() => import('./ObsTrendChart'))

export default function ObservationPanel({ id, open, bvid, observedAt }) {
  const body = useRef(null)
  const [retained, setRetained] = useState(false)

  useEffect(() => {
    if (open) {
      setRetained(true)
      return
    }
    if (!retained) return
    // Wait only for the grid transition, never the loading spinner. A
    // reversed close must not unmount the chart during the next opening.
    const transitions = body.current.getAnimations?.() ?? []
    if (!transitions.length) {
      setRetained(false)
      return
    }
    let cancelled = false
    Promise.allSettled(transitions.map(t => t.finished)).then(() => {
      if (!cancelled) setRetained(false)
    })
    return () => { cancelled = true }
  }, [open, retained])

  return (
    <div ref={body} className="obs-disclosure" data-open={open} inert={open ? undefined : ''}>
      <div>
        <div className="obs-disclosure-content">
          {(open || retained) && (
            <div id={id} className="video-card-panel">
              <Suspense fallback={<ChartSkeleton/>}>
                <ObsTrendChart bvid={bvid} observedAt={observedAt} />
              </Suspense>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
