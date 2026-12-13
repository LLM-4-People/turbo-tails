// Pairing and live diagnostics share the same physical landmarks. A seat scopes
// SVG paint servers so the two controllers can move and disconnect independently.
export function diagram(xbox, { cable, key, seat }) {
  const live = seat !== undefined
  const id = live ? 'pad' + seat : 'pair'
  const input = (i) => (live ? 'data-key="' + i + '"' : '')
  const circle = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
  const stick = (x, y, index) =>
    circle(x, y, 21, '#071531') +
    circle(x, y, 18, '#162e4b') +
    `<g ${input(index)}>${circle(x, y, 16, 'url(#' + id + 'Stick)')}${circle(x, y, 12, '#192b4b')}${circle(x, y, 6, '#223e60')}</g>`
  const upper = [68, 81],
    lower = [106, 116]
  const [stickAt, crossAt] = xbox ? [upper, lower] : [lower, upper]
  const mark = (x, y, ex, ey, text) => `
    <circle class="pair-glow" cx="${x}" cy="${y}" r="16" fill="#ffda34" opacity=".19"/>
    <path d="M${x} ${y} V${ey} H${ex}" stroke="#ffdf48" stroke-width="2.4" stroke-linejoin="round" fill="none"/>
    ${circle(x, y, 7, '#ffcf17') + circle(x, y, 3, '#fff')}
    <rect x="${ex - 44}" y="${ey - 13}" rx="13" width="88" height="26" fill="#ffdb33"/>
    <text x="${ex}" y="${ey + 5}" fill="#172144" text-anchor="middle">${text}</text>`
  const face = [
    [251, 102, 'M-4-4L4 4M-4 4L4-4', '#70cdff'],
    [272, 81, 'M5 0a5 5 0 1 1-10 0a5 5 0 1 1 10 0', '#ff8b94'],
    [230, 81, 'M-4-4H4V4H-4Z', '#ffb4e7'],
    [251, 60, 'M0-5L5 4H-5Z', '#8bffbf'],
  ]
  return `<svg class="pair-pad" viewBox="0 ${live ? '24 320 169' : '0 320 198'}" aria-hidden="true">
    <defs>
      <linearGradient id="${id}Body" x2=".15" y2="1">
        <stop stop-color="#fff"/><stop offset=".54" stop-color="#d5e9fb"/><stop offset=".87" stop-color="#839ec8"/><stop offset="1" stop-color="#d8f6ff"/>
      </linearGradient>
      <linearGradient id="${id}Stick" x2=".05" y2="1">
        <stop stop-color="#6486ad"/><stop offset=".36" stop-color="#304869"/><stop offset="1" stop-color="#0c1c37"/>
      </linearGradient>
    </defs>
    <g stroke="#7790b2" stroke-width="2" fill="#142842">
      <rect ${input(4)} x="47" y="32" width="47" height="23" rx="10"/><rect ${input(5)} x="226" y="32" width="47" height="23" rx="10"/>
      <rect x="142" y="38" width="36" height="13" rx="6"/>
      ${xbox ? '<rect x="116" y="38" width="17" height="10" rx="4"/>' : ''}
    </g>
    <path d="M67 43C38 43 29 74 21 110Q4 188 31 188Q46 190 79 137Q113 153 129 135H191Q207 153 241 137Q274 190 289 188Q316 188 299 110C291 74 282 43 253 43Z" fill="url(#${id}Body)" stroke="#f4fcff"/>
    <g fill="#152846">
      ${
        xbox
          ? `<circle ${input(16)} cx="160" cy="65" r="14"/>`
          : `<path d="M104 43H216L218 76Q219 93 242 108L253 153 241 137Q207 153 191 135H129Q113 153 79 137L67 153 78 108Q101 93 102 76Z"/><path ${input(17)} d="M108 47H212L208 80Q208 85 201 85H119Q112 85 112 80Z" fill="url(#${id}Body)" stroke="#42d5ff" stroke-width="3"/><circle ${input(16)} cx="160" cy="110" r="8" fill="#526c90"/>`
      }
      ${[8, 9].map((k, i) => `<rect ${input(k)} x="${xbox ? 120 + 65 * i : 92 + 129 * i}" y="${xbox ? 68 : 50}" width="${xbox ? 15 : 7}" height="${xbox ? 12 : 17}" rx="4"/>`).join('')}
      <g transform="translate(${crossAt.join(' ')})">
        <circle r="5"/>
        ${[12, 15, 13, 14].map((k, i) => `<path ${input(k)} transform="rotate(${i * 90})" d="M-6-19H6V-7L0-2L-6-7Z" stroke-linejoin="round" stroke="#152846" stroke-width="2"/>`).join('')}
      </g>
      ${stick(...stickAt, 10) + stick(214, 116, 11)}
      ${face
        .map(
          ([x, y, d, color], i) => `
        <g transform="translate(${x} ${y})" ${input(i)}>
          <circle r="10"/>
          ${
            xbox
              ? `<text y="4.5" fill="${['#89f8a7', '#ff8b94', '#70cdff', '#ffdb33'][i]}" text-anchor="middle" font-size="12">${'ABXY'[i]}</text>`
              : `<path d="${d}" stroke="${color}" stroke-width="2" stroke-linejoin="round" fill="none"/>`
          }
        </g>`
        )
        .join('')}
    </g>
    ${live ? '<path class="motor-light" opacity="0" d="M10 117Q1 141 5 165M301 117Q310 141 306 165M310 119Q319 144 315 165M19 117Q10 141 14 165" stroke="#ffdc2b" stroke-width="4" stroke-linecap="round" fill="none"/>' : cable ? mark(160, 44, 222, 16, 'USB') : mark(xbox ? 125 : 95, xbox ? 42 : 57, xbox ? 69 : 62, 16, key) + mark(160, xbox ? 65 : 110, 160, 166, xbox ? 'Xbox' : 'PS')}
  </svg>`
}
