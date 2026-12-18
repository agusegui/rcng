// Optimizes raw Blender exports (art/export/**/*.glb) into runtime assets (public/models/).
//
//   pnpm optimize            every model
//   pnpm optimize engines    only files whose path contains one of the words
//
// - dedup + prune: drop duplicate accessors/textures and unused data
// - palette samplers forced to NEAREST + CLAMP (the 8×8 palette must never blur)
// - meshopt: vertex-cache/fetch reordering, quantization (KHR_mesh_quantization) and
//   EXT_meshopt_compression; three.js decodes it with MeshoptDecoder (src/vehicle/assets.ts)
//
// Textures are 8×8 PNG palettes, so no KTX2/WebP step is needed yet. If painted textures
// arrive later, add textureCompress() here.

import { readdir, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO, TextureInfo } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, meshopt } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(root, 'art/export')
const OUT = path.join(root, 'public/models')

async function* glbs(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) yield* glbs(full)
        else if (entry.name.endsWith('.glb')) yield full
    }
}

function nearestPalette() {
    return (document) => {
        for (const material of document.getRoot().listMaterials()) {
            for (const info of [material.getBaseColorTextureInfo(), material.getEmissiveTextureInfo()]) {
                if (!info) continue
                info.setMagFilter(TextureInfo.MagFilter.NEAREST)
                info.setMinFilter(TextureInfo.MinFilter.NEAREST)
                info.setWrapS(TextureInfo.WrapMode.CLAMP_TO_EDGE)
                info.setWrapT(TextureInfo.WrapMode.CLAMP_TO_EDGE)
            }
        }
    }
}

function triangles(document) {
    let count = 0
    for (const mesh of document.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
            const indices = prim.getIndices()
            count += (indices ? indices.getCount() : prim.getAttribute('POSITION').getCount()) / 3
        }
    }
    return count
}

await MeshoptEncoder.ready
await MeshoptDecoder.ready
const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })

const only = process.argv.slice(2)
for await (const file of glbs(SRC)) {
    const rel = path.relative(SRC, file)
    if (only.length && !only.some((word) => rel.includes(word))) continue
    const dest = path.join(OUT, rel)
    const document = await io.read(file)
    // A lap's set pieces (sets/) keep their empty leaves: they mark lamps, signs and colliders (src/world/sets.ts)
    const keepLeaves = rel.startsWith(`sets${path.sep}`)
    await document.transform(dedup(), prune({ keepLeaves }), nearestPalette(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
    await mkdir(path.dirname(dest), { recursive: true })
    await io.write(dest, document)
    const [before, after] = await Promise.all([stat(file), stat(dest)])
    const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`
    console.log(`${rel.padEnd(24)} ${String(triangles(document)).padStart(6)} tris  ${kb(before.size).padStart(9)} → ${kb(after.size)}`)
}
