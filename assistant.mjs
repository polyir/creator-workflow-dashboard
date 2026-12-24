// The dashboard's advisor chat and source intake, answered by whichever model is connected.
import { getUiLang } from './config.mjs'
import { FILES, readText } from './lib.mjs'
import { complete } from './llm.mjs'

function advisorPrompt() {
  const language = getUiLang() === 'en' ? 'English' : 'Persian (فارسی)'
  return `You are the content strategy advisor of the owner's video project and speak with them in ${language}, precisely and briefly.
Help improve the Instagram/YouTube strategy and knowledge from data. Publish dates are set only by the owner; never claim to have changed a file.
When you reach a conclusion, write the proposed change exactly and separately (which file, which section, the new text) so the owner can apply it with the «اعمال» (Apply) button.

=== INSTAGRAM_STRATEGY.md ===
${readText('Series 1/INSTAGRAM_STRATEGY.md').slice(0, 30_000)}

=== INSTAGRAM_KNOWLEDGE.md ===
${readText('Series 1/INSTAGRAM_KNOWLEDGE.md').slice(0, 40_000)}

=== Series 2/CONTENT_CALENDAR.md ===
${readText(FILES.calS3).slice(0, 30_000)}`
}

/** A queued chat job → { ok, text } | { ok: false, error }. */
export async function answerChat(job) {
  try {
    if (job.purpose === 'source-intake') return { ok: true, text: await complete(job.model, { prompt: job.messages[0].text }) }
    const transcript = job.messages.map(m => `${m.role === 'user' ? 'Owner' : 'Advisor'}: ${m.text}`).join('\n\n')
    const text = await complete(job.model, { system: advisorPrompt(), prompt: `${transcript}\n\nAdvisor:` })
    return { ok: true, text: text.trim() }
  } catch (err) {
    return { ok: false, error: String(err.message ?? err) }
  }
}
