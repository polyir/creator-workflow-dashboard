// Everything machine- or project-specific. Copy studio.config.example.json to studio.config.json to change it.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { which } from './platform.mjs'

export const APP = path.dirname(fileURLToPath(import.meta.url))
const file = process.env.STUDIO_CONFIG ?? path.join(APP, 'studio.config.json')
let user = {}
if (fs.existsSync(file)) user = JSON.parse(fs.readFileSync(file, 'utf8'))
const defaults = JSON.parse(fs.readFileSync(path.join(APP, 'studio.config.example.json'), 'utf8'))
export const config = { ...defaults, ...user, telegram: { ...defaults.telegram, ...user.telegram }, logos: { ...defaults.logos, ...user.logos } }

export const WORKSPACE = path.resolve(APP, process.env.STUDIO_WORKSPACE ?? config.workspace)
let uiLang = config.language === 'en' ? 'en' : 'fa'
export const setUiLang = lang => { if (lang === 'en' || lang === 'fa') uiLang = lang }
export const getUiLang = () => uiLang

export const FFPROBE = config.ffprobe || ['/opt/homebrew/opt/ffmpeg-full/bin/ffprobe', '/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe', '/usr/bin/ffprobe'].find(p => fs.existsSync(p)) || which('ffprobe') || 'ffprobe'

// First run: start from the example project so every tab has something to show.
if (!fs.existsSync(WORKSPACE)) fs.cpSync(path.join(APP, 'example-workspace'), WORKSPACE, { recursive: true })
