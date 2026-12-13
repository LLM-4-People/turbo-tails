// Keep derived data on its owner. A private symbol and a non-enumerable
// property leave spreads, structured clones and network snapshots clean.
export function instance(owner, key, initialize, ...args) {
  if (Object.hasOwn(owner, key)) return owner[key]
  const value = initialize(owner, ...args)
  if (Object.isExtensible(owner))
    Object.defineProperty(owner, key, { value, configurable: true })
  return value
}

const empty = () => ({})

// Keep one result per owner when its source can change independently.
// Publish the new version only after a successful rebuild.
export function instanceBy(owner, key, version, initialize, ...args) {
  const slot = instance(owner, key, empty)
  if (!Object.is(version, slot.version) || !Object.hasOwn(slot, 'value')) {
    slot.value = initialize(owner, version, ...args)
    slot.version = version
  }
  return slot.value
}
