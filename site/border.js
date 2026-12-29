/* The page border: a line in two loose pen strokes, different on every visit. It moves like everything else that's
   drawn here (ink.js, style.css): the same hand draws it again, in three takes that are shown in turn. Without a
   mouse, two short stretches somewhere do that for a while, then two others. Near the mouse the line turns into the
   waveform of the clip that lies there (radio.js), which stands still and is drawn again too. The shape is the same
   with sound on or off; with sound on, its height follows the loudness a little.

   A position on the line is a distance in px along it: 0 at the top centre, negative down the left side,
   positive down the right side. The two ends meet at the bottom centre. */
const makeBorder = (() => {
  const BLUE = '#1736ff' // --blue in style.css
  const GAP = 4 // px between the points of the line that know how much of a waveform they are
  const DRAW_STEP = 1.5 // px between the points it's drawn through
  const STROKES = [{ width: 2.1, wave: 1 }, { width: 1.5, wave: .72 }]
  const TILE_HEIGHT = 480 // the sides are drawn on short canvases, so that those out of sight take no memory
  const OVERLAP = 24 // px of line a canvas draws beyond its own edges
  const WAVE_HEIGHT = 12 // px
  const FILLED = .62 // how much of a waveform the whole stretch of a clip becomes when it plays. Near the mouse, all of it
  const BEYOND = 45 // px over which the waveform fades out on both sides of the stretch
  const BLEND = 100 // px on each side of the edge between two clips over which one waveform becomes the other.
                    // At most half of the shortest stretch in dial.js
  const TAKE = 600 // ms that a take is shown, as in style.css: three in 1.8 seconds
  const AT_REST = .6 // how much of the difference between the takes shows without a mouse. Near it, all of it
  const SHORTEST = 110 // ms between two drawings while a waveform comes, goes or follows the mouse
  const EARLY = 25 // ms: the clock doesn't hit a drawing exactly. This much too early counts as on time
  const SWELL = .65 // the share of the way a waveform grows from one drawing to the next
  const FADE = .4 // and that it shrinks
  const REST_AFTER = 60000 // ms without any input after which the border stops
  const MOUSE_IDLE = 25000 // ms after which a mouse left on the border no longer counts, with the sound off
  const APPROACH = 160 // px from the line at which the clips there start to load
  const STEADY = 4 // px that the mouse has to come closer to start it than to go on: resting on the edge changes nothing
  const SETTLE = 90 // ms the mouse has to stay near the line before it plays: one that only crosses it doesn't count

  // inset: from the edge of the page to the line. halfWidth: the most the line can leave its place. cornerRadius:
  // on average. reach: how far from the line, on the inside, the mouse still plays it. It has to end before the
  // text and the links begin. How near it is makes no difference to the sound.
  // The two spreads are the width of a waveform. Everything is in px, except scale and penScale
  const WIDE = {
    scale: 1, inset: 24, halfWidth: 20, cornerRadius: 27, penScale: 1, mouseSpread: 105, holdSpread: 105,
    reach: 16
  }
  const NARROW = {
    scale: .6, inset: 9, halfWidth: 9, cornerRadius: 14, penScale: .85, mouseSpread: 70, holdSpread: 80,
    reach: 12
  }
  const NARROW_UP_TO = 640 // px, as in style.css

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
  const smoothstep = t => t * t * (3 - 2 * t)
  const mix = (a, b, amount) => a + (b - a) * amount
  const randomBetween = (low, high) => low + Math.random() * (high - low)

  // --- unevenness: smooth noise, the same for the same seed

  function hash(x, seed) {
    let bits = Math.imul(x, 374761393) ^ Math.imul(seed, 668265263)
    bits = Math.imul(bits ^ (bits >>> 13), 1274126177)
    return ((bits ^ (bits >>> 16)) >>> 0) / 2147483648 - 1
  }

  function noise(x, seed) {
    const left = Math.floor(x)
    return mix(hash(left, seed), hash(left + 1, seed), smoothstep(x - left))
  }

  // how far a stroke is from its place, in px. Both share the long bends and drift apart in the others
  const restingLine = (position, seed, stroke) =>
    noise(position / 420, seed) * 2.6 + noise(position / 140, seed + 1) * 1.7 +
    noise(position / 170, seed + 11 + stroke) * 1.6 + noise(position / 47, seed + 3 + stroke) * 1.2 +
    noise(position / 12, seed + 7 + stroke) * 1.05

  // and what differs from take to take: about as much as in the outlines
  const takeOf = (position, seed, stroke, take) =>
    noise(position / 64, seed + 101 + stroke * 7 + take * 31) * 1.7 +
    noise(position / 19, seed + 131 + stroke * 7 + take * 31) * .55

  // --- clip shapes, unpacked when first drawn. recordings.js may arrive after the page is up

  const FLAT = [0]
  const shapes = {}
  function shapeOf(name) {
    if (shapes[name]) return shapes[name]
    const packed = window.SHAPES?.[name]
    if (!packed) return FLAT
    const signed = byte => (byte << 24 >> 24) / 127
    return shapes[name] = Float32Array.from(atob(packed), char => signed(char.charCodeAt(0)))
  }

  // --- the way the line runs: straight lines and four rounded corners

  function makeOutline(width, height, inset, topRadii, bottomRadii) {
    // the turning points of one side, in px from the top centre. The left side is the right side in a mirror
    function makeSide(top, bottom) {
      const topStart = width / 2 - inset - top
      const topEnd = topStart + top * Math.PI / 2
      const bottomStart = topEnd + height - 2 * inset - top - bottom
      const bottomEnd = bottomStart + bottom * Math.PI / 2
      const length = bottomEnd + width / 2 - inset - bottom
      return { top, bottom, topStart, topEnd, bottomStart, bottomEnd, length }
    }
    const right = makeSide(topRadii[0], bottomRadii[0])
    const left = makeSide(topRadii[1], bottomRadii[1])
    const rightEdge = width - inset
    const bottomEdge = height - inset

    // The place of a position, which way is outwards there, and how freely the line can move: less in the
    // corners (looseness) and not at all where its two ends meet (endFade). This runs for every point in
    // every frame, so it fills in one object instead of making new ones.
    const point = { x: 0, y: 0, outX: 0, outY: 0, looseness: 1, endFade: 1 }
    function pointAt(position) {
      const side = position < 0 ? left : right
      const along = Math.min(side.length, Math.abs(position))
      if (along < side.topStart) {
        point.x = width / 2 + along
        point.y = inset
        point.outX = 0
        point.outY = -1
      } else if (along < side.topEnd) {
        const angle = (along - side.topStart) / side.top
        point.outX = Math.sin(angle)
        point.outY = -Math.cos(angle)
        point.x = rightEdge - side.top + side.top * point.outX
        point.y = inset + side.top + side.top * point.outY
      } else if (along < side.bottomStart) {
        point.x = rightEdge
        point.y = inset + side.top + along - side.topEnd
        point.outX = 1
        point.outY = 0
      } else if (along < side.bottomEnd) {
        const angle = (along - side.bottomStart) / side.bottom
        point.outX = Math.cos(angle)
        point.outY = Math.sin(angle)
        point.x = rightEdge - side.bottom + side.bottom * point.outX
        point.y = bottomEdge - side.bottom + side.bottom * point.outY
      } else {
        point.x = rightEdge - side.bottom - (along - side.bottomEnd)
        point.y = bottomEdge
        point.outX = 0
        point.outY = 1
      }
      if (position < 0) {
        point.x = width - point.x
        point.outX = -point.outX
      }
      const toTopCorner = Math.abs(along - (side.topStart + side.topEnd) / 2)
      const toBottomCorner = Math.abs(along - (side.bottomStart + side.bottomEnd) / 2)
      const toCorner = Math.min(toTopCorner, toBottomCorner) / 60
      point.looseness = toCorner < 1 ? .5 + .5 * smoothstep(toCorner) : 1
      point.endFade = Math.min(1, (side.length - along) / 60)
      return point
    }

    // the position on the right (or left) side at a height on the page
    const onRight = y => right.topEnd + y - inset - right.top
    const onLeft = y => -(left.topEnd + y - inset - left.top)
    // the same, but only on the straight part between the corners
    const onStraightRight = y => clamp(onRight(y), right.topEnd, right.bottomStart)
    const onStraightLeft = y => clamp(onLeft(y), -left.bottomStart, -left.topEnd)

    // the position closest to a place on the page, and how far inside the line that place is: less than
    // 0 between the line and the edge of the page
    function nearest(x, y) {
      const onTheLeft = x < width / 2
      const side = onTheLeft ? left : right
      if (onTheLeft) x = width - x
      const topCentre = [rightEdge - side.top, inset + side.top]
      const bottomCentre = [rightEdge - side.bottom, bottomEdge - side.bottom]
      let along
      let distance
      if (x > topCentre[0] && y < topCentre[1]) {
        along = side.topStart + Math.atan2(x - topCentre[0], topCentre[1] - y) * side.top
        distance = side.top - Math.hypot(x - topCentre[0], y - topCentre[1])
      } else if (x > bottomCentre[0] && y > bottomCentre[1]) {
        along = side.bottomStart + Math.atan2(y - bottomCentre[1], x - bottomCentre[0]) * side.bottom
        distance = side.bottom - Math.hypot(x - bottomCentre[0], y - bottomCentre[1])
      } else {
        const toTop = y - inset
        const toSide = rightEdge - x
        const toBottom = bottomEdge - y
        distance = Math.min(toTop, toSide, toBottom)
        if (distance === toSide) along = side.topEnd + y - topCentre[1]
        else if (distance === toTop) along = x - width / 2
        else along = side.bottomEnd + bottomCentre[0] - x
      }
      return { position: onTheLeft ? -along : along, distance }
    }

    return { left, right, pointAt, onRight, onLeft, onStraightRight, onStraightLeft, nearest }
  }

  // ---

  return function (sheet, radio, { onHover = () => {} } = {}) {
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
    const isPhone = matchMedia('(hover: none)')
    const seed = Math.floor(1 + Chance.random() * 1e5)
    const roundness = Array.from({ length: 4 }, () => .5 + Chance.random() * 1.1) // of the four corners

    const border = {
      movement: 1, // how much one take differs from the next
      weight: .7, // of the pen
      waving: false, // is any of it a waveform?
      over: null, // the station the mouse is on
      hold: null // a position that shows its waveform without a mouse: for the dial and for fingers
    }

    let width = 0
    let height = 0
    let size = WIDE
    let outline

    // The line is a row of points, GAP px apart, with position 0 at number `centre`. For each point: how much of a
    // waveform it is, 0 to 1
    let count = 0
    let centre = 0
    let wave = new Float32Array(0)

    let take = 0 // the one that's shown
    let nextTake = 0 // when the next one is due
    let places = [] // what is drawn again without a mouse: two stretches { position, spread, takesLeft }

    let tiles = []
    let frame = 0
    let timer = 0
    let lastDrawing = 0
    const phase = Math.floor(Chance.random() * 4000) // px into the clips at which their waveforms start
    let loudness = 1

    let mouse = null // where the pointer is in the window, so that scrolling under it counts
    let isNear = false // is it on the border's area?
    let settled = false // has the mouse been near the line for long enough to play it?
    let settleTimer = 0
    let lastMouse = 0
    let lastInput = performance.now()
    let scrollWave = 0 // phones: scrolling shows the waveforms, 0 to 1
    let lastScroll = { y: scrollY, time: 0 }
    let frozenBlock = null

    const pointNumber = position => position / GAP + centre

    // --- size

    function layout() {
      if (sheet.clientWidth === width && sheet.offsetHeight === height) return
      width = sheet.clientWidth
      height = sheet.offsetHeight
      size = width <= NARROW_UP_TO ? NARROW : WIDE
      frozenBlock = null
      const radii = roundness.map(factor => factor * size.cornerRadius)
      outline = makeOutline(width, height, size.inset, radii.slice(0, 2), radii.slice(2))
      const half = ({ topStart, topEnd, bottomStart, bottomEnd, length }) =>
        ({ topCorner: (topStart + topEnd) / 2, bottomCorner: (bottomStart + bottomEnd) / 2, length })
      radio.arrange({ left: half(outline.left), right: half(outline.right) })
      resizeLine()
      placeTiles()
    }

    // a waveform stays where it is while the page changes height
    function resizeLine() {
      const oldCentre = centre
      const old = wave
      centre = Math.ceil(Math.max(outline.left.length, outline.right.length) / GAP) + 1
      count = 2 * centre + 1
      wave = Float32Array.from({ length: count }, (_, i) => old[i - centre + oldCentre] || 0)
    }

    // One canvas for the top, one for the bottom, and rows of narrow ones down the sides. Each knows which
    // stretches of the line it shows. (The top in two halves would show a nick in the waveform where they
    // join.)
    function placeTiles() {
      const { left, right, onLeft, onRight } = outline
      const { inset, halfWidth } = size
      const top = inset + Math.max(left.top, right.top)
      const bottom = height - inset - Math.max(left.bottom, right.bottom)
      const places = [{ x: 0, y: 0, width, height: top, stretches: [[onLeft(top), onRight(top)]] }]
      for (let y = top; y < bottom; y += TILE_HEIGHT) {
        const end = Math.min(y + TILE_HEIGHT, bottom)
        const strip = { y, width: 2 * halfWidth, height: end - y }
        places.push({ ...strip, x: width - inset - halfWidth, stretches: [[onRight(y), onRight(end)]] })
        places.push({ ...strip, x: inset - halfWidth, stretches: [[onLeft(end), onLeft(y)]] })
      }
      places.push({
        x: 0, y: bottom, width, height: height - bottom,
        stretches: [[onRight(bottom), right.length], [-left.length, onLeft(bottom)]]
      })

      while (tiles.length > places.length) removeTile(tiles.pop())
      places.forEach((place, i) => {
        const tile = tiles[i] ||= addTile()
        const { style } = tile.canvas
        Object.assign(tile, place)
        style.left = place.x + 'px'
        style.top = place.y + 'px'
        style.width = place.width + 'px'
        style.height = place.height + 'px'
        if (tile.visible) drawTile(tile)
      })
    }

    // canvases out of sight are empty and take no memory
    const visibility = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        const tile = tiles.find(({ canvas }) => canvas === target)
        if (!tile) continue // just removed
        tile.visible = isIntersecting
        if (isIntersecting) drawTile(tile)
        else target.width = 0
      }
    }, { rootMargin: '150px' })

    function addTile() {
      const canvas = document.createElement('canvas')
      canvas.setAttribute('aria-hidden', 'true')
      sheet.append(canvas)
      visibility.observe(canvas)
      return { canvas, visible: false }
    }

    function removeTile({ canvas }) {
      visibility.unobserve(canvas)
      canvas.remove()
    }

    // --- drawing

    function drawTile(tile) {
      const { canvas } = tile
      const density = Math.min(devicePixelRatio || 1, 3)
      const pixelWidth = Math.round(tile.width * density)
      const pixelHeight = Math.round(tile.height * density)
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth
        canvas.height = pixelHeight
      }
      const context = canvas.getContext('2d')
      context.setTransform(density, 0, 0, density, 0, 0)
      context.clearRect(0, 0, tile.width, tile.height)
      context.translate(-tile.x, -tile.y)
      context.lineCap = context.lineJoin = 'round'
      context.strokeStyle = BLUE
      for (const [from, to] of tile.stretches) {
        const start = Math.max(-outline.left.length, from - OVERLAP)
        const end = Math.min(outline.right.length, to + OVERLAP)
        drawStroke(context, start, end, 1)
        drawStroke(context, start, end, 0)
      }
    }

    function drawStroke(context, start, end, stroke) {
      const furthest = size.halfWidth - 1.5
      const lastStep = Math.ceil(end / DRAW_STEP)
      let last = null
      context.lineWidth = STROKES[stroke].width * size.penScale * border.weight
      context.beginPath()
      for (let step = Math.floor(start / DRAW_STEP); step <= lastStep; step++) {
        const isEnd = !last || step === lastStep
        if (!isEnd && step % 3 && !wavinessAt(step * DRAW_STEP)) continue // calm stretches need fewer points
        const position = clamp(step * DRAW_STEP, start, end)
        const { x, y, outX, outY, looseness, endFade } = outline.pointAt(position)
        const offset = clamp(offsetAt(position, stroke) * looseness * endFade, -furthest, furthest)
        const next = [x + outX * offset, y + outY * offset]
        if (last) context.quadraticCurveTo(...last, (last[0] + next[0]) / 2, (last[1] + next[1]) / 2)
        else context.moveTo(...next)
        last = next
      }
      context.lineTo(...last)
      context.stroke()
    }

    // how much of a waveform the line is at a position, 0 to 1
    function wavinessAt(position) {
      const number = clamp(pointNumber(position), 0, count - 1.001)
      const i = Math.floor(number)
      return mix(wave[i], wave[i + 1], number - i)
    }

    // how far the pen is from its place, outwards
    function offsetAt(position, stroke) {
      const waviness = wavinessAt(position)
      let redrawn = waviness // how much of the difference between the takes shows here
      for (const place of places) {
        const away = (position - place.position) / place.spread
        if (away * away < 6) redrawn = Math.max(redrawn, AT_REST * Math.exp(-away * away))
      }
      let line = restingLine(position, seed, stroke)
      if (redrawn) line += redrawn * border.movement * takeOf(position, seed, stroke, take)
      line *= size.scale * (1 - .5 * waviness)
      if (!waviness) return line
      return line + waviness * WAVE_HEIGHT * size.scale * loudness * STROKES[stroke].wave * drawnWaveform(position, stroke)
    }

    // the waveform by hand: from take to take never quite in the same place, never quite as tall
    function drawnWaveform(position, stroke) {
      const own = seed + 201 + stroke * 5 + take * 13
      const shift = noise(position / 26, own) * 2.2 * border.movement
      const height = 1 + noise(position / 34, own + 30) * .3 * border.movement
      const step = (position + shift + phase) / DRAW_STEP
      const before = Math.floor(step)
      return height * mix(waveformAt(position, before), waveformAt(position, before + 1), step - before)
    }

    // The waveform at a position. Around the edge between two clips it's a mix of both, as tall as either of them.
    // It depends only on the place
    function waveformAt(position, step) {
      const { index, edge, beyond } = radio.at(position)
      const own = sampleOf(index, step)
      if (edge >= BLEND) return own
      const angle = (1 - smoothstep(edge / BLEND)) * Math.PI / 4 // at the edge both count the same
      return own * Math.cos(angle) + sampleOf(beyond.index, step) * Math.sin(angle)
    }

    function sampleOf(index, step) {
      const shape = shapeOf(radio.stations[index].name)
      return shape[((step % shape.length) + shape.length) % shape.length]
    }

    function redraw() {
      for (const tile of tiles) if (tile.visible) drawTile(tile)
    }

    // --- movement

    // the places where the line should be a waveform now: { position, strength 0 to 1, spread in px }
    function waveSpots(countMouse = true) {
      const spots = []
      const spot = countMouse && mouseSpot()
      if (spot) spots.push(onStretch(spot))
      if (border.hold !== null) spots.push(onStretch({ position: border.hold, strength: .95, spread: size.holdSpread }))
      if (scrollWave > .02) {
        const y = innerHeight * .45 - sheet.getBoundingClientRect().top
        spots.push({ position: outline.onStraightRight(y), strength: scrollWave, spread: 130 })
        spots.push({ position: outline.onStraightLeft(y), strength: scrollWave, spread: 130 })
      }
      return spots
    }

    function approach() {
      if (!mouse) return
      const box = sheet.getBoundingClientRect()
      const { position, distance } = outline.nearest(mouse.x - box.left, mouse.y - box.top)
      if (distance < APPROACH) radio.approach(position)
    }

    // what plays shows where it lies: its whole stretch moves, and only fades out beyond it
    const onStretch = spot => ({ ...spot, stretch: radio.stretchAt(spot.position) })

    // how much of a waveform a spot makes of the line at a place, 0 to 1
    function waveOf({ position, strength, spread, stretch }, place) {
      const away = (place - position) / spread
      const near = away * away < 12 ? Math.exp(-away * away) : 0
      if (!stretch) return strength * near
      const outside = Math.max(0, stretch.from - place, place - stretch.to) / BEYOND
      return outside > 2.5 ? 0 : strength * Math.max(FILLED, near) * Math.exp(-outside * outside)
    }

    const mouseSpot = () => settled ? spotNearMouse() : null

    function spotNearMouse() {
      if (!mouse) {
        isNear = false
        return null
      }
      const box = sheet.getBoundingClientRect()
      const { position, distance } = outline.nearest(mouse.x - box.left, mouse.y - box.top)
      isNear = distance < (isNear ? size.reach : size.reach - STEADY)
      return isNear ? { position, strength: 1, spread: size.mouseSpread } : null
    }

    // one drawing further. Returns whether the waveform is still on its way
    function moveWave(spots) {
      let isChanging = false
      border.waving = false
      for (let i = 0; i < count; i++) {
        let target = 0
        for (const spot of spots) target = Math.max(target, waveOf(spot, (i - centre) * GAP))
        if (target === 0 && wave[i] === 0) continue
        const value = mix(wave[i], target, target > wave[i] ? SWELL : FADE)
        const isThere = Math.abs(value - target) < .05
        wave[i] = !isThere ? value : target < .01 ? 0 : target
        if (!isThere) isChanging = true
        if (wave[i] > 0) border.waving = true
      }
      scrollWave = scrollWave < .1 ? 0 : scrollWave * .7
      return isChanging || scrollWave > 0
    }

    function showNextTake(now, isAway) {
      take = (take + 1) % 3
      nextTake = now + TAKE
      loudness = mix(loudness, radio.loudness(), .8)
      places = places.filter(place => --place.takesLeft > 0)
      while (places.length < 2 && !isAway) places.push(somewhere())
    }

    // the stretch of a clip somewhere in view. The longer an edge, the more often it's there
    function somewhere() {
      const { left, right, onStraightLeft, onStraightRight } = outline
      const top = -sheet.getBoundingClientRect().top
      const bottom = top + innerHeight
      const edges = [[onStraightLeft(bottom), onStraightLeft(top)], [onStraightRight(top), onStraightRight(bottom)]]
      if (top < size.inset) edges.push([-left.topStart, right.topStart])
      if (bottom > height - size.inset) edges.push([right.bottomEnd, right.length], [-left.length, -left.bottomEnd])
      let along = Math.random() * edges.reduce((sum, [from, to]) => sum + to - from, 0)
      let position
      for (const [from, to] of edges) {
        position = from + along
        if (position <= to) break
        along -= to - from
      }
      const { from, to } = radio.at(position)
      return {
        position: (from + to) / 2,
        spread: (to - from) * .42,
        takesLeft: Math.round(randomBetween(3, 7))
      }
    }

    // --- time

    function tick(now) {
      frame = 0
      const sinceLast = now - lastDrawing
      if (sinceLast < SHORTEST - EARLY) return drawIn(SHORTEST - sinceLast) // the mouse wakes the border more often
      const spots = waveSpots(now - lastMouse <= MOUSE_IDLE || radio.on)
      const isAway = now - lastInput > REST_AFTER
      if (isAway && !spots.length && !border.waving && !places.length) return
      lastDrawing = now
      if (now > nextTake - EARLY) showNextTake(now, isAway)
      const isChanging = moveWave(spots)
      redraw()
      drawIn(isChanging ? SHORTEST : Math.max(SHORTEST, nextTake - now))
    }

    function drawIn(ms) {
      timer = setTimeout(requestFrame, ms - 8) // a frame comes up to 16 ms after it's asked for
    }

    function requestFrame() {
      frame = requestAnimationFrame(tick)
    }

    function wake() {
      if (border.isStill() || document.hidden || frame) return
      clearTimeout(timer)
      requestFrame()
    }

    function stop() {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      frame = 0
    }

    // reduced motion: a still waveform appears on the whole stretch
    function showFrozenWave() {
      const spot = waveSpots().find(({ strength, stretch }) => stretch && strength > .5)
      const block = spot ? spot.stretch.from : null
      if (block === frozenBlock) return
      frozenBlock = block
      const still = spot && { ...spot, strength: 1, spread: spot.stretch.to - spot.stretch.from }
      for (let i = 0; i < count; i++) wave[i] = spot ? waveOf(still, (i - centre) * GAP) : 0
      redraw()
    }

    // --- mouse, touch and scrolling

    // links and buttons always win over the border
    const isOnLink = () => Boolean(document.elementFromPoint(mouse.x, mouse.y)?.closest('a, button, input, dialog'))

    function updateSettled(isPress) {
      if (!spotNearMouse() || isOnLink()) {
        clearTimeout(settleTimer)
        settled = false
        settleTimer = 0
      } else if (isPress) {
        settled = true
      } else if (!settled && !settleTimer) {
        settleTimer = setTimeout(() => {
          settled = true
          settleTimer = 0
          updateHover()
          border.poke()
        }, SETTLE)
      }
    }

    function updateHover(isPress = false) {
      updateSettled(isPress)
      const spot = mouseSpot()
      border.over = spot && radio.tune(spot.position)
      onHover(border.over, mouse)
      if (spot) return
      if (border.hold !== null) radio.tune(border.hold)
      else radio.quiet()
    }

    function onPointer(event) {
      if (event.pointerType === 'touch') return // listening.js
      const wasAway = performance.now() - lastInput > REST_AFTER
      lastMouse = lastInput = performance.now()
      mouse = { x: event.clientX, y: event.clientY }
      approach()
      updateHover(event.type === 'pointerdown')
      if (border.isStill()) showFrozenWave()
      else if (wasAway || mouseSpot()) wake()
    }

    function onLeave() {
      mouse = null
      updateHover()
      if (border.isStill()) showFrozenWave()
    }

    function onScroll() {
      const now = performance.now()
      const wasAway = now - lastInput > REST_AFTER
      const pxPerSecond = Math.abs(scrollY - lastScroll.y) / Math.max(8, now - lastScroll.time) * 1000
      lastScroll = { y: scrollY, time: now }
      lastInput = now
      if (mouse) updateHover()
      if (border.isStill()) return showFrozenWave()
      if (isPhone.matches) scrollWave = Math.max(scrollWave, Math.min(1, pxPerSecond / 1500))
      if (wasAway || scrollWave > .02) wake()
    }

    // --- for the rest of the site

    border.isStill = () => reducedMotion.matches // controls.js replaces it, to add its own switch
    border.redraw = redraw

    // someone did something: carry on
    border.poke = () => {
      lastInput = performance.now()
      if (border.isStill()) showFrozenWave()
      wake()
    }

    // play the border at a point of the window, and keep the waveform there. Returns the station
    border.holdAt = (x, y) => {
      const box = sheet.getBoundingClientRect()
      border.hold = outline.nearest(x - box.left, y - box.top).position
      border.poke()
      return radio.tune(border.hold)
    }

    border.letGo = () => {
      border.hold = null
      if (mouse) updateHover() // it may be on the border itself
      else radio.quiet()
      border.poke()
    }

    // start again from a calm line, after the page has changed
    border.refresh = () => {
      stop()
      wave.fill(0)
      places = []
      border.waving = false
      frozenBlock = null
      scrollWave = 0
      layout()
      redraw()
      border.poke()
      if (mouse) updateHover()
    }

    // for tests: [position, how much of a waveform] all along the line
    border.waviness = () => Array.from(wave, (value, i) => [(i - centre) * GAP, value])

    // a position in view on the right side, for the dial
    border.spot = () => outline.onStraightRight(innerHeight * .4 - sheet.getBoundingClientRect().top)

    addEventListener('pointermove', onPointer, { passive: true })
    addEventListener('pointerdown', onPointer, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', () => document.hidden ? stop() : border.poke())
    reducedMotion.addEventListener('change', border.refresh)
    new ResizeObserver(layout).observe(sheet)
    layout()
    wake()
    return border
  }
})()
