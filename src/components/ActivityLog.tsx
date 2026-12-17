import { Activity, CheckCircle2, TriangleAlert } from 'lucide-react'
import type { Log } from '../engine'
import { label } from '../i18n'
import { stamp, activityDetail } from '../format'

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
              <strong>{label(log.title)}</strong>
              <small>{activityDetail(log)}</small>
            </div>
            <time>{stamp(log.time)}</time>
          </div>
        )
      })}
    </div>
  )
}
