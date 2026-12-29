/* Counts visits with GoatCounter: each page, and each pop-down as /drop-down/name, once per visit. No cookies, and
   only on the real site, so that previews and tests aren't counted. Adding ?ref=name to a link shows how often it
   was used.
   goatcounter.js is their script, kept here so that nothing runs from another company's address. */
const Visits = (() => {
  const isRealSite = location.hostname === 'ianjb.com'
  const waiting = [] // until their script has arrived
  let counted = []
  try { counted = JSON.parse(sessionStorage.counted || '[]') } catch {}

  // their script stops with an error where the browser refuses storage, and the page has to go on
  function send(visit) {
    try { goatcounter.count(visit) } catch {}
  }

  function count(path, title = document.title) {
    if (!isRealSite || counted.includes(path)) return
    counted.push(path)
    try { sessionStorage.counted = JSON.stringify(counted) } catch {}
    const visit = { path, title }
    if (window.goatcounter?.count) send(visit)
    else waiting.push(visit)
  }

  if (isRealSite) {
    window.goatcounter = { endpoint: 'https://ianjb.goatcounter.com/count', no_onload: true }
    const script = document.createElement('script')
    script.src = '/scripts/goatcounter.js'
    script.onload = () => waiting.forEach(send)
    document.head.append(script)
  }

  return { count }
})()
