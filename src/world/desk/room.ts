// The room the desk stands in, as its shiny things see it: a tall window on one side, a pale lit ceiling,
// warm walls and a dark floor, baked once into an environment map (the scene's, this lap only). Steel,
// lacquer and wet glue have something to reflect, and it's the same light every material is lit by.

import * as THREE from 'three/webgpu'

export function roomLight(renderer: THREE.WebGPURenderer): THREE.Texture {
    const room = new THREE.Scene()
    const wall = (color: string, strength: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.BackSide })
    // +x, −x, ceiling, floor, +z, −z
    const box = new THREE.Mesh(new THREE.BoxGeometry(40, 24, 40), [wall('#d9cfbe', 0.55), wall('#e6ddcd', 0.75), wall('#f4efe6', 0.95), wall('#6b4e36', 0.35), wall('#c9bda9', 0.45), wall('#e2d9c9', 0.65)])
    box.position.y = 6
    room.add(box)
    const pane = (w: number, h: number, x: number, y: number, z: number, turn: number, strength: number, color = '#fff6e6') => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }))
        mesh.position.set(x, y, z)
        mesh.rotation.y = turn
        room.add(mesh)
    }
    // The window the sun comes through, in four panes, and a doorway's light opposite
    for (const [dz, dy] of [[-3.2, 4], [3.2, 4], [-3.2, 11], [3.2, 11]]) pane(5.8, 6.4, 19.5, dy, -5 + dz, Math.PI / 2, 7)
    pane(5, 11, -19.5, 2, 8, Math.PI / 2, 1.6, '#ffe2bd')
    // The ceiling light's pale panel, what flat metal shows from above
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(22, 22), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff8ec').multiplyScalar(1.9), side: THREE.DoubleSide }))
    panel.rotation.x = Math.PI / 2
    panel.position.set(5, 17.8, 5)
    room.add(panel)
    const generator = new THREE.PMREMGenerator(renderer)
    const target = generator.fromScene(room, 0.02, 0.1, 80)
    generator.dispose()
    room.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        object.geometry.dispose()
        for (const material of [object.material].flat()) material.dispose()
    })
    return target.texture
}
