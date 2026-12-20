// The agent that writes recipes, in a container of its own: it turns a chat completions
// request into one run of the Codex CLI, signed in with an account of the operator.
// It holds no key of the service. deploy/agent.Dockerfile runs it.
import { spawn } from 'node:child_process'
import { createServer, type IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'

const port = Number(process.env.PORT ?? 8091)
// Only a container needs to answer other machines.
const host = process.env.HOST ?? '127.0.0.1'
const maxBody = 200_000
const timeout = 40_000
const atOnce = 4
/**
 * The prompt carries the text of a page that nobody reviewed. Without tools, instructions
 * hidden in it have nothing to run, read or send: the agent can only answer.
 */
const off = [
  'apps',
  'browser_use',
  'browser_use_external',
  'code_mode_host',
  'computer_use',
  'defer_async_user_messaging',
  'goals',
  'hooks',
  'image_generation',
  'in_app_browser',
  'multi_agent',
  'multi_agent_v2',
  'plugins',
  'shell_tool',
  'sleep_tool',
  'tool_suggest',
  'unified_exec',
  'view_image',
]
const codex = [
  'exec',
  '--skip-git-repo-check',
  '--ephemeral',
  '--no-subagents',
  '--ignore-user-config',
  '-s',
  'read-only',
  ...off.flatMap((feature) => ['--disable', feature]),
  '-c',
  'web_search="disabled"',
  '-c',
  'model_reasoning_effort="low"',
]
// On Windows the command is a script that only Node can start.
const [program, ...first] = (process.env.CODEX ?? 'codex').split(' ')

function ask(prompt: string) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(program, [...first, ...codex], {
      cwd: tmpdir(),
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout,
      windowsHide: true,
    })
    let answer = ''
    let problem = ''
    child.stdout.on('data', (chunk) => (answer += chunk))
    child.stderr.on('data', (chunk) => (problem = (problem + chunk).slice(-400)))
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(answer) : reject(Error(problem.trim()))))
    child.stdin.on('error', reject)
    child.stdin.end(prompt)
  })
}
async function promptOf(req: IncomingMessage) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > maxBody) throw Error('Request too large.')
  }
  const content = JSON.parse(body)?.messages?.[0]?.content
  if (typeof content !== 'string' || !content) throw Error('Send one message.')
  return content
}

let running = 0
createServer(async (req, res) => {
  const reply = (status: number, body: object) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  if (req.method !== 'POST') return reply(200, { ready: true })
  if (running >= atOnce) return reply(429, { error: 'Busy.' })
  running++
  try {
    const content = await ask(await promptOf(req))
    reply(200, { choices: [{ message: { role: 'assistant', content } }] })
  } catch (error) {
    console.error(new Date().toISOString(), error instanceof Error ? error.message : error)
    reply(502, { error: 'The agent did not answer.' })
  } finally {
    running--
  }
}).listen(port, host, () => console.log('Listening on ' + port))
