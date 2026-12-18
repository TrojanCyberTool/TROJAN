export type InvestigationSeverity = 'Critical' | 'High' | 'Medium'
export type InvestigationStatus = 'Investigating' | 'Open' | 'Resolved'

export type InvestigationRecord = {
  id: string
  type: string
  severity: InvestigationSeverity
  status: InvestigationStatus
}

type CoreEventMap = {
  'investigation.created': { investigation: InvestigationRecord; occurredAt: string }
  'investigation.updated': { investigation: InvestigationRecord; occurredAt: string }
}

type EventHandler<T> = (payload: T) => void

class CoreEventBus {
  private readonly listeners = new Map<string, Set<EventHandler<unknown>>>()

  subscribe<K extends keyof CoreEventMap>(event: K, handler: EventHandler<CoreEventMap[K]>): () => void {
    let handlers = this.listeners.get(event)
    if (!handlers) {
      handlers = new Set<EventHandler<unknown>>()
      this.listeners.set(event, handlers)
    }

    handlers.add(handler as EventHandler<unknown>)
    return () => {
      handlers?.delete(handler as EventHandler<unknown>)
      if (handlers?.size === 0) this.listeners.delete(event)
    }
  }

  publish<K extends keyof CoreEventMap>(event: K, payload: CoreEventMap[K]): void {
    this.listeners.get(event)?.forEach(handler => handler(payload))
  }
}

export const trojanCore = {
  events: new CoreEventBus(),
}
