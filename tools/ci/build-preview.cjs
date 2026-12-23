// Builds the app in Zeus's *preview* mode without a Zepp login, the way `zeus preview` builds it.
//
//     node tools/ci/build-preview.cjs [target]        (run from the project root; target: a key of
//                                                       app.json "targets", default: the only one)
//
// Why: the Zepp app's Developer Mode -> Scan installs a directly linked package only if it was built
// in preview mode (packageInfo.mode "preview"); for a `zeus build` package (mode "production") it
// says "Only preview packages are supported" (seen 23 Dec 2026). `zeus preview` builds in preview
// mode but always asks for a Zepp login first (utils/pre-check.js), even with --local. This script
// calls the same Zeus functions as `zeus preview` (chooseBuildPackages + buildSupportV3Config with
// BuildMode.PREVIEW) and stops after the build: no login, no upload, no local server.
// It uses internals of @zeppos/zeus-cli 1.10.0 (pinned in package-lock.json); a Zeus update may
// need this file adjusted. Prints PREVIEW_ZAB=dist/<name>.zab on success.
'use strict'
const fs = require('fs')
const path = require('path')

const root = process.cwd()
const zeusDir = path.dirname(require.resolve('@zeppos/zeus-cli/package.json', { paths: [root] }))
// Zeus resolves its private modules (zeppos-app-utils) through module-alias, as bin/main.js does.
require(require.resolve('module-alias', { paths: [zeusDir] }))({ base: zeusDir })
const utils = require('zeppos-app-utils')
const preCheck = require(path.join(zeusDir, 'utils/pre-check.js'))
const build = require(path.join(zeusDir, 'modules/build.js'))

function pickTarget(appJson, wanted) {
  const targets = Object.keys((appJson && appJson.targets) || {})
  if (wanted) {
    if (!targets.includes(wanted)) throw new Error(`target ${wanted} is not in app.json (${targets.join(', ')})`)
    return wanted
  }
  if (targets.length !== 1) throw new Error(`app.json has ${targets.length} targets; name one: ${targets.join(', ')}`)
  return targets[0]
}

async function main() {
  const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'))
  const target = pickTarget(appJson, process.argv[2])
  // the environment Zeus sets up before every command; for 'build' it does not log in
  await preCheck.initVariable({ _: ['build'], $0: 'zeus' })
  await utils.modules.fetchDevices(JSON.parse(fs.readFileSync(path.join(zeusDir, 'package.json'), 'utf8')).version)
  const args = { _: ['build'], $0: 'zeus', target }
  Object.assign(args, await build.chooseBuildPackages(build.BuildMode.PREVIEW, args))
  const zab = await utils.modules.buildSupportV3Config(root, build.BuildMode.PREVIEW,
    { ...args, renameWithAppId: appJson.app.appId })
  if (!zab) throw new Error('the preview build produced no package')
  console.log('PREVIEW_ZAB=' + path.join('dist', zab))
}

main().then(() => process.exit(0), err => {
  console.error('build-preview: ' + (err && err.stack || err))
  process.exit(1)
})
