/* ====================================================================
   Hand / Controller Interaction — A-Frame Components
   
   Features:
   - hand-visualizer:  Glowing music-reactive orbs at each hand
   - hand-trail:       Particle trails following hand movement
   - haptic-beat:      Controller vibration on beat detection
   - bass-punch:       Punch the bass sphere → shockwave explosion
   - desktop-cursor:   Mouse-projected 3D cursor for non-VR interaction
   
   Shared state:
     window.handPositions = { left, right, cursor }  (THREE.Vector3 | null)
   ==================================================================== */

(function () {
    'use strict';
    var THREE = AFRAME.THREE;

    /* Shared hand / cursor world positions — read by effects for attraction */
    window.handPositions = { left: null, right: null, cursor: null };

    /* ================================================================
       hand-visualizer — Glowing orb at each hand, pulses with music
       ================================================================ */
    AFRAME.registerComponent('hand-visualizer', {
        schema: {
            hand: { type: 'string', default: 'right' }
        },

        init: function () {
            // Inner orb
            var geo = new THREE.SphereGeometry(0.04, 16, 16);
            var mat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(0.5, 0.2, 1.0),
                transparent: true,
                opacity: 0.7
            });
            this.orb = new THREE.Mesh(geo, mat);
            this.el.object3D.add(this.orb);

            // Outer glow
            var glowGeo = new THREE.SphereGeometry(0.08, 16, 16);
            var glowMat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(0.5, 0.2, 1.0),
                transparent: true,
                opacity: 0.2,
                side: THREE.BackSide
            });
            this.glowOrb = new THREE.Mesh(glowGeo, glowMat);
            this.el.object3D.add(this.glowOrb);

            this._worldPos = new THREE.Vector3();
        },

        tick: function () {
            // Publish hand world position for particle attraction
            this.el.object3D.getWorldPosition(this._worldPos);
            window.handPositions[this.data.hand] = this._worldPos.clone();

            // Music-reactive pulse
            var bass = window.audioData.bass || 0;
            var high = window.audioData.high || 0;

            var s = 1.0 + bass * 2.5;
            this.orb.scale.set(s, s, s);
            this.glowOrb.scale.set(s * 1.6, s * 1.6, s * 1.6);

            var hue = (0.72 + bass * 0.3) % 1.0;
            this.orb.material.color.setHSL(hue, 1.0, 0.5 + high * 0.3);
            this.glowOrb.material.color.setHSL(hue, 0.8, 0.4);

            this.orb.material.opacity = 0.5 + bass * 0.5;
            this.glowOrb.material.opacity = 0.1 + bass * 0.35;
        },

        remove: function () {
            this.el.object3D.remove(this.orb);
            this.el.object3D.remove(this.glowOrb);
            this.orb.geometry.dispose(); this.orb.material.dispose();
            this.glowOrb.geometry.dispose(); this.glowOrb.material.dispose();
        }
    });

    /* ================================================================
       hand-trail — Particle trail left behind moving hands
       Spawns faster when the hand moves and when bass is high.
       ================================================================ */
    AFRAME.registerComponent('hand-trail', {
        schema: {
            hand: { type: 'string', default: 'right' },
            color: { type: 'color', default: '#8833ff' }
        },

        init: function () {
            this.maxParticles = 200;
            this.positions = new Float32Array(this.maxParticles * 3);
            this.lifetimes = new Float32Array(this.maxParticles);
            this.sizes = new Float32Array(this.maxParticles);
            this.lifetimes.fill(0);

            var geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
            geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));

            this.material = new THREE.PointsMaterial({
                color: new THREE.Color(this.data.color),
                size: 0.03,
                transparent: true,
                opacity: 0.6,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                sizeAttenuation: true
            });

            this.points = new THREE.Points(geo, this.material);
            // Add to scene root so trails stay in world space
            this.el.sceneEl.object3D.add(this.points);

            this._worldPos = new THREE.Vector3();
            this._lastPos = new THREE.Vector3();
            this._spawnAccum = 0;
            this._ready = false;
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            this.el.object3D.getWorldPosition(this._worldPos);

            if (!this._ready) {
                this._lastPos.copy(this._worldPos);
                this._ready = true;
            }

            // Spawn rate = movement speed + bass energy
            var moveDist = this._worldPos.distanceTo(this._lastPos);
            var bass = window.audioData.bass || 0;
            this._spawnAccum += moveDist * 600 + bass * 12;
            while (this._spawnAccum >= 1) {
                this._spawnAccum -= 1;
                this._emit();
            }

            // Update existing trail particles
            for (var i = 0; i < this.maxParticles; i++) {
                if (this.lifetimes[i] <= 0) continue;
                this.lifetimes[i] -= dt;

                var lifeRatio = Math.max(0, this.lifetimes[i] / 0.8);
                this.sizes[i] = 0.03 * lifeRatio + bass * 0.02;

                // Subtle upward drift
                this.positions[i * 3 + 1] += dt * 0.08;

                if (this.lifetimes[i] <= 0) this.sizes[i] = 0;
            }

            this.points.geometry.attributes.position.needsUpdate = true;
            this.points.geometry.attributes.size.needsUpdate = true;

            // Music-reactive colour
            var hue = (0.72 + bass * 0.3) % 1.0;
            this.material.color.setHSL(hue, 1.0, 0.55);

            this._lastPos.copy(this._worldPos);
        },

        _emit: function () {
            for (var i = 0; i < this.maxParticles; i++) {
                if (this.lifetimes[i] <= 0) {
                    var i3 = i * 3;
                    this.positions[i3]     = this._worldPos.x + (Math.random() - 0.5) * 0.02;
                    this.positions[i3 + 1] = this._worldPos.y + (Math.random() - 0.5) * 0.02;
                    this.positions[i3 + 2] = this._worldPos.z + (Math.random() - 0.5) * 0.02;
                    this.lifetimes[i] = 0.4 + Math.random() * 0.5;
                    this.sizes[i] = 0.03;
                    return;
                }
            }
        },

        remove: function () {
            this.el.sceneEl.object3D.remove(this.points);
            this.points.geometry.dispose();
            this.material.dispose();
        }
    });

    /* ================================================================
       haptic-beat — Vibrate VR controllers on each detected beat
       Intensity scales with bass energy.
       ================================================================ */
    AFRAME.registerComponent('haptic-beat', {
        init: function () {
            this._lastBeat = false;
        },

        tick: function () {
            var beat = window.audioData.beat;
            // Trigger only on rising edge
            if (beat && !this._lastBeat) {
                this._pulse();
            }
            this._lastBeat = beat;
        },

        _pulse: function () {
            var intensity = Math.min(1.0, 0.3 + (window.audioData.bass || 0) * 0.8);
            var tc = this.el.components['tracked-controls'];
            if (!tc || !tc.controller) return;

            var gp = tc.controller;

            // Web Gamepad Haptics API
            if (gp.hapticActuators && gp.hapticActuators.length > 0) {
                gp.hapticActuators[0].pulse(intensity, 120);
            }
            // WebXR Vibration Actuator
            if (gp.vibrationActuator) {
                gp.vibrationActuator.playEffect('dual-rumble', {
                    duration: 120,
                    strongMagnitude: intensity,
                    weakMagnitude: intensity * 0.5
                });
            }
        }
    });

    /* ================================================================
       bass-punch — Detect hand entering the bass-pulse sphere.
       Spawns an expanding wireframe shockwave on contact.
       ================================================================ */
    AFRAME.registerComponent('bass-punch', {
        schema: {
            target: { type: 'selector', default: '#fx-bass' }
        },

        init: function () {
            this._worldPos = new THREE.Vector3();
            this._targetPos = new THREE.Vector3();
            this._wasInside = false;
            this._cooldown = 0;
            this._shockwaves = [];
            this._pool = [];
        },

        tick: function (time, delta) {
            var dt = delta / 1000;
            this._cooldown = Math.max(0, this._cooldown - dt);

            this.el.object3D.getWorldPosition(this._worldPos);

            var target = this.data.target;
            if (!target) return;
            target.object3D.getWorldPosition(this._targetPos);

            // Approximate bass-pulse radius from current bass energy
            var bass = window.audioData.bass || 0;
            var sphereRadius = (0.6 + bass * 2.8) * 0.65;

            var dist = this._worldPos.distanceTo(this._targetPos);
            var isInside = dist < sphereRadius;

            // Spawn shockwave on entry
            if (isInside && !this._wasInside && this._cooldown <= 0) {
                this._spawnShockwave();
                this._cooldown = 0.4;
            }
            this._wasInside = isInside;

            // Animate active shockwaves
            for (var i = this._shockwaves.length - 1; i >= 0; i--) {
                var sw = this._shockwaves[i];
                sw.age += dt;
                var p = sw.age / sw.maxAge;
                if (p >= 1) {
                    sw.mesh.visible = false;
                    this._pool.push(sw);
                    this._shockwaves.splice(i, 1);
                    continue;
                }
                var scale = 0.1 + p * 8;
                sw.mesh.scale.set(scale, scale, scale);
                sw.mesh.material.opacity = (1 - p) * 0.65;
                sw.mesh.rotation.x += dt * 2;
                sw.mesh.rotation.y += dt * 1.5;
            }
        },

        _spawnShockwave: function () {
            var sw;
            if (this._pool.length > 0) {
                sw = this._pool.pop();
                sw.age = 0;
            } else {
                var geo = new THREE.IcosahedronGeometry(1, 2);
                var mat = new THREE.MeshBasicMaterial({
                    color: new THREE.Color().setHSL(Math.random(), 1.0, 0.6),
                    transparent: true,
                    wireframe: true,
                    opacity: 0.65,
                    side: THREE.DoubleSide
                });
                var mesh = new THREE.Mesh(geo, mat);
                this.el.sceneEl.object3D.add(mesh);
                sw = { mesh: mesh, age: 0, maxAge: 1.2 };
            }
            sw.maxAge = 1.2;
            sw.age = 0;
            sw.mesh.position.copy(this._worldPos);
            sw.mesh.scale.set(0.1, 0.1, 0.1);
            sw.mesh.material.color.setHSL(Math.random(), 1.0, 0.6);
            sw.mesh.material.opacity = 0.65;
            sw.mesh.visible = true;

            // Trigger extra haptic burst for impact feel
            this._impactHaptic();
        },

        _impactHaptic: function () {
            var tc = this.el.components['tracked-controls'];
            if (!tc || !tc.controller) return;
            var gp = tc.controller;
            if (gp.hapticActuators && gp.hapticActuators.length > 0) {
                gp.hapticActuators[0].pulse(1.0, 200);
            }
            if (gp.vibrationActuator) {
                gp.vibrationActuator.playEffect('dual-rumble', {
                    duration: 200, strongMagnitude: 1.0, weakMagnitude: 0.8
                });
            }
        },

        remove: function () {
            var all = this._shockwaves.concat(this._pool);
            for (var i = 0; i < all.length; i++) {
                this.el.sceneEl.object3D.remove(all[i].mesh);
                all[i].mesh.geometry.dispose();
                all[i].mesh.material.dispose();
            }
        }
    });

    /* ================================================================
       desktop-cursor — Mouse-projected 3D cursor for non-VR mode.
       Publishes position to window.handPositions.cursor so effects
       can attract particles toward the mouse.
       ================================================================ */
    AFRAME.registerComponent('desktop-cursor', {
        init: function () {
            this._worldPos = new THREE.Vector3();
            this._active = false;
            this._raycaster = new THREE.Raycaster();
            this._mouse = new THREE.Vector2(-999, -999);

            // Glowing cursor orb
            var geo = new THREE.SphereGeometry(0.06, 16, 16);
            var mat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(0.5, 0.3, 1.0),
                transparent: true,
                opacity: 0.0
            });
            this._cursorOrb = new THREE.Mesh(geo, mat);
            this.el.sceneEl.object3D.add(this._cursorOrb);

            // Glow ring
            var ringGeo = new THREE.RingGeometry(0.08, 0.11, 32);
            var ringMat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(0.6, 0.2, 1.0),
                transparent: true,
                opacity: 0.0,
                side: THREE.DoubleSide
            });
            this._cursorRing = new THREE.Mesh(ringGeo, ringMat);
            this.el.sceneEl.object3D.add(this._cursorRing);

            this._onMouseMove = this._onMouseMove.bind(this);
            this._onMouseLeave = this._onMouseLeave.bind(this);
            window.addEventListener('mousemove', this._onMouseMove);
            window.addEventListener('mouseleave', this._onMouseLeave);
        },

        _onMouseMove: function (evt) {
            if (this.el.sceneEl.is('vr-mode')) { this._active = false; return; }
            this._active = true;
            this._mouse.x = (evt.clientX / window.innerWidth) * 2 - 1;
            this._mouse.y = -(evt.clientY / window.innerHeight) * 2 + 1;
        },

        _onMouseLeave: function () { this._active = false; },

        tick: function (time, delta) {
            if (!this._active) {
                this._cursorOrb.visible = false;
                this._cursorRing.visible = false;
                window.handPositions.cursor = null;
                return;
            }

            var camera = this.el.sceneEl.camera;
            if (!camera) return;

            // Project mouse ray into scene at fixed depth
            var vec = new THREE.Vector3(this._mouse.x, this._mouse.y, 0.5);
            vec.unproject(camera);
            var dir = vec.sub(camera.position).normalize();
            this._worldPos.copy(camera.position).add(dir.multiplyScalar(4));

            this._cursorOrb.position.copy(this._worldPos);
            this._cursorRing.position.copy(this._worldPos);
            // Face ring toward camera
            this._cursorRing.lookAt(camera.position);

            this._cursorOrb.visible = true;
            this._cursorRing.visible = true;

            // Music-reactive sizing and colour
            var bass = window.audioData.bass || 0;
            var s = 1.0 + bass * 3.0;
            this._cursorOrb.scale.set(s, s, s);
            this._cursorRing.scale.set(s, s, s);

            var hue = (0.72 + bass * 0.3) % 1.0;
            this._cursorOrb.material.color.setHSL(hue, 1.0, 0.55);
            this._cursorOrb.material.opacity = 0.25 + bass * 0.45;
            this._cursorRing.material.color.setHSL(hue, 0.9, 0.5);
            this._cursorRing.material.opacity = 0.2 + bass * 0.4;

            // Rotate ring for visual flair
            this._cursorRing.rotation.z += (delta / 1000) * 1.5;

            window.handPositions.cursor = this._worldPos.clone();
        },

        remove: function () {
            window.removeEventListener('mousemove', this._onMouseMove);
            window.removeEventListener('mouseleave', this._onMouseLeave);
            this.el.sceneEl.object3D.remove(this._cursorOrb);
            this.el.sceneEl.object3D.remove(this._cursorRing);
            this._cursorOrb.geometry.dispose(); this._cursorOrb.material.dispose();
            this._cursorRing.geometry.dispose(); this._cursorRing.material.dispose();
        }
    });

})();
