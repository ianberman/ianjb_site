/* The border under a finger, on phones and tablets. Hold it anywhere, or tap it, and that part plays; slide,
   and it tunes from clip to clip. After a few seconds on the same clip the credit (credit.js) appears next to the finger and stays while
   the sound does: tapping it opens the project. A tap anywhere else, or on the same place again, stops it.
   (Phones allow no sound before a first finger has lifted. On an iPhone, a first touch that slides doesn't count
   either: it stays silent until the next tap.)
   It uses app, border and sheet from site.js. */
const Listening = (() => {
  const HOLD = 160 // ms before a finger that rests on the border starts to play it. Faster is a tap or a scroll
  const STEADY = 10 // px a finger may move and still be resting
  const SAME_PLACE = 60 // px between two taps that mean the same place
  const PLAY_FOR = 16000 // ms that a clip goes on after the finger has left
  const DEEPEST = 44 // px that the areas at the top and the bottom reach into the page, if no link is there
  const FROM_LINK = 2 // px between them and a link
  const ABOVE_FINGER = 14 // px
  const BELOW_FINGER = 34 // px, at the top of the page, where there's no room above it

  let finger = null // { side, x, y, timer, isPlaying, isSamePlace }, until it lifts or turns out to scroll
  let playing = null // { side, x, y } of what plays, on the page
  let stopTimer = 0

  function playAt(x, y) {
    const { side } = finger
    const station = border.holdAt(x, y)
    playing = { side, x, y: y + scrollY }
    Credit.follow(station, placeCredit)
    if (Credit.slip) placeCredit()
  }

  // beside the finger, or where it was
  function placeCredit() {
    const { side, x, y } = playing
    const { offsetWidth, offsetHeight } = Credit.slip
    const left = { left: 0, right: innerWidth }[side] ?? x - offsetWidth / 2
    const top = y - scrollY
    Credit.place(left, side === 'top' ? top + BELOW_FINGER : top - ABOVE_FINGER - offsetHeight)
  }

  function stop() {
    clearTimeout(stopTimer)
    if (!playing) return
    Credit.forget()
    playing = null
    border.letGo()
  }

  function play() {
    finger.isPlaying = true
    clearTimeout(stopTimer)
    playAt(finger.x, finger.y)
  }

  function touch(event, side) {
    if (finger || event.targetTouches.length > 1) return // one finger at a time
    const { clientX: x, clientY: y } = event.targetTouches[0]
    const isSamePlace = playing?.side === side && Math.hypot(playing.x - x, playing.y - y - scrollY) < SAME_PLACE
    finger = { side, x, y, isSamePlace, timer: setTimeout(play, HOLD) }
  }

  function move(event) {
    if (!finger) return
    const { clientX: x, clientY: y } = event.targetTouches[0]
    if (finger.isPlaying) {
      event.preventDefault() // or the page would scroll
      playAt(x, y)
    } else if (Math.hypot(x - finger.x, y - finger.y) > STEADY) {
      clearTimeout(finger.timer)
      finger = null
    }
  }

  function lift(event) {
    if (!finger || event.targetTouches.length) return
    clearTimeout(finger.timer)
    if (event.cancelable) event.preventDefault() // or the browser would also click on a link near the finger
    const isTap = !finger.isPlaying && event.type === 'touchend'
    if (isTap && finger.isSamePlace) stop()
    else if (isTap) play()
    if (playing) radio.start() // phones allow sound only here, when a finger lifts
    if (playing) stopTimer = setTimeout(stop, PLAY_FOR)
    finger = null
  }

  // Links win over the border. The sides end where the text begins (style.css). At the top and the bottom it depends on
  // the page how near the first and the last link are
  function fit() {
    const page = sheet.getBoundingClientRect()
    let top = DEEPEST
    let bottom = DEEPEST
    for (const link of document.querySelectorAll('#app :is(a, button)')) {
      for (const box of link.getClientRects()) {
        if (!box.height) continue
        // a long title is cut off after some lines, but its link still has boxes below them
        const linkEnd = Math.min(box.bottom, link.parentNode.getBoundingClientRect().bottom)
        top = Math.min(top, box.top - page.top - FROM_LINK)
        bottom = Math.min(bottom, page.bottom - linkEnd - FROM_LINK)
      }
    }
    sheet.style.setProperty('--touch-top', Math.max(0, top) + 'px')
    sheet.style.setProperty('--touch-bottom', Math.max(0, bottom) + 'px')
  }

  function start() {
    for (const side of ['left', 'right', 'top', 'bottom']) {
      const edge = document.createElement('div')
      edge.className = 'touch-edge ' + side
      edge.addEventListener('touchstart', event => touch(event, side), { passive: true })
      edge.addEventListener('touchmove', move, { passive: false })
      edge.addEventListener('touchend', lift)
      edge.addEventListener('touchcancel', lift)
      sheet.append(edge)
    }
    new ResizeObserver(fit).observe(sheet)
    new MutationObserver(fit).observe(app, { childList: true })
    addEventListener('pointerup', event => {
      if (!event.target.closest('.touch-edge, .name-slip')) stop()
    })
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop() })
  }

  return { start, stop }
})()
