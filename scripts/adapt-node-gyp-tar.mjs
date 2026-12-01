import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// node-gyp 12.4.0 installs downloaded headers using a checksum Transform.
// tar 8 consumes that transform's output as an async iterable.
const local = createRequire(import.meta.url)
const builder = createRequire(local.resolve('app-builder-lib/package.json'))
const rebuild = createRequire(builder.resolve('@electron/rebuild'))
const gyp = createRequire(rebuild.resolve('node-gyp/package.json'))
assert.equal(gyp('./package.json').version, '12.4.0')
assert.equal(gyp('tar/package.json').version, '8.0.4')

const modules = await realpath(fileURLToPath(new URL('../node_modules', import.meta.url)))
const file = await realpath(gyp.resolve('./lib/install.js'))
const location = path.relative(modules, file)
assert.ok(!path.isAbsolute(location) && !location.startsWith('..' + path.sep), 'Expected a project-local node-gyp')
const original = await readFile(file, 'utf8')
const sha256 = value => createHash('sha256').update(value).digest('hex')
const upstreamHash = 'f0a0017fec48692a8eb8922b6eaff8d12f4a4eb1af4e42f23efa3e8797dff2c3'
const patchedHash = 'd4c347e0eb5de9fd936da3efafd57e5ba220a12d0b60ba87e061ae82799a13c0'
if (sha256(original) !== patchedHash) {
  assert.equal(sha256(original), upstreamHash, 'Review the tar adapter against the new node-gyp source')
  const patched = original.replace(
    '              tar.extract({\n                strip: 1,',
    '              source => tar.extract({\n                input: source,\n                strip: 1,'
  )
  assert.equal(sha256(patched), patchedHash, 'Unexpected node-gyp patch result')
  const candidate = file + '.' + randomUUID() + '.tmp'
  await writeFile(candidate, patched, { flag: 'wx' })
  try { await rename(candidate, file) }
  finally { await rm(candidate, { force: true }) }
}
