/* Pages, pop-downs, and what the mouse, a finger and the keyboard do. The HTML is made by build/templates.js.
     /         home
     /#name    home with that work's pop-down open
     /name     the work's own page */
const find = selector => document.querySelector(selector)
const app = find('#app')
const sheet = find('#sheet')
const isPhone = matchMedia('(hover: none)')

// The order of these matters to ?seed=…: each draws its random numbers from the same row (and ink.js took the
// first one while loading)
const radio = makeRadio(CLIPS)
Ink.makeUnderlines()
let border // made last, once there is a page to go around

// --- staying in place. What the reader looks at or clicks keeps its place on the screen while the page
//     changes around it

const MARGIN = 40 // px between the top of the window and what the page scrolls to
const topOf = element => element.getBoundingClientRect().top
const scrollByNow = distance => scrollBy({ top: distance, behavior: 'instant' })

function glide(distance) {
  if (Math.abs(distance) > 2) scrollBy({ top: distance, behavior: border.isStill() ? 'auto' : 'smooth' })
}

function keepInPlace(element, change, top = topOf(element)) {
  change()
  scrollByNow(topOf(element) - top)
}

// closing the last pop-down can leave the page too short to stay where it is: it's held open until the
// reader moves up
const holdPageOpen = () => { sheet.style.minHeight = scrollY > 0 ? scrollY + innerHeight + 'px' : '' }
const letPageShrink = () => { sheet.style.minHeight = '' }

// what the reader is looking at, for when the window changes width: the open work, or else the one nearest
// the top
let lookingAt = null // { element, top }
function noteLooking() {
  const nearestTop = () => [...document.querySelectorAll('article, .solo .text > *')]
    .find(work => work.getBoundingClientRect().bottom > MARGIN)
  const element = find('.panel')?.anchor || (scrollY > 60 && nearestTop())
  lookingAt = element ? { element, top: topOf(element) } : null
}

let sheetWidth = 0
function onResize() {
  if (sheet.clientWidth === sheetWidth) return
  sheetWidth = sheet.clientWidth
  Listening.stop()
  Credit.forget()
  const panel = find('.panel')
  if (panel) placePanel(panel)
  if (lookingAt?.element.isConnected) scrollByNow(topOf(lookingAt.element) - lookingAt.top)
}

function onScroll() {
  if (scrollY + innerHeight < parseFloat(sheet.style.minHeight)) holdPageOpen()
  if (sheet.clientWidth === sheetWidth) noteLooking() // if not, onResize is about to need the old place
}

// --- pages. Every page is a file of its own. From one to the next only what's inside the border is exchanged, so
//     that the border keeps moving and the sound may go on

const HOME = '/'
let currentPage = '' // its address
let latestRoute = 0
// where the reader was on the home page, and the pop-down that was open there
let leftHome = { scrollY: 0, open: null, top: 0 }

const fetched = new Map() // the HTML of pages, or the promise of it, by their address
function fetchPage(address) {
  if (!fetched.has(address)) {
    // with the origin, because an address such as //name/x would otherwise lead to another site
    const page = fetch(location.origin + address)
      .then(answer => answer.ok ? answer.text() : Promise.reject(answer.status))
      // the login page of a Wi-Fi, for example, isn't one of ours
      .then(markup => markup.includes('id="app"') ? markup : Promise.reject('not a page'))
    page.catch(() => fetched.delete(address))
    fetched.set(address, page)
  }
  return fetched.get(address)
}

function goTo(address) {
  const isElsewhere = address !== location.pathname + location.hash
  // Back returns to the same line. The home page remembers its own place, see leftHome
  const isShown = location.pathname === currentPage // or its page is still on the way
  if (currentPage !== HOME && isShown) history.replaceState(isElsewhere ? { scrollY } : null, '')
  if (isElsewhere) history.pushState(null, '', address)
  route()
}

// The address isn't in the HTML, because spam bots collect it there, and because Cloudflare would replace it with a
// link that only works on the first page, not on one that was exchanged
const EMAIL = ['ianberman', 'ianjb.com'].join('@')
function makeEmailLinks() {
  for (const link of document.querySelectorAll('[data-email]')) link.href = 'mailto:' + EMAIL
}

// what every page needs, whether it was just opened or exchanged
function showPage() {
  currentPage = location.pathname
  makeEmailLinks()
  find('nav').insertAdjacentHTML('beforeend', soundControl())
  scrollTo(0, currentPage === HOME ? leftHome.scrollY : 0)
  Ink.drawAll()
  Visits.count(currentPage)
}

function exchangePage(markup) {
  Listening.stop()
  Credit.forget()
  letPageShrink()
  if (currentPage === HOME) {
    const panel = find('.panel')
    leftHome = { scrollY, open: panel?.dataset.id, top: panel && topOf(panel.anchor) }
  }
  const page = new DOMParser().parseFromString(markup, 'text/html')
  document.title = page.title
  document.querySelector('link[rel=canonical]')?.remove() // some browsers share this address
  document.head.append(...page.querySelectorAll('link[rel=canonical]'))
  app.replaceChildren(...page.querySelector('#app').childNodes)
  showPage()
  border.letGo()
  border.refresh()
  focusInPlace(find('h1.title') || find('.content')) // tells a screen reader where we are now
}

const focusInPlace = element => element.focus({ preventScroll: true })

// shows what the address says
async function route() {
  const turn = ++latestRoute
  const isFirst = !currentPage
  const address = location.pathname
  const isArriving = address !== currentPage
  find('dialog')?.close()
  if (isFirst) {
    showPage()
  } else if (isArriving) {
    let page
    try {
      page = await fetchPage(address)
    } catch {
      return location.reload() // the browser then says what's wrong
    }
    if (turn !== latestRoute || location.pathname !== address) return // the reader has gone on
    exchangePage(page)
  }
  if (currentPage === HOME) showPanelInAddress({ isArriving, isFirst })
  else showPlaceInAddress()
}

// a note, or its number in the text. A number stays marked, because the last lines of a page can't come to the top
function showPlaceInAddress() {
  const note = document.getElementById(location.hash.slice(1))
  find('.text [aria-current]')?.removeAttribute('aria-current')
  if (note?.matches('.note-number')) {
    note.setAttribute('aria-current', 'true')
    focusInPlace(note)
    scrollByNow(topOf(note) - innerHeight / 4)
  }
  if (history.state?.scrollY >= 0) scrollTo({ top: history.state.scrollY, behavior: 'instant' })
}

function showPanelInAddress({ isArriving, isFirst }) {
  const id = location.hash.slice(1)
  if (!panelOf(id)) {
    if (!isArriving) closePanel({ focusTitle: true, fromHistory: true })
    // its pop-down is closed now, so the work itself has to be in sight
    else if (leftHome.open) {
      scrollByNow(topOf(anchorOf(openerOf(leftHome.open))) - Math.max(MARGIN, leftHome.top))
      focusInPlace(titleOf(leftHome.open))
    }
    return
  }
  if (find('.panel')?.dataset.id === id) return
  const panel = openPanel(id, openerOf(id), { move: !isArriving })
  if (isArriving) {
    settle(panel)
    if (!isFirst) focusInPlace(titleOf(id))
  } else if (topOf(panel.anchor) < 0) {
    glide(topOf(panel.anchor) - MARGIN)
  }
}

// --- pop-downs. In the code one is a `panel`: `panel.article` is the project it belongs to, `panel.anchor`
//     what stays in place, which is the card, or the link that was clicked inside a major project

const panelOf = id => find(`[data-panel="${CSS.escape(id)}"]`) // its content, ready at the end of the page
const openerOf = id => find(`[data-open="${id}"]`)
const titleOf = id => find(`[data-open="${id}"]:not([tabindex])`) // not the photo, which keys can't reach
const anchorOf = opener => opener.closest('.card') || opener

function setExpanded(id, isOpen) {
  const openers = document.querySelectorAll(`[data-open="${id}"]`)
  openers.forEach(opener => opener.setAttribute('aria-expanded', isOpen))
}

function openPanel(id, opener, { move = true } = {}) {
  const previous = find('.panel')
  const content = panelOf(id)
  const { title } = content.dataset
  const panel = document.createElement('section')
  panel.className = 'panel'
  panel.tabIndex = -1
  panel.setAttribute('aria-label', title)
  panel.append(content.content.cloneNode(true))
  Object.assign(panel.dataset, { id, ink: 'frame', fill: 'paper' })
  panel.article = opener.closest('article')
  panel.anchor = anchorOf(opener)
  panel.anchorTop = topOf(panel.anchor)

  letPageShrink()
  keepInPlace(panel.anchor, () => {
    if (previous) removePanel(previous)
    placePanel(panel)
  })
  setExpanded(id, true)
  Visits.count('/drop-down/' + id, title)
  const address = '#' + id
  if (location.pathname !== HOME) {
    history.replaceState(null, '', HOME + address) // another page was on the way, but the reader stays here
  } else if (location.hash !== address) {
    // opening is a step that Back undoes, switching to another one isn't
    if (previous) history.replaceState(history.state, '', address)
    else history.pushState({ openedHere: true }, '', address)
  }
  Ink.drawAll(panel)
  for (const picture of panel.querySelectorAll('img')) {
    picture.addEventListener('load', () => { if (panel.isConnected) placePanel(panel) })
  }
  noteLooking()
  if (move) {
    // only as far as needed to see it, and never so far that the card leaves the screen
    const hidden = panel.getBoundingClientRect().bottom + 14 - innerHeight
    glide(Math.max(0, Math.min(hidden, topOf(panel.anchor) - 14)))
  }
  return panel
}

// pop-downs go below the whole row, so that the other cards keep their places
function placePanel(panel) {
  const { article } = panel
  const isCard = article.classList.contains('card')
  const last = isCard ? lastInRow(article) : article
  if (last.nextElementSibling !== panel) last.after(panel)

  const box = article.getBoundingClientRect()
  const panelBox = panel.getBoundingClientRect()
  const end = isCard ? article.lastElementChild.getBoundingClientRect().bottom : box.bottom
  const length = Math.max(12, panelBox.top - end - 5)
  const { style } = panel.querySelector('.tether')
  style.left = (isCard ? box.left - panelBox.left + box.width / 2 - 6 : 34) + 'px'
  style.top = 3 - length + 'px'
  style.height = length + 'px'
}

function lastInRow(card) {
  const grid = card.parentNode
  const cards = [...grid.querySelectorAll('.card')]
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length
  const rowStart = Math.floor(cards.indexOf(card) / columns) * columns
  return cards[Math.min(cards.length, rowStart + columns) - 1]
}

function removePanel(panel) {
  panel.remove()
  setExpanded(panel.dataset.id, false)
}

function closePanel({ focusTitle = false, fromHistory = false } = {}) {
  const panel = find('.panel')
  if (!panel) return
  const { anchor, anchorTop } = panel
  const top = topOf(anchor)
  const inSight = top > -40 && top < innerHeight - 120
  keepInPlace(anchor, () => {
    removePanel(panel)
    if (focusTitle) focusInPlace(titleOf(panel.dataset.id))
    holdPageOpen()
  }, inSight ? top : anchorTop)
  if (fromHistory) return
  if (history.state?.openedHere) history.back()
  else history.replaceState(null, '', HOME + location.search)
}

// Arriving at an open pop-down from elsewhere, nothing glides: it's just there. Where the reader left it,
// or at the top of the page if it fits there, or else near the top of the window
function settle(panel) {
  if (!panel.isConnected) return
  const top = topOf(panel.anchor)
  const fitsAtTheTop = panel.getBoundingClientRect().bottom + scrollY < innerHeight
  if (leftHome.open === panel.dataset.id) scrollByNow(top - leftHome.top)
  else if (fitsAtTheTop) scrollTo(0, 0)
  else scrollByNow(top - MARGIN)
  noteLooking()
}

// from the border: a click, a tap on the name, or Enter on the dial
function goToWork(id, { withKeyboard = false } = {}) {
  if (currentPage !== HOME) return goTo(HOME + id)
  const openAlready = find('.panel')
  if (openAlready?.dataset.id === id) return glide(topOf(openAlready.anchor) - MARGIN)
  const panel = openPanel(id, openerOf(id))
  if (withKeyboard) focusInPlace(panel)
  const top = topOf(panel.anchor)
  if (top < 0 || panel.getBoundingClientRect().bottom > innerHeight) glide(top - MARGIN)
}

// --- a picture beside the text, shown large. Escape, the cross and a click anywhere close it

function showLarge(link) {
  const dialog = document.createElement('dialog')
  dialog.className = 'large'
  dialog.setAttribute('aria-label', link.querySelector('img').alt)
  dialog.innerHTML = '<div class="close-corner"><button type="button" class="close" aria-label="close"><span data-ink="cross"></span></button></div>'
  dialog.append(...[...link.parentNode.children].map(part => (part === link ? link.firstElementChild : part).cloneNode(true)))
  dialog.querySelectorAll('.ink').forEach(drawing => drawing.remove())
  dialog.querySelectorAll('picture').forEach(choice => { // the original, not a small copy
    const picture = choice.querySelector('img')
    picture.removeAttribute('srcset')
    choice.replaceWith(picture)
  })
  dialog.querySelectorAll('[id]').forEach(copy => copy.removeAttribute('id'))
  dialog.addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => dialog.remove())
  app.append(dialog)
  dialog.showModal()
  Ink.drawAll(dialog)
}

// --- a video from YouTube: only a click brings the player, and with it whatever YouTube stores

function loadYouTube(link) {
  const player = document.createElement('iframe')
  player.src = `https://www.youtube-nocookie.com/embed/${link.dataset.youtube}?autoplay=1&rel=0`
  player.title = link.querySelector('.underline').textContent.replace('play ', '')
  player.allow = 'autoplay; encrypted-media; fullscreen'
  player.referrerPolicy = 'strict-origin-when-cross-origin' // YouTube refuses to play without it
  const frame = document.createElement('span')
  frame.className = 'framed'
  frame.dataset.ink = 'frame'
  frame.append(player)
  link.replaceWith(frame)
  Ink.drawAll(frame.parentNode)
  focusInPlace(player)
}

// --- recordings and videos in a text: one at a time

app.addEventListener('play', ({ target }) => {
  for (const other of app.querySelectorAll('audio, video')) if (other !== target) other.pause()
}, true)

// --- clicks and keys

let lastOpener

app.addEventListener('click', event => {
  if (event.target.closest('#sound-switch')) return toggleSound()
  if (event.target.closest('.panel .close')) return closePanel({ focusTitle: true })
  const link = event.target.closest('a')
  const forNewTab = event.metaKey || event.ctrlKey || event.shiftKey
  if (link?.matches('.enlarge') && !forNewTab) {
    event.preventDefault()
    return showLarge(link)
  }
  if (link?.dataset.youtube && !forNewTab) {
    event.preventDefault()
    return loadYouTube(link)
  }
  if (!isPageLink(link) || forNewTab) return
  event.preventDefault()
  const opener = link.closest('[data-open]')
  if (!opener && link.closest('.logo') && currentPage === HOME) return clearHome()
  if (!opener) return goTo(link.pathname + link.hash)
  const isDoubleClick = event.detail > 1 && opener === lastOpener // two quick taps on neighbours count as one for browsers
  lastOpener = opener
  const withKeyboard = event.detail === 0
  if (!isDoubleClick) toggleWork(opener, withKeyboard)
})

// the drawing on the home page: closes the pop-down, and the address is the plain one again. Without a pop-down it leads
// to the top
function clearHome() {
  if (find('.panel')) return closePanel()
  if (location.hash || location.pathname !== HOME) history.replaceState(null, '', HOME + location.search)
  glide(-scrollY)
}

// a link to one of our own pages, not to a file such as a PDF
const isPageLink = link => link?.origin === location.origin && !link.pathname.includes('.')

// a link under the mouse is probably clicked next
app.addEventListener('pointerover', event => {
  const link = event.target.closest('a')
  if (isPageLink(link) && !link.dataset.open) fetchPage(link.pathname)
})

// a second click on what's open closes it. Everything else switches to its own pop-down
function toggleWork(opener, withKeyboard) {
  const id = opener.dataset.open
  focusInPlace(titleOf(id))
  if (find('.panel')?.dataset.id === id) return closePanel()
  const opened = openPanel(id, opener)
  if (withKeyboard) focusInPlace(opened)
}

addEventListener('keydown', event => {
  if (event.key === 'Escape') closePanel({ focusTitle: true })
})

// --- the border: a click opens the project of the clip under the mouse. Fingers are in listening.js

let pressedAt = { x: 0, y: 0 }
addEventListener('pointerdown', ({ clientX: x, clientY: y }) => { pressedAt = { x, y } }, { capture: true, passive: true })
document.addEventListener('click', event => {
  // someone who selects text may let go of the mouse over the border
  const wasDragged = Math.hypot(event.clientX - pressedAt.x, event.clientY - pressedAt.y) > 10
  if (border.over?.project && !wasDragged && !event.target.closest('a, button, dialog')) {
    Credit.forget()
    goToWork(border.over.project)
  }
})

// --- the speaker and the dial behind it

let dialIndex = 0 // of the station the dial is on

const stationName = ({ title, projectTitle }) => [title, projectTitle && 'from ' + projectTitle].filter(Boolean).join(', ') || 'a clip'

// The speaker is also the dial of the radio: with sound on, one more Tab reaches it, and the arrow keys go from clip
// to clip. It only shows sound as on while the browser lets it sound
function soundControl() {
  const { isHeard: on, isKnown, stations } = radio
  const button = `<button type="button" id="sound-switch" aria-label="sound" aria-pressed="${on}">` +
    `<span class="icon" data-ink="speaker" data-on="${on ? 1 : 0}"></span></button>`
  const dial = `<input type="range" id="dial" min="0" max="${stations.length - 1}" value="${dialIndex}" ` +
    `aria-label="radio dial" aria-valuetext="${stationName(stations[dialIndex]).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">`
  return `<span class="dial${isKnown ? '' : ' undecided'}">${button}${on ? dial : ''}</span>`
}

async function toggleSound() {
  await radio.set(!radio.isHeard)
  border.letGo()
  showSound()
  focusInPlace(find('#sound-switch'))
}

function showSound() {
  const control = find('.dial')
  if (!control) return
  const hadFocus = control.contains(document.activeElement)
  control.outerHTML = soundControl()
  Ink.drawAll(find('.dial'))
  if (hadFocus) focusInPlace(find('#sound-switch'))
}
radio.onChange = showSound

const onDial = action => event => { if (event.target.id === 'dial') action(event) }

app.addEventListener('input', onDial(({ target }) => {
  dialIndex = Number(target.value)
  target.setAttribute('aria-valuetext', stationName(radio.stations[dialIndex]))
  border.hold = border.spot()
  radio.moveStationTo(dialIndex, border.hold)
  radio.tune(border.hold)
  border.poke()
}))
app.addEventListener('focusout', onDial(() => border.letGo()))
app.addEventListener('keydown', onDial(event => {
  const { project } = radio.stations[dialIndex]
  if (event.key === 'Enter' && project) goToWork(project, { withKeyboard: true })
}))

// --- start

// after a reload the reader is put back where they were. The browser can't do it: the page isn't there yet
// when it tries
history.scrollRestoration = 'manual'
function savedScroll() {
  try {
    const saved = JSON.parse(sessionStorage.place || 'null')
    const isNewVisit = performance.getEntriesByType('navigation')[0]?.type === 'navigate'
    return saved?.address === location.href && !isNewVisit ? saved.scrollY : null
  } catch {
    return null
  }
}
addEventListener('pagehide', () => {
  try { sessionStorage.place = JSON.stringify({ address: location.href, scrollY }) } catch {}
})

// GitHub also answers /index.html and /despelote.html, but the pages here only know / and /despelote
if (location.pathname.endsWith('.html')) {
  const address = location.pathname.replace(/(index)?\.html$/, '')
  history.replaceState(history.state, '', location.origin + address + location.search + location.hash)
}

route() // the first page. `border` isn't there yet: arriving can do without, because nothing glides then
Ink.colourAll()
new MutationObserver(Ink.colourAll).observe(app, { childList: true, subtree: true })

const reloadedAt = savedScroll()
if (reloadedAt !== null) scrollTo(0, reloadedAt)
const firstPanel = find('.panel')
if (firstPanel) settleOnceLoaded(firstPanel)

// pictures and the typeface can still move things a little: settle once more, unless the reader has already
// moved
async function settleOnceLoaded(panel) {
  let hasMoved = false
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    addEventListener(type, () => { hasMoved = true }, { once: true, passive: true })
  }
  const loaded = new Promise(resolve => {
    if (document.readyState === 'complete') resolve()
    else addEventListener('load', resolve)
  })
  await Promise.all([document.fonts.ready, loaded])
  requestAnimationFrame(() => {
    if (hasMoved) return
    if (reloadedAt !== null) scrollTo(0, reloadedAt)
    else settle(panel)
  })
}

border = makeBorder(sheet, radio, {
  onHover(station, mouse) {
    document.documentElement.classList.toggle('on-border', Boolean(station?.project))
    if (!isPhone.matches) Credit.follow(station, () => Credit.placeAtMouse(mouse)) // a finger: listening.js
  }
})

if (isPhone.matches) Listening.start()

addEventListener('hashchange', route)
addEventListener('popstate', route)
addEventListener('scroll', onScroll, { passive: true })
sheetWidth = sheet.clientWidth
new ResizeObserver(onResize).observe(sheet)
