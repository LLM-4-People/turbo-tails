import * as words from './dictionary.js'
import { tr } from './i18n.js'
import { vaultPressure, vaultReady, vaultTiming, vaultWindow } from './vault.js'

// The cyan fill tracks loaded suspension. The white pin follows time
// to the summit, and the gold segment is the actual release window.
const { lead, start, end } = vaultTiming
export const vaultVisible = (p, phase) => Number.isFinite(phase) && (phase > 0 || p.slide > 0)
export const vaultRelease = (p, phase) => vaultReady(p) && vaultWindow(phase)

const rate = 152 / (lead - end)
const charge = (lead - start) * rate
export function vaultGauge(c, p, phase, key, { plate, label, stripe, poly, ice, yellow, ink }) {
  const release = vaultRelease(p, phase)
  const hue = release ? yellow : ice
  const text = release ? tr(words.hudStuntRelease) : tr(words.hudVaultHold, key)
  plate(c, -90, 47, 170, 39, hue)
  poly(c, hue, -78, 67, -69, 59, -60, 67, -60, 60, -69, 52, -78, 60)
  label(c, text, 11, 60, 18, hue, 'center', 0, false, 124)
  stripe(c, -80, 72, charge, 7, '#55769c')
  stripe(c, -80, 72, charge * vaultPressure(p), 7, ice)
  stripe(c, -80 + charge, 72, 152 - charge, 7, yellow)
  const pin = -83 + (lead - phase) * rate
  stripe(c, pin - 2, 68, 9, 15, ink)
  stripe(c, pin, 69, 5, 13, 'white')
}
