/* What plays on the border, with a link to its project: a small drop-down. It comes once someone has stayed on the same
   clip for a while, with a mouse or with a finger (listening.js). With a mouse it stays a moment after they leave, so
   that they can get to it. It uses sheet, topOf, border, radio and goToWork from site.js. */
const Credit = (() => {
  const LINGERED = matchMedia('(hover: none)').matches ? 5 : 10 // seconds on the same clip: with a finger, with a mouse
  const STAY = 5000 // ms after the mouse has left the border
  const FROM_EDGE = 26 // px from the side of the window, on phones
  const FROM_LINE = 48 // px, where the page is wider: outside the area that plays
  const FROM_TOP = 16 // px between the top of the window and the credit, at least

  const asText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')

  let slip = null
  let shown = null // the station it names

  function show(station) {
    if (shown === station) return
    hide()
    shown = station
    const { project, projectTitle, title, by } = station
    const texts = [title, by].filter(Boolean).map(asText)
    const heading = project ? `<a href="/${project}"><span class="underline">${projectTitle}</span></a>` : texts.shift()
    if (!heading) return // nothing to say about this one
    const facts = texts.join(', ')
    sheet.insertAdjacentHTML('beforeend',
      `<aside class="name-slip" aria-label="what is playing" data-ink="frame" data-fill="paper">` +
      `<p class="subtitle">${heading}</p>${facts && `<p class="soft">${facts}</p>`}</aside>`)
    slip = sheet.lastElementChild
    slip.classList.toggle('no-link', !project)
    if (project) slip.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return
      event.preventDefault()
      Listening.stop()
      hide()
      goToWork(project)
    })
    Ink.drawAll(slip)
  }

  // x and y in the window, of its upper left corner. It never leaves the window
  function place(x, y, margin = innerWidth > 640 ? FROM_LINE : FROM_EDGE) {
    const furthest = innerWidth - margin - slip.offsetWidth
    const lowest = innerHeight - FROM_TOP - slip.offsetHeight
    slip.style.left = Math.max(margin, Math.min(furthest, x)) + 'px'
    slip.style.top = Math.max(FROM_TOP, Math.min(lowest, y)) - topOf(sheet) + 'px'
  }

  function hide() {
    slip?.remove()
    slip = shown = null
  }

  // --- when it comes

  let station = null // the one that's listened to
  let put = null // puts the credit in its place
  let listened = 0
  let ticking = 0
  let leaving = 0

  function tick() {
    if (leaving || !radio.isPlaying(station)) return
    listened += .5
    if (listened < LINGERED || shown === station) return
    show(station)
    if (slip) put()
  }

  function forget() {
    clearInterval(ticking)
    clearTimeout(leaving)
    station = null
    listened = ticking = leaving = 0
    hide()
  }

  function leave() {
    if (slip?.matches(':hover, :focus-within')) leaving = setTimeout(leave, 1000)
    else forget()
  }

  // Someone is on a station, or on none. Coming back to the same one soon goes on counting
  function follow(over, place) {
    if (!over) {
      if (station && !leaving) leaving = setTimeout(leave, STAY)
      return
    }
    put = place
    clearTimeout(leaving)
    leaving = 0
    if (over === station) return
    forget()
    station = over
    ticking = setInterval(tick, 500)
  }

  function placeAtMouse(mouse) {
    const page = sheet.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = slip
    const x = Math.max(FROM_LINE, Math.min(page.width - FROM_LINE - width, mouse.x - width / 2))
    const y = Math.max(page.top + FROM_LINE, Math.min(page.bottom - FROM_LINE - height, mouse.y - height / 2))
    place(x, y, FROM_LINE)
  }

  return { show, hide, forget, follow, place, placeAtMouse, get slip() { return slip } }
})()
