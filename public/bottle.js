export function bottleIcon(c, x, y, size) {
  c.save()
  c.translate(x, y)
  c.scale(size / 100, size / 100)
  c.rotate(-0.55)
  const ink = '#370955'
  // The liquid glows outwards. The glass, cork and bubbles catch light across their width.
  const gradient = (r, ...colors) => {
    const g = r > 0
      ? c.createLinearGradient(-r, 0, r, 0)
      : c.createRadialGradient(-10, 0, 0, 0, 10, -r)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  const draw = (d, color, width, edge = ink) => {
    const path = new Path2D(d)
    if (width) {
      c.strokeStyle = edge
      c.lineWidth = width
      c.stroke(path)
    }
    c.fillStyle = color
    c.fill(path)
  }
  c.lineJoin = 'round'
  const gold = gradient(17, '#c40', '#ff8', '#f90', '#a20', '#fe4')
  draw('M-10-34L-12-45Q0-51 12-45L10-34Z', gold, 5)
  draw('M-12-34V-22A34 34 0 1 0 12-22V-34Z', gradient(34, '#4ff', '#fff', '#fd6', '#f82', '#70b', '#aef'), 5)
  draw('M-20-13Q-11-18 4-6T30 4A31 31 0 1 1-20-13', gradient(-32, '#fae', '#f09', '#c0e', '#40a', '#f6f'), 2, '#fff')
  draw('M-18-34Q0-40 18-34V-25Q0-20-18-25Z', gold, 4)
  draw('M-17-33Q1-37 17-33Q-2-39-17-33M-11-45Q0-48 11-45Q0-42-11-45M-12-31V-26Q-9-26-8-32', '#fff')
  // The turn curls into the centre of the fizz.
  draw(
    'M0 10C5 14 0 17-4 15C-13 11-5 0 4 4C18 9 11 28-4 27C-19 26-27 5-7-5C-20 8-12 22-1 21C9 20 10 10 4 9Q-1 8 0 10',
    gradient(16, '#fff', '#6ff', '#0cd'), 3
  )
  draw(
    'M-7 10Q-4 2 4 6Q-2 6-7 10M-30 8Q-30-4-21-10C-13-14-12-8-21-4Q-26-2-30 8' +
    'M14 36Q26 28 28 16Q31 33 14 36M21 3Q26 9 26 13Q29 6 21 3M-22-12Q-18-20-12-20Q-7-20-10-17Z',
    '#fff'
  )
  draw('M-32-32Q-32-21-22-21Q-32-21-32-10Q-32-21-42-21Q-32-21-32-32', '#fff', 2, '#5fe')
  const fizz = gradient(5, '#42c', '#6ff', '#0af')
  for (const [a, b, r] of [[30, -23, 1], [25, -34, 0.6], [9, -13, 0.4], [21, -4, 0.6], [20, 5, 0.3]]) {
    c.save()
    c.translate(a, b)
    c.scale(r, r)
    draw('M0-5A5 5 0 1 1-.1-5', fizz, 2)
    draw('M-3 1Q-2-2 2-3Q-4-5-3 1M1 4Q3 3 4 0Q4 4 1 4', '#fff')
    c.restore()
  }
  c.restore()
}
