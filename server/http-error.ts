/** A refusal with the status that the visitor gets. */
export class HttpError extends Error {
  status: number
  reason?: string
  /** `cause` is for the log of the server. The visitor gets only the message. */
  constructor(status: number, message: string, reason?: string, cause?: unknown) {
    super(message, { cause })
    this.status = status
    this.reason = reason
  }
}
