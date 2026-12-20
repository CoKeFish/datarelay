import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  changeLanguage,
  decimalInput,
  explain,
  label,
  numberText,
  preferredLanguage,
  t,
} from '../src/i18n'
import { activityDetail, localizedUnits, shortDate } from '../src/format'
import messages from '../src/messages.json'
import { reason } from '../src/reasons'
import { simulationResult } from '../src/simulation'

test('saved language wins over browser regions and unsupported languages fall back to English', () => {
  assert.equal(preferredLanguage(['pt', 'es-CO']), 'pt')
  assert.equal(preferredLanguage(['fr', 'es-MX']), 'es')
  assert.equal(preferredLanguage(['pt-PT']), 'pt')
  assert.equal(preferredLanguage(['ja']), 'en')
})

test('every translation retains the original placeholders and covers the contract errors', () => {
  const tokens = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
  for (const [key, translations] of Object.entries(messages)) {
    assert.equal(translations.length, 2, key)
    for (const value of translations) {
      assert.ok(value.trim(), key)
      assert.deepEqual(tokens(value), tokens(key), key)
    }
  }
  for (const message of Object.values(reason)) assert.ok(Object.hasOwn(messages, message), message)
})

test('localized amounts accept decimal commas without converting grouped or ambiguous input', () => {
  assert.equal(decimalInput('12,34'), '12.34')
  assert.equal(decimalInput('12.34'), '12.34')
  for (const raw of ['1,234', '1.234,56', '1,2,3', '123,4567']) assert.equal(decimalInput(raw), raw)
})

test('changing locale updates the simulation, dates and activity without rewriting user data', () => {
  try {
    for (const language of ['es', 'pt'] as const) {
      changeLanguage(language)
      assert.equal(numberText(62.3, 2), '62,30')
      assert.equal(localizedUnits('1,234.5678912'), '1.234,5678912')
      assert.match(shortDate('2026-12-16'), /16.*d[ie][cz].*2026/i)
      const result = simulationResult('ABC', { code: 105, amount: 0n })
      assert.equal(result.status, label(reason[105]))
      assert.notEqual(result.status, reason[105])
      assert.equal(
        t('Create {n} oracles', { n: 2 }),
        language === 'es' ? 'Crear 2 oráculos' : 'Criar 2 oráculos',
      )
      const log = {
        time: 0,
        id: 'user-created',
        title: 'Payment simulated',
        kind: 'ok',
        detail: 'Freight · DR-1001 · 623.00 USDC',
      } as const
      assert.equal(activityDetail(log), 'Freight · DR-1001 · 623,00 USDC')
    }
  } finally {
    changeLanguage('en')
  }
  assert.equal(numberText(62.3, 2), '62.30')
})

test('a failed reading says what happened and what to try next, in each language', () => {
  const blocked = 'The site refused the request with status 403.'
  assert.deepEqual(explain(blocked), {
    what: 'This site does not let automatic readers in (status 403).',
    next: 'DataRelay says that it is a program and does not get around the block. Try the public API of the site, or another page that shows the same number.',
  })
  assert.match(
    label('The site refused the request with status 401.'),
    /login or a key \(status 401\)/,
  )
  assert.match(
    label('The site refused the request with status 429.'),
    /\(status 429\)\. Wait a few/,
  )
  assert.match(
    label('The address answered with status 404.'),
    /no page at this address \(status 404\)/,
  )
  assert.match(label('The address answered with status 503.'), /failing right now \(status 503\)/)
  assert.match(
    label('The address answered with status 400.'),
    /did not give this page \(status 400\)/,
  )
  assert.equal(explain('The address answered with status 0.').what, 'The site did not answer.')
  // The server names its own limit, which depends on its memory.
  assert.match(label('The page is larger than 3 MB.'), /too heavy to read: it has more than 3 MB/)
  assert.match(
    label('The site refused the request with status 451.'),
    /for legal reasons \(status 451\)/,
  )
  assert.match(label('The address redirects to one that is not public.'), /DataRelay does not open/)
  // What the page says when the DataRelay server fails, never the words of the browser.
  assert.equal(
    label('DataRelay took too long to answer.'),
    'DataRelay took too long to answer. Try again in a moment.',
  )
  // A message that nobody translated comes back as it is, with nothing to try.
  assert.deepEqual(explain('The provider said no.'), { what: 'The provider said no.' })
  try {
    changeLanguage('es')
    assert.equal(
      explain(blocked).what,
      'Este sitio no deja entrar a lectores automáticos (código 403).',
    )
    assert.match(
      label('Could not read the source.'),
      /^DataRelay no pudo leer esta URL\. Comprueba/,
    )
  } finally {
    changeLanguage('en')
  }
})
