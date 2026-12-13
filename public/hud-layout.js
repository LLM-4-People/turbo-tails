import { clamp } from './math.js'
import { visualDefaults } from './visual-options.js'

// Reserve the same center column before, during and after an event. This
// keeps long split-screen names still when the event description appears.
export const eventWidth = 420
export const inventoryHeight = stack => stack ? 190 : 158
export const inventoryWidth = stack => stack ? 197 : 334

// On short split views, fit the stack next to or below both the fork
// arrows and the pickup callout. Hold its size even when the signs leave.
export function inventoryScale(width, belt, header, stack) {
  const height = inventoryHeight(stack)
  if (!stack) return Math.min(1, (belt - 116) / height)
  const right = width / 2 - 16, below = belt - header
  const arrows = Math.max(right - 220, below - 78)
  const award = Math.max(right - 124, below - 152)
  return Math.min(height, belt - 116, arrows, award) / height
}

// Allow full-size feedback above the items. Beside them, leave space
// for the entire plate, its animated disc and the text outline.
export function cueWidth({ W, belt, narrow }, k, y) {
  if (!k || y + 26 <= belt - k * inventoryHeight(narrow)) return
  return W - 2 * (24 + k * inventoryWidth(narrow))
}

// Measure the controls in CSS pixels and lay out the HUD in the same
// 720-unit view used by both renderers. Each seat owns its own safe area.
export function hudLayout(width, cssHeight, right, controls, settings, lesson = false, toolsBottom = 0) {
  const available = 720 * (1 - controls / cssHeight)
  const wide = width / 860
  const room = Math.max(wide, available / 556)
  const normal = Math.min(width / 680, clamp(650 / cssHeight, 1, 1.24), room)
  const requested = normal * ((settings.hudScale ?? visualDefaults.hudScale) / 100)
  const topWidth = width - right * 720 / cssHeight
  // Keep both standings panels beside the pause button and the widest
  // route sign on screen. A stacked inventory needs more vertical room.
  const limit = Math.min(
    width / (lesson ? 680 : 600), topWidth / 420,
    available / 414, room
  )
  const scale = Math.min(requested, Math.max(normal, limit))
  const unit = (cssHeight * scale) / 720
  const W = width / scale, H = 720 / scale
  const edge = W - 20 - right / unit
  const bottom = H - 18 - controls / unit
  const enlarged = scale > normal
  const narrow = W < 1000 || edge - W / 2 < 415
  const showMap = !lesson && (settings.minimap ?? visualDefaults.minimap)
  const overhead = showMap && H > W * 1.26
  // A wide route badge reaches 18 + 220 × 1.05 units left of center.
  // Leave six more for the name outline and tall accents.
  const nameEnd = narrow || overhead ? edge - 182 : W / 2 - 255
  let mapWidth = 0
  if (showMap) {
    // Reserve the whole item stack even with an empty inventory. The
    // arrow never jumps around as a player collects or spends a bonus.
    const base = overhead ? clamp(H * 0.28, 264, 324) : clamp(W / 2 - H * 0.16 - 16, 214, 264)
    const space = overhead ? W - 32 : Math.min(W / 2 - 42, 2 * (bottom - (scale > wide ? 368 : 278)))
    const wanted = base * ((settings.mapScale ?? visualDefaults.mapScale) / 100)
    mapWidth = Math.min(wanted, enlarged ? space : Math.max(base, space))
  }
  const mapX = overhead ? (W - mapWidth) / 2 : W - mapWidth - 16
  // The centered map's right margin equals its left margin.
  const mapTop = overhead
    ? Math.max(114, mapX * unit < right ? toolsBottom / unit + 8 : 0)
    : bottom - mapWidth / 2
  const belt = !mapWidth || overhead ? bottom : mapTop - 12
  return { scale, W, H, edge, nameEnd, bottom, narrow, overhead, mapX, mapTop, mapWidth, belt }
}
