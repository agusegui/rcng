// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyListener = (...args: any[]) => void

/** Tiny typed event emitter. `on` returns an unsubscribe function. */
export class Emitter<Events extends Record<string, unknown[]>> {
    private listeners = new Map<keyof Events, Set<AnyListener>>()

    on<K extends keyof Events>(name: K, listener: (...args: Events[K]) => void): () => void {
        let set = this.listeners.get(name)
        if (!set) {
            set = new Set()
            this.listeners.set(name, set)
        }
        set.add(listener)
        return () => set.delete(listener)
    }

    emit<K extends keyof Events>(name: K, ...args: Events[K]): void {
        const set = this.listeners.get(name)
        if (!set) return
        for (const listener of set) listener(...args)
    }
}
