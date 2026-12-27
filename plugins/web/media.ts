export function parseLyrics(raw: string | null) {
  if (!raw || typeof raw !== 'string' || raw.length > 128000) return []
  const offset = Number(raw.match(/\[offset:([+-]?\d{1,7})\]/i)?.[1] || 0) / 1000
  const lines: {at:number;text:string}[] = []
  const tags = /\[(\d{1,3}):([0-5]\d(?:\.\d{1,3})?)\]/g
  for (const line of raw.split('\n')) {
    const text = line.replace(tags,'').trim().slice(0,500)
    if (!text) continue
    for (const [,min,sec] of line.matchAll(tags)) {
      lines.push({at:Math.max(0, Number(min)*60 + Number(sec) - offset),text})
      if (lines.length > 4000) return []
    }
  }
  return lines.sort((a,b)=>a.at-b.at)
}

export function artwork(image: {data:Uint8Array;format:string} | null) {
  if (!image || !(image.data instanceof Uint8Array) || !image.data.length || image.data.length > 2097152 ||
      !/^image\/(jpeg|png|webp)$/i.test(image.format)) return null
  return `data:${image.format};base64,${Buffer.from(image.data).toString('base64')}`
}
