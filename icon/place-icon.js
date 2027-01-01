// Copies icon.svg everywhere and builds the Windows .ico from it.
// Usage: double-click update-icons.bat (or: node place-icon.js)
const fs = require('fs')
const path = require('path')
const sharp = require('sharp')

const icon = path.join(__dirname, 'icon.svg')
const root = path.join(__dirname, '..')

const iconPaths = [
    ['server/web/public/icon.svg', 'svg'],
    ['client/panel/public/icon.svg', 'svg'],
    ['client/desktop/icon.ico', 'ico']
]

// ICO container holding one PNG per size
async function buildIco(sizes = [16, 24, 32, 48, 64, 128, 256]) {
    const images = await Promise.all(sizes.map(size => sharp(icon).resize(size, size).png().toBuffer()))
    const header = Buffer.alloc(6 + 16 * sizes.length)
    header.writeUInt16LE(1, 2) // type: icon
    header.writeUInt16LE(sizes.length, 4)
    let offset = header.length
    sizes.forEach((size, i) => {
        const entry = 6 + 16 * i
        header.writeUInt8(size % 256, entry) // 0 means 256
        header.writeUInt8(size % 256, entry + 1)
        header.writeUInt16LE(1, entry + 4) // colour planes
        header.writeUInt16LE(32, entry + 6) // bits per pixel
        header.writeUInt32LE(images[i].length, entry + 8)
        header.writeUInt32LE(offset, entry + 12)
        offset += images[i].length
    })
    return Buffer.concat([header, ...images])
}

async function main() {
    for (const [target, type] of iconPaths) {
        const file = path.join(root, target)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        if (type === 'ico') fs.writeFileSync(file, await buildIco())
        else fs.copyFileSync(icon, file)
        console.log('updated', target)
    }
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
})
