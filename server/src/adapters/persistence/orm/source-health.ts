// A failed connection cleanup invalidates the shared pool for every scope.
// Mark before awaiting release or destruction so concurrent callers fail closed.
const poisoned = new WeakSet<object>();
export function isSourcePoisoned(source: object): boolean {
  return poisoned.has(source);
}
export function poisonSource(source: object): void {
  poisoned.add(source);
}
