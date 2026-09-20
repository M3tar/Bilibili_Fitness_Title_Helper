// Run with Node.js and sharp available in node_modules or NODE_PATH.
const path = require('node:path');
const fs = require('node:fs');
const sharp = require('sharp');

async function main() {
    const directory = path.resolve(__dirname, '../images');
    const source = fs.readFileSync(path.join(directory, 'icon.svg'));
    for (const size of [16, 32, 48, 128]) {
        const output = path.join(directory, `icon${size}.png`);
        await sharp(source, { density: 384 }).resize(size, size).png().toFile(output);
        const metadata = await sharp(output).metadata();
        if (metadata.format !== 'png' || metadata.width !== size || metadata.height !== size) {
            throw new Error(`Invalid icon output: ${output}`);
        }
        console.log(`Generated icon${size}.png (${size}×${size})`);
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
