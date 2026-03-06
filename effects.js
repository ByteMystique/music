/* ====================================================================
   A-Frame Visual Effects — Part 1
   Components: audio-driver, bass-pulse, high-sparks, beat-ring

   These are registered as A-Frame components so they participate in
   the WebXR render loop and work automatically in VR / AR mode.
   Audio data is shared via window.audioData (written by audio-driver).
   ==================================================================== */

(function () {
    'use strict';
    var THREE = AFRAME.THREE;

    /* ---- Shared audio data ---- */
    window.audioData = { bass: 0, mid: 0, high: 0, beat: false, frequency: null };

    /* ================================================================
       audio-driver
       Attach to <a-scene>. Reads from window.audioEngine (set by app.js)
       and writes to window.audioData every frame.
       ================================================================ */
    AFRAME.registerComponent('audio-driver', {
        tick: function () {
            var engine = window.audioEngine;
            if (!engine) return;
            engine.update();
            window.audioData.bass = engine.getBassEnergy();
            window.audioData.mid = engine.getMidEnergy();
            window.audioData.high = engine.getHighEnergy();
            window.audioData.beat = engine.getBeatDetected();
            window.audioData.frequency = engine.getFrequencyData();
        }
    });

    /* ================================================================
       bass-pulse — Glowing wireframe icosahedron that scales with bass
       ================================================================ */
    AFRAME.registerComponent('bass-pulse', {
        schema: {
            enabled: { type: 'boolean', default: true }
        },

        init: function () {
            // Inner wireframe sphere
            var geo = new THREE.IcosahedronGeometry(1, 4);
            var mat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(0.2, 0.0, 1.0),
                transparent: true,
                opacity: 0.35,
                wireframe: true
            });
            this.mesh = new THREE.Mesh(geo, mat);
            this.el.object3D.add(this.mesh);

            // Outer glow shell
            var glowGeo = new THREE.IcosahedronGeometry(1.3, 3);
            var glowMat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(0.4, 0.0, 1.0),
                transparent: true,
                opacity: 0.12,
                side: THREE.BackSide
            });
            this.glow = new THREE.Mesh(glowGeo, glowMat);
            this.el.object3D.add(this.glow);

            this._baseScale = 0.6;
            this._currentScale = this._baseScale;
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            if (!this.data.enabled) {
                this.mesh.visible = false;
                this.glow.visible = false;
                return;
            }
            this.mesh.visible = true;
            this.glow.visible = true;

            var bass = window.audioData.bass;

            // Smooth towards target scale
            var target = this._baseScale + bass * 2.8;
            this._currentScale += (target - this._currentScale) * 0.18;

            var s = this._currentScale;
            this.mesh.scale.set(s, s, s);
            this.glow.scale.set(s * 1.35, s * 1.35, s * 1.35);

            // Slow rotation
            this.mesh.rotation.y += dt * 0.4;
            this.mesh.rotation.x += dt * 0.15;

            // Colour shift with bass intensity
            var hue = 0.7 - bass * 0.25;
            this.mesh.material.color.setHSL(hue, 1.0, 0.5);
            this.glow.material.color.setHSL(hue, 0.8, 0.4);

            // Opacity
            this.mesh.material.opacity = 0.25 + bass * 0.5;
            this.glow.material.opacity = 0.06 + bass * 0.2;
        },

        remove: function () {
            this.el.object3D.remove(this.mesh);
            this.el.object3D.remove(this.glow);
            this.mesh.geometry.dispose();
            this.mesh.material.dispose();
            this.glow.geometry.dispose();
            this.glow.material.dispose();
        }
    });

    /* ================================================================
       high-sparks — Particle system driven by high-frequency energy
       ================================================================ */
    AFRAME.registerComponent('high-sparks', {
        schema: {
            enabled: { type: 'boolean', default: true }
        },

        init: function () {
            this.maxParticles = 1200;
            this.positions = new Float32Array(this.maxParticles * 3);
            this.velocities = new Float32Array(this.maxParticles * 3);
            this.lifetimes = new Float32Array(this.maxParticles);
            this.sizes = new Float32Array(this.maxParticles);
            this.alphas = new Float32Array(this.maxParticles);

            // All particles start dead
            this.lifetimes.fill(0);

            var geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
            geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
            geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));

            var vertexShader = [
                'attribute float size;',
                'attribute float alpha;',
                'varying float vAlpha;',
                'void main() {',
                '  vAlpha = alpha;',
                '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
                '  gl_PointSize = size * (350.0 / -mvPosition.z);',
                '  gl_Position = projectionMatrix * mvPosition;',
                '}'
            ].join('\n');

            var fragmentShader = [
                'varying float vAlpha;',
                'void main() {',
                '  float d = length(gl_PointCoord - vec2(0.5));',
                '  if (d > 0.5) discard;',
                '  float glow = 1.0 - smoothstep(0.0, 0.45, d);',
                '  gl_FragColor = vec4(1.0, 0.85, 0.3, vAlpha * glow * 1.5);',
                '}'
            ].join('\n');

            this.material = new THREE.ShaderMaterial({
                vertexShader: vertexShader,
                fragmentShader: fragmentShader,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            });

            this.points = new THREE.Points(geo, this.material);
            this.el.object3D.add(this.points);

            this._spawnAccum = 0;
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            if (!this.data.enabled) {
                this.points.visible = false;
                return;
            }
            this.points.visible = true;

            var high = window.audioData.high;

            // Spawn new particles proportional to high-freq energy
            this._spawnAccum += high * 30;
            while (this._spawnAccum >= 1) {
                this._spawnAccum -= 1;
                this._emit(high);
            }

            // Update existing particles
            for (var i = 0; i < this.maxParticles; i++) {
                if (this.lifetimes[i] <= 0) continue;

                this.lifetimes[i] -= dt;

                var i3 = i * 3;
                this.positions[i3] += this.velocities[i3] * dt;
                this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
                this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;

                // Gravity
                this.velocities[i3 + 1] -= 1.8 * dt;

                // Hand / cursor attraction (velocity-based)
                var hp = window.handPositions;
                if (hp) {
                    var attractors = [];
                    if (hp.left) attractors.push(hp.left);
                    if (hp.right) attractors.push(hp.right);
                    if (hp.cursor) attractors.push(hp.cursor);
                    var localHand = new THREE.Vector3();
                    for (var h = 0; h < attractors.length; h++) {
                        localHand.copy(attractors[h]);
                        this.el.object3D.worldToLocal(localHand);
                        var dx = localHand.x - this.positions[i3];
                        var dy = localHand.y - this.positions[i3 + 1];
                        var dz = localHand.z - this.positions[i3 + 2];
                        var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                        if (dist < 2.5 && dist > 0.1) {
                            var force = 4.0 / (dist * dist);
                            force = Math.min(force, 6.0);
                            this.velocities[i3]     += (dx / dist) * force * dt;
                            this.velocities[i3 + 1] += (dy / dist) * force * dt;
                            this.velocities[i3 + 2] += (dz / dist) * force * dt;
                        }
                    }
                }

                // Fade out
                var lifeRatio = Math.max(0, this.lifetimes[i] / 1.5);
                this.alphas[i] = lifeRatio;
                this.sizes[i] = 0.5 + lifeRatio * 0.8;

                if (this.lifetimes[i] <= 0) {
                    this.alphas[i] = 0;
                }
            }

            this.points.geometry.attributes.position.needsUpdate = true;
            this.points.geometry.attributes.size.needsUpdate = true;
            this.points.geometry.attributes.alpha.needsUpdate = true;
        },

        _emit: function (intensity) {
            for (var i = 0; i < this.maxParticles; i++) {
                if (this.lifetimes[i] <= 0) {
                    var i3 = i * 3;

                    // Spawn near entity origin
                    this.positions[i3] = (Math.random() - 0.5) * 0.6;
                    this.positions[i3 + 1] = (Math.random() - 0.5) * 0.6;
                    this.positions[i3 + 2] = (Math.random() - 0.5) * 0.6;

                    var speed = 3 + intensity * 7;
                    var theta = Math.random() * Math.PI * 2;
                    var phi = Math.random() * Math.PI;
                    this.velocities[i3] = Math.sin(phi) * Math.cos(theta) * speed;
                    this.velocities[i3 + 1] = Math.cos(phi) * speed * 0.8 + 2.0;
                    this.velocities[i3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;

                    this.lifetimes[i] = 1.0 + Math.random() * 0.8;
                    this.sizes[i] = 0.7 + Math.random() * 0.6;
                    this.alphas[i] = 1.0;
                    return;
                }
            }
        },

        remove: function () {
            this.el.object3D.remove(this.points);
            this.points.geometry.dispose();
            this.material.dispose();
        }
    });

    /* ================================================================
       beat-ring — Expanding torus rings spawned on each detected beat
       ================================================================ */
    AFRAME.registerComponent('beat-ring', {
        schema: {
            enabled: { type: 'boolean', default: true }
        },

        init: function () {
            this.rings = [];
            this._pool = [];
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            var i;

            if (!this.data.enabled) {
                for (i = 0; i < this.rings.length; i++) {
                    this.rings[i].mesh.visible = false;
                }
                return;
            }

            // Spawn on beat
            if (window.audioData.beat) {
                this._spawn(window.audioData.bass);
            }

            // Update active rings
            for (i = this.rings.length - 1; i >= 0; i--) {
                var ring = this.rings[i];
                ring.age += dt;

                var progress = ring.age / ring.maxAge;
                if (progress >= 1) {
                    ring.mesh.visible = false;
                    this._pool.push(ring);
                    this.rings.splice(i, 1);
                    continue;
                }

                ring.mesh.visible = true;

                // Expand outward
                var scale = 0.5 + progress * 5;
                ring.mesh.scale.set(scale, scale, scale);

                // Fade out
                ring.mesh.material.opacity = (1 - progress) * 0.8;

                // Slight rotation
                ring.mesh.rotation.x += dt * 0.5;
                ring.mesh.rotation.z += dt * 0.3;
            }
        },

        _spawn: function (intensity) {
            var ring;

            if (this._pool.length > 0) {
                ring = this._pool.pop();
                ring.age = 0;
            } else {
                var geo = new THREE.TorusGeometry(1, 0.07, 16, 100);
                var hue = 0.5 + Math.random() * 0.3;
                var mat = new THREE.MeshBasicMaterial({
                    color: new THREE.Color().setHSL(hue, 1, 0.6),
                    transparent: true,
                    opacity: 0.6,
                    side: THREE.DoubleSide
                });
                var mesh = new THREE.Mesh(geo, mat);
                this.el.object3D.add(mesh);
                ring = { mesh: mesh, age: 0, maxAge: 1.5 };
            }

            ring.maxAge = 1.5 + intensity * 1.0;
            ring.age = 0;
            ring.mesh.scale.set(0.3, 0.3, 0.3);

            // Random colour per beat
            var h = Math.random();
            ring.mesh.material.color.setHSL(h, 1.0, 0.55);
            ring.mesh.material.opacity = 0.6;
            ring.mesh.visible = true;

            // Random tilt
            ring.mesh.rotation.set(
                Math.random() * Math.PI,
                Math.random() * Math.PI,
                0
            );

            this.rings.push(ring);
        },

        remove: function () {
            var all = this.rings.concat(this._pool);
            for (var i = 0; i < all.length; i++) {
                this.el.object3D.remove(all[i].mesh);
                all[i].mesh.geometry.dispose();
                all[i].mesh.material.dispose();
            }
            this.rings = [];
            this._pool = [];
        }
    });

})();
