import * as T from 'three'
import { createBMW } from './bmw.js'
import { angle, depots } from './atlas.js'

export const CAR_COLORS = [
  { name: 'BMW Blue', hex: '#235988' },
  { name: 'Crimson', hex: '#a82020' },
  { name: 'Emerald', hex: '#1d6b4b' },
  { name: 'Sunset Gold', hex: '#c78a1e' },
  { name: 'Obsidian', hex: '#1e2229' },
  { name: 'Pearl White', hex: '#d8dde3' },
  { name: 'Violet', hex: '#5f2d82' },
]

export const NEON_COLORS = [
  { name: 'Off', hex: '' },
  { name: 'Cyan', hex: '#00e5ff' },
  { name: 'Pink', hex: '#ff2a6d' },
  { name: 'Green', hex: '#39ff14' },
  { name: 'Purple', hex: '#bc13fe' },
]

export const EMOTES = {
  1: 'Race?',
  2: 'Follow me!',
  3: 'Wait up!',
  4: 'Nice drift!',
}

function makeNameTag(name, color) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, 512, 128)

  ctx.font = '700 40px Barlow, Segoe UI, sans-serif'
  const textWidth = Math.min(440, ctx.measureText(name).width)
  const boxW = textWidth + 56
  const boxX = (512 - boxW) / 2

  ctx.fillStyle = 'rgba(10, 16, 22, 0.78)'
  ctx.beginPath()
  ctx.roundRect(boxX, 24, boxW, 74, 18)
  ctx.fill()

  ctx.strokeStyle = color || '#6cccf6'
  ctx.lineWidth = 4
  ctx.stroke()

  ctx.fillStyle = '#f4f7fa'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, 256, 62, 430)

  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  const mat = new T.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false })
  const sprite = new T.Sprite(mat)
  sprite.scale.set(4.6, 1.15, 1)
  sprite.position.set(0, 2.35, 0)
  return { sprite, tex, mat }
}

function playHornBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = playHornBeep.ctx || (playHornBeep.ctx = new AudioCtx())
    if (ctx.state === 'suspended') ctx.resume()
    const now = ctx.currentTime
    for (const freq of [392, 493.88]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(freq, now)
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.exponentialRampToValueAtTime(0.07, now + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.3)
    }
  } catch {}
}

export function createMultiplayer({ scene, game, car, settings, notice, onChange, onWeather, onChat }) {
  let ws = null
  let status = 'disconnected' // disconnected | connecting | connected
  let roomCode = null
  let playerId = null
  let hostId = null
  let sendTimer = 0
  let pendingAction = null
  let ridingId = null
  let passengerInside = true
  let localCarIdle = 0
  let localCarDespawned = false
  let carSeq = 1
  let records = { topSpeed: null, bestDrift: null }
  let myBestSpeed = 0
  let driftScore = 0
  let myBestDrift = 0
  let race = null // { to, startAt, x, z, name, finished, finishMs }
  const passPos = new T.Vector3()
  const passLook = new T.Vector3()

  // 3D Finish Beacon for Street Race
  const beaconMat = new T.MeshBasicMaterial({ color: 0x39ff14, transparent: true, opacity: 0.42, side: T.DoubleSide, depthWrite: false })
  const beacon = new T.Mesh(new T.CylinderGeometry(3.2, 3.2, 60, 24, 1, true), beaconMat)
  beacon.visible = false
  scene.add(beacon)

  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem('meridian_mp') || '{}')
    } catch {
      return {}
    }
  })()

  let myName = String(saved.name || 'Driver-' + Math.floor(100 + Math.random() * 900)).slice(0, 18)
  let myColor = saved.color || CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)].hex
  let myPlate = String(saved.plate || 'TANU').slice(0, 8).toUpperCase() || 'TANU'
  let myNeon = typeof saved.neon === 'string' ? saved.neon : ''
  car.setColor(myColor)
  car.setPlate(myPlate)
  car.setNeon(myNeon)

  const remotes = new Map() // id -> { id, name, color, bmw, tag, cur, target, ready, idleTime }
  const parkedCars = new Map() // carId -> { id, x, y, z, yaw, color, bmw, createdAt }

  function saveProfile() {
    try {
      localStorage.setItem('meridian_mp', JSON.stringify({ name: myName, color: myColor, plate: myPlate, neon: myNeon }))
    } catch {}
  }

  function notifyChange() {
    if (onChange) onChange()
  }

  function spawnRemote(info) {
    if (remotes.has(info.id)) return
    const entry = {
      id: info.id,
      name: info.name || 'Driver',
      color: info.color || '#c9342b',
      plate: info.plate || 'TANU',
      neon: info.neon || '',
      bmw: null,
      tag: null,
      ready: false,
      idleTime: 0,
      cur: {
        x: info.state?.x ?? 16,
        y: info.state?.y ?? 0,
        z: info.state?.z ?? 1100,
        yaw: info.state?.yaw ?? Math.PI / 2,
        pitch: info.state?.pitch ?? 0,
        roll: info.state?.roll ?? 0,
        speed: info.state?.speed ?? 0,
        steer: info.state?.steer ?? 0,
        braking: !!info.state?.braking,
        lights: !!info.state?.lights,
        nitro: info.state?.nitro ?? 0,
        driving: info.state?.driving ?? true,
      },
      target: null,
    }
    entry.target = { ...entry.cur }
    remotes.set(info.id, entry)

    createBMW(scene).then((bmw) => {
      if (!remotes.has(info.id)) {
        scene.remove(bmw.root)
        return
      }
      bmw.setColor(entry.color)
      bmw.setPlate(entry.plate)
      bmw.setNeon(entry.neon)
      const tag = makeNameTag(entry.name, entry.color)
      bmw.root.add(tag.sprite)
      bmw.root.position.set(entry.cur.x, entry.cur.y, entry.cur.z)
      bmw.root.rotation.order = 'YXZ'
      bmw.root.rotation.set(entry.cur.pitch, entry.cur.yaw, entry.cur.roll)
      entry.bmw = bmw
      entry.tag = tag
      entry.ready = true
    }).catch(() => {})
  }

  function removeRemote(id) {
    if (ridingId === id) ridingId = null
    const entry = remotes.get(id)
    if (!entry) return
    if (entry.bmw) scene.remove(entry.bmw.root)
    if (entry.tag) {
      entry.tag.tex.dispose()
      entry.tag.mat.dispose()
    }
    remotes.delete(id)
  }

  function clearRemotes() {
    for (const id of [...remotes.keys()]) removeRemote(id)
  }

  function addParkedCar(info) {
    if (!info || !info.id || parkedCars.has(info.id)) return
    const item = {
      id: info.id,
      x: info.x || 0,
      y: info.y || 0,
      z: info.z || 0,
      yaw: info.yaw || 0,
      color: info.color || '#235988',
      bmw: null,
      createdAt: info.lastUsed || Date.now(),
    }
    parkedCars.set(info.id, item)
    createBMW(scene).then((bmw) => {
      if (!parkedCars.has(info.id)) {
        scene.remove(bmw.root)
        return
      }
      bmw.setColor(item.color)
      bmw.root.position.set(item.x, item.y, item.z)
      bmw.root.rotation.order = 'YXZ'
      bmw.root.rotation.set(0, item.yaw, 0)
      item.bmw = bmw
    }).catch(() => {})
  }

  function removeParkedCar(carId) {
    const item = parkedCars.get(carId)
    if (!item) return
    if (item.bmw) scene.remove(item.bmw.root)
    parkedCars.delete(carId)
  }

  function clearParkedCars() {
    for (const id of [...parkedCars.keys()]) removeParkedCar(id)
  }

  function spawnCar(world) {
    if (game.driving) {
      notice('Exit your current BMW first (Press F)')
      return false
    }
    if (!localCarDespawned) {
      const oldId = (playerId || 'loc') + '-c' + (carSeq++)
      const oldCar = {
        id: oldId,
        x: car.root.position.x,
        y: car.root.position.y,
        z: car.root.position.z,
        yaw: game.car.yaw,
        color: myColor,
        lastUsed: Date.now(),
      }
      addParkedCar(oldCar)
      send({ type: 'spawn_car', car: oldCar })
    }
    const w = game.walk
    const nx = w.x - 4.3 * Math.sin(w.yaw)
    const nz = w.z - 4.3 * Math.cos(w.yaw)
    const ny = world ? world.floor(nx, nz) : car.root.position.y
    Object.assign(game.car, { x: nx, z: nz, yaw: w.yaw, speed: 0, steer: 0, gas: 0, slip: 0, braking: false, engine: false })
    car.root.position.set(nx, ny, nz)
    car.root.rotation.set(0, w.yaw, 0)
    car.setColor(myColor)
    localCarDespawned = false
    localCarIdle = 0
    notice('Spawned new BMW M8 (Auto-despawns after 2m idle)')
    return true
  }

  function connect(onOpenAction = null) {
    if (onOpenAction) pendingAction = onOpenAction
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      if (ws.readyState === WebSocket.OPEN && pendingAction) {
        const fn = pendingAction
        pendingAction = null
        fn()
      }
      return
    }

    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://'
    status = 'connecting'
    notifyChange()

    try {
      ws = new WebSocket(proto + location.host)
    } catch {
      status = 'disconnected'
      notice('Online server unavailable')
      notifyChange()
      return
    }

    ws.onopen = () => {
      status = 'connected'
      if (pendingAction) {
        const fn = pendingAction
        pendingAction = null
        fn()
      }
      notifyChange()
    }

    ws.onmessage = (ev) => {
      let msg
      try {
        msg = JSON.parse(ev.data)
      } catch {
        return
      }
      if (msg.type === 'joined') {
        clearRemotes()
        clearParkedCars()
        roomCode = msg.code
        playerId = msg.id
        hostId = msg.hostId
        for (const p of msg.players || []) spawnRemote(p)
        for (const c of msg.parkedCars || []) addParkedCar(c)
        if (msg.records) records = msg.records
        if (typeof msg.weather === 'number' && msg.weather !== settings.weather && onWeather) {
          onWeather(msg.weather)
        }
        if (roomCode === 'PUBLIC') {
          notice('Connected to Global Server (' + ((msg.players?.length || 0) + 1) + ' online)')
        } else {
          notice('Room ' + roomCode + ' connected')
        }
        notifyChange()
      } else if (msg.type === 'left') {
        clearRemotes()
        roomCode = null
        playerId = null
        hostId = null
        notifyChange()
      } else if (msg.type === 'player_join') {
        spawnRemote(msg.player)
        notice((msg.player?.name || 'Friend') + ' joined!')
        notifyChange()
      } else if (msg.type === 'player_leave') {
        const old = remotes.get(msg.id)
        if (old) notice(old.name + ' left')
        removeRemote(msg.id)
        hostId = msg.hostId || hostId
        notifyChange()
      } else if (msg.type === 'state') {
        const entry = remotes.get(msg.id)
        if (entry && msg.state) {
          Object.assign(entry.target, msg.state)
        }
      } else if (msg.type === 'profile') {
        const entry = remotes.get(msg.id)
        if (entry) {
          entry.name = msg.name || entry.name
          entry.color = msg.color || entry.color
          if (typeof msg.plate === 'string') entry.plate = msg.plate
          if (typeof msg.neon === 'string') entry.neon = msg.neon
          if (entry.bmw) {
            entry.bmw.setColor(entry.color)
            entry.bmw.setPlate(entry.plate)
            entry.bmw.setNeon(entry.neon)
            if (entry.tag) {
              entry.bmw.root.remove(entry.tag.sprite)
              entry.tag.tex.dispose()
              entry.tag.mat.dispose()
            }
            entry.tag = makeNameTag(entry.name, entry.color)
            entry.bmw.root.add(entry.tag.sprite)
          }
          notifyChange()
        }
      } else if (msg.type === 'records') {
        if (msg.records) {
          records = msg.records
          notifyChange()
        }
      } else if (msg.type === 'race_start') {
        const d = depots[msg.to] || depots[0]
        race = { to: msg.to, name: d[0], x: d[1], z: d[2], startAt: msg.startAt, finished: false, finishMs: 0 }
        beacon.position.set(d[1], 30, d[2])
        beacon.visible = true
        notice((msg.starter || 'Friend') + ' started race to ' + d[0] + '!')
        notifyChange()
      } else if (msg.type === 'race_finish') {
        const sec = (msg.timeMs / 1000).toFixed(2)
        notice('#' + msg.place + ' ' + msg.name + ' finished in ' + sec + 's!')
        if (msg.id === playerId && race) {
          race.finished = true
          race.finishMs = msg.timeMs
          setTimeout(() => { if (race?.finished) { race = null; beacon.visible = false; notifyChange() } }, 8000)
        }
      } else if (msg.type === 'weather') {
        if (typeof msg.weather === 'number' && onWeather) {
          onWeather(msg.weather)
          notice((msg.by || 'Friend') + ' changed weather')
        }
      } else if (msg.type === 'chat') {
        if (onChat) onChat(msg.name, msg.text)
      } else if (msg.type === 'horn') {
        playHornBeep()
      } else if (msg.type === 'spawn_car') {
        addParkedCar(msg.car)
      } else if (msg.type === 'despawn_car') {
        removeParkedCar(msg.carId)
      } else if (msg.type === 'error') {
        notice(msg.message || 'Online error')
      }
    }

    ws.onclose = () => {
      status = 'disconnected'
      clearRemotes()
      const prevRoom = roomCode || 'PUBLIC'
      roomCode = null
      notifyChange()
      setTimeout(() => {
        if (status === 'disconnected') joinRoom(prevRoom)
      }, 2500)
    }

    ws.onerror = () => {
      status = 'disconnected'
      notifyChange()
    }
  }

  function nearestFriend(x, z, maxDist = 5.5) {
    let best = null
    let bestD2 = maxDist * maxDist
    for (const entry of remotes.values()) {
      if (!entry.ready || !entry.bmw) continue
      const dx = entry.cur.x - x
      const dz = entry.cur.z - z
      const d2 = dx * dx + dz * dz
      if (d2 < bestD2) {
        bestD2 = d2
        best = entry
      }
    }
    return best
  }

  function startRiding(id) {
    const entry = remotes.get(id)
    if (!entry) return false
    ridingId = id
    passengerInside = true
    notice('Riding with ' + entry.name + ' (Press E to exit, C for camera)')
    notifyChange()
    return true
  }

  function stopRiding(walk) {
    const entry = ridingId ? remotes.get(ridingId) : null
    if (entry && walk) {
      const s = Math.sin(entry.cur.yaw)
      const c = Math.cos(entry.cur.yaw)
      walk.x = entry.cur.x + 2.2 * c
      walk.z = entry.cur.z - 2.2 * s
      walk.yaw = entry.cur.yaw
      walk.pitch = -0.1
      walk.speed = 0
    }
    ridingId = null
    if (entry) notice("Exited " + entry.name + "'s BMW")
    notifyChange()
  }

  function togglePassengerView() {
    if (!ridingId) return
    passengerInside = !passengerInside
  }

  function posePassenger(camera, walk) {
    if (!ridingId) return false
    const entry = remotes.get(ridingId)
    if (!entry || !entry.ready || !entry.bmw) return false
    const c = entry.cur
    walk.x = c.x
    walk.z = c.z
    entry.bmw.root.updateMatrixWorld(true)
    if (passengerInside) {
      // Front passenger seat (+0.395 right of center, matching driver eye at -0.395)
      passPos.set(0.395, 1.044, 0.205).applyMatrix4(entry.bmw.root.matrixWorld)
      passLook.set(0.395, 1.01, 25).applyMatrix4(entry.bmw.root.matrixWorld)
      camera.position.copy(passPos)
      camera.lookAt(passLook)
      if (camera.fov !== 64 || camera.near !== 0.041) {
        camera.near = 0.041
        camera.fov = 64
        camera.updateProjectionMatrix()
      }
    } else {
      const dist = 6.5
      camera.position.set(
        c.x - dist * Math.sin(c.yaw),
        c.y + 2.25,
        c.z - dist * Math.cos(c.yaw)
      )
      passLook.set(c.x + 2.2 * Math.sin(c.yaw), c.y + 1.05, c.z + 2.2 * Math.cos(c.yaw))
      camera.lookAt(passLook)
      if (camera.fov !== 55 || camera.near !== 0.155) {
        camera.near = 0.155
        camera.fov = 55
        camera.updateProjectionMatrix()
      }
    }
    camera.updateMatrixWorld(true)
    return true
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj))
    }
  }

  function createRoom() {
    connect(() => send({ type: 'create', name: myName, color: myColor, weather: settings.weather }))
  }

  function joinRoom(code) {
    const clean = String(code || '').trim().toUpperCase()
    if (!clean) {
      notice('Enter a room code')
      return
    }
    connect(() => send({ type: 'join', code: clean, name: myName, color: myColor, plate: myPlate, neon: myNeon }))
  }

  function leaveRoom() {
    send({ type: 'leave' })
    clearRemotes()
    roomCode = null
    notifyChange()
  }

  function setProfile(name, color, plate, neon) {
    if (typeof name === 'string' && name.trim()) myName = name.trim().slice(0, 18)
    if (typeof color === 'string') {
      myColor = color
      car.setColor(myColor)
    }
    if (typeof plate === 'string') {
      myPlate = plate.trim().toUpperCase().slice(0, 8) || 'TANU'
      car.setPlate(myPlate)
    }
    if (typeof neon === 'string') {
      myNeon = neon
      car.setNeon(myNeon)
    }
    saveProfile()
    send({ type: 'profile', name: myName, color: myColor, plate: myPlate, neon: myNeon })
    notifyChange()
  }

  function toggleNeon() {
    if (myNeon) {
      setProfile(null, null, null, '')
      notice('Underglow Neon: OFF')
    } else {
      setProfile(null, null, null, '#00e5ff')
      notice('Underglow Neon: ON')
    }
  }

  function teleportToFriend(id, world) {
    const entry = remotes.get(id)
    if (!entry) return false
    const c = entry.cur
    const tx = c.x - 7.5 * Math.sin(c.yaw)
    const tz = c.z - 7.5 * Math.cos(c.yaw)
    const ty = world ? world.floor(tx, tz) : c.y
    if (game.driving) {
      Object.assign(game.car, { x: tx, z: tz, yaw: c.yaw, speed: 0, steer: 0, gas: 0, slip: 0, braking: false })
      car.root.position.set(tx, ty, tz)
      car.root.rotation.set(0, c.yaw, 0)
    } else {
      game.walk.x = tx
      game.walk.z = tz
      game.walk.yaw = c.yaw
      Object.assign(game.car, { x: tx + 3.5 * Math.cos(c.yaw), z: tz - 3.5 * Math.sin(c.yaw), yaw: c.yaw, speed: 0 })
    }
    localCarDespawned = false
    localCarIdle = 0
    notice('Teleported to ' + entry.name)
    return true
  }

  function startRace(toIndex) {
    if (!roomCode) {
      notice('Connecting to server...')
      return
    }
    send({ type: 'race_start', to: toIndex })
  }

  function sendEmote(num) {
    const text = EMOTES[num]
    if (!text) return
    notice(myName + ': ' + text)
    if (roomCode) send({ type: 'chat', text })
  }

  function sendWeather(weatherIndex) {
    if (roomCode) send({ type: 'weather', weather: weatherIndex })
  }

  function sendChat(text) {
    if (roomCode && text.trim()) send({ type: 'chat', text: text.trim() })
  }

  function sendHorn() {
    playHornBeep()
    if (roomCode) send({ type: 'horn' })
  }

  function update(dt, time, night) {
    // Local parked car 2-minute idle auto-despawn
    if (game.driving) {
      localCarIdle = 0
      localCarDespawned = false
    } else if (!localCarDespawned) {
      localCarIdle += dt
      if (localCarIdle >= 120) {
        localCarDespawned = true
        notice('Parked BMW disappeared after 2 min idle (Press V to spawn)')
      }
    }

    // Local spawned parked cars 2-minute cleanup
    const nowMs = Date.now()
    for (const [cid, item] of parkedCars) {
      if (nowMs - item.createdAt >= 120000) {
        removeParkedCar(cid)
        send({ type: 'despawn_car', carId: cid })
      }
    }

    if (!roomCode) return

    // Speed & Drift record tracking
    if (game.driving) {
      const kmh = Math.abs(game.car.speed) * 3.6
      if (kmh > myBestSpeed + 3 && kmh > 40) {
        myBestSpeed = kmh
        if (!records.topSpeed || kmh > records.topSpeed.value) {
          send({ type: 'record', topSpeed: kmh })
        }
      }
      if (Math.abs(game.car.slip) > 0.18 && Math.abs(game.car.speed) > 8) {
        driftScore += Math.abs(game.car.slip) * Math.abs(game.car.speed) * dt * 12
      } else if (driftScore > 25) {
        if (driftScore > myBestDrift) {
          myBestDrift = driftScore
          if (!records.bestDrift || driftScore > records.bestDrift.value) {
            send({ type: 'record', bestDrift: driftScore })
          }
        }
        driftScore = 0
      } else {
        driftScore = Math.max(0, driftScore - dt * 30)
      }
    } else {
      driftScore = 0
    }

    // Street race finish check
    if (race && !race.finished && Date.now() >= race.startAt) {
      const px = game.driving ? game.car.x : game.walk.x
      const pz = game.driving ? game.car.z : game.walk.z
      if (Math.hypot(px - race.x, pz - race.z) < 24) {
        race.finished = true
        send({ type: 'race_finish' })
      }
    }

    // Broadcast local state at ~20 Hz
    sendTimer += dt
    if (sendTimer >= 0.05) {
      sendTimer = 0
      const p = car.root.position
      const r = car.root.rotation
      const c = game.car
      send({
        type: 'state',
        state: {
          x: +p.x.toFixed(3),
          y: +p.y.toFixed(3),
          z: +p.z.toFixed(3),
          yaw: +r.y.toFixed(4),
          pitch: +r.x.toFixed(4),
          roll: +r.z.toFixed(4),
          speed: +c.speed.toFixed(2),
          steer: +c.steer.toFixed(3),
          braking: !!c.braking,
          lights: c.lights ?? night > 0.22,
          nitro: +(c.nitroActive || 0).toFixed(2),
          driving: !!game.driving,
        },
      })
    }

    // Dead-reckoning + 60 FPS smooth interpolation for remote cars
    const k = 1 - Math.exp(-12 * dt)
    for (const entry of remotes.values()) {
      const c = entry.cur
      const t = entry.target
      if (t.driving && Math.abs(t.speed) > 0.2) {
        t.x += Math.sin(t.yaw) * t.speed * dt
        t.z += Math.cos(t.yaw) * t.speed * dt
      }
      c.x += (t.x - c.x) * k
      c.y += (t.y - c.y) * k
      c.z += (t.z - c.z) * k
      c.yaw += angle(c.yaw, t.yaw) * k
      c.pitch += (t.pitch - c.pitch) * k
      c.roll += (t.roll - c.roll) * k
      c.speed += (t.speed - c.speed) * k
      c.steer += (t.steer - c.steer) * k
      c.braking = t.braking
      c.lights = t.lights
      c.nitro = t.nitro

      if (entry.ready && entry.bmw) {
        const isPassenger = ridingId === entry.id
        const inUse = t.driving || isPassenger
        entry.idleTime = inUse ? 0 : entry.idleTime + dt
        entry.bmw.root.visible = entry.idleTime < 120
        if (entry.tag) entry.tag.sprite.visible = !isPassenger && entry.bmw.root.visible
        entry.bmw.root.position.set(c.x, c.y, c.z)
        entry.bmw.root.rotation.order = 'YXZ'
        entry.bmw.root.rotation.set(c.pitch, c.yaw, c.roll)
        entry.bmw.update(dt, {
          speed: c.speed,
          steer: c.steer,
          braking: c.braking,
          lights: c.lights,
          inside: isPassenger && passengerInside,
          time,
        })
      }
    }
  }

  // Auto-join the global server immediately when opening the link (or ?room=XXXX if specified)
  const urlRoom = new URLSearchParams(location.search).get('room')
  setTimeout(() => joinRoom(urlRoom || 'PUBLIC'), 300)

  return {
    createRoom,
    joinRoom,
    leaveRoom,
    setProfile,
    sendWeather,
    sendChat,
    sendHorn,
    update,
    nearestFriend,
    startRiding,
    stopRiding,
    togglePassengerView,
    posePassenger,
    spawnCar,
    toggleNeon,
    teleportToFriend,
    startRace,
    sendEmote,
    get localCarDespawned() { return localCarDespawned },
    get ridingId() { return ridingId },
    get ridingName() { return ridingId ? remotes.get(ridingId)?.name || 'Friend' : '' },
    get plate() { return myPlate },
    get neon() { return myNeon },
    get records() { return records },
    get driftScore() { return Math.round(driftScore) },
    get raceInfo() {
      if (!race) return null
      const now = Date.now()
      const px = game.driving ? game.car.x : game.walk.x
      const pz = game.driving ? game.car.z : game.walk.z
      const dist = Math.round(Math.hypot(px - race.x, pz - race.z))
      return { ...race, now, dist }
    },
    get status() { return status },
    get roomCode() { return roomCode },
    get playerId() { return playerId },
    get isHost() { return !!roomCode && hostId === playerId },
    get name() { return myName },
    get color() { return myColor },
    get players() {
      return [...remotes.values()].map((e) => ({
        id: e.id,
        name: e.name,
        color: e.color,
        x: e.cur.x,
        z: e.cur.z,
      }))
    },
  }
}
