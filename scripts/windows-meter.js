import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

// A single sampler serves successive windows. Start it before warmup so neither
// compilation nor PDH initialization falls inside the measured workload.
export async function windowsMeter(clientPid, serverPid, intervalMs) {
  if (process.platform !== 'win32') throw Error('Windows process telemetry requires Windows')
  const args = { ClientPid: clientPid ?? 0, ServerPid: serverPid ?? 0 }
  if (intervalMs !== undefined) args.IntervalMs = intervalMs
  for (const [key, value] of Object.entries(args))
    if (!Number.isSafeInteger(value) || value < 0) throw RangeError('Invalid ' + key)
  if (args.ClientPid === args.ServerPid) throw RangeError('Supply distinct benchmark PIDs')

  // Pass the project path as data. A WSL checkout can have a UNC path.
  const file = fileURLToPath(new URL('./measure-windows.ps1', import.meta.url))
  const command = '& ([scriptblock]::Create([IO.File]::ReadAllText($env:RACE_METER_SCRIPT)))'
  const params = Object.entries(args).map(([name, value]) => ' -' + name + ' ' + value).join('')
  const exe = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const child = spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command + params], {
    env: { ...process.env, RACE_METER_SCRIPT: file },
    windowsHide: true,
  })
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  const closed = Promise.withResolvers()
  let pending, failure, closing, measuring = false, stderr = ''
  function fail(error) {
    failure ??= error
    pending?.reject(failure)
  }
  child.on('error', fail)
  child.stdin.on('error', fail)
  lines.on('error', fail)
  lines.on('line', (line) => pending?.resolve(line))
  child.stderr.setEncoding('utf8').on('data', (data) => { stderr += data })
  child.once('close', (code) => {
    fail(Error(stderr.trim() || 'Windows sampler closed with code ' + code))
    closed.resolve()
  })

  async function close() {
    if (closing) return closed.promise
    closing = true
    child.stdin.end()
    const timer = setTimeout(() => child.kill(), 2000)
    await closed.promise
    clearTimeout(timer)
  }

  async function receive(event, action) {
    if (closing) throw Error('Windows sampler is closed')
    if (pending) throw Error('Another sampler command is pending')
    if (failure) throw failure
    if (action === 'start' && measuring) throw Error('Windows sampler already started')
    if (action === 'stop' && !measuring) throw Error('Windows sampler has not started')
    pending = Promise.withResolvers()
    const timer = setTimeout(() => fail(Error('Timed out waiting for ' + event)), event === 'ready' ? 60000 : 15000)
    try {
      if (action) child.stdin.write(action + '\n')
      const result = JSON.parse(await pending.promise)
      if (result.event !== event) throw Error('Expected sampler event ' + event)
      measuring = event === 'started'
      return result
    } catch (error) {
      await close()
      throw error
    } finally {
      clearTimeout(timer)
      pending = null
    }
  }

  await receive('ready')
  return {
    start: () => receive('started', 'start'),
    stop: () => receive('result', 'stop'),
    close,
  }
}
