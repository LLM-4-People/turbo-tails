import { createSession } from './session.js'
import { prepareLanguage } from './languages.js'

const locale = await prepareLanguage(window).catch(() => {
  const retry = document.getElementById('retry')
  retry.textContent = import.meta.retry?.[document.documentElement.lang] ?? retry.textContent
  retry.hidden = false
  retry.focus()
  retry.onclick = () => location.reload()
})
if (locale) createSession(window, locale)
