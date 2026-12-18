import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

function ThreeHorse() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: false,
        powerPreference: 'low-power',
      })
    } catch (error) {
      console.warn('TROJAN horse WebGL is unavailable; using the static artwork.', error)
      return
    }

    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-1.6, 1.6, 1.6, -1.6, 0.1, 10)
    camera.position.z = 5
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace

    let disposed = false
    let frameId = 0
    let lastFrame = 0
    let visible = document.visibilityState === 'visible'
    let updateScene = (_time: number) => {}
    const resources: { dispose: () => void }[] = []
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect()
      if (width > 0 && height > 0) renderer.setSize(width, height, false)
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)

    const animate = (time: number) => {
      frameId = window.requestAnimationFrame(animate)
      if (!visible || time - lastFrame < 33) return
      lastFrame = time
      updateScene(time)
      renderer.render(scene, camera)
    }
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && document.visibilityState === 'visible'
    })
    intersectionObserver.observe(canvas)
    const onVisibilityChange = () => {
      visible = document.visibilityState === 'visible'
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    const loader = new THREE.TextureLoader()
    Promise.all([
      loader.loadAsync('/assets/trojan-silhouette.png'),
      loader.loadAsync('/assets/trojan-mane.png'),
    ]).then(([horseTexture, maneTexture]) => {
      if (disposed) {
        horseTexture.dispose()
        maneTexture.dispose()
        return
      }

      resources.push(horseTexture, maneTexture)
      const glowMaterial = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: 'varying vec2 vUv; uniform float uTime; void main(){vec2 p=(vUv-0.5)*2.0;float r=dot(p,p);float pulse=0.78+0.12*sin(uTime*1.2);float a=exp(-r*3.1)*pulse;gl_FragColor=vec4(0.94,0.04,0.12,a*0.42);}',
      })
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 3.1), glowMaterial)
      glow.position.z = -0.2
      scene.add(glow)
      resources.push(glow.geometry, glowMaterial)

      const horse = new THREE.Mesh(
        new THREE.PlaneGeometry(2.85, 2.85),
        new THREE.MeshBasicMaterial({ map: horseTexture, color: 0xffcbd0, transparent: true, opacity: 0.88, depthWrite: false }),
      )
      horse.position.z = 0
      scene.add(horse)
      resources.push(horse.geometry, horse.material)

      const mane = new THREE.Mesh(
        new THREE.PlaneGeometry(2.85, 2.85),
        new THREE.MeshBasicMaterial({ map: maneTexture, color: 0xffd9dc, transparent: true, depthWrite: false }),
      )
      mane.position.z = 0.1
      scene.add(mane)
      resources.push(mane.geometry, mane.material)

      const particleCount = 34
      const positions = new Float32Array(particleCount * 3)
      const phases = new Float32Array(particleCount)
      for (let index = 0; index < particleCount; index += 1) {
        positions[index * 3] = 0.12 + Math.random() * 0.95
        positions[index * 3 + 1] = -0.55 + Math.random() * 1.15
        positions[index * 3 + 2] = 0.2
        phases[index] = Math.random() * 3.2
      }
      const particleGeometry = new THREE.BufferGeometry()
      particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      particleGeometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
      const particleMaterial = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 } },
        vertexShader: 'attribute float aPhase;uniform float uTime;varying float vAlpha;void main(){float t=mod(uTime+aPhase,3.2);vec3 p=position;p.y+=t*0.17;p.x+=sin(uTime+aPhase)*0.06;vec4 mv=modelViewMatrix*vec4(p,1.0);gl_Position=projectionMatrix*mv;gl_PointSize=2.2+sin(t*0.98)*1.2;vAlpha=sin(t/3.2*3.14159)*0.82;}',
        fragmentShader: 'varying float vAlpha;void main(){float d=length(gl_PointCoord-0.5);float a=(1.0-smoothstep(0.18,0.5,d))*vAlpha;gl_FragColor=vec4(1.0,0.25,0.32,a);}',
      })
      const particles = new THREE.Points(particleGeometry, particleMaterial)
      scene.add(particles)
      resources.push(particleGeometry, particleMaterial)

      updateScene = (time: number) => {
        const seconds = time * 0.001
        glowMaterial.uniforms.uTime.value = seconds
        particleMaterial.uniforms.uTime.value = seconds
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        renderer.render(scene, camera)
      } else {
        frameId = window.requestAnimationFrame(animate)
      }
      setReady(true)
    }).catch((error: unknown) => {
      if (!disposed) console.warn('TROJAN horse textures could not be loaded; using the static artwork.', error)
    })

    resize()
    return () => {
      disposed = true
      window.cancelAnimationFrame(frameId)
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      resources.forEach(resource => resource.dispose())
      renderer.dispose()
    }
  }, [])

  return <canvas ref={canvasRef} className={ready ? 'horse-webgl ready' : 'horse-webgl'} aria-hidden="true"/>
}

export default ThreeHorse
