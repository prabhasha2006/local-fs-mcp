import { cp, mkdir, rm, copyFile, readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const output = path.join(root, 'windows-package')
const client = path.join(output, 'client')
const desktop = path.join(root, 'desktop')
const run = (command, args, cwd) => command.endsWith('.cmd')
  ? execFileSync('cmd.exe', ['/d', '/s', '/c', [command, ...args].join(' ')], { cwd, stdio: 'inherit' })
  : execFileSync(command, args, { cwd, stdio: 'inherit' })

await rm(output, { recursive: true, force: true })
await mkdir(client, { recursive: true })

console.log('Building LocalPilot backend and panel...')
run('npm.cmd', ['run', 'build'], root)
run('npm.cmd', ['run', 'build-panel'], root)

console.log('Publishing desktop application...')
run('dotnet.exe', ['publish', '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true', '/p:PublishSingleFile=true', '/p:IncludeNativeLibrariesForSelfExtract=true', '-o', path.join(output, 'app')], desktop)

await cp(path.join(root, 'dist'), path.join(client, 'dist'), { recursive: true })
await cp(path.join(root, 'panel', 'dist'), path.join(client, 'panel', 'dist'), { recursive: true })
const sourcePackage = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const runtimeDependencies = Object.fromEntries(
  ['@modelcontextprotocol/node', '@modelcontextprotocol/server', 'express', 'zod']
    .map(name => [name, sourcePackage.dependencies[name]])
)
await writeFile(path.join(client, 'package.json'), JSON.stringify({ name: 'localpilot-runtime', private: true, type: 'module', dependencies: runtimeDependencies }, null, 2))
await mkdir(path.join(client, 'runtime'), { recursive: true })
await copyFile(process.execPath, path.join(client, 'runtime', 'node.exe'))

console.log('Installing production dependencies...')
run('npm.cmd', ['install', '--omit=dev', '--no-audit', '--no-fund'], client)

console.log('Downloading Microsoft Edge WebView2 Runtime bootstrapper...')
run('curl.exe', ['-L', '--fail', 'https://go.microsoft.com/fwlink/p/?LinkId=2124703', '-o', path.join(output, 'WebView2Setup.exe')], root)


console.log('Compiling Windows installer...')
run('C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe', [path.join(root, 'installer.iss')], root)
console.log('Windows installer ready:', path.join(root, 'LocalPilotSetup.exe'))
