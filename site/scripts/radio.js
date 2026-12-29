/* The sound of the border. Where the clips lie is in dial.js. One station plays at a time, and going on to the next one
   is a quick crossfade. Sound is on from the start, but most browsers keep it silent
   until the first click or key press, and phones until a tap on the border or the speaker. Until then `isHeard` is false,
   and the speaker shows it as muted. Switching it off is
   remembered.
   A clip starts at a random place, but never where it's nearly silent. Whoever leaves it and comes back within a few
   seconds finds it going on. After that it starts somewhere else.
   Clips are cut into parts of about 3.5 seconds (build/make-clips.py). Near the border, only the part where a clip will
   start is loaded, of the nearest clip and its two neighbours. The others follow while it plays, and are forgotten
   again. */
const makeRadio = (() => {
  const CROSSFADE = .26 // seconds from one clip to the next
  const HOLD_ON = 6 // px beyond its edge that a station still holds, so that a trembling hand changes nothing
  const FADE = .05 // seconds of every fade, from start to end. Any shorter and some clips click
  const FADE_AWAY = .3 // seconds, when the reader leaves the border or switches the sound off
  const AHEAD = .015 // seconds: a fade starts this much later, because the browser has already worked out the next ones
  const IGNORES_SILENT_SWITCH = true // iPhones: play even if the phone is on silent? Then it also stops music from other apps
  const DECIDE = 250 // ms that a browser gets to allow sound without a click. Until then the speaker isn't shown
  const COME_BACK = 8000 // ms after which a clip that was left starts somewhere else
  const START_WITHIN = .4 // a clip starts in this share of a part at most, so that there's time to load the next one
  const LOAD_WITHIN = 30000 // ms that a part of a clip may take, or it counts as not loaded
  const RETRY_AFTER = 30000 // ms before a clip that didn't load is tried again
  const RETRY_PART = 3000 // ms, the same for a part while the clip plays
  const CURVE = 12 // straight pieces that a long fade is made of

  const isPhone = matchMedia('(hover: none)')

  // A gain that only ever changes over some time, also when it's sent elsewhere halfway. A short fade is a straight line.
  // In a long one the power goes from one to the other, so that two clips that cross are together as loud as one
  function makeFader(audio) {
    const node = audio.createGain()
    const { gain } = node
    gain.setValueAtTime(0, 0)
    let points = [{ value: 0, time: 0 }]
    function valueAt(time) {
      const i = points.findIndex(point => point.time > time)
      if (i < 0) return points.at(-1).value
      if (i === 0) return points[0].value
      const [from, to] = [points[i - 1], points[i]]
      return from.value + (to.value - from.value) * (time - from.time) / (to.time - from.time)
    }
    function fadeTo(value, seconds = FADE) {
      if (value === points.at(-1).value) return
      const time = audio.currentTime + AHEAD
      const old = valueAt(time)
      const pieces = seconds > FADE ? CURVE : 1
      points = [{ value: old, time }]
      for (let i = 1; i < pieces; i++) {
        const share = Math.sin(i / pieces * Math.PI / 2) ** 2
        points.push({ value: Math.sqrt(old * old + (value * value - old * old) * share), time: time + seconds * i / pieces })
      }
      points.push({ value, time: time + seconds })
      gain.cancelScheduledValues(time)
      for (const point of points) gain.linearRampToValueAtTime(point.value, point.time) // the first is the rest of the last fade
    }
    const isOpen = () => valueAt(audio.currentTime) > 0
    return { node, fadeTo, isOpen }
  }

  // Every part runs on for FADE seconds into the next one. Both are the same sound there, so a straight fade from one to
  // the other can't be heard
  function fadeEnds(clip) {
    const length = Math.round(FADE * clip.sampleRate)
    for (let channel = 0; channel < clip.numberOfChannels; channel++) {
      const samples = clip.getChannelData(channel)
      for (let i = 0; i < length; i++) {
        samples[i] *= i / length
        samples[samples.length - 1 - i] *= i / length
      }
    }
    return clip
  }

  return function (clips) {
    const dial = makeDial(clips)
    const { stations } = dial

    // on: what the reader wants. isHeard: whether the browser lets it sound, too. isKnown: whether it has decided yet
    const radio = { stations, on: true, isHeard: false, isKnown: false, rms: 0, onChange() {} }
    try { radio.on = localStorage.sound !== 'off' } catch {}
    radio.isKnown = !radio.on

    let audio, analyser
    const voices = [] // the clips that play or may play soon, in the order of the stations
    const liveSamples = new Float32Array(2048)
    let suspendTimer = 0
    let lastPosition = null // where on the border someone is
    let current = null // the station it was on, as its index
    let fadeIn = FADE // seconds that it takes to come in: longer if it follows another one
    let nearest = null // the station the mouse was last near

    radio.at = dial.at

    // the stretch at a position, but the station that's on holds a little beyond its edge
    radio.stretchAt = position => {
      const { index, from, to, edge, beyond } = dial.at(position)
      return beyond.index === current && edge < HOLD_ON ? beyond : { index, from, to }
    }

    // the page has a new size: see dial.js
    radio.arrange = sides => dial.arrange(sides, lastPosition)

    // lay a station at a position on the border
    radio.moveStationTo = (index, position) => dial.bring(index, position)

    function setUpAudio() {
      audio = new AudioContext()
      audio.addEventListener('statechange', noticeState)
      analyser = audio.createAnalyser()
      analyser.fftSize = liveSamples.length
      analyser.connect(audio.destination)
    }

    // Is it really heard? The browser decides, and it can also stop the sound later. A pause of our own doesn't count
    let hasStarted = false
    let isResting = false
    function noticeState() {
      const isRunning = audio?.state === 'running'
      if (isRunning) {
        hasStarted = true
        isResting = false
      }
      const wasHeard = radio.isHeard
      radio.isHeard = radio.on && (isRunning || isResting)
      if (radio.isHeard && !wasHeard) tuneAgain()
      if (radio.isHeard !== wasHeard || !radio.isKnown) {
        radio.isKnown = radio.isKnown || radio.isHeard || !radio.on
        radio.onChange()
      }
    }

    // An iPhone on silent only plays what says it's a player, and that stops the music of other apps. So a phone says it
    // only while someone listens, and gives the sound back afterwards
    function sayPlayer(isPlayer) {
      if (IGNORES_SILENT_SWITCH && isPhone.matches && navigator.audioSession) {
        navigator.audioSession.type = isPlayer ? 'playback' : 'auto'
      }
    }

    async function startAudio() {
      if (!audio) setUpAudio()
      sayPlayer(true)
      await audio.resume()
      noticeState()
    }

    const partLength = ({ seconds, parts }) => seconds / parts.length
    const failedJustNow = station => performance.now() - station.failedAt < RETRY_AFTER
    const isQuiet = ({ quiet }, second) => quiet.some(([from, to]) => second >= from && second < to)

    // a random place to start, somewhere in the first share of a part: { part, offset in seconds }
    function chooseStart(station) {
      const length = partLength(station)
      let start
      for (let tries = 0; tries < 200; tries++) {
        start = {
          part: Math.floor(Math.random() * station.parts.length),
          offset: FADE + Math.random() * (START_WITHIN * length - FADE)
        }
        if (!isQuiet(station, start.part * length + start.offset)) break
      }
      return start
    }

    function makeVoice(index) {
      const station = stations[index]
      const voice = voices[index] = {
        station,
        fader: makeFader(audio),
        isOn: false,
        start: chooseStart(station),
        parts: new Map(), // the decoded sound of its parts, or the promise of it
        run: null, // while it plays, also unheard: { last, nextAt, sources, timer, isWaiting }
        leftTimer: 0,
        loading: new AbortController()
      }
      voice.fader.node.connect(analyser)
      return voice
    }

    function forgetVoice(index) {
      const voice = voices[index]
      endRun(voice)
      voice.loading.abort()
      voice.fader.node.disconnect()
      delete voices[index]
    }

    function loadPart(voice, part) {
      if (!voice.parts.has(part)) {
        const { signal } = voice.loading
        const tooLong = new Promise((_, reject) => setTimeout(reject, LOAD_WITHIN, 'too long'))
        const file = fetch(voice.station.parts[part], { signal })
          .then(answer => answer.ok ? answer.arrayBuffer() : Promise.reject(answer.status))
        const sound = Promise.race([file, tooLong])
          .then(file => audio.decodeAudioData(file))
          .then(clip => {
            fadeEnds(clip)
            if (voice.parts.has(part)) voice.parts.set(part, clip)
            return clip
          })
        sound.catch(() => {
          voice.parts.delete(part)
          if (signal.aborted) return
          console.warn('clip not loaded', voice.station.name)
          voice.station.failedAt = performance.now()
          setTimeout(tuneAgain, RETRY_AFTER + 100) // someone may still be waiting there
        })
        voice.parts.set(part, sound)
      }
      return voice.parts.get(part)
    }

    // plays a part at a time (of the audio engine), from a place in it, and plans the one after it
    function playPart(voice, clip, part, time, offset = 0) {
      const { run } = voice
      const source = audio.createBufferSource()
      source.buffer = clip
      source.connect(voice.fader.node)
      source.start(time, offset)
      source.addEventListener('ended', () => run.sources.delete(source))
      run.sources.add(source)
      run.last = part
      run.nextAt = time + partLength(voice.station) - offset
      const count = voice.station.parts.length
      for (const old of voice.parts.keys()) { // what was played is forgotten, and what comes next is loaded
        if (![0, 1, 2].some(ahead => (part + ahead) % count === old)) voice.parts.delete(old)
      }
      run.timer = setTimeout(playNext, (time - audio.currentTime) * 1000 + 200, voice)
    }

    async function playNext(voice) {
      const { run } = voice
      if (!run) return
      run.isWaiting = !voice.isOn
      if (run.isWaiting) return // nobody listens, so nothing is loaded. turnOn() goes on
      const count = voice.station.parts.length
      const next = (run.last + 1) % count
      let clip
      try {
        clip = await loadPart(voice, next)
      } catch {
        if (voice.run === run) run.timer = setTimeout(playNext, RETRY_PART, voice)
        return
      }
      if (voice.run !== run) return
      // on a slow connection it may be late: then there's a pause, with a fade on both sides
      playPart(voice, clip, next, Math.max(run.nextAt, audio.currentTime + AHEAD))
      loadPart(voice, (next + 1) % count)
    }

    function endRun(voice) {
      clearTimeout(voice.leftTimer)
      voice.leftTimer = 0
      if (!voice.run) return
      clearTimeout(voice.run.timer)
      for (const source of voice.run.sources) source.stop()
      voice.run = null
    }

    // the next time it starts somewhere else
    function startAnew(voice) {
      endRun(voice)
      voice.parts.clear()
      voice.start = chooseStart(voice.station)
    }

    // has it, unheard, come to a place where it's quiet?
    function hasGoneQuiet({ run, station }) {
      const second = (run.last + 1) * partLength(station) - Math.max(0, run.nextAt - audio.currentTime)
      return isQuiet(station, (second + station.seconds) % station.seconds)
    }

    function turnOff(index, seconds) {
      const voice = voices[index]
      voice.isOn = false
      voice.fader.fadeTo(0, seconds)
      if (voice.run && !voice.leftTimer) voice.leftTimer = setTimeout(startAnew, COME_BACK, voice)
    }

    function turnOn(index, seconds) {
      const voice = voices[index]
      if (!voice || voice.isOn) return
      clearTimeout(voice.leftTimer)
      voice.leftTimer = 0
      if (voice.run && !voice.fader.isOpen() && hasGoneQuiet(voice)) startAnew(voice)
      if (!voice.run) {
        if (failedJustNow(voice.station)) return
        const { part, offset } = voice.start
        const clip = loadPart(voice, part)
        if (!(clip instanceof AudioBuffer)) { // silent until it's there
          clip.then(tuneAgain, () => {})
          return
        }
        voice.run = { sources: new Set() }
        playPart(voice, clip, part, audio.currentTime + AHEAD, offset)
      }
      voice.isOn = true
      if (voice.run.isWaiting) playNext(voice)
      voice.fader.fadeTo(1, seconds)
    }

    const tuneAgain = () => { if (lastPosition !== null) radio.tune(lastPosition) }

    // listen at a position on the border. Returns the station, with the sound off too
    radio.tune = position => {
      lastPosition = position
      const { index } = radio.stretchAt(position)
      const isChange = current !== null && index !== current
      if (index !== current) fadeIn = isChange ? CROSSFADE : FADE
      current = index
      if (radio.on && audio) play(index, position)
      return stations[index]
    }

    function play(index, position) {
      // Safari can stop the sound by itself
      if (hasStarted && audio.state !== 'running') {
        sayPlayer(true)
        audio.resume()
      }

      radio.approach(position)
      voices.forEach((voice, other) => { if (other !== index && voice.isOn) turnOff(other, CROSSFADE) })
      if (radio.isHeard) turnOn(index, fadeIn) // or, once it is: noticeState() tunes again
    }

    // The mouse comes near a position on the border: loads where the clip there will start, and after it the ones beside
    // it. As long as the browser allows no sound, only the first part, so that the first click sounds at once. What was
    // loaded elsewhere is forgotten, unless it still plays
    radio.approach = position => {
      if (!radio.on || !audio) return
      const { index, from, to } = radio.stretchAt(position)
      nearest = index
      const beside = !radio.isHeard || navigator.connection?.saveData ? [] : dial.beside((from + to) / 2)
      voices.forEach((voice, other) => {
        if (other !== index && !beside.includes(other) && !voice.run) forgetVoice(other)
      })
      // on a slow connection, what the mouse is on goes first
      prepare(index).then(() => { if (nearest === index) return Promise.all(beside.map(prepare)) }).catch(() => {})
    }

    async function prepare(index) {
      if (failedJustNow(stations[index])) return
      const voice = voices[index] || makeVoice(index)
      if (voice.run) return Promise.all(voice.parts.values()) // what it's loading now
      const { part } = voice.start
      await loadPart(voice, part)
      for (const ahead of [1, 2]) { // what someone listens to gets a head start
        if (index !== current || !radio.isHeard || voice.loading.signal.aborted) return
        await loadPart(voice, (part + ahead) % voice.station.parts.length)
      }
    }

    // is this the station that sounds now?
    radio.isPlaying = station => radio.isHeard && Boolean(voices[stations.indexOf(station)]?.isOn)

    radio.quiet = () => {
      lastPosition = current = null
      if (!audio) return
      voices.forEach((voice, index) => { if (voice.isOn) turnOff(index, FADE_AWAY) })
      clearTimeout(suspendTimer)
      suspendTimer = setTimeout(suspendIfUnused, 700)
    }

    // a phone in someone's pocket, or sound switched off: let the audio engine sleep. tune() wakes it
    function suspendIfUnused() {
      if (audio && lastPosition === null && (!radio.on || isPhone.matches || document.hidden)) {
        isResting = hasStarted && radio.on
        audio.suspend().then(() => { if (lastPosition === null) sayPlayer(false) })
      }
    }

    radio.set = async on => {
      radio.on = on
      try {
        if (on) localStorage.removeItem('sound')
        else localStorage.sound = 'off'
      } catch {}
      if (on) return startAudio()
      radio.quiet()
      noticeState()
    }

    // how tall the border should draw its waveform: 1 without sound, otherwise following the loudness a
    // little
    radio.loudness = () => {
      if (!radio.isHeard) return 1
      analyser.getFloatTimeDomainData(liveSamples)
      let sum = 0
      for (let i = 0; i < liveSamples.length; i += 4) sum += liveSamples[i] * liveSamples[i]
      radio.rms = Math.sqrt(sum / (liveSamples.length / 4))
      return .6 + .7 * Math.min(1, radio.rms / .27)
    }

    // a click, a key or a tap that may start the sound
    radio.start = () => { if (radio.on && audio?.state !== 'running') startAudio().then(tuneAgain) }

    // With a mouse or keys, any of them will do. The speaker starts it by itself (site.js), or the same click would switch
    // it on and off again. On phones only a tap on the border (listening.js) or on the speaker starts it
    function startOnGesture({ target }) {
      if (!isPhone.matches && !target.closest?.('#sound-switch')) radio.start()
    }
    for (const type of ['pointerdown', 'pointerup', 'keydown']) {
      addEventListener(type, startOnGesture, { passive: true })
    }
    // some browsers allow sound at once, for example on a site where someone often listens
    if (radio.on && !isPhone.matches) startAudio().catch(() => {})
    setTimeout(() => {
      if (radio.isKnown) return
      radio.isKnown = true // not allowed, or it would be playing by now
      radio.onChange()
    }, DECIDE)

    // the connection is back: no need to wait
    addEventListener('online', () => {
      for (const station of stations) delete station.failedAt
      tuneAgain()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) radio.quiet()
    })

    return radio
  }
})()
