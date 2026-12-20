// Who answers the questions of server/author.ts: hosted models, an agent in its own
// container or a command. They are asked in order until one answers. The keys come from the
// environment, which Doppler fills on the hosted demo, and never leave the server.
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { authorWith, type Author } from './author'
import { note } from './log'

/** A visitor is waiting. A model that takes longer than this is not going to answer. */
const modelWait = 8_000
const agentWait = 35_000
const commandWait = 90_000
/** After a failure an agent is left alone for this long, so nobody waits for it again. */
const rest = 2 * 60_000

/**
 * An agent started with a command, such as a Claude or Codex CLI in the same container.
 * It reads the prompt on standard input. Run it without tools and without access to the
 * service key.
 */
export function commandAuthor(program: string, args: string[] = []): Author {
  return authorWith(
    (prompt) =>
      new Promise((resolve, reject) => {
        const child = spawn(program, args, {
          // An empty folder: the agent has nothing of ours to read.
          cwd: tmpdir(),
          stdio: ['pipe', 'pipe', 'ignore'],
          timeout: commandWait,
          windowsHide: true,
        })
        let answer = ''
        child.stdout.on('data', (chunk) => (answer += chunk))
        child.on('error', reject)
        child.on('close', () => resolve(answer))
        child.stdin.on('error', reject)
        child.stdin.end(prompt)
      }),
  )
}
/** Read the agent command from the operator's configuration. Callers never choose it. */
export function authorFrom(command = '') {
  const [program, ...args] = command.trim().split(/\s+/)
  return program ? commandAuthor(program, args) : undefined
}

/** Optional server-only chat completions endpoint. The public request cannot choose
 * the model, destination, authentication or prompt template. */
export function httpAuthor(
  endpoint: string,
  model: string,
  key?: string,
  { wait = agentWait, settings = {} }: { wait?: number; settings?: object } = {},
): Author {
  const url = new URL(endpoint)
  if (
    url.protocol !== 'https:' &&
    // A name without a dot is another container of the same private network.
    !(url.protocol === 'http:' && (url.hostname === '127.0.0.1' || !/[.:]/.test(url.hostname)))
  )
    throw Error('Use HTTPS for the model endpoint.')
  return authorWith(async (prompt) => {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(wait),
      headers: {
        'content-type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
      },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], ...settings }),
    })
    if (!response.ok) throw Error(`The model answered ${response.status}.`)
    const result = await response.json()
    const text = result?.choices?.[0]?.message?.content
    return typeof text === 'string' ? text : ''
  })
}

type Named = { name: string; author: Author }
/** Ask the first agent, and the next ones only while the earlier ones fail. */
export function inOrder(agents: Named[], now = Date.now): Author {
  const restingUntil = new Map<string, number>()
  async function first<T>(question: (agent: Author) => Promise<T>) {
    const awake = agents.filter(({ name }) => (restingUntil.get(name) ?? 0) <= now())
    let last: unknown
    for (const { name, author } of awake.length ? awake : agents)
      try {
        return await question(author)
      } catch (error) {
        last = error
        restingUntil.set(name, now() + rest)
        note('agent ' + name, error)
      }
    throw last
  }
  return {
    relevant: (...question) => first((agent) => agent.relevant(...question)),
    pick: (...question) => first((agent) => agent.pick(...question)),
    describe: (...question) => first((agent) => agent.describe(...question)),
  }
}

type Settings = Record<string, string | undefined>
const openai = {
  name: 'openai',
  key: 'OPENAI_API_KEY',
  url: 'https://api.openai.com/v1/chat/completions',
  model: 'gpt-6-sol',
  settings: { reasoning_effort: 'none' },
}
/** The fastest model of each provider that named the right currencies in our checks. */
const others = [
  {
    name: 'gemini',
    key: 'GEMINI_API_KEY',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: 'gemini-3.5-flash-lite',
  },
  {
    name: 'anthropic',
    key: 'ANTHROPIC_API_KEY',
    url: 'https://api.anthropic.com/v1/chat/completions',
    model: 'claude-haiku-5-5',
  },
  {
    name: 'deepseek',
    key: 'DEEPSEEK_API_KEY',
    url: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-flash',
  },
]
/** Every agent that the operator set up, in the order in which they are asked. */
export function agentsIn(env: Settings): Named[] {
  const hosted = ({
    name,
    key,
    url,
    model,
    settings,
  }: typeof openai | ((typeof others)[number] & { settings?: object })) => {
    const secret = env[key]
    return secret
      ? [{ name, author: httpAuthor(url, model, secret, { wait: modelWait, settings }) }]
      : []
  }
  const { DATARELAY_AI_URL: url, DATARELAY_AI_MODEL: model, DATARELAY_AGENT: container } = env
  const command = authorFrom(env.DATARELAY_AUTHOR)
  return [
    ...(url && model
      ? [{ name: 'endpoint', author: httpAuthor(url, model, env.DATARELAY_AI_KEY) }]
      : []),
    ...hosted(openai),
    ...(container
      ? [{ name: 'codex', author: httpAuthor(container, 'codex', undefined, { wait: 15_000 }) }]
      : []),
    ...others.flatMap(hosted),
    ...(command ? [{ name: 'command', author: command }] : []),
  ]
}
export function configuredAuthor(env: Settings = process.env) {
  const agents = agentsIn(env)
  return agents.length ? inOrder(agents) : undefined
}
