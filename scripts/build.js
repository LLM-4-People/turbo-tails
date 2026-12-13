import { hash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build, stop } from 'esbuild'
import { buildClient } from './client.js'
import { isEntry } from './runtime.js'
import { clientArchive, packClient } from './delivery.js'

export async function buildHost(client, entry = new URL(import.meta.resolve('#release'))) {
  const dist = new URL('.', entry)
  const archive = packClient(client)
  const license = readFileSync(new URL('LICENSE', import.meta.resolve('ws')), 'utf8')
  try {
    const { outputFiles } = await build({
      absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
      entryPoints: ['server.js'],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      minify: true,
      write: false,
      // The bundled ws modules only need Node builtins. Omit optional add-ons
      // and compile the source loader and compression worker out of the host.
      banner: { js: '/*! ws\n' + license + '*/\nconst require = process.getBuiltinModule;' },
      define: {
        'process.env.WS_NO_BUFFER_UTIL': 'true',
        'process.env.WS_NO_UTF_8_VALIDATE': 'true',
        'import.meta.clientHash': JSON.stringify(hash('sha256', archive)),
      },
    })
    mkdirSync(dist, { recursive: true })
    writeFileSync(new URL(clientArchive, dist), archive)
    writeFileSync(entry, outputFiles[0].contents)
  } finally {
    stop()
  }
}

if (isEntry(import.meta)) await buildHost(await buildClient())
