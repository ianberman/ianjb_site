/* One seed per visit. Everything drawn on the page comes from it, so ?seed=123 in the address brings a drawing
   back. Only where the border is drawn again and the static of the radio are left to Math.random(). */
const Chance = (() => {
  // the same seed always gives the same row of numbers between 0 and 1 (the "mulberry32" recipe)
  function generator(seed) {
    let state = Math.imul(seed, 2654435761)
    return () => {
      state = (state + 0x6D2B79F5) | 0
      let bits = Math.imul(state ^ (state >>> 15), 1 | state)
      bits = (bits + Math.imul(bits ^ (bits >>> 7), 61 | bits)) ^ bits
      return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296
    }
  }

  const wanted = Number(new URLSearchParams(location.search).get('seed'))
  const seed = Math.floor(wanted > 0 ? wanted : 1 + Math.random() * 99998)
  const random = generator(seed)

  function shuffle(list) {
    const shuffled = [...list]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const other = Math.floor(random() * (i + 1))
      const moved = shuffled[i]
      shuffled[i] = shuffled[other]
      shuffled[other] = moved
    }
    return shuffled
  }

  return { seed, generator, random, shuffle }
})()
