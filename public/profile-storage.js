export const profileKey = 'turbo-tails-settings'

function decode(raw) {
  try {
    const data = JSON.parse(raw)
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {}
  return {}
}

// Another tab can save before its storage event reaches this page. Apply
// only this session's edits to the latest record. Seat arrays have stable
// indices, while a playlist or a device selection is replaced as a unit.
function merge(before, local, latest, field) {
  if (before === local) return latest
  if (!local || typeof local !== 'object') return local
  if (!before || field === 'playlist' || field === 'sony')
    return JSON.stringify(before) === JSON.stringify(local) ? latest : local
  if (!latest || typeof latest !== 'object' || Array.isArray(local) !== Array.isArray(latest)) {
    if (JSON.stringify(before) === JSON.stringify(local)) return latest
    latest = Array.isArray(local) ? [] : {}
  }
  for (const name in before) if (!Object.hasOwn(local, name)) delete latest[name]
  for (const name in local) latest[name] = merge(before[name], local[name], latest[name], name)
  return latest
}

export function profileStorage(window) {
  const read = () => window.localStorage.getItem(profileKey)
  let source, synced
  try { source = read() } catch {}

  // Sony access follows other tabs live. Treat that update as the new
  // baseline so a subsequent release is always a local edit.
  function syncSony(settings) {
    const value = decode(read()).settings?.sony
    synced = Array.isArray(value) ? value : []
    settings.sony = synced
  }

  function writer(snapshot) {
    // Compare against the normalized settings the player actually saw.
    // A single writer needs only one serialization per edit and no parse.
    let previous = JSON.stringify(snapshot())
    return () => {
      const current = snapshot()
      const next = JSON.stringify(current)
      if (!synced && next === previous && source === previous) return
      const latest = read()
      let output = next
      if (synced || latest !== source) {
        const before = JSON.parse(previous)
        if (synced) before.settings.sony = synced
        output = JSON.stringify(merge(before, current, decode(latest)))
      }
      if (output !== latest) window.localStorage.setItem(profileKey, output)
      source = previous = next
      synced = undefined
    }
  }

  return { key: profileKey, saved: decode(source), writer, syncSony }
}
