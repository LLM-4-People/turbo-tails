import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isEntry } from './runtime.js'

const stable = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

// The first release adopts the package version. Thereafter only stable
// release tags advance the version, so a retry never commits back to main.
export function releaseVersion(initial, git) {
  const latest = git('tag', '--sort=-version:refname', '--list', 'v*').split('\n').find(tag => stable.test(tag))
  if (!latest) {
    if (!stable.test('v' + initial)) throw Error('Expected a stable package version')
    return initial
  }
  const ref = 'refs/tags/' + latest
  git('merge-base', '--is-ancestor', ref, 'HEAD')
  const changes = git('log', '-z', '--format=%B', ref + '..HEAD')
  if (!changes) return latest.slice(1)
  const [major, minor, patch] = latest.slice(1).split('.').map(BigInt)
  let feature = false
  for (const message of changes.split('\0')) {
    const header = /^([\w-]+)(?:\([^)\r\n]+\))?(!)?:/i.exec(message)
    if (header?.[2] || /^BREAKING[ -]CHANGE:/m.test(message)) return [major + 1n, 0, 0].join('.')
    if (header?.[1].toLowerCase() === 'feat') feature = true
  }
  return (feature ? [major, minor + 1n, 0] : [major, minor, patch + 1n]).join('.')
}

// The first release line is also the recovery record. Reject an existing
// release if it targets another commit or image.
export function publishedDigest(release, image, sha, details = release) {
  if (release === null) return ''
  const pin = /^`docker pull ([^@\s]+)@(sha256:[\da-f]{64})`(?:\r?\n|$)/.exec(details.body)
  const target = release.isDraft ? details.target_commitish : release.tagCommit?.oid
  if (target !== sha || release.isPrerelease || pin?.[1] !== image || (release.tagCommit && release.tagCommit.oid !== sha))
    throw Error('Conflicting release or missing container digest')
  return pin[2]
}

const assetName = 'turbo-tails.zip'
const marker = (sha, hash) => '<!-- verified-dist ' + sha + ' ' + hash + ' -->'

// A published release owns its ZIP digest even after the CI archive expires.
function releaseMode(details, tag, sha, expected) {
  const [asset, extra] = details.assets
  const digest = details.draft ? 'sha256:' + expected : asset?.digest
  if (details.tag_name !== tag || !/^sha256:[a-f0-9]{64}$/.test(digest) ||
      !details.body.includes(marker(sha, digest)) || extra || (asset && asset.name !== assetName))
    throw Error('Conflicting release metadata')
  if (details.draft && !asset) return 'upload'
  if (details.draft && asset.state === 'starter') return 'retry'
  if (asset?.state !== 'uploaded' || asset.digest !== digest) throw Error('Conflicting release asset')
  return details.draft ? 'publish' : 'tags'
}

function verifyArchive(bytes, expected) {
  if (hash('sha256', bytes) !== expected) throw Error('CI archive digest mismatch')
}

function stageArchive(env, io, archive, expected) {
  const id = env.ARTIFACT_ID
  if (!/^[1-9]\d*$/.test(id) || !/^[a-f0-9]{64}$/.test(expected)) throw Error('Invalid artifact input')
  const api = 'repos/' + env.GITHUB_REPOSITORY + '/actions/artifacts/' + id
  const artifact = JSON.parse(io.run('gh', 'api', api))
  const run = artifact.workflow_run
  if (String(artifact.id) !== id || artifact.name !== 'verified-dist' || artifact.expired !== false ||
      artifact.digest !== 'sha256:' + expected || String(run?.id) !== env.GITHUB_RUN_ID ||
      run.head_sha !== env.GITHUB_SHA || run.head_branch !== 'main') throw Error('Wrong CI artifact')
  const bytes = io.run('gh', 'api', api + '/zip')
  verifyArchive(bytes, expected)
  io.writeFileSync(archive, bytes, { flag: 'wx' })
  // Give unzip only fixed member names and write their bytes as regular files.
  const members = io.run('unzip', '-Z1', archive).toString().replace(/\r?\n$/, '').split(/\r?\n/).sort()
  const files = ['client.bin', 'server.mjs']
  if (members.length !== files.length || files.some((file, i) => members[i] !== file))
    throw Error('Unexpected CI archive members')
  io.mkdirSync('dist')
  for (const file of files) {
    const data = io.run('unzip', '-p', archive, file)
    if (!data.length) throw Error('Empty CI archive member ' + file)
    io.writeFileSync(join('dist', file), data, { flag: 'wx' })
  }
}

export function release(action, env, io) {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, MODE: mode, DIGEST: digest } = env
  const [owner, name] = repo.split('/')
  const image = 'ghcr.io/' + repo.toLowerCase()
  const current = () => io.run('gh', 'api', 'repos/' + repo + '/git/ref/heads/main', '--jq', '.object.sha').toString().trim() === sha
  const expected = env.ARTIFACT_DIGEST?.replace(/^sha256:/, '')
  const archive = join(env.RUNNER_TEMP, assetName)
  // An abandoned draft never claims the stable tag or another build's bytes.
  const pending = tag => 'pending-' + tag + '-' + sha + '-' + expected
  function lookup(tag) {
    const result = io.run('gh', 'api', 'graphql', '-f', 'owner=' + owner, '-f', 'name=' + name,
      '-f', 'tag=' + tag, '-f', 'pending=' + pending(tag), '-f', `query=query($owner: String!, $name: String!, $tag: String!, $pending: String!) {
        repository(owner: $owner, name: $name) {
          release(tagName: $tag) { ...record }
          waiting: release(tagName: $pending) { ...record }
        }
      }
      fragment record on Release { databaseId isDraft isPrerelease tagCommit { oid } }`)
    const { release: live, waiting } = JSON.parse(result).data.repository
    const record = live ?? waiting
    if (record === null) return ['create', '']
    if (live?.isDraft || (!live && !record.isDraft)) throw Error('Conflicting release tag')
    const details = JSON.parse(io.run('gh', 'api', 'repos/' + repo + '/releases/' + record.databaseId))
    if (details.draft !== record.isDraft) throw Error('Release changed during lookup')
    const pin = publishedDigest(record, image, sha, details)
    return [releaseMode(details, live ? tag : pending(tag), sha, expected), pin]
  }
  if (action === 'prepare') {
    if (!current()) return ''
    const git = (...args) => io.run('git', ...args).toString()
    if (git('rev-parse', 'HEAD').trim() !== sha) throw Error('Unexpected checkout')
    const version = releaseVersion(JSON.parse(io.readFileSync('package.json')).version, git)
    const [next, pin] = lookup('v' + version)
    if (next !== 'tags' && next !== 'publish') stageArchive(env, io, archive, expected)
    return 'version=' + version + '\nimage=' + image + '\ndigest=' + pin + '\nmode=' + next
  }

  const version = env.VERSION, tag = 'v' + version
  if (action !== 'publish' || !stable.test(tag) || !/^sha256:[\da-f]{64}$/.test(digest)) throw Error('Invalid release')
  const ref = image + '@' + digest
  const docker = (...args) => io.run('docker', 'buildx', 'imagetools', ...args)
  const index = JSON.parse(docker('inspect', ref, '--format', '{{json .Manifest}}'))
  const platforms = index.manifests.filter(m => m.platform?.os === 'linux').map(m => m.platform.architecture)
  if (index.digest !== digest || platforms.sort().join() !== 'amd64,arm64') throw Error('Unexpected container image')
  const pull = '`docker pull ' + ref + '`'
  if (mode !== 'tags') {
    const gh = (verb, ...args) => io.run('gh', 'release', verb, pending(tag), ...args)
    if (mode !== 'publish') {
      verifyArchive(io.readFileSync(archive), expected)
      if (!current()) return ''
      if (mode === 'create') {
        const notes = io.run('gh', 'api', 'repos/' + repo + '/releases/generate-notes',
          '-f', 'tag_name=' + tag, '-f', 'target_commitish=' + sha, '--jq', '.body')
        gh('create', archive, '--target', sha, '--title', tag, '--draft',
          '--notes', pull + '\n\n' + marker(sha, 'sha256:' + expected) + '\n\n' + notes)
      } else if (mode === 'upload' || mode === 'retry') gh('upload', archive, ...(mode === 'retry' ? ['--clobber'] : []))
      else throw Error('Invalid release mode')
    }
    if (!current()) return ''
    gh('edit', '--tag', tag, '--target', sha, '--draft=false', '--latest')
  }
  const [state, pin] = lookup(tag)
  if (state !== 'tags' || pin !== digest) throw Error('Publication was not confirmed')
  if (!current()) return ''
  const [major, minor] = version.split('.')
  const tags = ['sha-' + sha, version, major + '.' + minor, major, 'latest']
  docker('create', ref, ...tags.flatMap(alias => ['--tag', image + ':' + alias]))
  return 'Released ' + tag + '\n\n' + pull
}

if (isEntry(import.meta)) {
  const run = (file, ...args) => execFileSync(file, args, { maxBuffer: 64 << 20 })
  const output = release(process.argv[2], process.env, { run, mkdirSync, readFileSync, writeFileSync })
  if (output) console.log(output)
}
