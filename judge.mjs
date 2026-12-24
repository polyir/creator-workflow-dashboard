// JEV (TypeSafe AI) judgements for the signals feature. Instructions are English, Persian text lives in state.
// Counting, dates and arithmetic stay in code. All spend goes through the shared core (ledger + caps).
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const core = await import(new URL('./vendor/signals-core.mjs', import.meta.url).href)

export const KIND_CRITERIA = {
  reaction: 'only emoji or a one-word reaction with no content',
  slogan: 'a political slogan, chant or hashtag of support (e.g. long live the king, revolution hashtags), with no argument',
  praise: 'praises or thanks the video or its creator',
  opinion: 'states a substantive opinion or argument about politics, economy or society',
  grievance: "describes the commenter's own hardship or complaint about living conditions, prices, wages, insurance",
  question: 'asks a question',
  topic_request: 'asks the creator to make a video about a topic',
  feedback: 'criticism or suggestion about the video itself (voice, editing, accuracy, format)',
  hostile: 'insults, curses or violent language toward a person, group or country',
  other: 'anything else',
}
export const KINDS = Object.keys(KIND_CRITERIA)
export const VOICE_KINDS = ['opinion', 'grievance', 'question', 'feedback']
const COMMENT_BATCH = 12
const ITEM_BATCH = 20
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/**
 * comments: [{ id, text }] -> Map(id -> { kind, kind_conf, economic }).
 * Batches 12 comments per Jev call with named questions c<i> / e<i>.
 * A failed batch is reported through onError and skipped (labels stay null); daily_cap rethrows.
 */
export async function labelComments(comments, { onProgress, onError } = {}) {
  const out = new Map()
  for (let start = 0; start < comments.length; start += COMMENT_BATCH) {
    const batch = comments.slice(start, start + COMMENT_BATCH)
    const state = {}
    const questions = {}
    batch.forEach((c, i) => {
      state[`c${i}`] = clip(c.text, 400)
      questions[`c${i}`] = {
        type: 'choice',
        instructions: `Classify Instagram comment c${i} (Persian, under an explainer reel). Pick the best single category.`,
        criteria: KIND_CRITERIA,
      }
      questions[`e${i}`] = { type: 'noul', instructions: `Is comment c${i} about economics (prices, inflation, currency, wages, banks, oil money)?` }
    })
    try {
      const r = await core.jevDecide(state, questions, { src: 'dashboard' })
      batch.forEach((c, i) => {
        const k = r?.answers?.[`c${i}`], e = r?.answers?.[`e${i}`]
        if (!k || !KINDS.includes(k.choice)) return
        out.set(c.id, { kind: k.choice, kind_conf: Number(k.confidence ?? 0), economic: Number(e?.noul ?? 0) })
      })
    } catch (err) {
      if (err.code === 'daily_cap') throw err
      onError?.(err)
    }
    onProgress?.(Math.min(start + COMMENT_BATCH, comments.length), comments.length)
  }
  return out
}

/**
 * items: [{ id, title }] -> Map(id -> relevance 0..1).
 * Up to 20 items per call, questions r0..r19; state stays small (titles clipped).
 */
export async function scoreRelevance(items, { onProgress, onError } = {}) {
  const out = new Map()
  for (let start = 0; start < items.length; start += ITEM_BATCH) {
    const batch = items.slice(start, start + ITEM_BATCH)
    const state = { items: batch.map(it => ({ text: clip(it.title, 300) })) }
    const questions = {}
    batch.forEach((_, i) => {
      questions[`r${i}`] = {
        type: 'noul',
        instructions: `Would \`items[${i}].text\` make a good topic for a short, factual explainer video for this project's audience? Answer no for insults, slogans, personal attacks, rumours without substance, celebrity or sports gossip, or items not about Iran.`,
      }
    })
    try {
      const r = await core.jevDecide(state, questions, { src: 'dashboard' })
      batch.forEach((it, i) => {
        const a = r?.answers?.[`r${i}`]
        if (a && typeof a.noul === 'number') out.set(it.id, a.noul)
      })
    } catch (err) {
      if (err.code === 'daily_cap') throw err
      onError?.(err)
    }
    onProgress?.(Math.min(start + ITEM_BATCH, items.length), items.length)
  }
  return out
}

/** Rough token cost of Jev work, for estimates. ~1 token per 3 chars of Persian plus question overhead. */
export const estimateJevUsd = (nComments, nItems) => {
  const tokens = nComments * (60 + 90) + nItems * (50 + 40)
  return tokens * core.JEV_USD_PER_MTOK / 1e6
}
