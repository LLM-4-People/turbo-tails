// Keep generated files in the local tab. Release each URL after the click,
// including when downloads are blocked by the host.
export function downloadFile(window, name, blob) {
  let url
  try {
    if (!blob) return false
    const link = window.document.createElement('a')
    if (window.HTMLAnchorElement && !('download' in link)) return false
    link.download = 'Turbo-Tails' + name
    link.href = url = window.URL.createObjectURL(blob)
    link.click()
    return true
  } catch { return false } finally {
    if (url) window.setTimeout(() => window.URL.revokeObjectURL(url), 0)
  }
}
