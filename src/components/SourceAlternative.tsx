import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, CloudSun, Database, Trophy } from 'lucide-react'
import { fromServer, read } from '../engine'
import { t, locale, getLanguage, numberText } from '../i18n'
import { goals, leagues, temperature, tolerance, type Match, type Place } from '../alternatives'
import type { Catalog, Metric } from '../popular'
import type { WebField } from '../recipe'
import { Problem } from './ui'
import './alternative.css'

export type Recovery =
  | { kind: 'catalog'; host: string; catalog: Catalog }
  | { kind: 'weather' | 'football'; host: string; city: string; league: string }
type Use = (web: WebField, name: string) => void

/** Keep a previous search from painting a result under a different city or league. */
function useLookup<T>(path: string, delay = 0) {
  const [attempt, retry] = useState(0)
  const [result, setResult] = useState<{ key: string; rows?: T[]; error?: string }>()
  useEffect(() => {
    if (!path) return
    let active = true
    const timer = setTimeout(() => {
      void fromServer<T[]>(path)
        .then((rows) => {
          if (active) setResult({ key: path, rows })
        })
        .catch(() => {
          if (active) setResult({ key: path, error: t('Could not load alternatives. Try again.') })
        })
    }, delay)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [path, delay, attempt])
  return result?.key === path
    ? {
        ...result,
        retry: () => {
          setResult(undefined)
          retry(attempt + 1)
        },
      }
    : undefined
}

function Preview({
  metric,
  use,
  children,
}: {
  metric: Metric
  use: () => void
  children?: ReactNode
}) {
  const { web, provider, label } = metric
  const [value, setValue] = useState<number>()
  const [attempt, retry] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void read({ key: 'web', web }, false)
      .then((r) => {
        if (active) setValue(r.value)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [web, attempt])
  if (failed)
    return (
      <>
        <Problem text={t('Could not read this source.')} />
        <button
          type="button"
          className="wide"
          onClick={() => {
            setFailed(false)
            retry(attempt + 1)
          }}
        >
          {t('Try again')}
        </button>
      </>
    )
  if (value === undefined) return <p role="status">{t('Reading source…')}</p>
  return (
    <>
      <div className="alternative-value between">
        <div>
          <strong>{t(label)}</strong>
          <a className="source-link" href={web.url} target="_blank" rel="noreferrer">
            {provider} ↗
          </a>
        </div>
        <b aria-live="polite">
          {numberText(value)} {web.unit}
        </b>
      </div>
      {children}
      <button type="button" className="wide primary" onClick={use}>
        {t('Use this source')} <ArrowRight />
      </button>
    </>
  )
}

function WeatherChoice({ place, onUse }: { place: Place; onUse: Use }) {
  const [check, setCheck] = useState(true)
  const web = useMemo(() => temperature(place, false), [place])
  return (
    <Preview
      metric={{ web, label: 'Current temperature', provider: 'Open-Meteo' }}
      use={() =>
        onUse(
          temperature(place, check),
          t('Temperature in {city}', { city: place.name }).slice(0, 50),
        )
      }
    >
      <label className="check-label">
        <input type="checkbox" checked={check} onChange={(e) => setCheck(e.target.checked)} />
        {t('Check every reading with MET Norway (±{n} °C)', { n: tolerance })}
      </label>
    </Preview>
  )
}

function CatalogChoice({
  catalog,
  host,
  onUse,
  original,
}: {
  catalog: Catalog
  host: string
  onUse: Use
  original: () => void
}) {
  const [index, setIndex] = useState(0)
  const { subject, metrics } = catalog
  const metric = metrics[index]
  const multipleProviders = metrics.some((item) => item.provider !== metric.provider)
  const name = (t(metric.label) + ' · ' + subject).slice(0, 50)
  const domain = host.replace(/^www\./, '')
  const sameSite =
    domain === new URL(metric.web.url).hostname.replace(/^api\./, '') ||
    (domain === 'defillama.com' && metric.provider === 'DefiLlama') ||
    (domain === 'npmjs.com' && metric.provider === 'npm')
  return (
    <>
      <div className="alternative-head">
        <Database />
        <strong>{subject}</strong>
      </div>
      {!sameSite && <p>{t('This value can differ from the one on {host}.', { host: domain })}</p>}
      {metrics.length > 1 && (
        <label>
          {t('Which number do you want to track?')}
          <select value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {metrics.map((item, i) => (
              <option key={i} value={i}>
                {t(item.label)}
                {multipleProviders ? ' · ' + item.provider : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <Preview key={index} metric={metric} use={() => onUse(metric.web, name)} />
      <button type="button" className="flat wide" onClick={original}>
        {t('Inspect original page')}
      </button>
    </>
  )
}

function Weather({ city, onUse }: { city: string; onUse: Use }) {
  const [term, setTerm] = useState(city)
  const [index, setIndex] = useState(0)
  const query = term.trim()
  const path =
    query.length < 2 ? '' : 'places?' + new URLSearchParams({ city: query, lang: getLanguage() })
  const result = useLookup<Place>(path, 420)
  const places = result?.rows
  const place = places?.[index]
  return (
    <>
      <label>
        {t('City')}
        <input
          type="search"
          placeholder={t('For example, Bogotá')}
          value={term}
          maxLength={60}
          onChange={(e) => {
            setTerm(e.target.value)
            setIndex(0)
          }}
        />
      </label>
      {path && !result && <p role="status">{t('Finding cities…')}</p>}
      {result?.error && (
        <>
          <Problem text={result.error} />
          <button type="button" className="wide" onClick={result.retry}>
            {t('Try again')}
          </button>
        </>
      )}
      {places?.length === 0 && <p role="status">{t('No city found. Check the spelling.')}</p>}
      {place && (
        <>
          <select
            aria-label={t('Location')}
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {places.map((p, i) => (
              <option key={i} value={i}>
                {p.name}
              </option>
            ))}
          </select>
          <WeatherChoice
            key={path + ':' + index + ':' + place.lat + ':' + place.lon}
            place={place}
            onUse={onUse}
          />
        </>
      )}
      <small>
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Open-Meteo
        </a>{' '}
        · GeoNames ·{' '}
        <a href="https://api.met.no/" target="_blank" rel="noreferrer">
          MET Norway
        </a>{' '}
        ·{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>
      </small>
    </>
  )
}

function Football({ onUse, initial }: { onUse: Use; initial: string }) {
  const [league, setLeague] = useState(initial)
  const [index, setIndex] = useState(0)
  const [team, setTeam] = useState<0 | 1>(0)
  const result = useLookup<Match>('matches?league=' + league)
  const games = result?.rows
  const game = games?.[index]
  return (
    <>
      <label>
        {t('Competition')}
        <select
          value={league}
          onChange={(e) => {
            setLeague(e.target.value)
            setIndex(0)
            setTeam(0)
          }}
        >
          {leagues.map((key, i) => (
            <option key={key} value={key}>
              {['Bundesliga', '2. Bundesliga', 'Champions League'][i]}
            </option>
          ))}
        </select>
      </label>
      {!result && <p role="status">{t('Reading source…')}</p>}
      {result?.error && (
        <>
          <Problem text={result.error} />
          <button type="button" className="wide" onClick={result.retry}>
            {t('Try again')}
          </button>
        </>
      )}
      {games?.length === 0 && <p role="status">{t('No final scores available for this round.')}</p>}
      {game && (
        <>
          <label>
            {t('Finished match')}
            <select
              value={index}
              onChange={(e) => {
                setIndex(Number(e.target.value))
                setTeam(0)
              }}
            >
              {games.map((g, i) => (
                <option key={g.id} value={i}>
                  {new Date(g.date).toLocaleDateString(locale())} · {g.teams.join(' – ')}
                </option>
              ))}
            </select>
          </label>
          <div className="alternative-goals">
            {([0, 1] as const).map((i) => (
              <label key={i} className="check-label">
                <input type="radio" name="team" checked={i === team} onChange={() => setTeam(i)} />
                {game.teams[i]} <b>{game.score[i]}</b>
              </label>
            ))}
          </div>
          <button
            type="button"
            className="wide primary"
            onClick={() =>
              onUse(
                goals(game, team),
                t('Goals · {team} · {date}', {
                  team: game.teams[team],
                  date: new Date(game.date).toLocaleDateString(locale()),
                }).slice(0, 50),
              )
            }
          >
            {t('Use this source')} <ArrowRight />
          </button>
        </>
      )}
      <small>
        <a href="https://www.openligadb.de/lizenz" target="_blank" rel="noreferrer">
          OpenLigaDB · ODbL
        </a>
      </small>
    </>
  )
}
export function SourceAlternative({
  recovery,
  original,
  onUse,
  busy,
  error,
  clear,
}: {
  original: () => void
  recovery: Recovery
  onUse: Use
  busy: boolean
  error: string
  clear: () => void
}) {
  const weather = recovery.kind === 'weather'
  return (
    <fieldset onChange={clear} disabled={busy} className="alternative" aria-busy={busy}>
      {recovery.kind === 'catalog' ? (
        <CatalogChoice
          host={recovery.host}
          catalog={recovery.catalog}
          onUse={onUse}
          original={original}
        />
      ) : (
        <>
          <div className="alternative-head">
            {weather ? <CloudSun /> : <Trophy />}
            <strong>{weather ? t('Weather via Open-Meteo') : t('Football via OpenLigaDB')}</strong>
          </div>
          <p>
            {t('We can’t reliably read {host}.', { host: recovery.host })}{' '}
            {weather
              ? t('Choose a city for the current temperature.')
              : t('Choose a team’s goals at full time. Only selected competitions are available.')}
          </p>
          {weather ? (
            <Weather city={recovery.city} onUse={onUse} />
          ) : (
            <Football initial={recovery.league} onUse={onUse} />
          )}
        </>
      )}
      {busy && <p role="status">{t('Reading source…')}</p>}
      {error && <Problem text={error} />}
    </fieldset>
  )
}
