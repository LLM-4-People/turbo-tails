import { clamp } from './math.js'
import { visualDefaults } from './visual-options.js'

// Reserve the same center column before, during and after an event. This
// keeps long split-screen names still when the event description appears.
export const eventWidth = 420
export const inventoryHeight = stack => stack ? 190 : 158
export const inventoryWidth = stack => stack ? 197 : 334

// Keep the entire tray, including the temporary pickup caption, beside
// or below route signs and urgent cues. Don't resize it as signs change.
export function inventoryScale(width, belt, header, stack) {
  const height = inventoryHeight(stack)
  if (!stack) return Math.min(1, (belt - 116) / height)
  const right = width / 2 - 16, below = belt - header
  const tray = inventoryWidth(stack)
  const arrows = Math.max((right - 220) / tray, (below - 78) / height)
  const cues = Math.max((right - 144) / tray, (below - 152) / height)
  return Math.min(1, (belt - 116) / height, arrows, cues)
}

// Allow full-size feedback above the items. Beside them, leave space
// for the entire plate, its animated disc and the text outline.
export function cueWidth({ W, belt, narrow }, k, y) {
  if (!k || y + 26 <= belt - k * inventoryHeight(narrow)) return
  return W - 2 * (24 + k * inventoryWidth(narrow))
}

// DOM controls are measured in CSS pixels. Keep the layout for both
// seats while the viewport, controls and HUD preferences are stable.
export function createHudLayout(window, signal) {
  const { document } = window
  let area, cameraButton
  // A half turn can move the cutout to the other side at the same size.
  const invalidate = () => { area = undefined }
  const orientation = window.screen?.orientation
  if (orientation?.addEventListener) orientation.addEventListener('change', invalidate, { signal })
  else window.addEventListener?.('orientationchange', invalidate, { signal })
  window.visualViewport?.addEventListener('resize', invalidate, { signal })
  return (width, slot, touch, settings, lesson) => {
    const panel = touch && document.getElementById('touch')
    const visible = panel && !panel.hidden
    // An eliminated driver can still orbit the camera with pedals hidden.
    const camera = touch && !lesson && !(cameraButton ??= document.querySelector('#tools [data-go=camera]')).hidden
    const { hudScale, mapScale, minimap } = settings
    const { innerWidth: w, innerHeight: h } = window
    if (!area || area.w !== w || area.h !== h || area.width !== width ||
        area.visible !== visible || area.camera !== camera || area.lesson !== !!lesson || area.hudScale !== hudScale ||
        area.mapScale !== mapScale || area.minimap !== minimap) {
      const tools = (camera ? cameraButton : document.querySelector('[data-go=pause]')).getBoundingClientRect()
      const style = window.getComputedStyle(document.documentElement)
      const inset = edge => parseFloat(style.getPropertyValue('--inset-' + edge)) || 0
      area = {
        w, h, width, visible, camera, lesson: !!lesson, hudScale, mapScale, minimap, seats: [],
        left: inset('left'),
        right: inset('right'),
        top: inset('top'),
        bottom: inset('bottom'),
        toolsWidth: tools.width ? w - tools.left : 0,
        toolsBottom: tools.bottom,
        pedals: visible ? h - panel.getBoundingClientRect().top : 0,
      }
    }
    return area.seats[slot] ??= seatHud(slot, area)
  }
}

// Slot 0 fills the screen. Slots 1 and 2 touch different outer edges.
// Apply the inset to the HUD alone so the 3D view still fills the glass.
function seatHud(slot, area) {
  const stacked = slot && area.w < area.h
  const sideBySide = slot && !stacked
  const height = stacked ? area.h / 2 : area.h
  const left = sideBySide && slot === 2 ? 0 : area.left
  const right = sideBySide && slot === 1 ? 0 : area.right
  const top = stacked && slot === 2 ? 0 : area.top
  const bottom = stacked && slot === 1 ? 0 : area.bottom
  const tools = !slot || slot === (stacked ? 1 : 2)
  const unit = 720 / height
  const usable = height - top - bottom
  const ratio = usable / height
  const layout = hudLayout(
    (area.width - (left + right) * unit) / ratio, usable,
    tools ? Math.max(0, area.toolsWidth - right) : 0,
    Math.max(0, area.pedals - bottom), area, area.lesson,
    tools ? Math.max(0, area.toolsBottom - top) : 0
  )
  layout.x = left * unit
  layout.y = top * unit
  layout.scale *= ratio
  return layout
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

export const cueRow = (header, offset, H) => Math.max(header + (offset || 27), H * 0.22)

// The second row is centered on the seat, even when the route sign
// shifts to clear the clock. Keep both rectangles in viewport units.
export function cueBounds(box, { x = 0, y = 0, W, H, scale }, header, offset, half, radius) {
  const row = cueRow(header, offset, H)
  box.center = x + W / 2 * scale
  box.half = half * scale
  box.top = y + (row - radius) * scale
  box.bottom = y + (row + radius) * scale
  return box
}

const clearance = (plate, box) => box && plate.y > box.top && plate.y - 2 * plate.r - 2 < box.bottom
  ? Math.abs(plate.x - box.center) - box.half - 4 : Infinity

// Keep a badge next to a sign's edge when its full name no longer
// fits. Don't move a name from behind the sign onto another driver.
export function nameRoom(plate, width, compact, card, cue) {
  const primary = clearance(plate, card)
  const secondary = clearance(plate, cue)
  let gap = Math.min(primary, secondary)
  if (gap < -compact) return 0
  if (gap < compact + 8) {
    const box = primary < secondary ? card : cue
    plate.x += Math.sign(plate.x - box.center) * (compact + 8 - gap)
    gap = compact + 8
  }
  return Math.min(gap, plate.x - 2, width - plate.x - 2)
}
