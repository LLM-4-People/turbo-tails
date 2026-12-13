import * as words from './dictionary.js'
import { language, tr } from './i18n.js'
import { languages } from './locale.js'

export function fullscreenText(document) {
  const label = document.fullscreenElement ? tr(words.exitFullscreen) : tr(words.fullscreen)
  document.querySelector('#tools [data-go=fullscreen]').setAttribute('aria-label', label)
}

export function homeText(document, localPlay) {
  const $ = selector => document.querySelector(selector)
  const lang = language()
  const picker = $('#language')
  picker.querySelector('span').textContent = lang.toUpperCase()
  picker.setAttribute('aria-label', tr(words.languageName, languages[lang]))
  $('meta[property="og:locale"]').content = { fr: 'fr_CA', en: 'en_CA', es: 'es_ES' }[lang]

  // The server expands the description and image caption into social cards.
  const description = localPlay ? tr(words.demoPageDescription) : tr(words.homePageDescription)
  const caption = tr(words.homeSocialImageAlt)
  for (const meta of document.querySelectorAll('meta[name=description], meta[property="og:description"], meta[name="twitter:description"]'))
    meta.content = description
  for (const meta of document.querySelectorAll('meta[property="og:image:alt"], meta[name="twitter:image:alt"]'))
    meta.content = caption

  $('#home nav').setAttribute('aria-label', tr(words.mainMenu))
  $('#home [data-go=quick] b').textContent = tr(words.quickRace)
  $('#home [data-go=multi] b').textContent = localPlay ? tr(words.splitScreen) : tr(words.multiplayer)
  $('#home [data-go=garage] b').textContent = tr(words.garage)
  $('#home [data-go=help]').lastChild.data = tr(words.controls)
  $('#home [data-go=tutorial]').lastChild.data = tr(words.tutorial)
  $('#home [data-go=test] span:first-of-type').textContent = tr(words.homeTestController)
  $('#home [data-go=test] span:last-of-type').textContent = tr(words.testControllers)

  $('#race').setAttribute('aria-label', tr(words.track))
  $('#tools [data-go=settings]').setAttribute('aria-label', tr(words.settings))
  $('#tools [data-go=camera]').setAttribute('aria-label', tr(words.switchCamera))
  $('#tools [data-go=pause]').setAttribute('aria-label', tr(words.pause))
  $('#skip').firstChild.data = tr(words.homeSkip) + ' '
  fullscreenText(document)
}
