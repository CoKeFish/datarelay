export const stamp = (t: number) =>
  new Date(t).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
export const shortDate = (d: string) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
export const relative = (t: number, now: number) => {
  const s = Math.max(0, Math.floor((now - t) / 1000))
  return s < 10
    ? 'Just now'
    : s < 60
      ? s + 's ago'
      : s < 3600
        ? Math.floor(s / 60) + 'm ago'
        : s < 86400
          ? Math.floor(s / 3600) + 'h ago'
          : Math.floor(s / 86400) + 'd ago'
}

const explorer = 'https://stellar.expert/explorer/testnet/'
export const txUrl = (hash: string) => explorer + 'tx/' + hash
export const contractUrl = (id: string) => explorer + 'contract/' + id
