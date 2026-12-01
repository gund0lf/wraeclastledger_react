import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

test('node-gyp extracts only headers and rejects an incorrect archive checksum with tar 8', async t => {
  const local = createRequire(import.meta.url)
  const builder = createRequire(local.resolve('app-builder-lib/package.json'))
  const rebuild = createRequire(builder.resolve('@electron/rebuild'))
  const gypRequire = createRequire(rebuild.resolve('node-gyp/package.json'))
  assert.equal(builder('tar/package.json').version, '8.0.4')
  assert.equal(gypRequire('tar/package.json').version, '8.0.4')

  const dir = await mkdtemp(join(tmpdir(), 'wl-gyp-headers-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const header = Buffer.from('/* synthetic header */\n')
  await mkdir(join(dir, 'headers'))
  await writeFile(join(dir, 'headers', 'control.h'), header)
  await writeFile(join(dir, 'headers', 'ignored.txt'), 'ignored')
  const archive = join(dir, 'headers.tgz')
  await builder('tar').create({ file: archive, cwd: dir, gzip: true }, ['headers'])
  const compressed = await readFile(archive)
  const library = Buffer.from('synthetic import library')
  const version = '24.20.0'
  const archiveName = 'node-v' + version + '-headers.tar.gz'
  const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
  let expectedDigest = sha256(compressed)

  // Only the download transport is replaced. node-gyp hashes, filters and installs the real archive.
  t.mock.method(gypRequire('./lib/download.js'), 'download', async (_gyp, url) => {
    const file = new URL(url).pathname.split('/').pop()
    if (file === archiveName) return { status: 200, body: Readable.from([compressed]) }
    if (file === 'node.lib') return { status: 200, body: Readable.from([library]) }
    assert.equal(file, 'SHASUMS256.txt')
    return { status: 200, text: async () => expectedDigest + '  ' + archiveName + '\n' + sha256(library) + '  win-x64/node.lib\n' }
  })
  const gyp = gypRequire('./lib/node-gyp.js')()
  gyp.opts = { arch: 'x64', 'dist-url': 'https://fixture.invalid' }
  gyp.devDir = join(dir, 'valid')
  await gyp.commands.install([version])
  assert.deepEqual(await readFile(join(gyp.devDir, version, 'control.h')), header)
  await assert.rejects(readFile(join(gyp.devDir, version, 'ignored.txt')), { code: 'ENOENT' })

  expectedDigest = '0'.repeat(64)
  gyp.devDir = join(dir, 'invalid')
  await assert.rejects(gyp.commands.install([version]), /checksum.*not match remote/)
  await assert.rejects(readFile(join(gyp.devDir, version, 'control.h')), { code: 'ENOENT' })
})
