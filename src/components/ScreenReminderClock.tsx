import { useConnections } from '../stores/ConnectionsContext'
import FitTime from './FitTime'

export default function ScreenReminderClock({ className, children }: { className: string; children: string }) {
  const { canSendAttention, sendAttention, attentionStatus } = useConnections()
  return (
    <button
      type="button"
      className={`${className} attention-trigger`}
      disabled={!canSendAttention}
      aria-label="Send screen reminder"
      title={attentionStatus}
      onClick={() => sendAttention('screen')}
    >
      <FitTime>{children}</FitTime>
    </button>
  )
}
