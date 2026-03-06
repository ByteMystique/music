import * as THREE from 'three';

/* ====================================================================
   Base Effect
   ==================================================================== */

class Effect {
    constructor(scene) {
        this.scene = scene;
        this.enabled = true;
    }
    update(/* audioData, dt */) { }
    reset() { }
    dispose() { }
}

/* ====================================================================
   BassPulse — Glowing sphere that scales / pulses with bass energy
   ==================================================================== */

export class BassPulse extends Effect {
    constructor(scene) {
        super(scene);

        // Inner sphere
        const geo = new THREE.IcosahedronGeometry(1, 4);
        const mat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(0.2, 0.0, 1.0),
            transparent: true,
            opacity: 0.35,
            wireframe: true,
        });
        this.mesh = new THREE.Mesh(geo, mat);
        this.mesh.position.set(0, 0, -5);
        this.scene.add(this.mesh);

        // Outer glow sphere
        const glowGeo = new THREE.IcosahedronGeometry(1.3, 3);
        const glowMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(0.4, 0.0, 1.0),
            transparent: true,
            opacity: 0.12,
            side: THREE.BackSide,
        });
        this.glow = new THREE.Mesh(glowGeo, glowMat);
        this.glow.position.copy(this.mesh.position);
        this.scene.add(this.glow);

        this._baseScale = 0.6;
        this._currentScale = this._baseScale;
    }

    update(audioData, dt) {
        if (!this.enabled) {
            this.mesh.visible = false;
            this.glow.visible = false;
            return;
        }
        this.mesh.visible = true;
        this.glow.visible = true;

        const bass = audioData.bass;

        // Target scale based on bass
        const target = this._baseScale + bass * 2.8;
        this._currentScale += (target - this._currentScale) * 0.18;

        const s = this._currentScale;
        this.mesh.scale.set(s, s, s);
        this.glow.scale.set(s * 1.35, s * 1.35, s * 1.35);

        // Rotate slowly
        this.mesh.rotation.y += dt * 0.4;
        this.mesh.rotation.x += dt * 0.15;

        // Color shift based on bass intensity
        const hue = 0.7 - bass * 0.25;
        this.mesh.material.color.setHSL(hue, 1.0, 0.5);
        this.glow.material.color.setHSL(hue, 0.8, 0.4);

        // Opacity
        this.mesh.material.opacity = 0.25 + bass * 0.5;
        this.glow.material.opacity = 0.06 + bass * 0.2;
    }

    dispose() {
        this.scene.remove(this.mesh);
        this.scene.remove(this.glow);
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.glow.geometry.dispose();
        this.glow.material.dispose();
    }
}

/* ====================================================================
   HighPitchSparks — Particle system driven by high-frequency energy
   ==================================================================== */

export class HighPitchSparks extends Effect {
    constructor(scene) {
        super(scene);

        this.maxParticles = 1200;
        this.positions = new Float32Array(this.maxParticles * 3);
        this.velocities = new Float32Array(this.maxParticles * 3);
        this.lifetimes = new Float32Array(this.maxParticles);
        this.sizes = new Float32Array(this.maxParticles);
        this.alphas = new Float32Array(this.maxParticles);

        // Initialise all particles as "dead"
        this.lifetimes.fill(0);

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
        geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));

        const vertexShader = `
      attribute float size;
      attribute float alpha;
      varying float vAlpha;
      void main() {
        vAlpha = alpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * (350.0 / -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `;
        const fragmentShader = `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = 1.0 - smoothstep(0.0, 0.45, d);
        gl_FragColor = vec4(1.0, 0.85, 0.3, vAlpha * glow * 1.5);
      }
    `;

        this.material = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });

        this.points = new THREE.Points(geo, this.material);
        this.scene.add(this.points);

        this._spawnAccum = 0;
    }

    update(audioData, dt) {
        if (!this.enabled) {
            this.points.visible = false;
            return;
        }
        this.points.visible = true;

        const high = audioData.high;

        // Spawn new particles proportional to high energy
        this._spawnAccum += high * 30;
        while (this._spawnAccum >= 1) {
            this._spawnAccum -= 1;
            this._emit(high);
        }

        // Update existing particles
        for (let i = 0; i < this.maxParticles; i++) {
            if (this.lifetimes[i] <= 0) continue;

            this.lifetimes[i] -= dt;

            const i3 = i * 3;
            this.positions[i3] += this.velocities[i3] * dt;
            this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
            this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;

            // Gravity
            this.velocities[i3 + 1] -= 1.8 * dt;

            // Fade
            const lifeRatio = Math.max(0, this.lifetimes[i] / 1.5);
            this.alphas[i] = lifeRatio * 1.0;
            this.sizes[i] = 0.5 + lifeRatio * 0.8;

            if (this.lifetimes[i] <= 0) {
                this.alphas[i] = 0;
            }
        }

        this.points.geometry.attributes.position.needsUpdate = true;
        this.points.geometry.attributes.size.needsUpdate = true;
        this.points.geometry.attributes.alpha.needsUpdate = true;
    }

    _emit(intensity) {
        // Find a dead particle slot
        for (let i = 0; i < this.maxParticles; i++) {
            if (this.lifetimes[i] <= 0) {
                const i3 = i * 3;
                // Spawn near centre
                this.positions[i3] = (Math.random() - 0.5) * 0.6;
                this.positions[i3 + 1] = (Math.random() - 0.5) * 0.6;
                this.positions[i3 + 2] = -5 + (Math.random() - 0.5) * 0.6;

                const speed = 3 + intensity * 7;
                const theta = Math.random() * Math.PI * 2;
                const phi = Math.random() * Math.PI;
                this.velocities[i3] = Math.sin(phi) * Math.cos(theta) * speed;
                this.velocities[i3 + 1] = Math.cos(phi) * speed * 0.8 + 2.0;
                this.velocities[i3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;

                this.lifetimes[i] = 1.0 + Math.random() * 0.8;
                this.sizes[i] = 0.7 + Math.random() * 0.6;
                this.alphas[i] = 1.0;
                return;
            }
        }
    }

    dispose() {
        this.scene.remove(this.points);
        this.points.geometry.dispose();
        this.material.dispose();
    }
}

/* ====================================================================
   BeatRing — Expanding torus ring that spawns on each beat
   ==================================================================== */

export class BeatRing extends Effect {
    constructor(scene) {
        super(scene);
        this.rings = []; // { mesh, age, maxAge }
        this._pool = [];
    }

    update(audioData, dt) {
        if (!this.enabled) {
            this.rings.forEach((r) => (r.mesh.visible = false));
            return;
        }

        // Spawn on beat
        if (audioData.beat) {
            this._spawn(audioData.bass);
        }

        // Update active rings
        for (let i = this.rings.length - 1; i >= 0; i--) {
            const ring = this.rings[i];
            ring.age += dt;

            const progress = ring.age / ring.maxAge;
            if (progress >= 1) {
                ring.mesh.visible = false;
                this._pool.push(ring);
                this.rings.splice(i, 1);
                continue;
            }

            ring.mesh.visible = true;

            // Expand outward
            const scale = 0.5 + progress * 5;
            ring.mesh.scale.set(scale, scale, scale);

            // Fade out
            ring.mesh.material.opacity = (1 - progress) * 0.8;

            // Slight rotation for visual interest
            ring.mesh.rotation.x += dt * 0.5;
            ring.mesh.rotation.z += dt * 0.3;
        }
    }

    _spawn(intensity) {
        let ring;

        if (this._pool.length > 0) {
            ring = this._pool.pop();
            ring.age = 0;
        } else {
            const geo = new THREE.TorusGeometry(1, 0.07, 16, 100);
            const hue = 0.5 + Math.random() * 0.3;
            const mat = new THREE.MeshBasicMaterial({
                color: new THREE.Color().setHSL(hue, 1, 0.6),
                transparent: true,
                opacity: 0.6,
                side: THREE.DoubleSide,
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.set(0, 0, -5);
            this.scene.add(mesh);
            ring = { mesh, age: 0, maxAge: 1.5 };
        }

        ring.maxAge = 1.5 + intensity * 1.0;
        ring.age = 0;
        ring.mesh.scale.set(0.3, 0.3, 0.3);

        // Randomise colour per beat
        const hue = Math.random();
        ring.mesh.material.color.setHSL(hue, 1.0, 0.55);
        ring.mesh.material.opacity = 0.6;
        ring.mesh.visible = true;

        // Random tilt
        ring.mesh.rotation.set(
            Math.random() * Math.PI,
            Math.random() * Math.PI,
            0
        );

        this.rings.push(ring);
    }

    dispose() {
        [...this.rings, ...this._pool].forEach((r) => {
            this.scene.remove(r.mesh);
            r.mesh.geometry.dispose();
            r.mesh.material.dispose();
        });
        this.rings = [];
        this._pool = [];
    }
}
