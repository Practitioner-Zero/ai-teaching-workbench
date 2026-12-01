import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

const PALETTE = {
  ink: 0x1e3a2c,
  deepInk: 0x14261d,
  paper: 0xf3e9d5,
  paperLight: 0xfbf2e0,
  brass: 0xc79a58,
  brassLight: 0xe0bb82,
  clay: 0xb2523a,
  sage: 0x7a8f74,
}

function roundedBox(width, height, depth, radius) {
  const shape = new THREE.Shape()
  const x = -width / 2
  const y = -height / 2
  const r = Math.min(radius, width / 2, height / 2)
  shape.moveTo(x + r, y)
  shape.lineTo(x + width - r, y)
  shape.quadraticCurveTo(x + width, y, x + width, y + r)
  shape.lineTo(x + width, y + height - r)
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  shape.lineTo(x + r, y + height)
  shape.quadraticCurveTo(x, y + height, x, y + height - r)
  shape.lineTo(x, y + r)
  shape.quadraticCurveTo(x, y, x + r, y)
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: Math.min(0.02 + r * 0.35, depth * 0.4),
    bevelSize: Math.min(0.02 + r * 0.35, r * 0.6),
    bevelSegments: 3,
    curveSegments: 18,
  })
  geometry.center()
  return geometry
}

function paper(color = PALETTE.paperLight, roughness = 0.86) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04, flatShading: false })
}

function brass(color = PALETTE.brass, roughness = 0.34) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.92 })
}

function clay(color = PALETTE.clay, roughness = 0.62) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.08 })
}

function buildBook() {
  const group = new THREE.Group()
  const pages = new THREE.Mesh(roundedBox(1.84, 2.4, 0.24, 0.03), paper(PALETTE.paper, 0.94))
  pages.position.z = 0
  group.add(pages)

  const backCover = new THREE.Mesh(roundedBox(1.98, 2.56, 0.06, 0.055), paper(PALETTE.deepInk, 0.52))
  backCover.position.z = -0.15
  group.add(backCover)

  const frontCover = new THREE.Mesh(roundedBox(1.98, 2.56, 0.06, 0.055), paper(0x284536, 0.46))
  frontCover.position.z = 0.15
  group.add(frontCover)

  const spine = new THREE.Mesh(roundedBox(0.24, 2.56, 0.4, 0.09), paper(PALETTE.deepInk, 0.55))
  spine.position.x = -0.9
  group.add(spine)

  const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.022, 40), brass(PALETTE.brassLight, 0.3))
  emblem.rotation.x = Math.PI / 2
  emblem.position.set(0.06, 0.34, 0.19)
  group.add(emblem)

  const emblemHole = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.017, 12, 32), brass(PALETTE.brass, 0.42))
  emblemHole.position.set(0.06, 0.34, 0.205)
  group.add(emblemHole)

  for (const y of [-0.56, -0.76]) {
    const rule = new THREE.Mesh(roundedBox(0.56, 0.028, 0.02, 0.012), brass(PALETTE.brass, 0.5))
    rule.position.set(0.1, y, 0.19)
    group.add(rule)
  }

  const ribbon = new THREE.Mesh(roundedBox(0.17, 0.86, 0.024, 0.02), clay(PALETTE.clay, 0.7))
  ribbon.position.set(0.56, -1.42, 0.17)
  ribbon.rotation.z = 0.16
  group.add(ribbon)

  const ribbonFold = new THREE.Mesh(roundedBox(0.17, 0.14, 0.03, 0.015), clay(0x93412c, 0.72))
  ribbonFold.position.set(0.62, -1.86, 0.17)
  ribbonFold.rotation.z = -0.5
  group.add(ribbonFold)

  group.rotation.set(-0.12, 0.52, 0.02)
  group.position.set(0, 0.04, 0)
  return group
}

function buildCalendar() {
  const group = new THREE.Group()
  const body = new THREE.Mesh(roundedBox(1.86, 1.62, 0.2, 0.07), paper(PALETTE.paperLight, 0.9))
  group.add(body)

  const header = new THREE.Mesh(roundedBox(1.86, 0.44, 0.235, 0.075), clay(0x9c4630, 0.62))
  header.position.y = 0.6
  group.add(header)

  for (const x of [-0.52, 0.52]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.026, 12, 26), brass(PALETTE.brass, 0.3))
    ring.position.set(x, 0.9, 0.02)
    ring.rotation.y = Math.PI / 2
    group.add(ring)
  }

  const grid = [
    [0, 1], [1, 0], [0, 0], [1, 1],
  ]
  grid.forEach(([col, row], index) => {
    const highlight = index === 1
    const cell = new THREE.Mesh(
      roundedBox(0.3, 0.24, 0.02, 0.025),
      highlight ? clay(0x9c4630, 0.6) : paper(0xd3c3a6, 0.92),
    )
    cell.position.set(-0.52 + col * 0.42, 0.14 - row * 0.42, 0.135)
    group.add(cell)
  })

  const footerRule = new THREE.Mesh(roundedBox(1.2, 0.03, 0.02, 0.01), brass(PALETTE.brass, 0.55))
  footerRule.position.set(-0.22, -0.62, 0.115)
  group.add(footerRule)

  group.rotation.set(-0.2, 0.34, -0.02)
  group.position.y = -0.06
  return group
}

function buildCoins() {
  const group = new THREE.Group()
  const stackY = [-0.72, -0.54, -0.36]
  stackY.forEach((y, index) => {
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.56 - index * 0.015, 0.56 - index * 0.015, 0.11, 44), brass(0xd9b071, 0.28))
    coin.position.set(-0.34 + index * 0.03, y, index * 0.02)
    coin.rotation.y = index * 0.4
    group.add(coin)
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.022, 10, 40), brass(0xefd6a6, 0.24))
    rim.position.set(coin.position.x, y + 0.058, coin.position.z)
    rim.rotation.x = Math.PI / 2
    group.add(rim)
  })

  const slip = new THREE.Mesh(roundedBox(0.94, 0.7, 0.03, 0.02), paper(PALETTE.paperLight, 0.9))
  slip.position.set(0.5, 0.5, 0.38)
  slip.rotation.set(-0.42, 0.1, 0.22)
  group.add(slip)

  for (let index = 0; index < 3; index += 1) {
    const line = new THREE.Mesh(roundedBox(0.62 - index * 0.16, 0.026, 0.02, 0.01), paper(0xcfc2a8, 0.95))
    line.position.set(0.52, 0.58 - index * 0.13, 0.4)
    line.rotation.set(-0.42, 0.1, 0.22)
    group.add(line)
  }

  group.rotation.set(-0.12, 0.3, 0)
  group.position.y = 0.1
  return group
}

function buildOrb() {
  const group = new THREE.Group()
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.86, 64, 64),
    new THREE.MeshPhysicalMaterial({ color: 0x2c4c39, roughness: 0.26, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.2 }),
  )
  group.add(core)

  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.028, 14, 96), brass(PALETTE.brassLight, 0.26))
  ring.rotation.set(1.16, 0.24, 0.34)
  group.add(ring)

  const secondRing = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.014, 10, 90), brass(PALETTE.brass, 0.32))
  secondRing.rotation.set(-0.9, 0.6, -0.4)
  group.add(secondRing)

  for (const [x, y, z, size] of [[0.95, 0.62, 0.24, 0.075], [-0.9, -0.5, 0.42, 0.055]]) {
    const satellite = new THREE.Mesh(new THREE.SphereGeometry(size, 20, 20), clay(PALETTE.clay, 0.5))
    satellite.position.set(x, y, z)
    group.add(satellite)
  }

  group.rotation.set(-0.1, -0.32, 0)
  return group
}

function buildNotes() {
  const group = new THREE.Group()
  const sheets = [
    { y: -0.5, z: -0.14, tilt: 0.05 },
    { y: -0.24, z: -0.03, tilt: -0.06 },
    { y: 0.02, z: 0.08, tilt: 0.09 },
  ]
  sheets.forEach((sheet, index) => {
    const card = new THREE.Mesh(roundedBox(1.62, 1.14, 0.035, 0.05), paper(index === 2 ? PALETTE.paperLight : 0xeaddc6, 0.93))
    card.position.set(index * 0.06 - 0.06, sheet.y - 0.5, sheet.z)
    card.rotation.set(-0.5, 0.08, sheet.tilt)
    group.add(card)
  })

  const clip = new THREE.Mesh(roundedBox(0.28, 0.15, 0.09, 0.05), brass(PALETTE.brass, 0.28))
  clip.position.set(-0.46, 0.44, 0.28)
  clip.rotation.set(-0.5, 0.08, 0.1)
  group.add(clip)

  group.rotation.set(0.08, -0.36, 0)
  group.position.y = 0.42
  return group
}

const ASSETS = { book: buildBook, calendar: buildCalendar, coins: buildCoins, orb: buildOrb, notes: buildNotes }

function shadowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const context = canvas.getContext('2d')
  const gradient = context.createRadialGradient(128, 128, 8, 128, 128, 126)
  gradient.addColorStop(0, 'rgba(28,42,32,0.42)')
  gradient.addColorStop(0.55, 'rgba(28,42,32,0.16)')
  gradient.addColorStop(1, 'rgba(28,42,32,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 256, 256)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function render(name) {
  const stage = document.getElementById('stage')
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3))
  renderer.setSize(512, 512, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.outputColorSpace = THREE.SRGBColorSpace
  stage.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.55
  const aspect = 1
  const view = 3.75
  const camera = new THREE.OrthographicCamera(-view * aspect / 2, view * aspect / 2, view / 2, -view / 2, 0.1, 60)
  camera.position.set(2.6, 2.1, 4.6)
  camera.lookAt(0, 0, 0)

  scene.add(new THREE.HemisphereLight(0xfff8ea, 0xb3bfa8, 1.9))
  scene.add(new THREE.AmbientLight(0xffffff, 0.35))
  const key = new THREE.DirectionalLight(0xfff3dd, 2.6)
  key.position.set(-3.4, 4.2, 5.4)
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xe4eee4, 1.15)
  fill.position.set(4, 1.4, -1.8)
  scene.add(fill)
  const rim = new THREE.DirectionalLight(0xecc99b, 1.0)
  rim.position.set(-1.4, -2.4, -3.2)
  scene.add(rim)

  const builder = ASSETS[name] ?? ASSETS.book
  scene.add(builder())

  renderer.render(scene, camera)
  window.__assetReady = true
}

const params = new URLSearchParams(window.location.search)
render(params.get('asset') || 'book')
