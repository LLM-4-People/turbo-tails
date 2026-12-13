import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hash } from 'node:crypto'
import { join } from 'node:path'
import { releaseVersion, publishedDigest, release } from '../scripts/release.js'

// No repository mutations. Exercise the same commands as a fresh checkout.
function history(tag, messages, ancestor = true) {
  return (...args) => {
    const ref = 'refs/tags/' + tag
    switch (args[0]) {
      case 'tag':
        assert.deepEqual(args.slice(1), ['--sort=-version:refname', '--list', 'v*'])
        return ['v2.0.0-beta.1', 'v1.02.1', 'version', tag, tag && 'v0.1.0', ''].join('\n')
      case 'merge-base':
        assert.deepEqual(args.slice(1), ['--is-ancestor', ref, 'HEAD'])
        if (!ancestor) throw Error('Diverged history')
        return ''
      case 'log':
        assert.deepEqual(args.slice(1), ['-z', '--format=%B', ref + '..HEAD'])
        return messages.map(message => message + '\0').join('')
      default:
        assert.fail('Unexpected command ' + args[0])
    }
  }
}

test('release numbering starts at the package version and reuses a tag on retry', () => {
  assert.equal(releaseVersion('1.0.0', history('')), '1.0.0')
  assert.equal(releaseVersion('4.2.7', history('')), '4.2.7')
  assert.throws(() => releaseVersion('1.0.0-dev', history('')), /stable package/)
  assert.equal(releaseVersion('1.0.0', history('v1.9.3', [])), '1.9.3')
  assert.throws(() => releaseVersion('1.0.0', history('v2.0.0', [], false)), /Diverged history/)
})

test('the largest conventional change since the previous release wins', () => {
  const version = (...messages) => releaseVersion('1.0.0', history('v1.9.3', messages))
  assert.equal(version('fix(net): reduce traffic', 'docs: examples\n\nfeat: a quoted header'), '1.9.4')
  assert.equal(version(''), '1.9.4')
  assert.equal(version('Merge pull request #10', 'feat(kart): new tires', 'chore: refresh'), '1.10.0')
  assert.equal(version('FEAT: driver styles'), '1.10.0')
  for (const change of [
    'feat!: new handling', 'fix(api)!: remove options',
    'refactor: replace driver\n\nBREAKING CHANGE: roster IDs changed',
    'perf: packet format\n\nBREAKING-CHANGE: protocol layout',
  ]) assert.equal(version('feat: rain', change, 'fix: fog'), '2.0.0', change)
})

test('only a published release for this exact commit and image can restore tags', () => {
  const sha = 'c'.repeat(40)
  const image = 'ghcr.io/example/turbo-tails'
  const digest = 'sha256:' + 'a'.repeat(64)
  const release = {
    tagCommit: { oid: sha },
    body: '`docker pull ' + image + '@' + digest + '`\r\n\r\nGenerated notes',
  }
  assert.equal(publishedDigest(null, image, sha), '')
  assert.equal(publishedDigest(release, image, sha), digest)
  for (const mismatch of [
    { isDraft: true }, { isPrerelease: true }, { tagCommit: { oid: 'other' } },
    { body: 'Generated notes\n' + release.body },
    { body: release.body.replace(image, 'ghcr.io/other/image') },
    { body: release.body.replace(digest, 'sha256:abc') },
  ]) assert.throws(() => publishedDigest({ ...release, ...mismatch }, image, sha), /Conflicting release/)
})

function pipeline() {
  const sha = 'c'.repeat(40), repo = 'Example/turbo-tails', image = 'ghcr.io/example/turbo-tails'
  const digest = 'sha256:' + 'a'.repeat(64)
  const zip = Buffer.from([80, 75, 0, 3, 255, 128]), expected = hash('sha256', zip)
  const env = {
    GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GITHUB_RUN_ID: '7', RUNNER_TEMP: 'runner temp',
    ARTIFACT_ID: '12', ARTIFACT_DIGEST: expected,
  }
  const archive = join(env.RUNNER_TEMP, 'turbo-tails.zip')
  const api = 'repos/' + repo
  const files = new Map(), records = new Map()
  const state = {
    records,
    get record() { return records.get(this.tag) },
    set record(value) { records.set(this.tag, value) },
    env, files, archive, sha, image, digest, zip, checkout: sha, main: sha, artifact: {
      id: 12, name: 'verified-dist', digest: 'sha256:' + expected, expired: false,
      workflow_run: { id: 7, head_sha: sha, head_branch: 'main' },
    },
    members: ['server.mjs', 'client.bin'], downloads: 0, aliases: new Map(), uploads: 0,
    platforms: ['arm64', 'amd64'], releases: 0,
  }
  const io = {
    readFileSync: file => file === 'package.json' ? '{"version":"1.0.0"}' : files.get(file),
    writeFileSync(file, data, options) {
      assert.equal(options.flag, 'wx')
      assert.ok(!files.has(file))
      files.set(file, data)
    },
    mkdirSync: dir => assert.equal(dir, 'dist'),
    run(command, op, path, ...args) {
      const record = state.record
      if (command === 'git') return op === 'rev-parse' ? state.checkout : history(record?.published ? 'v1.0.0' : '', [])(op, path, ...args)
      if (command === 'gh' && op === 'api') {
        if (path === api + '/git/ref/heads/main') return state.main
        if (path === 'graphql') {
          assert.ok(args.includes('tag=v1.0.0'))
          const pending = args.find(arg => arg.startsWith('pending=')).slice(8)
          return JSON.stringify({ data: { repository: {
            release: records.get('v1.0.0') ?? null, waiting: records.get(pending) ?? null,
          } } })
        }
        if (path === api + '/releases/generate-notes') {
          assert.ok(args.includes('tag_name=v1.0.0') && args.includes('target_commitish=' + env.GITHUB_SHA))
          return 'Generated notes for v1.0.0'
        }
        if (path.startsWith(api + '/releases/'))
          return JSON.stringify([...records.values()].find(r => path.endsWith('/' + r.databaseId)))
        if (path === api + '/actions/artifacts/12') return JSON.stringify(state.artifact)
        if (path === api + '/actions/artifacts/12/zip') {
          state.downloads++
          return state.zip
        }
      }
      if (command === 'unzip') {
        assert.equal(path, archive)
        assert.deepEqual(files.get(path), state.zip)
        if (op === '-Z1') return state.members.join('\r\n') + '\r\n'
        assert.equal(op, '-p')
        return Buffer.from(state.empty === args[0] ? '' : args[0])
      }
      if (command === 'docker' && op === 'buildx' && path === 'imagetools') {
        const [action, ref, ...tags] = args
        assert.equal(ref, image + '@' + state.digest)
        if (action === 'inspect') return JSON.stringify({
          digest: state.indexDigest ?? state.digest,
          manifests: [{ platform: { os: 'unknown' } }, ...state.platforms.map(architecture => ({ platform: { os: 'linux', architecture } }))],
        })
        assert.equal(action, 'create')
        assert.ok(record.published)
        for (let i = 0; i < tags.length; i += 2) {
          assert.equal(tags[i], '--tag')
          if (i === 4 && state.failure === 'tags') throw Error('Interrupted promotion')
          state.aliases.set(tags[i + 1], ref)
        }
        return
      }
      assert.equal(command, 'gh')
      assert.equal(op, 'release')
      const [tag, asset] = args
      assert.equal(tag, 'pending-v1.0.0-' + env.GITHUB_SHA + '-' + hash('sha256', state.zip))
      if (state.advanceDuring === path) state.main = 'new'
      if (path === 'create') {
        assert.ok(!records.has(tag) && args.includes('--draft'))
        const notes = args[args.indexOf('--notes') + 1]
        assert.match(notes, /Generated notes for v1\.0\.0/)
        state.tag = tag
        state.record = {
          databaseId: 41 + ++state.releases, tag_name: tag, target_commitish: args[args.indexOf('--target') + 1],
          draft: true, isDraft: true, body: notes, assets: [],
        }
      } else if (path === 'edit') {
        assert.ok(args.includes('--draft=false') && args.includes('--latest'))
        assert.equal(record.assets[0].state, 'uploaded')
        assert.equal(record.target_commitish, env.GITHUB_SHA)
        assert.equal(args[args.indexOf('--target') + 1], env.GITHUB_SHA)
        assert.equal(args[args.indexOf('--tag') + 1], 'v1.0.0')
        if (state.failure === 'edit') throw Error('Interrupted publication')
        assert.ok(records.delete(tag))
        record.published = true
        record.draft = record.isDraft = false
        record.tagCommit = { oid: env.GITHUB_SHA }
        state.tag = record.tag_name = 'v1.0.0'
        state.record = record
        if (state.failure === 'lost') record.assets = []
        return
      } else {
        assert.equal(path, 'upload')
        assert.equal(args.includes('--clobber'), record.assets[0]?.state === 'starter')
      }
      assert.equal(asset, archive)
      assert.deepEqual(files.get(asset), state.zip)
      if (state.failure === 'attach') throw Error('Interrupted attachment')
      state.record.assets = [{ name: 'turbo-tails.zip', state: 'uploaded', digest: state.artifact.digest }]
      state.uploads++
    },
  }
  state.prepare = () => {
    files.clear()
    const result = release('prepare', env, io)
    if (!result) return ''
    const plan = Object.fromEntries(result.split('\n').map(line => line.split('=')))
    assert.equal(plan.image, image)
    env.VERSION = plan.version
    env.MODE = plan.mode
    env.DIGEST = plan.digest || state.built || state.digest
    return plan.mode
  }
  state.publish = () => release('publish', env, io)
  return state
}

test('the archive gate rejects the wrong identity, unsafe IDs and modified bytes before extraction', () => {
  for (const invalid of [
    { id: 8 }, { name: 'other' }, { expired: true }, { digest: 'wrong' },
    ...[{ id: 8 }, { head_sha: 'stale' }, { head_branch: 'side' }].map(fields => ({ workflow_run: fields })),
  ]) {
    const p = pipeline()
    if (invalid.workflow_run) Object.assign(p.artifact.workflow_run, invalid.workflow_run)
    else Object.assign(p.artifact, invalid)
    assert.throws(p.prepare, /Wrong CI artifact/)
    assert.equal(p.downloads, 0)
  }
  const p = pipeline()
  p.env.ARTIFACT_ID = '2/../other'
  assert.throws(p.prepare, /Invalid artifact input/)
  p.env.ARTIFACT_ID = '12'
  p.env.ARTIFACT_DIGEST = 'sha256:bad'
  assert.throws(p.prepare, /Invalid artifact input/)
  p.env.ARTIFACT_DIGEST = p.artifact.digest
  p.zip = Buffer.from('modified')
  assert.throws(p.prepare, /digest mismatch/)
  assert.equal(p.files.size, 0)
})

test('the ZIP contains exactly two non-empty root members and is unchanged at release', () => {
  const p = pipeline()
  for (const extra of ['../client.bin', 'extra', 'server.mjs']) {
    p.members.push(extra)
    assert.throws(p.prepare, /archive members/)
    p.members.pop()
  }
  p.empty = 'server.mjs'
  assert.throws(p.prepare, /Empty CI archive/)
  p.empty = null
  assert.equal(p.prepare(), 'create')
  for (const file of p.members) assert.equal(p.files.get(join('dist', file)).toString(), file)
  p.files.set(p.archive, Buffer.from('replaced'))
  assert.throws(p.publish, /digest mismatch/)
  assert.equal(p.releases, 0)
})

test('stale checkouts, newer pushes and incomplete or mismatched images cannot publish', () => {
  const p = pipeline()
  p.main = 'new'
  assert.equal(p.prepare(), '')
  assert.equal(p.downloads, 0)
  p.main = p.sha
  p.checkout = 'old'
  assert.throws(p.prepare, /Unexpected checkout/)
  p.checkout = p.sha
  p.prepare()
  p.platforms.pop()
  assert.throws(p.publish, /Unexpected container/)
  p.platforms.push('amd64')
  p.indexDigest = 'other'
  assert.throws(p.publish, /Unexpected container/)
  p.indexDigest = p.digest
  p.main = 'new'
  assert.equal(p.publish(), '')
  assert.equal(p.releases, 0)
  assert.equal(p.aliases.size, 0)
})

test('main advancing while creating a draft or publishing it stops the next write', () => {
  for (const step of ['create', 'edit']) {
    const p = pipeline()
    p.prepare()
    p.advanceDuring = step
    assert.equal(p.publish(), '')
    assert.equal(p.record.isDraft, step === 'create')
    assert.equal(p.aliases.size, 0)
  }
})

test('a new head or rebuilt archive gets a fresh draft without touching earlier work', () => {
  for (const interruption of ['main', 'attach', 'edit']) {
    const p = pipeline()
    p.prepare()
    if (interruption === 'main') {
      p.advanceDuring = 'create'
      assert.equal(p.publish(), '')
      p.advanceDuring = null
      p.env.GITHUB_SHA = p.main = p.checkout = p.artifact.workflow_run.head_sha = 'd'.repeat(40)
    } else {
      p.failure = interruption
      assert.throws(p.publish, /Interrupted/)
      p.failure = null
      p.zip = Buffer.from('fresh CI run')
      p.env.ARTIFACT_DIGEST = hash('sha256', p.zip)
      p.artifact.digest = 'sha256:' + p.env.ARTIFACT_DIGEST
    }
    const abandoned = structuredClone(p.record)
    p.digest = 'sha256:' + 'b'.repeat(64)
    assert.equal(p.prepare(), 'create')
    p.publish()
    assert.equal(p.records.get('v1.0.0').tagCommit.oid, p.env.GITHUB_SHA)
    assert.deepEqual(p.records.get(abandoned.tag_name), abandoned)
    assert.equal(p.releases, 2)
    assert.equal(p.aliases.size, 5)
  }
})

test('a draft occupying the final tag blocks publication', () => {
  const p = pipeline()
  p.records.set('v1.0.0', { isDraft: true })
  assert.throws(p.prepare, /Conflicting release tag/)
  assert.equal(p.releases, 0)
})

test('interrupted draft attachments and publication resume without replacing a complete asset', () => {
  for (const mode of ['upload', 'retry', 'publish']) {
    const p = pipeline()
    p.prepare()
    p.failure = mode === 'publish' ? 'edit' : 'attach'
    assert.throws(p.publish, /Interrupted/)
    assert.ok(p.record.isDraft)
    assert.equal(p.aliases.size, 0)
    if (mode === 'retry') p.record.assets.push({ name: 'turbo-tails.zip', state: 'starter' })
    p.failure = null
    assert.equal(p.prepare(), mode)
    p.publish()
    assert.equal(p.releases, 1)
    assert.equal(p.uploads, 1)
    assert.equal(p.aliases.size, 5)
  }
})

test('foreign drafts, unrelated attachments and changed target commits are never adopted', () => {
  const p = pipeline()
  p.prepare()
  p.failure = 'edit'
  assert.throws(p.publish, /Interrupted/)
  const record = p.record
  for (const change of [
    { target_commitish: 'old' }, { body: 'manual draft' }, { tag_name: 'v2.0.0' },
    { assets: [{ name: 'other.zip' }] }, { assets: [{ ...record.assets[0], digest: 'different' }] },
  ]) {
    p.record = { ...record, ...change }
    assert.throws(p.prepare, /Conflicting/)
  }
})

test('published recovery requires the committed marker and the complete original ZIP', () => {
  const p = pipeline()
  p.prepare()
  p.failure = 'lost'
  assert.throws(p.publish, /Conflicting/)
  assert.equal(p.aliases.size, 0)
  const record = p.record, zip = { name: 'turbo-tails.zip', state: 'uploaded', digest: p.artifact.digest }
  p.record = { ...record, assets: [zip] }
  assert.equal(p.prepare(), 'tags')
  p.record.assets = []
  assert.throws(p.publish, /Conflicting/)
  for (const change of [
    { assets: [] }, { body: '' }, { tagCommit: { oid: 'other' } },
    { assets: [{ ...zip, state: 'starter' }] }, { assets: [{ ...zip, name: 'other.zip' }] },
    { assets: [{ ...zip, digest: 'sha256:' + '0'.repeat(64) }] },
  ]) {
    p.record = { ...record, assets: [zip], ...change }
    assert.throws(p.prepare, /Conflicting/)
  }
})

test('an interrupted promotion restores every alias to the original digest without the CI archive', () => {
  const p = pipeline()
  p.prepare()
  p.failure = 'tags'
  assert.throws(p.publish, /Interrupted promotion/)
  assert.equal(p.aliases.size, 2)
  p.failure = null
  p.artifact.expired = true
  p.env.ARTIFACT_DIGEST = 'd'.repeat(64)
  p.built = 'sha256:' + 'b'.repeat(64)
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal(p.prepare(), 'tags')
    assert.match(p.publish(), /Released v1\.0\.0/)
    for (const tag of ['1.0.0', '1.0', '1', 'latest', 'sha-' + p.sha])
      assert.equal(p.aliases.get(p.image + ':' + tag), p.image + '@' + p.digest)
    assert.equal(p.uploads, 1)
    assert.equal(p.downloads, 1)
    assert.equal(p.releases, 1)
  }
})
