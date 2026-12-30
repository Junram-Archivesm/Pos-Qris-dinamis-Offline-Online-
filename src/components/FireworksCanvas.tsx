import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';

/**
 * Kembang api 3D (Three.js): roket naik dari bawah, meledak menjadi bola
 * partikel bercahaya, lalu partikel jatuh dan memudar. Kamera bergerak pelan
 * (GSAP) dan intensitas peluncuran meningkat di 2,6 detik terakhir.
 */

const MAX_PARTICLES = 4200;
const MAX_ROCKETS = 26;

type Particle = {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  r: number;
  g: number;
  b: number;
  drag: number;
  gravity: number;
  twinkle: number;
  phase: number;
};

type Rocket = {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  power: number;
  trail: number;
  color: number[];
  accent: number[];
};

const PALETTE: number[][] = [
  [1, 0.3, 0.36],
  [1, 0.72, 0.24],
  [0.34, 0.8, 1],
  [0.42, 1, 0.6],
  [0.82, 0.48, 1],
  [1, 0.46, 0.8],
  [1, 0.94, 0.7],
  [0.56, 0.68, 1],
];

function makeParticle(): Particle {
  return {
    active: false,
    x: 0,
    y: -9999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 1,
    r: 1,
    g: 1,
    b: 1,
    drag: 0.975,
    gravity: 3.2,
    twinkle: 0,
    phase: 0,
  };
}

function makeRocket(): Rocket {
  return {
    active: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    fuse: 0,
    power: 1,
    trail: 0,
    color: PALETTE[0],
    accent: PALETTE[1],
  };
}

/** Tekstur bulatan cahaya lembut untuk tiap partikel kembang api. */
function makeGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.22, 'rgba(255,255,255,0.95)');
    gradient.addColorStop(0.5, 'rgba(255,255,255,0.38)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

export default function FireworksCanvas({ durationMs = 10000 }: { durationMs?: number }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const reduceMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduceMotion) {
      setFallback(true);
      return undefined;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallback(true);
      return undefined;
    }

    const width = Math.max(1, host.clientWidth || window.innerWidth);
    const height = Math.max(1, host.clientHeight || window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'ny-fx-canvas';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(58, width / height, 0.1, 220);
    camera.position.set(0, 5.5, 42);
    const lookAt = new THREE.Vector3(0, 7.5, 0);
    camera.lookAt(lookAt);

    const glow = makeGlowTexture();

    // Bintang latar tipis.
    const starCount = 420;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      starPositions[i * 3] = (Math.random() - 0.5) * 150;
      starPositions[i * 3 + 1] = -20 + Math.random() * 72;
      starPositions[i * 3 + 2] = -58 + Math.random() * 40;
      const tint = 0.55 + Math.random() * 0.45;
      starColors[i * 3] = tint * 0.85;
      starColors[i * 3 + 1] = tint * 0.9;
      starColors[i * 3 + 2] = tint;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    const starMaterial = new THREE.PointsMaterial({
      size: 0.55,
      map: glow,
      vertexColors: true,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      sizeAttenuation: true,
    });
    const stars = new THREE.Points(starGeometry, starMaterial);
    scene.add(stars);

    // Kolam partikel kembang api.
    const particles: Particle[] = Array.from({ length: MAX_PARTICLES }, makeParticle);
    const positions = new Float32Array(MAX_PARTICLES * 3);
    const colors = new Float32Array(MAX_PARTICLES * 3);
    for (let i = 0; i < MAX_PARTICLES; i += 1) positions[i * 3 + 1] = -9999;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size: 1.25,
      map: glow,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);

    const rockets: Rocket[] = Array.from({ length: MAX_ROCKETS }, makeRocket);
    let cursor = 0;

    const spawnParticle = (): Particle | null => {
      for (let i = 0; i < MAX_PARTICLES; i += 1) {
        const index = (cursor + i) % MAX_PARTICLES;
        if (!particles[index].active) {
          cursor = (index + 1) % MAX_PARTICLES;
          return particles[index];
        }
      }
      return null;
    };

    const emitSpark = (
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      color: number[],
      life: number,
      gravity: number,
      drag: number,
      twinkle = 0,
    ) => {
      const p = spawnParticle();
      if (!p) return;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.maxLife = life;
      p.life = life;
      p.r = color[0];
      p.g = color[1];
      p.b = color[2];
      p.drag = drag;
      p.gravity = gravity;
      p.twinkle = twinkle;
      p.phase = Math.random() * Math.PI * 2;
    };

    /** Ledakan bola + cincin + inti terang. */
    const explode = (x: number, y: number, z: number, power: number, base: number[], accent: number[]) => {
      const count = Math.round(88 + 46 * power);
      for (let i = 0; i < count; i += 1) {
        const theta = Math.random() * Math.PI * 2;
        const cosPhi = Math.random() * 2 - 1;
        const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
        const speed =
          (8.6 + Math.random() * 5.2) * power * (0.52 + 0.48 * Math.pow(Math.random(), 0.32));
        const color = Math.random() < 0.72 ? base : accent;
        emitSpark(
          x,
          y,
          z,
          sinPhi * Math.cos(theta) * speed,
          cosPhi * speed,
          sinPhi * Math.sin(theta) * speed * 0.55,
          color,
          1.1 + Math.random() * 0.95,
          3.4,
          0.972,
          2.4,
        );
      }
      // Cincin datar dengan orientasi acak.
      const nx = Math.random() - 0.5;
      const ny = Math.random() - 0.5;
      const nz = Math.random() - 0.5;
      const normal = new THREE.Vector3(nx, ny, nz).normalize();
      const u = new THREE.Vector3(1, 0, 0).cross(normal);
      if (u.lengthSq() < 0.01) u.set(0, 1, 0).cross(normal);
      u.normalize();
      const v = new THREE.Vector3().crossVectors(normal, u).normalize();
      const ringCount = 36;
      const ringSpeed = (10.4 + Math.random() * 1.6) * power;
      const ringColor = Math.random() < 0.5 ? accent : base;
      const tilt = normal.z * 0.8;
      for (let i = 0; i < ringCount; i += 1) {
        const angle = (i / ringCount) * Math.PI * 2;
        const dx = u.x * Math.cos(angle) + v.x * Math.sin(angle);
        const dy = u.y * Math.cos(angle) + v.y * Math.sin(angle);
        const dz = u.z * Math.cos(angle) + v.z * Math.sin(angle);
        emitSpark(
          x,
          y,
          z,
          dx * ringSpeed,
          dy * ringSpeed,
          dz * ringSpeed * 0.55 + tilt * 3,
          ringColor,
          1.0 + Math.random() * 0.35,
          2.6,
          0.978,
          1.6,
        );
      }
      // Kilau inti ledakan.
      for (let i = 0; i < 12; i += 1) {
        emitSpark(
          x,
          y,
          z,
          (Math.random() - 0.5) * 3.2,
          (Math.random() - 0.5) * 3.2,
          (Math.random() - 0.5) * 1.6,
          [1, 0.98, 0.9],
          0.26 + Math.random() * 0.16,
          0,
          0.94,
        );
      }
    };

    const launchRocket = () => {
      const r = rockets.find((item) => !item.active);
      if (!r) return;
      r.active = true;
      r.x = (Math.random() - 0.5) * 34;
      r.y = -15;
      r.z = -10 + Math.random() * 12;
      r.vx = (Math.random() - 0.5) * 4.4;
      r.vy = 20 + Math.random() * 6;
      r.vz = (Math.random() - 0.5) * 2.2;
      r.fuse = 0.88 + Math.random() * 0.5;
      r.power = 0.86 + Math.random() * 0.42;
      r.trail = 0;
      r.color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
      r.accent = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    };

    // Ledakan pembuka supaya layar langsung meriah.
    const seedBursts = () => {
      for (let i = 0; i < 4; i += 1) {
        const base = PALETTE[Math.floor(Math.random() * PALETTE.length)];
        const accent = PALETTE[Math.floor(Math.random() * PALETTE.length)];
        explode(
          -19 + Math.random() * 38,
          3 + Math.random() * 12,
          -9 + Math.random() * 9,
          0.92 + Math.random() * 0.34,
          base,
          accent,
        );
      }
      launchRocket();
      launchRocket();
    };

    // Ayunan kamera pelan selama pertunjukan (GSAP).
    const swayX = gsap.to(camera.position, {
      x: 4.6,
      duration: Math.max(2, durationMs / 2000),
      ease: 'sine.inOut',
      yoyo: true,
      repeat: 1,
    });
    const swayLook = gsap.to(lookAt, {
      y: 9.4,
      duration: Math.max(2, durationMs / 2000),
      ease: 'sine.inOut',
      yoyo: true,
      repeat: 1,
    });
    const twinkle = gsap.to(starMaterial, {
      opacity: 0.42,
      duration: 1.4,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });

    const resize = () => {
      const w = Math.max(1, host.clientWidth || window.innerWidth);
      const h = Math.max(1, host.clientHeight || window.innerHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', resize);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(host);
    }

    seedBursts();
    const startedAt = performance.now();
    let lastFrame = startedAt;
    let nextLaunch = startedAt + 120;
    let raf = 0;

    const animate = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrame) / 1000));
      lastFrame = nowMs;
      const elapsed = (nowMs - startedAt) / 1000;
      const total = durationMs / 1000;
      const time = elapsed;

      // Peluncuran roket: makin rapat saat mendekati akhir (finale).
      if (elapsed < total && nowMs >= nextLaunch) {
        launchRocket();
        const remaining = total - elapsed;
        const interval =
          remaining < 2.6 ? 0.115 + Math.random() * 0.08 : 0.24 + Math.random() * 0.2;
        nextLaunch = nowMs + interval * 1000;
      }

      // Update roket yang sedang naik.
      for (let i = 0; i < MAX_ROCKETS; i += 1) {
        const r = rockets[i];
        if (!r.active) continue;
        r.vy -= 8.5 * dt;
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.z += r.vz * dt;
        r.fuse -= dt;
        r.trail += dt;
        if (r.trail >= 0.018) {
          r.trail = 0;
          emitSpark(
            r.x + (Math.random() - 0.5) * 0.5,
            r.y + (Math.random() - 0.5) * 0.6,
            r.z + (Math.random() - 0.5) * 0.4,
            (Math.random() - 0.5) * 1.4 - r.vx * 0.1,
            -r.vy * 0.12 + (Math.random() - 0.5) * 1.2,
            (Math.random() - 0.5) * 0.9,
            Math.random() < 0.5 ? [1, 0.84, 0.5] : r.color,
            0.36 + Math.random() * 0.34,
            1.6,
            0.972,
          );
        }
        // Kepala roket terang.
        emitSpark(r.x, r.y, r.z, 0, 0.4, 0, [1, 0.97, 0.88], 0.12, 0, 0.9);
        if (r.fuse <= 0) {
          explode(r.x, r.y, r.z, r.power, r.color, r.accent);
          r.active = false;
        }
      }

      // Update seluruh partikel dan tulis ke buffer.
      for (let i = 0; i < MAX_PARTICLES; i += 1) {
        const p = particles[i];
        const offset = i * 3;
        if (!p.active) {
          if (positions[offset + 1] !== -9999) {
            positions[offset] = 0;
            positions[offset + 1] = -9999;
            positions[offset + 2] = 0;
            colors[offset] = 0;
            colors[offset + 1] = 0;
            colors[offset + 2] = 0;
          }
          continue;
        }
        p.life -= dt;
        if (p.life <= 0) {
          p.active = false;
          positions[offset] = 0;
          positions[offset + 1] = -9999;
          positions[offset + 2] = 0;
          colors[offset] = 0;
          colors[offset + 1] = 0;
          colors[offset + 2] = 0;
          continue;
        }
        const drag = Math.pow(p.drag, dt * 60);
        p.vx *= drag;
        p.vy = p.vy * drag - p.gravity * dt;
        p.vz *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        const ratio = Math.max(0, p.life / p.maxLife);
        let fade = Math.pow(ratio, 1.4);
        if (p.twinkle > 0) {
          fade *= 0.74 + 0.26 * Math.sin(p.phase + time * p.twinkle * 3.2);
        }
        positions[offset] = p.x;
        positions[offset + 1] = p.y;
        positions[offset + 2] = p.z;
        colors[offset] = p.r * fade;
        colors[offset + 1] = p.g * fade;
        colors[offset + 2] = p.b * fade;
      }

      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;

      camera.lookAt(lookAt);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      swiftCleanup();
    };

    function swiftCleanup() {
      window.removeEventListener('resize', resize);
      observer?.disconnect();
      swayX.kill();
      swayLook.kill();
      twinkle.kill();
      geometry.dispose();
      material.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
      glow.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host!.removeChild(renderer.domElement);
      }
    }
  }, [durationMs]);

  if (fallback) {
    return <div className="ny-fx-fallback" aria-hidden="true" />;
  }

  return <div className="ny-fx-host" ref={hostRef} aria-hidden="true" />;
}
