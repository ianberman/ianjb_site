/* Where the clips lie on the border: in a new order on every visit, each on a stretch of its own length. A position is
   a distance in px along the line, as in border.js. The stretches are laid out from the top centre down both sides, as
   many as the page has room for. On a long page clips come again further down. When the page changes its height, those
   further up stay where they are.
   Rules: a project is never next to itself, if that's possible. Of the projects in FEW only some clips take part in a
   visit, each once, and never two on the same side. Easter eggs (`chance` in clips.md) are there once, too. */
const makeDial = (() => {
  const FEW = { starmirror: 2 } // how many clips of a project there are at most
  const LONG = [340, 560] // px: the shortest and the longest stretch
  const SHORT = [200, 370] // the same on phones. BLEND in border.js is at most half of the shortest
  const NARROW_UP_TO = 640 // px, as in style.css

  function choose(clips) {
    const count = {}
    return Chance.shuffle(clips).filter(({ project, chance }) => {
      if (chance && Chance.random() * 100 >= chance) return false
      count[project] = (count[project] || 0) + 1
      return !(count[project] > FEW[project])
    })
  }

  return function (clips) {
    const stations = choose(clips)
    const [shortest, longest] = matchMedia('(hover: none)').matches || innerWidth <= NARROW_UP_TO ? SHORT : LONG
    const newLength = () => shortest + Chance.random() * (longest - shortest)
    const isOnce = index => Boolean(stations[index].chance || FEW[stations[index].project])
    const isFew = index => Boolean(FEW[stations[index].project])

    const first = -Chance.random() * shortest
    const stretches = [{ from: first, to: first + newLength(), index: null }] // from left to right
    let waiting = stations.map((_, index) => index) // those whose turn is still to come
    let sides = null // { left, right }: how long each half is, and where its two corners are

    // the sides of the page that a stretch reaches
    function sidesOf({ from, to }) {
      const found = []
      const { left, right } = sides
      const add = (name, start, end) => { if (from < end && to > start) found.push(name) }
      add('top', -left.topCorner, right.topCorner)
      add('right', right.topCorner, right.bottomCorner)
      add('left', -left.bottomCorner, -left.topCorner)
      add('bottom', right.bottomCorner, right.length)
      add('bottom', -left.length, -left.bottomCorner)
      return found
    }

    const isThere = stretch => sidesOf(stretch).length > 0

    // is another clip of the same project on one of its sides?
    function sharesSide(stretch, index) {
      const own = sidesOf(stretch)
      return stretches.some(other => other !== stretch && other.index !== null &&
        stations[other.index].project === stations[index].project && sidesOf(other).some(side => own.includes(side)))
    }

    function fits(stretch, index, isStrict) {
      const i = stretches.indexOf(stretch)
      const beside = [stretches[i - 1], stretches[i + 1]].filter(other => other && other.index !== null).map(other => other.index)
      if (beside.includes(index)) return false
      if (isOnce(index) && !isThere(stretch)) return false // or nobody would ever come across it
      if (isFew(index) && sharesSide(stretch, index)) return false
      const { project } = stations[index]
      return !isStrict || !project || beside.every(other => stations[other].project !== project)
    }

    function fill(stretch) {
      for (const isStrict of [true, false]) {
        for (const again of [false, true]) {
          if (again) { // everyone had a turn, or nobody left fits: the next round
            const next = stations.map((_, index) => index).filter(index => !isOnce(index) && !waiting.includes(index))
            waiting.push(...Chance.shuffle(next))
          }
          const at = waiting.findIndex(index => fits(stretch, index, isStrict))
          if (at >= 0) {
            [stretch.index] = waiting.splice(at, 1)
            return
          }
        }
      }
      stretch.index = 0 // only with one or two clips
    }

    // The page has a new size. `kept` is a position whose clip stays, because it's playing
    function arrange(newSides, kept = null) {
      sides = newSides
      while (stretches[0].from > -sides.left.length) {
        const { from } = stretches[0]
        stretches.unshift({ from: from - newLength(), to: from, index: null })
      }
      while (stretches.at(-1).to < sides.right.length) {
        const { to } = stretches.at(-1)
        stretches.push({ from: to, to: to + newLength(), index: null })
      }
      const staying = kept !== null && find(kept)
      for (const stretch of stretches) {
        if (stretch === staying || stretch.index === null) continue
        if (isFew(stretch.index) && isThere(stretch) && sharesSide(stretch, stretch.index)) {
          waiting.push(stretch.index)
          stretch.index = null
        }
      }
      const fromTop = ({ from, to }) => Math.abs(from + to)
      stretches.filter(({ index }) => index === null).sort((a, b) => fromTop(a) - fromTop(b)).forEach(fill)
    }

    const find = position => stretches.find(({ to }) => position < to) || stretches.at(-1)

    // The stretch at a position: { index in `stations`, from, to }. How far its nearest edge is, and what lies beyond it
    function at(position) {
      const stretch = find(position)
      const i = stretches.indexOf(stretch)
      const before = position - stretch.from
      const after = stretch.to - position
      const isBefore = i > 0 && (before < after || i === stretches.length - 1)
      return { ...stretch, edge: isBefore ? before : after, beyond: stretches[isBefore ? i - 1 : i + 1] || stretch }
    }

    // the clips on both sides of a position's own
    function beside(position) {
      const i = stretches.indexOf(find(position))
      return [stretches[i + 1], stretches[i - 1]].filter(Boolean).map(({ index }) => index)
    }

    // someone asks for a clip at a position: it changes places with the one that's there
    function bring(index, position) {
      const stretch = find(position)
      const old = stretches.find(other => other.index === index)
      if (old === stretch) return
      if (old) old.index = stretch.index
      else waiting = waiting.filter(other => other !== index)
      stretch.index = index
      arrange(sides, position)
    }

    return { stations, arrange, at, beside, bring, stretches, sidesOf }
  }
})()
