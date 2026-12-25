// Builds a finished video from a storyboard: pictures (slowly moving) or clips, narration, captions and a
// music bed. It needs only FFmpeg, so a video can be made with any picture and voice service.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { mediaTools } from './platform.mjs'

export const STORYBOARD_HELP = `Storyboard (JSON):
{
  "size": "1080x1920",              9:16 by default; "1920x1080" for landscape
  "music": "media/music.mp3",       optional, lowered under the voice
  "scenes": [
    { "image": "media/1.png", "audio": "media/1.mp3", "caption": "Words shown on screen" },
    { "video": "media/clip.mp4", "audio": "media/2.mp3", "caption": "…" },
    { "image": "media/3.png", "seconds": 3 }
  ]
}
A scene lasts as long as its voice; without one, "seconds" (or the clip's length, else 4).
Paths are relative to the storyboard file or to the current folder.`

const filtersOf = new Map()
const hasFilter = (bin, name) => {
  if (!filtersOf.has(bin)) {
    try { filtersOf.set(bin, execFileSync(bin, ['-hide_banner', '-filters'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000 }).toString()) } catch { filtersOf.set(bin, '') }
  }
  return new RegExp(`\\s${name}\\s`).test(filtersOf.get(bin))
}
/** FFmpeg, preferring one that can burn captions in (libass). */
export function ffmpeg() {
  const all = mediaTools('ffmpeg')
  return all.find(bin => hasFilter(bin, 'ass')) ?? all[0] ?? null
}

const run = (bin, args, cwd) => new Promise((ok, fail) => {
  execFile(bin, args, { cwd, maxBuffer: 32e6, windowsHide: true }, (err, stdout, stderr) =>
    err ? fail(new Error(`ffmpeg: ${String(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`)) : ok(stdout))
})

/** A media file's length in seconds, as FFmpeg reports it (0 when it cannot be read). No ffprobe needed. */
export const duration = file => new Promise(ok => {
  const bin = ffmpeg()
  if (!bin) return ok(0)
  execFile(bin, ['-hide_banner', '-i', file], { windowsHide: true, timeout: 60_000 }, (_, __, stderr) => {
    const m = String(stderr).match(/Duration: (\d+):(\d+):([\d.]+)/)
    ok(m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0)
  })
})

const stamp = t => {
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`
}
/** A long caption is shown a few words at a time, each part for its share of the scene. */
export function captionLines(text, start, length, words = 6) {
  const all = String(text).trim().split(/\s+/).filter(Boolean)
  const parts = []
  for (let i = 0; i < all.length; i += words) parts.push(all.slice(i, i + words))
  let at = start
  return parts.map(part => {
    const span = length * part.length / all.length
    const line = { start: at, end: at + span, text: part.join(' ') }
    at += span
    return line
  })
}

const assFile = (lines, width, height) => `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,Arial,${Math.round(Math.min(width, height) * 0.06)},&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,-1,0,0,0,100,100,0,0,1,4,1,2,${Math.round(width * 0.08)},${Math.round(width * 0.08)},${Math.round(height * (height > width ? 0.2 : 0.08))},-1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${lines.map(l => `Dialogue: 0,${stamp(l.start)},${stamp(l.end)},Caption,,0,0,0,,${l.text.replace(/[{}\\]/g, '')}`).join('\n')}
`
const srtTime = t => `${new Date(t * 1000).toISOString().slice(11, 19)},${String(Math.round((t % 1) * 1000)).padStart(3, '0').slice(0, 3)}`
const srtFile = lines => lines.map((l, i) => `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${l.text}\n`).join('\n')

/** Renders the storyboard object to `out`. `base` is the folder its relative paths start from. */
export async function assemble(board, out, { base = process.cwd(), note = () => {} } = {}) {
  const bin = ffmpeg()
  if (!bin) throw new Error('FFmpeg is not installed; open the Connections page and press Install under Video tools')
  const scenes = Array.isArray(board?.scenes) ? board.scenes : []
  if (!scenes.length) throw new Error('the storyboard has no scenes')
  const [width, height] = String(board.size ?? '1080x1920').split('x').map(Number)
  if (!(width >= 240 && width <= 4096 && height >= 240 && height <= 4096)) throw new Error('size must look like 1080x1920')
  const fps = 30
  const find = file => {
    const hit = [path.resolve(base, file), path.resolve(file)].find(p => fs.existsSync(p))
    if (!hit) throw new Error(`no such file: ${file}`)
    return hit
  }
  const target = path.resolve(out)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-video-'))
  try {
    const lines = []
    let total = 0
    for (const [i, scene] of scenes.entries()) {
      if (!scene.image && !scene.video) throw new Error(`scene ${i + 1} needs an image or a video`)
      const audio = scene.audio ? find(scene.audio) : null
      const length = Number(scene.seconds)
        || (audio ? await duration(audio) + 0.35 : 0)
        || (scene.video ? await duration(find(scene.video)) : 0) || 4
      const frames = Math.round(length * fps)
      const zoom = i % 2 ? `1.10-0.10*on/${frames}` : `1.00+0.10*on/${frames}`
      // A still is scaled to twice the frame first, so the slow zoom does not shake.
      const picture = scene.video
        ? `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps}`
        : `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`
      note(`scene ${i + 1} of ${scenes.length}`)
      await run(bin, ['-y', '-v', 'error',
        ...(scene.video ? ['-stream_loop', '-1', '-i', find(scene.video)] : ['-i', find(scene.image)]),
        ...(audio ? ['-i', audio] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
        '-map', '0:v:0', '-map', '1:a:0', '-vf', `${picture},format=yuv420p`, '-af', 'aresample=48000,apad',
        '-frames:v', String(frames), '-t', (frames / fps).toFixed(3),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'aac', '-b:a', '192k', '-ac', '2',
        `part${i}.mp4`], work)
      if (scene.caption) lines.push(...captionLines(scene.caption, total + 0.05, frames / fps - 0.15))
      total += frames / fps
    }
    fs.writeFileSync(path.join(work, 'parts.txt'), scenes.map((_, i) => `file 'part${i}.mp4'`).join('\n'))
    await run(bin, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', 'parts.txt', '-c', 'copy', 'joined.mp4'], work)

    const burn = lines.length > 0 && hasFilter(bin, 'ass')
    if (burn) fs.writeFileSync(path.join(work, 'captions.ass'), assFile(lines, width, height))
    const music = board.music ? find(board.music) : null
    const sound = music
      ? `[0:a]asplit=2[voice][key];[1:a]volume=${Number(board.musicVolume) || 0.3},aresample=48000[bed];[bed][key]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[low];[voice][low]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5,aresample=48000[a]`
      : '[0:a]loudnorm=I=-14:TP=-1.5,aresample=48000[a]'
    note('finishing: captions and sound')
    // Looping a compressed file makes some FFmpeg versions fail, so the music is unpacked first.
    if (music) await run(bin, ['-y', '-v', 'error', '-i', music, '-vn', '-ar', '48000', '-ac', '2', 'bed.wav'], work)
    await run(bin, ['-y', '-v', 'error', '-i', 'joined.mp4', ...(music ? ['-stream_loop', '-1', '-i', 'bed.wav'] : []),
      '-filter_complex', `[0:v]${burn ? 'ass=captions.ass,' : ''}format=yuv420p[v];${sound}`, '-map', '[v]', '-map', '[a]',
      '-t', total.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', target], work)

    let subtitles
    if (lines.length && !burn) {
      subtitles = target.replace(/\.\w+$/, '') + '.srt'
      fs.writeFileSync(subtitles, srtFile(lines))
      note('this FFmpeg cannot burn captions in; they are in the .srt file beside the video')
    }
    return { file: target, seconds: Math.round(total * 10) / 10, scenes: scenes.length, captions: burn ? 'burned in' : subtitles ? 'srt file' : 'none', subtitles }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}
