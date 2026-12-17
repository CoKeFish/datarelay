import { Activity, CheckCircle2, TriangleAlert } from 'lucide-react'
import type { Log } from '../engine'
import { stamp } from '../format'

const icons = { ok: CheckCircle2, warn: TriangleAlert, info: Activity }

export function ActivityLog({ logs }: { logs: Log[] }) {
  return (
    <div className="table">
      {logs.map((log, i) => {
        const Icon = icons[log.kind]
        return (
          <div className={'log ' + log.kind} key={i}>
            <Icon />
            <div>
              <strong>{log.title}</strong>
              <small>{log.detail}</small>
            </div>
            <time>{stamp(log.time)}</time>
          </div>
        )
      })}
    </div>
  )
}
