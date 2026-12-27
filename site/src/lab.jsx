import { render } from "@solidjs/web"
import { createSignal, onCleanup, Errored, Show } from "solid-js"
import { useThree, useFrame, T } from "solid-tiga"
import { siteCanvas } from "./surface.mjs"
import { useUniform } from "solid-tiga/tsl"
import { color, mix } from "three/tsl"
import { MeshBasicNodeMaterial } from "three/webgpu"
import { Particles } from "./particles.jsx"

export async function start(lab) {
  const Canvas = await siteCanvas()
  const name = lab.dataset.demo
  const trigger = lab.querySelector("#trigger")
  const backend = lab.querySelector("#backend")
  const status = lab.querySelector("#status")
  const count = lab.querySelector("#frames")
  const slider = lab.querySelector("input")
  const isCompute = name === "compute"
  const isUniform = name === "uniform"
  const initial = slider ? slider.valueAsNumber : 0
  const [value, setValue] = createSignal(initial)
  const [playing, setPlaying] = createSignal(false)
  const [gpu, setGpu] = createSignal(false)
  const [visible, setVisible] = createSignal(true)
  let disposedGeometry = 0
  let disposedMaterial = 0
  function reportDisposal() {
    status.textContent = `Disposed · Geometry ${disposedGeometry} · Material ${disposedMaterial}`
  }
  function watchGeometry(node) {
    node.object.addEventListener("dispose", () => {
      disposedGeometry++
      reportDisposal()
    })
  }
  function watchMaterial(node) {
    node.object.addEventListener("dispose", () => {
      disposedMaterial++
      reportDisposal()
    })
  }
  if (trigger) trigger.disabled = true

  function update(v) {
    setValue(v)
    if (slider) lab.querySelector("#current").value = v.toFixed(2)
    status.textContent =
      (isUniform ? "heat" : name === "first" ? "x" : "lift") + " = " + v.toFixed(2)
  }
  function move() {
    update(value() === 0 ? 1 : 0)
  }
  function play(on) {
    setPlaying(on)
    trigger.textContent = on ? "Pause" : isCompute ? "Start" : value() >= 1.5 ? "Replay" : "Run"
  }
  if (name === "disposal") reportDisposal()
  else if (!isCompute)
    status.textContent =
      (isUniform ? "heat" : name === "first" ? "x" : "lift") + " = " + initial.toFixed(2)
  slider?.addEventListener("input", () => update(slider.valueAsNumber))
  trigger?.addEventListener("click", () => {
    if (name === "first") move()
    else if (name === "disposal") {
      const hide = visible()
      setVisible(!hide)
      trigger.textContent = hide ? "Add slab" : "Remove slab"
    } else if (name === "signals") update(slider.valueAsNumber)
    else {
      if (value() >= 1.5) update(0)
      play(!playing())
    }
  })
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && playing()) play(false)
  })

  function Material() {
    const level = useUniform(value, { name: "heat" })
    const surface = mix(color("#0d4f7c"), color("#ffae52"), level)
    return <T is={MeshBasicNodeMaterial} colorNode={surface} />
  }
  function Slabs() {
    if (name === "frames") {
      useFrame(
        ({ delta }) => {
          const y = Math.min(1.5, value() + delta)
          update(y)
          if (y >= 1.5) play(false)
        },
        { running: playing },
      )
    }
    if (name === "first") {
      return (
        <mesh position={[value(), 0, 0]} rotation={[0.36, -0.55, 0]} onClick={move}>
          <boxGeometry args={[1.84, 1.84, 1.84]} />
          <meshStandardMaterial color="#74bfe8" />
        </mesh>
      )
    }
    return (
      <group rotation={[0.44, -0.6, 0]} position={[0, -0.44, 0]}>
        <mesh position={[-1.6, 0, 0]}>
          <boxGeometry args={[1, 2, 0.6]} />
          <meshStandardMaterial color="#abc4d7" />
        </mesh>
        <mesh>
          <boxGeometry args={[1, 2, 0.6]} />
          <meshStandardMaterial color="#abc4d7" />
        </mesh>
        {name === "disposal" ? (
          <Show when={visible()}>
            <mesh position={[1.6, 0.5, 0]}>
              <boxGeometry ref={watchGeometry} args={[1, 2, 0.6]} />
              <meshStandardMaterial ref={watchMaterial} color="#2387bc" />
            </mesh>
          </Show>
        ) : (
          <mesh position={[1.6, isUniform ? 0.55 : value(), 0]}>
            <boxGeometry args={[1, 2, 0.6]} />
            {isUniform ? <Material /> : <meshStandardMaterial color="#2387bc" />}
          </mesh>
        )}
      </group>
    )
  }
  function Scene() {
    const three = useThree()
    onCleanup(
      three.loop.trace((record) => {
        count.textContent = "Frame " + record.frame
        if (isCompute && three.backend === "webgpu") {
          status.textContent =
            Math.round(three.renderer.info.memory.storageAttributesSize / 1024) + " KiB on GPU"
        }
      }),
    )
    if (isCompute)
      return (
        <Show when={gpu()}>
          <Particles playing={playing} />
        </Show>
      )
    return (
      <>
        <ambientLight intensity={1.2} />
        <directionalLight intensity={2.6} position={[4, 6, 3]} />
        <Slabs />
      </>
    )
  }
  function ready({ backend: kind }) {
    const unavailable = isCompute && kind !== "webgpu"
    if (trigger) trigger.disabled = unavailable
    backend.textContent = kind === "webgpu" ? "WebGPU" : "WebGL 2"
    if (unavailable) {
      status.textContent = "Compute needs WebGPU. See TIGA_E024 below."
      lab.querySelector("#viewport").hidden = true
    } else if (isCompute) setGpu(true)
  }
  function fail(error) {
    backend.textContent = String(error())
    if (trigger) trigger.disabled = true
    return null
  }
  render(
    () => (
      <Errored fallback={fail}>
        <Canvas
          fallback="webgl2"
          flat
          camera={{ position: [0, 0, 7.8], fov: 43 }}
          onCreated={ready}
        >
          <Scene />
        </Canvas>
      </Errored>
    ),
    lab.querySelector("#viewport"),
  )
}
