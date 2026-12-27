import { driverCount } from './sculpt.js'
import { buildModel, meshKey, meshOrder } from './driver-model.js'
import { garageModel, buildShell } from './garage-model.js'

function send(key, mesh) {
  self.postMessage({ ...key, mesh }, [mesh.vertices.buffer])
}

function kart(job) {
  const { car, detail } = job
  try {
    send(job, detail === undefined ? garageModel(car) : buildShell(car, detail))
  } catch {
    self.postMessage(job)
  }
}

self.addEventListener('message', ({ data: first }) => {
  if (typeof first === 'object') return kart(first)
  for (const detail of meshOrder) for (let i = 0; i < driverCount; i++) {
    const skin = (first + i) % driverCount
    send({ key: meshKey(skin, detail) }, buildModel(skin, detail))
  }
  self.postMessage(null)
})
