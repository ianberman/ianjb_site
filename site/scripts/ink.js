/* Everything drawn on the page apart from the border: outlines, separators, post branches, icons, link
   underlines. An element with data-ink="…" gets the drawing of that name from KINDS, in the same loose pen
   everywhere. Each element keeps its own random numbers, so it's drawn the same way again when its size
   changes. A point is [x, y] in px from the element's top left corner. */
const Ink = (() => {
  const BLUE = '#1736ff' // --blue in style.css
  const PEN_COLOURS = [BLUE, '#2450ea', '#2b6cc4', '#1f5fd8'] // no violet: it looks like a visited link
  const PEN = 1.35 // the only three line weights
  const LIGHT_PEN = .85
  const ICON_PEN = 1.5

  const markerLean = Chance.random() < .5 ? -1 : 1 // which way the marker strokes lean on this visit
  let markerCount = 0

  // --- points and lines

  const round = value => value.toFixed(1)
  const jitter = (random, size) => (random() - .5) * size
  const nudge = (random, points, size) =>
    points.map(([x, y]) => [x + jitter(random, size), y + jitter(random, size)])

  // the point at a fraction of the way from a to b, moved sideways
  function between(a, b, fraction, sideways = 0) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const length = Math.hypot(dx, dy)
    return [a[0] + dx * fraction - dy / length * sideways, a[1] + dy * fraction + dx / length * sideways]
  }

  // the point some px past b, coming from a
  function past(a, b, distance) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const length = Math.hypot(dx, dy)
    return [b[0] + dx / length * distance, b[1] + dy / length * distance]
  }

  const spread = values => Math.max(...values) - Math.min(...values)

  // a hand-drawn way from a to b, with one point about every `gap` px. A long one that comes out as if drawn with a
  // ruler is drawn again
  function wobble(random, a, b, size, gap) {
    const steps = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / gap))
    let sideways
    do sideways = Array.from({ length: steps + 1 }, () => jitter(random, 2 * size))
    while (steps > 3 && spread(sideways) < 1.2 * size)
    return sideways.map((distance, i) => between(a, b, i / steps, distance))
  }

  // a smooth curve along the points, as SVG path data
  function curve(points) {
    const text = ([x, y]) => `${round(x)} ${round(y)}`
    const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    let path = 'M' + text(points[0])
    for (let i = 1; i < points.length - 1; i++) {
      path += `Q${text(points[i])} ${text(middle(points[i], points[i + 1]))}`
    }
    return path + 'L' + text(points[points.length - 1])
  }

  const stroke = (points, weight = PEN) =>
    `<path class="pen" style="stroke-width:calc(${weight}px*var(--pen-weight,1))" d="${curve(points)}"/>`

  function strokeCount(random) {
    const dice = random()
    return dice < .38 ? 1 : dice < .78 ? 2 : 3
  }

  // --- shapes and fills

  const corners = (width, height, inset) => [
    [inset(), inset()],
    [width - inset(), inset()],
    [width - inset(), height - inset()],
    [inset(), height - inset()]
  ]

  // cut out with scissors: nearly straight sides, a slight change of direction here and there, sharp corners
  function cutOut(random, width, height, { inset = 0, uneven = 3, kink = .75 } = {}) {
    const points = []
    corners(width, height, () => inset + random() * uneven).forEach((corner, i, all) => {
      const next = all[(i + 1) % 4]
      points.push(corner)
      for (let along = .12 + random() * .3; along < .9; along += .2 + random() * .38) {
        points.push(between(corner, next, along, jitter(random, 2 * kink)))
      }
    })
    return 'M' + points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L') + 'Z'
  }

  const fill = path => `<path class="marker" d="${path}"/>`

  // a flat fill, with the faintest trace of diagonal marker strokes in it
  function markerFill(random, width, height, inset) {
    const shape = cutOut(random, width, height, { inset, kink: 1.25 })
    const id = `marker-${++markerCount}`
    const tilt = Math.tan((24 + random() * 14) * Math.PI / 180) * height * markerLean
    let strokes = ''
    let x = -Math.abs(tilt) - random() * 20
    while (x < width + Math.abs(tilt)) {
      const step = 15 + random() * 11
      const right = x + step + 2.5
      const bottomShift = tilt + jitter(random, 5)
      const opacity = (.04 + random() * .1).toFixed(3)
      strokes += `<path class="marker" style="fill-opacity:${opacity}" d="M${round(x)} 0L${round(right)} 0` +
        `L${round(right + bottomShift)} ${height}L${round(x + bottomShift)} ${height}Z"/>`
      x += step
    }
    return `<clipPath id="${id}"><path d="${shape}"/></clipPath>${fill(shape)}` +
      `<g clip-path="url(#${id})">${strokes}</g>`
  }

  function pictureIn(element) {
    const picture = element.querySelector(':scope > img, :scope > picture > img')
    return picture?.clientWidth ? picture : null // it has no size until it has loaded
  }

  function cutPicture(random, picture, options) {
    picture.style.clipPath = `path("${cutOut(random, picture.clientWidth, picture.clientHeight, options)}")`
  }

  const slightTurn = random => `rotate(${jitter(random, .6).toFixed(2)}deg)`

  // The outline around a picture or a text: sometimes four strokes that miss or cross at the corners,
  // sometimes one that starts anywhere and runs past its own beginning, sometimes two. Every choice is made
  // here, before anything depends on the size, so an outline keeps its character when the page is resized.
  // Returns a function that draws it: a different `take` is the same outline drawn again by the same hand.
  function planOutline(random, width, height, onPaper) {
    const [shiftX, shiftY] = onPaper ? [0, 0] : [jitter(random, 2), jitter(random, 2)]
    const frame = corners(width, height, () => (onPaper ? .5 : 1.5) + random() * 4.5)
      .map(([x, y]) => [x + shiftX, y + shiftY])
    const perSide = choose => Array.from({ length: 4 }, choose)
    const firstCorner = Math.floor(random() * 4)
    const backwards = random() < .5
    const style = random()
    const start = .15 + random() * .6
    const overrun = 6 + random() * 26
    const misses = perSide(() => [-3 + random() * 9, -3 + random() * 9])
    const drifts = perSide(() => [jitter(random, 3.5), jitter(random, 3.5)])
    const retraces = perSide(() => ({ drawn: random() < .3, before: -random() * 24, after: -random() * 24 }))
    const seed = Math.floor(random() * 1e6)

    return take => {
      const hand = Chance.generator(seed + take * 7919 + 1)
      const points = nudge(hand, frame, take ? 2.2 : 0)
      const corner = i => points[((backwards ? -i : i) + firstCorner + 8) % 4]
      const drift = ([x, y], i) => [x + drifts[i % 4][0], y + drifts[i % 4][1]]
      const line = (a, b) => wobble(hand, a, b, .9, 44)
      const side = (a, b, before, after) => line(past(b, a, before), past(a, b, after))
      let strokes = ''

      if (style < .4) { // four strokes
        for (let i = 0; i < 4; i++) strokes += stroke(side(corner(i), corner(i + 1), ...misses[i]))
      } else if (style < .8) { // one
        const begin = between(corner(0), corner(1), start)
        const end = drift(past(corner(0), begin, overrun), 1)
        const home = drift(corner(0), 0)
        strokes += stroke([
          ...line(begin, corner(1)), ...line(corner(1), corner(2)), ...line(corner(2), corner(3)),
          ...line(corner(3), home), ...line(home, end)])
      } else { // two
        for (const i of [0, 2]) {
          strokes += stroke([
            ...side(corner(i), corner(i + 1), misses[i][0] + 3, 0),
            ...side(corner(i + 1), corner(i + 2), 0, misses[i][1])])
        }
      }
      retraces.forEach(({ drawn, before, after }, i) => {
        if (!drawn) return
        strokes += stroke(side(drift(corner(i), i), drift(corner(i + 1), i + 1), before, after), LIGHT_PEN)
      })
      return strokes
    }
  }

  // something you can click gets three takes, swapped while the mouse is on it (style.css)
  const threeTakes = drawTake => [0, 1, 2].map(take => `<g class="take">${drawTake(take)}</g>`).join('')

  // an icon that is a button or a link. `lines` are its strokes
  const icon = (random, lines) => threeTakes(take =>
    lines.map(points => stroke(take ? nudge(random, points, 1.8) : points, ICON_PEN)).join(''))

  // --- the drawings. Each returns SVG for the pen, on top, and for the marker, underneath

  const SPEAKER = {
    body: [[2, 8], [6.5, 7.6], [13, 2.5], [13.2, 10], [13, 18.5], [7, 13.6], [2.2, 13.4], [2, 7]],
    on: [[[17, 7], [19, 10.5], [17, 14.5]], [[20.5, 4], [24, 10.5], [20.5, 17.5]]],
    // a small x where the sound would come out
    off: [[[17.5, 7], [20.6, 10.4], [24, 14]], [[24, 7.2], [20.8, 10.6], [17.4, 14.2]]]
  }

  // Two or three strokes for a separator, the first sometimes lifted halfway
  function planSeparator(random, width, height) {
    const y = () => height / 2 + jitter(random, 5)
    const line = (from, to) => wobble(random, [from, y()], [to, y()], 1.2, 75)
    const heavy = []
    if (random() < .3) {
      const lift = width * (.25 + random() * .5)
      heavy.push(line(random() * 10, lift + random() * 26), line(lift - random() * 26, width - random() * 16))
    } else {
      heavy.push(line(random() * 12, width - random() * 18))
    }
    const light = Array.from({ length: heavy.length > 1 || random() < .65 ? 1 : 2 }, () => {
      const from = width * random() * .4
      return line(from, Math.min(width - random() * 30, from + width * (.55 + random() * .45)))
    })
    return { heavy, light }
  }

  // Never one even line: the heavy stroke bends, and a light one starts and ends elsewhere, touches or crosses it
  // and drifts away far enough to be seen, but not further
  function looksLoose({ heavy, light: [light] }) {
    const heightAt = (line, x) => {
      const i = Math.max(1, line.findIndex(point => point[0] >= x))
      const [a, b] = [line[i - 1], line[i]]
      return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])
    }
    const [start, end] = [light[0][0], light[light.length - 1][0]]
    const gaps = Array.from({ length: 21 }, (_, i) => {
      const x = start + (end - start) * i / 20
      const under = heavy.find(line => x >= line[0][0] && x <= line[line.length - 1][0])
      return under ? Math.abs(heightAt(light, x) - heightAt(under, x)) : 0
    })
    const endsApart = Math.abs(start - heavy[0][0][0]) > 8 && Math.abs(end - heavy.at(-1).at(-1)[0]) > 8
    return endsApart && spread(heavy.flat().map(point => point[1])) > 2.4 &&
      Math.min(...gaps) < .5 && Math.max(...gaps) > 2.4 && Math.max(...gaps) < 4.5 &&
      gaps.reduce((sum, gap) => sum + gap) / gaps.length > 1.3
  }

  const KINDS = {
    // between sections
    separator(random, width, height) {
      let plan = planSeparator(random, width, height)
      for (let i = 0; i < 200 && !looksLoose(plan); i++) plan = planSeparator(random, width, height)
      const { heavy, light } = plan
      return { pen: [...heavy.map(line => stroke(line)), ...light.map(line => stroke(line, LIGHT_PEN))].join('') }
    },

    cross(random, width, height) {
      const near = (x, y, size = 3) => [x + jitter(random, size), y + jitter(random, size)]
      const middle = () => near(width / 2, height / 2, 1.5)
      const lines = [
        [near(4, 4), middle(), near(width - 4, height - 4)],
        [near(width - 4, 4), middle(), near(4, height - 4)]
      ]
      return { pen: icon(random, lines) }
    },

    // back to all work
    arrow(random, width, height) {
      const middle = height / 2
      const line = [[width - 1, middle + 1], [width / 2, middle - .5], [2, middle]]
      const head = [[7.5, middle - 5], [2, middle], [8, middle + 4.5]]
      return { pen: icon(random, [line, head].map(points => nudge(random, points, 1.1))) }
    },

    // from the thing that was opened down to its pop-down
    tether(random, width, height) {
      const top = [width / 2 + jitter(random, 3), 0]
      const bottom = [width / 2 + jitter(random, 4), height]
      return { pen: stroke(wobble(random, top, bottom, 1.3, 9)) }
    },

    speaker(random, width, height, element) {
      const lines = [SPEAKER.body, ...(element.dataset.on === '1' ? SPEAKER.on : SPEAKER.off)]
      return { pen: icon(random, lines.map(points => nudge(random, points, 1.1))) }
    },

    frame(random, width, height, element) {
      const onPaper = element.dataset.fill === 'paper'
      const outline = planOutline(random, width, height, onPaper)
      const picture = pictureIn(element)
      if (picture) {
        const move = `translate(${round(jitter(random, 2.4))}px,${round(jitter(random, 2.4))}px)`
        picture.style.transform = `${move} ${slightTurn(random)}`
        picture.style.zIndex = random() < .4 ? 3 : 1 // sometimes on top of the line, sometimes under it
        cutPicture(random, picture, { kink: 1.25 })
      }
      const marker = onPaper
        ? `<g transform="translate(4 4)">${fill(cutOut(random, width - 8, height - 8))}</g>`
        : markerFill(random, width, height, 4.5 + random() * 2)
      const pen = element.closest('.thumb, .to-page') ? threeTakes(outline) : outline(0)
      return { pen, marker }
    },

    // the main page: one stem with a short branch to each post. Further strokes only go over a part of it
    branch(random, width, height, element) {
      const top = element.getBoundingClientRect().top
      const heights = [...element.querySelectorAll(':scope > li')].map(item =>
        item.getBoundingClientRect().top - top + parseFloat(getComputedStyle(item).fontSize) * .87)
      const end = heights[heights.length - 1]
      const hook = y => [
        [5 + jitter(random, 1), y - 7 - random() * 2],
        [6.4, y - .8],
        [14 + random() * 4, y + jitter(random, 2.4)]
      ]

      const stem = wobble(random, [4.5 + random(), random() * 3], [5, Math.max(6, end - 9)], .9, 24)
      let strokes = stroke([...stem, ...hook(end).slice(1)])
      for (const y of heights.slice(0, -1)) strokes += stroke(hook(y))

      const count = strokeCount(random)
      const longEnough = end > 60
      if (count > 1 && longEnough) {
        const from = random() * end * .5
        const to = Math.min(end - 10, from + end * (.25 + random() * .3))
        strokes += stroke(wobble(random, [6.6, from], [6, to], .8, 24), LIGHT_PEN)
      }
      if (count > 2 || (count > 1 && !longEnough)) {
        const y = heights[Math.floor(random() * heights.length)]
        strokes += stroke(nudge(random, hook(y), 1.8), LIGHT_PEN)
      }
      return { pen: strokes }
    },

    // all other pages: one quiet stem with a short, nearly straight tick to each post. Every tick starts on the stem
    // and all end the same way from the text. The stem starts at the first tick; for a single post it comes from above
    ticks(random, width, height, element) {
      const top = element.getBoundingClientRect().top
      const heights = [...element.querySelectorAll(':scope > li')].map(item =>
        item.getBoundingClientRect().top - top + parseFloat(getComputedStyle(item).fontSize) * .87)
      const end = heights[heights.length - 1]
      const start = heights.length > 1 ? heights[0] : 0
      const stem = wobble(random, [5 + jitter(random, .6), start], [5 + jitter(random, .6), end], .8, 24)
      const stemAt = y => {
        const i = Math.max(1, stem.findIndex(point => point[1] >= y))
        const [[x1, y1], [x2, y2]] = [stem[i - 1], stem[i]]
        return x1 + (x2 - x1) * (y - y1) / (y2 - y1)
      }
      const tick = y => {
        const from = [y === end ? stem[stem.length - 1][0] : stemAt(y), y]
        return [from, [10, y + jitter(random, .9)], [15.5 + jitter(random, .8), y + jitter(random, 1.2)]]
      }
      return { pen: stroke(stem) + heights.map(y => stroke(tick(y))).join('') }
    }
  }

  // --- putting them on the page

  const drawings = new WeakMap() // element: the seed it's drawn from and the size it was last drawn at

  // anything drawn is drawn again when its size changes, for example once a picture has loaded
  const resizes = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (!target.isConnected) { // Safari may have forgotten its drawing by now
        resizes.unobserve(target)
        continue
      }
      const { width, height } = drawings.get(target)
      if (width !== target.clientWidth || height !== target.clientHeight) draw(target)
    }
  })

  function setLayer(element, className, content, width, height) {
    let svg = [...element.children].find(child => child.getAttribute('class') === className)
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('class', className)
      svg.setAttribute('aria-hidden', 'true')
      element.prepend(svg)
    }
    svg.setAttribute('width', width)
    svg.setAttribute('height', height)
    svg.innerHTML = content
  }

  function draw(element) {
    if (!drawings.has(element)) {
      drawings.set(element, { seed: 1 + Math.floor(Chance.random() * 1e6) })
      resizes.observe(element)
    }
    const drawing = drawings.get(element)
    const width = drawing.width = element.clientWidth
    const height = drawing.height = element.clientHeight
    if (!width || !height) return
    const { pen, marker } = KINDS[element.dataset.ink](Chance.generator(drawing.seed), width, height, element)
    if (pen) setLayer(element, 'ink', pen, width, height)
    if (marker) setLayer(element, 'ink under', marker, width, height)
  }

  // draws an element and everything in it
  function drawAll(root = document.documentElement) {
    if (root.dataset.ink) draw(root)
    root.querySelectorAll('[data-ink]').forEach(draw)
  }

  // gives every drawing that has none its own shade of the pen
  function colourAll() {
    for (const { style } of document.querySelectorAll('[data-ink]')) {
      if (style.getPropertyValue('--pen-colour')) continue
      style.setProperty('--pen-colour', PEN_COLOURS[Math.floor(Chance.random() * PEN_COLOURS.length)])
    }
  }

  // link underlines: three takes of the same squiggle, swapped while the mouse is on the link (style.css)
  function makeUnderlines() {
    for (let take = 0; take < 3; take++) {
      const random = Chance.generator(1 + Math.floor(Chance.random() * 1e6))
      const points = [[0, 4]]
      for (let x = 9; x < 118; x += 9) points.push([x, 4 + jitter(random, 3.4)])
      points.push([120, 4])
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="8">' +
        `<path d="${curve(points)}" fill="none" stroke="${BLUE}" stroke-width="1.3" stroke-linecap="round"/>` +
        '</svg>'
      const image = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
      document.documentElement.style.setProperty(`--underline-${take}`, image)
    }
  }

  return { drawAll, colourAll, makeUnderlines }
})()
