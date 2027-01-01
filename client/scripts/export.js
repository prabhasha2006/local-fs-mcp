import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const output = path.join(root, 'export')

await rm(output, { recursive: true, force: true })
await mkdir(output, { recursive: true })

const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
delete packageJson.devDependencies
packageJson.scripts = { start: packageJson.scripts.start }

await Promise.all([
  writeFile(path.join(output, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`),
  cp(path.join(root, 'dist'), path.join(output, 'dist'), { recursive: true }),
  cp(path.join(root, 'panel', 'dist'), path.join(output, 'panel', 'dist'), { recursive: true })
])

console.log('Export ready:', output)
