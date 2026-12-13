// Runtime repaint of a palette-textured car (docs/ASSET_CONTRACT.md, "palette texturing").
// The car's 8×8 base-colour texture is copied into a canvas once; a livery rewrites a
// few texels and re-uploads 256 bytes. Meshes, UVs and materials never change.
//
// Cell i of the palette (role order in data/paint.ts) sits at canvas pixel
// (i % 8, 7 - floor(i / 8)): Blender writes pixel rows bottom-up, glTF keeps the PNG as is.

import * as THREE from 'three/webgpu'
import { paletteRoles, type PaletteRole } from '../data/paint'

export class Livery {
    /** The car's own copy of its palette material (combat darkens it on a wreck). */
    readonly material: THREE.MeshStandardMaterial | null
    private readonly original: CanvasImageSource | null
    private readonly canvas = document.createElement('canvas')
    private readonly context: CanvasRenderingContext2D
    private readonly texture: THREE.CanvasTexture | null = null

    /** `body` is the loaded car; its palette material is the one named after the car. */
    constructor(body: THREE.Object3D, materialName: string) {
        this.canvas.width = this.canvas.height = 8
        this.context = this.canvas.getContext('2d', { willReadFrequently: true })!
        // The loader caches one material per car; take a private copy so a repaint never
        // leaks into the next car built from the same model.
        this.material = ownMaterial(body, materialName)
        const map = this.material?.map ?? null
        this.original = (map?.image as CanvasImageSource | undefined) ?? null
        if (!this.material || !map || !this.original) {
            console.warn(`[livery] no palette texture on "${materialName}"; paint disabled`)
            return
        }
        this.context.imageSmoothingEnabled = false
        this.context.drawImage(this.original, 0, 0, 8, 8)

        const texture = new THREE.CanvasTexture(this.canvas)
        texture.colorSpace = map.colorSpace
        texture.flipY = map.flipY
        texture.wrapS = map.wrapS
        texture.wrapT = map.wrapT
        texture.magFilter = THREE.NearestFilter
        texture.minFilter = THREE.NearestFilter
        texture.generateMipmaps = false
        texture.channel = map.channel
        this.texture = texture
        this.material.map = texture
        this.material.needsUpdate = true
    }

    /** Repaint: factory colours, then the given cells on top. Empty = factory. */
    apply(cells: Partial<Record<PaletteRole, string>>): void {
        if (!this.texture || !this.original) return
        this.context.clearRect(0, 0, 8, 8)
        this.context.drawImage(this.original, 0, 0, 8, 8)
        for (const [role, color] of Object.entries(cells) as [PaletteRole, string][]) {
            const i = paletteRoles.indexOf(role)
            if (i < 0 || !color) continue
            this.context.fillStyle = color
            this.context.fillRect(i % 8, 7 - Math.floor(i / 8), 1, 1)
        }
        this.texture.needsUpdate = true
    }

    /** sRGB hex of a palette cell as currently painted (for checks and the UI). */
    read(role: PaletteRole): string {
        const i = paletteRoles.indexOf(role)
        const [r, g, b] = this.context.getImageData(i % 8, 7 - Math.floor(i / 8), 1, 1).data
        return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
    }
}

/** Find the palette material (by name, else the first textured one) and swap in a clone. */
function ownMaterial(root: THREE.Object3D, name: string): THREE.MeshStandardMaterial | null {
    const meshes: THREE.Mesh[] = []
    root.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh)
    })
    const textured = meshes.map((mesh) => mesh.material as THREE.MeshStandardMaterial).filter((material) => !Array.isArray(material) && material.map)
    const shared = textured.find((material) => material.name === name) ?? textured[0]
    if (!shared) return null
    const own = shared.clone()
    for (const mesh of meshes) if (mesh.material === shared) mesh.material = own
    return own
}
