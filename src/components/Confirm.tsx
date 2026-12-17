import { t } from '../i18n'
import { ModalBox } from './ui'

export function Confirm({
  title,
  text,
  action,
  cancel,
  confirm,
}: {
  title: string
  text: string
  action: string
  cancel: () => void
  confirm: () => void
}) {
  return (
    <ModalBox title={title} close={cancel}>
      <p>{text}</p>
      <div className="actions">
        <button onClick={cancel}>{t('Cancel')}</button>
        <button className="danger" onClick={confirm}>
          {action}
        </button>
      </div>
    </ModalBox>
  )
}
