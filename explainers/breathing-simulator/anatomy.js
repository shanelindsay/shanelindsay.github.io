/*
 * Interactive respiratory anatomy views:
 *   - "atlas": real CT-derived BodyParts3D thorax mesh (thorax.glb, CC BY 4.0) with ACESFilmic PBR lighting
 *   - "3d":    procedural half-cutaway 3D lungs, branching bronchial tree, alveolar buds, ribcage, diaphragm & heart
 *   - "diagram": 2D editorial pen-and-wash anatomical cutaway
 *   - "jar":   toy bell-jar & balloon model with live alveolar pressure gauge
 *
 * Driven directly by neuroresp's live or snapshot physics frame:
 *   { t, flow, vol, vFast, vSlow, rc, ab, pmus, alv, closed, clipped, co2, beatFlash, hr, het, vMid, vt, rcFrac }
 */
(function (root) {
  "use strict";

  var INK = "#15212b", MUTED = "#5d605e", ACCENT = "#a63e2b", BLUE = "#205b90",
      AMBER = "#c47d2b", LINE = "#d3d0c7", HEART_HEX = 0xa82622, HEART_FLASH = 0xeb4535;

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

  function BreathAnatomy(host, opts) {
    this.host = host;
    this.opts = opts || {};
    this.glbUrl = this.opts.glbUrl || "assets/thorax.glb";
    this.mode = "atlas";     // "jar" | "diagram" | "3d" | "atlas"
    this.showHeart = true;
    this.showRibs = true;
    this.showBelt = true;
    this.threeReady = false;
    this.atlasLoaded = false;
    this.atlasParts = null;
    this.atlasGroup = null;
    this.camTheta = 0.18;
    this.camPhi = 1.48;
    this.camRadius = 4.95;
    this.lastFrame = null;
    this._buildDOM();
    this._initThree();
    if (!this.threeReady) {
      this.mode = "diagram";
      this._syncModeUI();
    } else {
      this._loadAtlas();
      this._syncModeUI();
    }
  }

  var P = BreathAnatomy.prototype;

  P._buildDOM = function () {
    this.host.innerHTML =
      '<div class="anat-stage">' +
        '<canvas class="anat-gl" aria-label="Interactive 3D anatomical lungs, ribcage, diaphragm, and beating heart. Drag to rotate, scroll to zoom, double-click to reset view."></canvas>' +
        '<svg class="anat-svg" role="img" aria-label="2D breathing model" style="display:none"></svg>' +
      '</div>' +
      '<div class="anat-hint small">Drag to rotate &middot; Scroll to zoom &middot; Double-click to reset</div>' +
      '<div class="anat-caption small" aria-live="polite"></div>';
    this.stage = this.host.querySelector(".anat-stage");
    this.canvas = this.host.querySelector(".anat-gl");
    this.svg = this.host.querySelector(".anat-svg");
    this.hint = this.host.querySelector(".anat-hint");
    this.caption = this.host.querySelector(".anat-caption");
  };

  P.is3DMode = function () { return this.mode === "3d" || this.mode === "atlas"; };

  P.setMode = function (m) {
    if ((m === "3d" || m === "atlas") && !this.threeReady) m = "diagram";
    this.mode = m;
    this._syncModeUI();
    this.resize();
    if (this.lastFrame) this.update(this.lastFrame);
  };

  P.setLayers = function (layers) {
    if (layers.heart !== undefined) this.showHeart = !!layers.heart;
    if (layers.ribs !== undefined) this.showRibs = !!layers.ribs;
    if (layers.belt !== undefined) this.showBelt = !!layers.belt;
    if (this.lastFrame) this.update(this.lastFrame);
  };

  P.resetCamera = function () {
    this.camTheta = 0.18;
    this.camPhi = 1.48;
    this.camRadius = this.mode === "atlas" ? 4.95 : 5.15;
    if (this.lastFrame && this.is3DMode()) this.update(this.lastFrame);
  };

  P._syncModeUI = function () {
    var is3d = this.is3DMode();
    this.canvas.style.display = is3d ? "block" : "none";
    this.svg.style.display = is3d ? "none" : "block";
    this.hint.style.display = is3d ? "block" : "none";
    if (this.threeReady && this.schematicGroup) {
      var showAtlas = this.mode === "atlas" && this.atlasLoaded && this.atlasGroup;
      this.schematicGroup.visible = !showAtlas;
      if (this.atlasGroup) this.atlasGroup.visible = !!showAtlas;
    }
  };

  // ------------------------------------------------------------------
  // Shared 3D Helpers (Procedural Schematic + Atlas GLB Loader)
  // ------------------------------------------------------------------
  function buildLungGeo(T, isLeft, cutawayFront) {
    var pts = [], steps = 26, i;
    for (i = 0; i <= steps; i++) {
      var u = i / steps, y = (u - 0.5) * 2.18;
      var r = Math.sin(Math.PI * Math.pow(u, 0.70)) * 0.64;
      if (u < 0.14) r *= 0.86 + 0.14 * (u / 0.14);
      pts.push(new T.Vector2(Math.max(0.015, r), y));
    }
    var geo = cutawayFront
      ? new T.LatheGeometry(pts, 24, Math.PI * 0.58, Math.PI * 1.08)
      : new T.LatheGeometry(pts, 28);
    var pos = geo.attributes.position;
    for (i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var medial = isLeft ? (x < 0) : (x > 0);
      if (medial) x *= 0.58;
      if (isLeft && x < 0.08 && y < 0.14 && y > -0.85 && z > -0.22) {
        x += 0.27 * Math.exp(-Math.pow((y + 0.36) / 0.36, 2));
      }
      if (y < -0.86) y += 0.15 * (1 - Math.min(1, (x * x + z * z) / 0.38));
      pos.setXYZ(i, x, y, z * 0.88);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function buildBronchialTree(T, branchMat, budMat) {
    var grp = new T.Group(), buds = [];
    var trunks = [
      [[0.12, 0.62, 0.02], [-0.08, 0.72, 0.06], [-0.26, 0.86, 0.08]],
      [[0.12, 0.62, 0.02], [-0.14, 0.60, 0.12], [-0.36, 0.66, 0.14]],
      [[0.12, 0.62, 0.02], [-0.08, 0.26, 0.08], [-0.30, 0.20, 0.16]],
      [[-0.08, 0.26, 0.08], [-0.20, 0.02, 0.18], [-0.38, -0.06, 0.16]],
      [[0.12, 0.62, 0.02], [-0.06, -0.18, 0.04], [-0.18, -0.58, 0.10]],
      [[-0.06, -0.18, 0.04], [-0.26, -0.34, 0.12], [-0.42, -0.54, 0.12]],
      [[-0.18, -0.58, 0.10], [-0.30, -0.78, 0.14]],
      [[-0.18, -0.58, 0.10], [-0.04, -0.82, 0.14]],
      [[-0.08, 0.26, 0.08], [-0.02, -0.28, 0.16], [-0.06, -0.62, 0.18]],
    ];
    var twigs = [
      [-0.26, 0.86, 0.08, -0.16, 0.98, 0.08], [-0.26, 0.86, 0.08, -0.38, 0.86, 0.10],
      [-0.36, 0.66, 0.14, -0.46, 0.74, 0.14], [-0.36, 0.66, 0.14, -0.45, 0.52, 0.16],
      [-0.30, 0.20, 0.16, -0.42, 0.32, 0.18], [-0.30, 0.20, 0.16, -0.44, 0.10, 0.18],
      [-0.38, -0.06, 0.16, -0.48, -0.18, 0.16], [-0.38, -0.06, 0.16, -0.34, -0.22, 0.20],
      [-0.42, -0.54, 0.12, -0.48, -0.68, 0.12], [-0.42, -0.54, 0.12, -0.34, -0.70, 0.16],
      [-0.30, -0.78, 0.14, -0.38, -0.88, 0.14], [-0.04, -0.82, 0.14, -0.12, -0.90, 0.16],
      [-0.06, -0.62, 0.18, -0.16, -0.70, 0.20], [-0.06, -0.62, 0.18, 0.04, -0.72, 0.18],
    ];
    trunks.forEach(function (arr) {
      var curve = new T.CatmullRomCurve3(arr.map(function (c) { return new T.Vector3(c[0], c[1], c[2]); }));
      grp.add(new T.Mesh(new T.TubeGeometry(curve, 12, 0.032, 7, false), branchMat));
    });
    var budGeo = new T.SphereGeometry(0.052, 10, 8);
    twigs.forEach(function (tw) {
      var a = new T.Vector3(tw[0], tw[1], tw[2]), b = new T.Vector3(tw[3], tw[4], tw[5]);
      grp.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([a, b]), 6, 0.018, 6, false), branchMat));
      for (var k = 0; k < 3; k++) {
        var ang = k * 2.1, bud = new T.Mesh(budGeo, budMat);
        bud.position.set(b.x + 0.035 * Math.cos(ang), b.y + 0.03 * Math.sin(ang), b.z + 0.025 * Math.sin(ang * 1.7));
        grp.add(bud); buds.push(bud);
      }
    });
    grp.userData.buds = buds;
    return grp;
  }

  P._initThree = function () {
    var T = root.THREE;
    if (!T || !this.canvas) return;
    try {
      this.renderer = new T.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
      this.renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
      this.renderer.toneMapping = T.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06;
      if (T.sRGBEncoding !== undefined) this.renderer.outputEncoding = T.sRGBEncoding;

      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(35, 1, 0.1, 40);

      // Warm museum-atlas 3-point studio lighting
      this.scene.add(new T.HemisphereLight(0xfffaf0, 0xd8cec0, 0.78));
      var key = new T.DirectionalLight(0xfff7ea, 0.92);
      key.position.set(4.5, 6.5, 7.5);
      this.scene.add(key);
      var fill = new T.DirectionalLight(0xd9e8f5, 0.50);
      fill.position.set(-5.5, 2.5, 4.0);
      this.scene.add(fill);
      var rim = new T.DirectionalLight(0xfde6d2, 0.45);
      rim.position.set(-1.5, -2.5, -6.5);
      this.scene.add(rim);

      this.schematicGroup = new T.Group();
      this.schematicGroup.position.y = -0.05;
      this.scene.add(this.schematicGroup);

      // --- Build procedural schematic 3D inside schematicGroup ---
      var trachMat = new T.MeshPhysicalMaterial({ color: 0xc98c74, roughness: 0.48, clearcoat: 0.15 });
      var ringMat = new T.MeshStandardMaterial({ color: 0xe3d6c1, roughness: 0.48 });
      var trachea = new T.Mesh(new T.CylinderGeometry(0.105, 0.118, 1.10, 18), trachMat);
      trachea.position.set(0, 1.48, -0.04);
      this.schematicGroup.add(trachea);
      for (var r = 0; r < 7; r++) {
        var cRing = new T.Mesh(new T.TorusGeometry(0.114, 0.016, 8, 22), ringMat);
        cRing.rotation.x = Math.PI / 2; cRing.position.set(0, 1.02 + r * 0.135, -0.04);
        this.schematicGroup.add(cRing);
      }
      var brR = new T.Mesh(new T.CylinderGeometry(0.082, 0.068, 0.62, 14), trachMat);
      brR.position.set(-0.24, 0.84, -0.02); brR.rotation.z = -0.72;
      var brL = new T.Mesh(new T.CylinderGeometry(0.080, 0.068, 0.66, 14), trachMat);
      brL.position.set(0.25, 0.82, -0.02); brL.rotation.z = 0.74;
      this.schematicGroup.add(brR, brL);

      this.glottisMat = new T.MeshPhysicalMaterial({ color: 0x205b90, roughness: 0.35, clearcoat: 0.25, emissive: 0x000000 });
      this.glottisMesh = new T.Mesh(new T.TorusGeometry(0.145, 0.044, 12, 24), this.glottisMat);
      this.glottisMesh.rotation.x = Math.PI / 2; this.glottisMesh.position.set(0, 2.02, -0.04);
      this.schematicGroup.add(this.glottisMesh);

      this.arrowGroup = new T.Group();
      this.arrowMat = new T.MeshStandardMaterial({ color: 0x205b90, roughness: 0.4 });
      var aCone = new T.Mesh(new T.ConeGeometry(0.085, 0.20, 14), this.arrowMat);
      var aStem = new T.Mesh(new T.CylinderGeometry(0.028, 0.028, 0.22, 10), this.arrowMat);
      aStem.position.y = -0.17;
      this.arrowGroup.add(aCone, aStem);
      this.arrowGroup.position.set(0, 2.38, -0.04);
      this.schematicGroup.add(this.arrowGroup);

      this.rightGroup = new T.Group();
      this.rightGroup.position.set(-0.62, 0.08, -0.02);
      this.rightLungMat = new T.MeshPhysicalMaterial({
        color: 0x3b7299, roughness: 0.46, clearcoat: 0.18, side: T.DoubleSide, transparent: true, opacity: 0.86
      });
      this.branchMat = new T.MeshStandardMaterial({ color: 0xb9725a, roughness: 0.48 });
      this.budMat = new T.MeshStandardMaterial({ color: 0xd98a6c, roughness: 0.40, emissive: 0x000000 });
      this.bronchi = buildBronchialTree(T, this.branchMat, this.budMat);
      this.bronchi.position.set(0.14, 0.02, 0.08);
      this.rightGroup.add(new T.Mesh(buildLungGeo(T, false, true), this.rightLungMat), this.bronchi);
      this.schematicGroup.add(this.rightGroup);

      this.leftLungMat = new T.MeshPhysicalMaterial({
        color: 0x2e668f, roughness: 0.42, clearcoat: 0.22, transparent: true, opacity: 0.84
      });
      this.leftLungMesh = new T.Mesh(buildLungGeo(T, true, false), this.leftLungMat);
      this.leftLungMesh.position.set(0.64, 0.08, -0.02);
      this.schematicGroup.add(this.leftLungMesh);

      this.heartGroup = new T.Group();
      this.heartGroup.position.set(0.14, -0.16, 0.24);
      this.heartMat = new T.MeshPhysicalMaterial({
        color: HEART_HEX, roughness: 0.26, clearcoat: 0.65, clearcoatRoughness: 0.25,
        emissive: HEART_FLASH, emissiveIntensity: 0.08
      });
      var hGeo = new T.SphereGeometry(0.35, 24, 20), hp = hGeo.attributes.position, i;
      for (i = 0; i < hp.count; i++) {
        var hx = hp.getX(i), hy = hp.getY(i), hz = hp.getZ(i);
        if (hy < 0) { var f = 1 + 0.45 * (hy / 0.35); hx = hx * Math.max(0.34, f) + 0.14 * (-hy / 0.35); hz *= Math.max(0.45, f); }
        hp.setXYZ(i, hx, hy * 1.24, hz * 0.86);
      }
      hGeo.computeVertexNormals();
      var aortaC = new T.CatmullRomCurve3([
        new T.Vector3(-0.04, 0.30, -0.02), new T.Vector3(-0.08, 0.54, 0.02),
        new T.Vector3(0.08, 0.60, -0.08), new T.Vector3(0.14, 0.42, -0.18)
      ]);
      var svc = new T.Mesh(new T.CylinderGeometry(0.055, 0.06, 0.32, 10), new T.MeshStandardMaterial({ color: 0x3b5882, roughness: 0.45 }));
      svc.position.set(-0.15, 0.38, -0.04);
      this.heartGroup.add(new T.Mesh(hGeo, this.heartMat), new T.Mesh(new T.TubeGeometry(aortaC, 14, 0.066, 10, false), this.heartMat), svc);
      this.schematicGroup.add(this.heartGroup);

      var diaMat = new T.MeshStandardMaterial({ color: 0xa63e2b, roughness: 0.56, transparent: true, opacity: 0.78, side: T.DoubleSide });
      var diaGeo = new T.SphereGeometry(1.18, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), dp = diaGeo.attributes.position;
      for (i = 0; i < dp.count; i++) {
        var dx = dp.getX(i), dy = dp.getY(i), dz = dp.getZ(i);
        dp.setXYZ(i, dx, (dy - 0.72) * 0.56 - 0.08 * Math.exp(-Math.pow(dx / 0.34, 2)), dz * 0.68);
      }
      diaGeo.computeVertexNormals();
      this.diaphragmMesh = new T.Mesh(diaGeo, diaMat);
      this.diaphragmMesh.position.set(0, -0.96, -0.02);
      this.schematicGroup.add(this.diaphragmMesh);

      this.abdomenMesh = new T.Mesh(
        new T.CylinderGeometry(1.13, 1.05, 0.84, 28, 1, true),
        new T.MeshStandardMaterial({ color: 0x8d8272, roughness: 0.72, transparent: true, opacity: 0.16, side: T.DoubleSide, depthWrite: false })
      );
      this.abdomenMesh.scale.set(1.0, 1.0, 0.70); this.abdomenMesh.position.set(0, -1.42, 0.02);
      this.schematicGroup.add(this.abdomenMesh);

      this.beltMat = new T.MeshStandardMaterial({ color: 0x5d605e, roughness: 0.45, transparent: true, opacity: 0.75, emissive: 0x000000 });
      this.beltMesh = new T.Mesh(new T.TorusGeometry(1.14, 0.055, 10, 42), this.beltMat);
      this.beltMesh.rotation.x = Math.PI / 2; this.beltMesh.scale.set(1.0, 0.72, 1.0); this.beltMesh.position.set(0, -1.36, 0.02);
      this.schematicGroup.add(this.beltMesh);

      this.ribGroup = new T.Group();
      var boneMat = new T.MeshStandardMaterial({ color: 0xded6c3, roughness: 0.52, transparent: true, opacity: 0.86 });
      var cartMat = new T.MeshStandardMaterial({ color: 0xa99f8d, roughness: 0.54, transparent: true, opacity: 0.82 });
      var spine = new T.Mesh(new T.CylinderGeometry(0.11, 0.13, 2.55, 12), boneMat);
      spine.position.set(0, 0.15, -0.78);
      var sternum = new T.Mesh(new T.BoxGeometry(0.16, 1.32, 0.085), boneMat);
      sternum.position.set(0.10, 0.30, 0.74);
      this.ribGroup.add(spine, sternum);
      for (var k = 0; k < 8; k++) {
        var u = k / 7, ry = 1.04 - u * 1.84;
        var rx = 0.88 + 0.46 * Math.sin(Math.PI * (0.22 + 0.72 * u));
        var rz = 0.58 + 0.26 * Math.sin(Math.PI * (0.25 + 0.70 * u));
        var boneSpan = k < 6 ? 0.72 : 0.62, bPts = [], j;
        for (j = 0; j <= 10; j++) {
          var ang = -Math.PI / 2 + (j / 10) * Math.PI * boneSpan;
          bPts.push(new T.Vector3(rx * Math.cos(ang), ry - 0.18 * Math.max(0, Math.sin(ang) + 0.3), rz * Math.sin(ang)));
        }
        this.ribGroup.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(bPts), 14, 0.042, 8, false), boneMat));
        if (k < 6) {
          var cPts = [], lastAng = -Math.PI / 2 + Math.PI * boneSpan;
          for (j = 0; j <= 6; j++) {
            var ca = lastAng + (j / 6) * (Math.PI / 2 - lastAng);
            cPts.push(new T.Vector3(0.10 + (rx - 0.10) * Math.cos(ca), ry - 0.18 * Math.max(0, Math.sin(ca) + 0.3), rz * Math.sin(ca)));
          }
          this.ribGroup.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(cPts), 8, 0.038, 8, false), cartMat));
        }
        var rPts = [];
        for (j = 0; j <= 8; j++) {
          var ra = -Math.PI / 2 + (j / 8) * Math.PI * 0.55;
          rPts.push(new T.Vector3(-rx * Math.cos(ra), ry - 0.18 * Math.max(0, Math.sin(ra) + 0.3), rz * Math.sin(ra)));
        }
        this.ribGroup.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(rPts), 12, 0.042, 8, false), boneMat));
      }
      this.schematicGroup.add(this.ribGroup);

      // Pointer orbit & zoom
      var self = this, dragging = false, lx = 0, ly = 0;
      this.canvas.addEventListener("pointerdown", function (e) {
        dragging = true; lx = e.clientX; ly = e.clientY;
        self.canvas.setPointerCapture(e.pointerId);
      });
      this.canvas.addEventListener("pointermove", function (e) {
        if (!dragging) return;
        self.camTheta -= (e.clientX - lx) * 0.008;
        self.camPhi = clamp(self.camPhi - (e.clientY - ly) * 0.008, 0.35, 2.75);
        lx = e.clientX; ly = e.clientY;
        if (self.lastFrame) self._render3D(self.lastFrame);
      });
      var endDrag = function () { dragging = false; };
      this.canvas.addEventListener("pointerup", endDrag);
      this.canvas.addEventListener("pointercancel", endDrag);
      this.canvas.addEventListener("wheel", function (e) {
        e.preventDefault();
        self.camRadius = clamp(self.camRadius + e.deltaY * 0.004, 3.0, 9.5);
        if (self.lastFrame) self._render3D(self.lastFrame);
      }, { passive: false });
      this.canvas.addEventListener("dblclick", function () { self.resetCamera(); });

      this.threeReady = true;
      this.resize();
    } catch (_) {
      this.threeReady = false;
    }
  };

  // ------------------------------------------------------------------
  // Load Real CT-Derived BodyParts3D Thorax Mesh (assets/thorax.glb)
  // ------------------------------------------------------------------
  P._loadAtlas = function () {
    var T = root.THREE;
    if (!T || !T.GLTFLoader || !this.threeReady) return;
    var self = this;
    var loader = new T.GLTFLoader();
    loader.load(this.glbUrl, function (gltf) {
      var group = new T.Group();
      var parts = {}, mats = {};

      // Curated editorial museum-atlas PBR materials
      mats.lung_r = new T.MeshPhysicalMaterial({
        color: 0x2a668a, roughness: 0.38, metalness: 0.0, clearcoat: 0.28, clearcoatRoughness: 0.35,
        transparent: true, opacity: 0.56, depthWrite: false, side: T.DoubleSide
      });
      mats.lung_l = new T.MeshPhysicalMaterial({
        color: 0x1e567a, roughness: 0.40, metalness: 0.0, clearcoat: 0.24, clearcoatRoughness: 0.35,
        transparent: true, opacity: 0.84
      });
      mats.bronchi = new T.MeshPhysicalMaterial({
        color: 0xc87d63, roughness: 0.44, clearcoat: 0.15, emissive: 0xb85a30, emissiveIntensity: 0.0
      });
      mats.trachea = new T.MeshPhysicalMaterial({ color: 0xd6b09c, roughness: 0.48, clearcoat: 0.12 });
      mats.larynx = new T.MeshPhysicalMaterial({ color: 0xdcc7b2, roughness: 0.46, emissive: 0xa63e2b, emissiveIntensity: 0.0 });
      mats.heart = new T.MeshPhysicalMaterial({
        color: HEART_HEX, roughness: 0.24, metalness: 0.02, clearcoat: 0.70, clearcoatRoughness: 0.22,
        emissive: HEART_FLASH, emissiveIntensity: 0.10
      });
      mats.diaphragm = new T.MeshPhysicalMaterial({ color: 0xa64330, roughness: 0.54, clearcoat: 0.10, side: T.DoubleSide });
      mats.ribs_l = new T.MeshStandardMaterial({ color: 0xd9cfb8, roughness: 0.48, transparent: true, opacity: 0.92 });
      mats.ribs_r = new T.MeshStandardMaterial({ color: 0xe6decb, roughness: 0.50, transparent: true, opacity: 0.26, depthWrite: false });
      mats.sternum = new T.MeshStandardMaterial({ color: 0xe3dac6, roughness: 0.48, transparent: true, opacity: 0.88 });
      mats.spine_thoracic = new T.MeshStandardMaterial({ color: 0xd8cfbc, roughness: 0.55, transparent: true, opacity: 0.82 });

      gltf.scene.traverse(function (obj) {
        if (!obj.isMesh) return;
        if (obj.geometry) obj.geometry.computeVertexNormals();
        var key = obj.name || (obj.parent && obj.parent.name) || "";
        if (mats[key]) {
          obj.material = mats[key];
          if (key === "lung_r" || key === "ribs_r") obj.renderOrder = 2;
          else if (key === "lung_l") obj.renderOrder = 1;
          else obj.renderOrder = 0;
          var targetNode = (obj.parent && obj.parent.name === key) ? obj.parent : obj;
          parts[key] = {
            node: targetNode,
            basePos: targetNode.position.clone(),
            baseScale: targetNode.scale.clone(),
            baseRot: targetNode.rotation.clone(),
          };
        }
      });

      group.add(gltf.scene);

      // Airflow arrow above trachea + abdominal scanner belt below costal margin
      var aGrp = new T.Group();
      var aMat = new T.MeshStandardMaterial({ color: 0x205b90, roughness: 0.35 });
      var ac = new T.Mesh(new T.ConeGeometry(0.08, 0.19, 14), aMat);
      var as = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 0.20, 10), aMat);
      as.position.y = -0.16;
      aGrp.add(ac, as);
      aGrp.position.set(0, 1.72, 0.02);
      group.add(aGrp);

      var bMat = new T.MeshStandardMaterial({ color: 0x5d605e, roughness: 0.45, transparent: true, opacity: 0.72, emissive: 0x000000 });
      var bMesh = new T.Mesh(new T.TorusGeometry(0.98, 0.048, 10, 42), bMat);
      bMesh.rotation.x = Math.PI / 2; bMesh.scale.set(1.0, 0.72, 1.0);
      bMesh.position.set(0, -1.24, 0.06);
      group.add(bMesh);

      self.atlasGroup = group;
      self.atlasParts = parts;
      self.atlasMats = mats;
      self.atlasArrow = aGrp;
      self.atlasArrowMat = aMat;
      self.atlasBelt = bMesh;
      self.atlasBeltMat = bMat;
      self.atlasLoaded = true;
      self.scene.add(group);
      self._syncModeUI();
      if (self.lastFrame) self._render3D(self.lastFrame);
    }, undefined, function () {
      // Fall back quietly to procedural 3D if thorax.glb fails to load
      self.atlasLoaded = false;
      if (self.mode === "atlas") {
        self.mode = "3d";
        self._syncModeUI();
      }
    });
  };

  P.resize = function () {
    if (!this.threeReady || !this.renderer) return;
    var rect = this.stage.getBoundingClientRect();
    var w = Math.max(180, Math.floor(rect.width)), h = Math.max(220, Math.floor(rect.height));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  P._renderAtlas = function (f) {
    var pt = this.atlasParts, ms = this.atlasMats;
    if (!pt) return;
    var vf = clamp(f.vFast, 0, 1.2), vs = clamp(f.vSlow, 0, 1.2);
    var rc = clamp(f.rc, -0.35, 0.9), ab = clamp(f.ab, -0.25, 0.95);

    // Independent fast (right) and slow (left) lung expansion around each lung's own centre
    if (pt.lung_r) {
      var sF = 1 + 0.34 * vf;
      pt.lung_r.node.scale.set(pt.lung_r.baseScale.x * sF, pt.lung_r.baseScale.y * (0.98 + 0.16 * vf), pt.lung_r.baseScale.z * sF);
    }
    if (pt.lung_l) {
      var sS = 1 + 0.34 * vs;
      pt.lung_l.node.scale.set(pt.lung_l.baseScale.x * sS, pt.lung_l.baseScale.y * (0.98 + 0.16 * vs), pt.lung_l.baseScale.z * sS);
      var trap = f.het > 0.02 ? clamp((vs - vf * 0.6) * 2.2 + f.het * 0.55, 0, 1) : 0;
      ms.lung_l.color.setRGB(0.17 + 0.62 * trap, 0.39 + 0.11 * trap, 0.53 - 0.34 * trap);
    }
    if (pt.bronchi) {
      var sb = 1 + 0.16 * vf;
      pt.bronchi.node.scale.set(pt.bronchi.baseScale.x * sb, pt.bronchi.baseScale.y * sb, pt.bronchi.baseScale.z * sb);
      ms.bronchi.emissiveIntensity = clamp((f.co2 || 0) / 48, 0, 1) * 0.28;
    }

    // Larynx pinches and glows terracotta when glottis closes (holds / swallows / OSA)
    if (pt.larynx) {
      var gl = f.closed ? 0.84 : 1.0;
      pt.larynx.node.scale.set(pt.larynx.baseScale.x * gl, pt.larynx.baseScale.y, pt.larynx.baseScale.z * gl);
      ms.larynx.emissiveIntensity = f.closed ? 0.65 : 0.0;
    }

    // Airflow arrow above trachea
    if (Math.abs(f.flow) < 0.03) {
      this.atlasArrow.visible = false;
    } else {
      this.atlasArrow.visible = true;
      this.atlasArrow.rotation.z = f.flow > 0 ? Math.PI : 0;
      this.atlasArrow.scale.set(0.85, clamp(0.55 + Math.abs(f.flow), 0.55, 1.35), 0.85);
      this.atlasArrowMat.color.setHex(f.flow > 0 ? 0x205b90 : 0xa63e2b);
    }

    // Ribcage (ribs_l, ribs_r, sternum) expands & lifts with rc, pulls INWARD during OSA paradox!
    ["ribs_l", "ribs_r", "sternum", "spine_thoracic"].forEach(function (k) {
      if (!pt[k]) return;
      pt[k].node.visible = this.showRibs;
      if (!this.showRibs || k === "spine_thoracic") return;
      var rx = 1 + 0.24 * rc, rz = 1 + 0.32 * rc;
      pt[k].node.scale.set(pt[k].baseScale.x * rx, pt[k].baseScale.y * (1 + 0.05 * rc), pt[k].baseScale.z * rz);
      pt[k].node.position.y = pt[k].basePos.y + 0.014 * rc;
      if (k === "sternum") pt[k].node.position.z = pt[k].basePos.z + 0.020 * rc;
      if (k === "ribs_l") pt[k].node.position.x = pt[k].basePos.x + 0.012 * rc;
      if (k === "ribs_r") pt[k].node.position.x = pt[k].basePos.x - 0.012 * rc;
    }, this);

    // Diaphragm drops downward & flattens with ab
    if (pt.diaphragm) {
      pt.diaphragm.node.position.y = pt.diaphragm.basePos.y - 0.048 * ab;
      pt.diaphragm.node.scale.set(
        pt.diaphragm.baseScale.x * (1 + 0.14 * ab),
        pt.diaphragm.baseScale.y * clamp(1 - 0.40 * ab, 0.55, 1.2),
        pt.diaphragm.baseScale.z * (1 + 0.16 * ab)
      );
    }

    // Beating, flashing, volume-tilting Heart (hideable)
    if (pt.heart) {
      pt.heart.node.visible = this.showHeart;
      if (this.showHeart) {
        var fl = f.beatFlash || 0, hs = 1 + 0.14 * fl;
        pt.heart.node.scale.set(pt.heart.baseScale.x * hs, pt.heart.baseScale.y * hs, pt.heart.baseScale.z * hs);
        pt.heart.node.rotation.z = pt.heart.baseRot.z + clamp((f.vol - f.vMid) * 0.26, -0.32, 0.32);
        pt.heart.node.position.y = pt.heart.basePos.y - 0.012 * ab;
        ms.heart.emissiveIntensity = 0.08 + 0.85 * fl;
      }
    }

    // Abdominal belt flashes terracotta-red when clipped
    this.atlasBelt.visible = this.showBelt;
    if (this.showBelt) {
      this.atlasBelt.scale.set(1 + 0.24 * ab, 0.72 * (1 + 0.42 * ab), 1.0);
      this.atlasBeltMat.color.setHex(f.clipped ? 0xc82d20 : 0x5d605e);
      this.atlasBeltMat.emissive.setHex(f.clipped ? 0xc82d20 : 0x000000);
      this.atlasBeltMat.emissiveIntensity = f.clipped ? 0.60 : 0.0;
    }
  };

  P._render3D = function (f) {
    if (!this.threeReady) return;
    this.camera.position.set(
      this.camRadius * Math.sin(this.camPhi) * Math.sin(this.camTheta),
      this.camRadius * Math.cos(this.camPhi) + 0.05,
      this.camRadius * Math.sin(this.camPhi) * Math.cos(this.camTheta)
    );
    this.camera.lookAt(0, -0.04, 0);

    if (this.mode === "atlas" && this.atlasLoaded && this.atlasGroup) {
      this._renderAtlas(f);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    var vf = clamp(f.vFast, 0, 1.2), vs = clamp(f.vSlow, 0, 1.2);
    var sFast = 1 + 0.56 * vf, sSlow = 1 + 0.56 * vs;
    this.rightGroup.scale.set(sFast, 0.96 + 0.22 * vf, sFast);
    this.leftLungMesh.scale.set(sSlow, 0.96 + 0.22 * vs, sSlow);

    var trap = f.het > 0.02 ? clamp((vs - vf * 0.6) * 2.2 + f.het * 0.55, 0, 1) : 0;
    this.leftLungMat.color.setRGB(0.18 + 0.60 * trap, 0.40 + 0.12 * trap, 0.56 - 0.36 * trap);

    var buds = this.bronchi.userData.buds, bScale = 0.85 + 0.75 * vf;
    for (var i = 0; i < buds.length; i++) buds[i].scale.setScalar(bScale);
    this.budMat.emissive.setHex(0xc46b3b);
    this.budMat.emissiveIntensity = clamp((f.co2 || 0) / 48, 0, 1) * 0.32;

    var gs = f.closed ? 0.36 : 1.0;
    this.glottisMesh.scale.set(gs, gs, 1.0);
    this.glottisMat.color.setHex(f.closed ? 0xa63e2b : 0x205b90);
    this.glottisMat.emissive.setHex(f.closed ? 0xa63e2b : 0x000000);
    this.glottisMat.emissiveIntensity = f.closed ? 0.42 : 0.0;

    if (Math.abs(f.flow) < 0.03) {
      this.arrowGroup.visible = false;
    } else {
      this.arrowGroup.visible = true;
      this.arrowGroup.rotation.z = f.flow > 0 ? Math.PI : 0;
      this.arrowGroup.scale.set(0.85, clamp(0.55 + Math.abs(f.flow), 0.55, 1.35), 0.85);
      this.arrowMat.color.setHex(f.flow > 0 ? 0x205b90 : 0xa63e2b);
    }

    this.ribGroup.visible = this.showRibs;
    if (this.showRibs) {
      var rc = clamp(f.rc, -0.35, 0.9);
      this.ribGroup.scale.set(1 + 0.38 * rc, 1 + 0.08 * rc, 1 + 0.46 * rc);
      this.ribGroup.position.y = 0.16 * rc;
    }

    var ab = clamp(f.ab, -0.25, 0.95);
    this.diaphragmMesh.position.y = -0.96 - 0.56 * ab;
    this.diaphragmMesh.scale.set(1 + 0.14 * ab, clamp(1.0 - 0.62 * ab, 0.42, 1.25), 1 + 0.14 * ab);
    this.abdomenMesh.scale.set(1 + 0.25 * ab, 1.0, 0.70 * (1 + 0.44 * ab));

    this.beltMesh.visible = this.showBelt;
    if (this.showBelt) {
      this.beltMesh.scale.set(1 + 0.27 * ab, 0.72 * (1 + 0.46 * ab), 1.0);
      this.beltMat.color.setHex(f.clipped ? 0xc82d20 : 0x5d605e);
      this.beltMat.emissive.setHex(f.clipped ? 0xc82d20 : 0x000000);
      this.beltMat.emissiveIntensity = f.clipped ? 0.55 : 0.0;
    }

    this.heartGroup.visible = this.showHeart;
    if (this.showHeart) {
      var fl = f.beatFlash || 0, hs = 1 + 0.17 * fl;
      this.heartGroup.scale.set(hs, hs, hs);
      this.heartGroup.rotation.z = clamp((f.vol - f.vMid) * 0.28, -0.35, 0.35);
      this.heartGroup.position.y = -0.16 - 0.11 * ab;
      this.heartMat.emissiveIntensity = 0.08 + 0.78 * fl;
    }

    this.renderer.render(this.scene, this.camera);
  };

  // ------------------------------------------------------------------
  // 2D Editorial Diagram Cutaway (SVG)
  // ------------------------------------------------------------------
  P._renderDiagram = function (f) {
    var rect = this.stage.getBoundingClientRect();
    var w = Math.max(220, Math.floor(rect.width || 300)), h = Math.max(240, Math.floor(rect.height || 300));
    this.svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    var cx = w * 0.5, cy = h * 0.47, sc = Math.min(w, h) / 330;

    var vf = clamp(f.vFast, 0, 1.2), vs = clamp(f.vSlow, 0, 1.2);
    var expR = 1 + 0.46 * vf, expL = 1 + 0.46 * vs;
    var rcPx = clamp(f.rc, -0.35, 0.9) * 44 * sc;
    var abPx = clamp(f.ab, -0.25, 0.95) * 46 * sc;
    var glotGap = f.closed ? 2 * sc : 11 * sc;
    var arrowDir = Math.abs(f.flow) < 0.03 ? 0 : (f.flow > 0 ? 1 : -1);
    var paradox = f.closed && f.pmus > 0.4;

    var ribs = "";
    if (this.showRibs) {
      for (var k = 0; k < 6; k++) {
        var ry = cy - 64 * sc + k * 23 * sc - rcPx * 0.24;
        var rw = (72 + 16 * Math.sin(k / 5 * Math.PI)) * sc + rcPx * 0.65;
        ribs += '<path d="M ' + (cx - rw) + ' ' + ry + ' Q ' + (cx - rw - 8 * sc) + ' ' + (ry + 11 * sc) + ' ' + (cx - rw * 0.34) + ' ' + (ry + 14 * sc) + '" fill="none" stroke="' + LINE + '" stroke-width="' + (3.4 * sc) + '" stroke-linecap="round"/>';
        ribs += '<path d="M ' + (cx + rw) + ' ' + ry + ' Q ' + (cx + rw + 8 * sc) + ' ' + (ry + 11 * sc) + ' ' + (cx + rw * 0.34) + ' ' + (ry + 14 * sc) + '" fill="none" stroke="' + LINE + '" stroke-width="' + (3.4 * sc) + '" stroke-linecap="round"/>';
      }
      if (paradox) {
        ribs += '<path d="M ' + (cx - 104 * sc) + ' ' + (cy - 6 * sc) + ' L ' + (cx - 84 * sc) + ' ' + (cy - 6 * sc) + ' M ' + (cx + 104 * sc) + ' ' + (cy - 6 * sc) + ' L ' + (cx + 84 * sc) + ' ' + (cy - 6 * sc) + '" fill="none" stroke="' + ACCENT + '" stroke-width="' + (2 * sc) + '" stroke-linecap="round"/>';
      }
    }

    var heart = "";
    if (this.showHeart) {
      var fl = f.beatFlash || 0, hs = 1 + 0.16 * fl, tilt = clamp((f.vol - f.vMid) * 16, -22, 22);
      var pulseRing = fl > 0.15 ? '<circle cx="4" cy="4" r="' + ((22 + 14 * (1 - fl)) * sc) + '" fill="none" stroke="' + ACCENT + '" stroke-width="' + (1.4 * sc) + '" opacity="' + (0.65 * fl).toFixed(2) + '"/>' : "";
      heart = '<g transform="translate(' + (cx + 12 * sc) + ',' + (cy + 14 * sc) + ') rotate(' + tilt.toFixed(1) + ') scale(' + hs.toFixed(3) + ')">' +
        pulseRing +
        '<path d="M 0 ' + (-21 * sc) + ' C ' + (-20 * sc) + ' ' + (-26 * sc) + ',' + (-24 * sc) + ' ' + (5 * sc) + ',' + (5 * sc) + ' ' + (28 * sc) + ' C ' + (28 * sc) + ' ' + (10 * sc) + ',' + (21 * sc) + ' ' + (-22 * sc) + ',0 ' + (-21 * sc) + ' Z" fill="' + (fl > 0.35 ? "#d93b2b" : ACCENT) + '" opacity="' + (0.78 + 0.22 * fl).toFixed(2) + '"/></g>';
    }

    var belt = "";
    if (this.showBelt) {
      var bw = 88 * sc + abPx * 0.72, bCol = f.clipped ? "#c82d20" : MUTED;
      belt = '<rect x="' + (cx - bw) + '" y="' + (cy + 98 * sc) + '" width="' + (2 * bw) + '" height="' + (11 * sc) + '" rx="2" fill="' + bCol + '" opacity="' + (f.clipped ? 0.92 : 0.60) + '"/>' +
        (f.clipped ? '<text x="' + cx + '" y="' + (cy + 124 * sc) + '" text-anchor="middle" fill="#c82d20" font-size="11" font-family="IBM Plex Sans, sans-serif">Belt clipped at rail</text>' : "");
    }

    var arrow = "";
    if (arrowDir !== 0) {
      var ay = cy - 126 * sc, col = arrowDir > 0 ? BLUE : ACCENT;
      var d = arrowDir > 0
        ? "M " + cx + " " + (ay - 12 * sc) + " L " + cx + " " + (ay + 12 * sc) + " M " + (cx - 5 * sc) + " " + (ay + 5 * sc) + " L " + cx + " " + (ay + 12 * sc) + " L " + (cx + 5 * sc) + " " + (ay + 5 * sc)
        : "M " + cx + " " + (ay + 12 * sc) + " L " + cx + " " + (ay - 12 * sc) + " M " + (cx - 5 * sc) + " " + (ay - 5 * sc) + " L " + cx + " " + (ay - 12 * sc) + " L " + (cx + 5 * sc) + " " + (ay - 5 * sc);
      arrow = '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (2.4 * sc) + '" stroke-linecap="round" stroke-linejoin="round"/>';
    }

    var rings = "";
    for (var tr = 0; tr < 5; tr++) {
      var ty = cy - 90 * sc + tr * 8 * sc;
      rings += '<line x1="' + (cx - 7 * sc) + '" y1="' + ty + '" x2="' + (cx + 7 * sc) + '" y2="' + ty + '" stroke="' + LINE + '" stroke-width="' + (1.8 * sc) + '"/>';
    }
    var rLungPath = 'M ' + (14 * sc) + ' ' + (-56 * sc) +
      ' C ' + (-8 * sc) + ' ' + (-62 * sc) + ',' + (-44 * sc) + ' ' + (-24 * sc) + ',' + (-46 * sc) + ' ' + (32 * sc) +
      ' C ' + (-46 * sc) + ' ' + (56 * sc) + ',' + (-26 * sc) + ' ' + (62 * sc) + ',' + (12 * sc) + ' ' + (52 * sc) +
      ' C ' + (22 * sc) + ' ' + (48 * sc) + ',' + (22 * sc) + ' ' + (-36 * sc) + ',' + (14 * sc) + ' ' + (-56 * sc) + ' Z';
    var lLungPath = 'M ' + (-14 * sc) + ' ' + (-56 * sc) +
      ' C ' + (8 * sc) + ' ' + (-62 * sc) + ',' + (44 * sc) + ' ' + (-24 * sc) + ',' + (46 * sc) + ' ' + (32 * sc) +
      ' C ' + (46 * sc) + ' ' + (56 * sc) + ',' + (26 * sc) + ' ' + (62 * sc) + ',' + (-6 * sc) + ' ' + (52 * sc) +
      ' C ' + (-2 * sc) + ' ' + (32 * sc) + ',' + (-12 * sc) + ' ' + (20 * sc) + ',' + (-22 * sc) + ' ' + (8 * sc) +
      ' C ' + (-24 * sc) + ' ' + (-12 * sc) + ',' + (-20 * sc) + ' ' + (-38 * sc) + ',' + (-14 * sc) + ' ' + (-56 * sc) + ' Z';
    var bronchi2d =
      '<path d="M ' + (cx - 32 * sc) + ' ' + (cy - 26 * sc) + ' L ' + (cx - 54 * sc) + ' ' + (cy - 34 * sc) +
        ' M ' + (cx - 32 * sc) + ' ' + (cy - 26 * sc) + ' L ' + (cx - 58 * sc) + ' ' + (cy + 2 * sc) +
        ' M ' + (cx - 44 * sc) + ' ' + (cy - 12 * sc) + ' L ' + (cx - 48 * sc) + ' ' + (cy + 28 * sc) + '" fill="none" stroke="' + BLUE + '" stroke-width="' + (1.5 * sc) + '" opacity="0.55" stroke-linecap="round"/>';

    var leftCol = f.het > 0.05 ? AMBER : BLUE;
    var diaY = cy + 74 * sc + abPx, diaArch = cy + 44 * sc + abPx * 1.12;
    this.svg.innerHTML =
      '<rect x="' + (cx - 8 * sc) + '" y="' + (cy - 108 * sc) + '" width="' + (16 * sc) + '" height="' + (56 * sc) + '" rx="' + (3 * sc) + '" fill="#e5d9c7" stroke="' + INK + '" stroke-width="' + (1.4 * sc) + '" opacity="0.85"/>' +
      rings +
      '<path d="M ' + (cx - 6 * sc) + ' ' + (cy - 54 * sc) + ' L ' + (cx - 34 * sc) + ' ' + (cy - 26 * sc) + ' M ' + (cx + 6 * sc) + ' ' + (cy - 54 * sc) + ' L ' + (cx + 34 * sc) + ' ' + (cy - 26 * sc) + '" fill="none" stroke="' + INK + '" stroke-width="' + (4.5 * sc) + '" stroke-linecap="round" opacity="0.65"/>' +
      '<rect x="' + (cx - 16 * sc) + '" y="' + (cy - 103 * sc) + '" width="' + (16 * sc - glotGap * 0.5) + '" height="' + (7 * sc) + '" rx="2" fill="' + (f.closed ? ACCENT : BLUE) + '"/>' +
      '<rect x="' + (cx + glotGap * 0.5) + '" y="' + (cy - 103 * sc) + '" width="' + (16 * sc - glotGap * 0.5) + '" height="' + (7 * sc) + '" rx="2" fill="' + (f.closed ? ACCENT : BLUE) + '"/>' +
      arrow +
      '<g transform="translate(' + (cx - 36 * sc) + ',' + (cy + 4 * sc) + ') scale(' + expR.toFixed(3) + ',' + (0.94 + 0.14 * expR).toFixed(3) + ')">' +
        '<path d="' + rLungPath + '" fill="' + BLUE + '" opacity="0.25" stroke="' + BLUE + '" stroke-width="' + (1.8 * sc) + '"/></g>' +
      bronchi2d +
      '<g transform="translate(' + (cx + 36 * sc) + ',' + (cy + 4 * sc) + ') scale(' + expL.toFixed(3) + ',' + (0.94 + 0.14 * expL).toFixed(3) + ')">' +
        '<path d="' + lLungPath + '" fill="' + leftCol + '" opacity="0.28" stroke="' + leftCol + '" stroke-width="' + (1.8 * sc) + '"/></g>' +
      heart +
      '<path d="M ' + (cx - 94 * sc) + ' ' + diaY + ' Q ' + cx + ' ' + diaArch + ' ' + (cx + 94 * sc) + ' ' + diaY + '" fill="none" stroke="' + ACCENT + '" stroke-width="' + (4.8 * sc) + '" stroke-linecap="round"/>' +
      ribs + belt;
  };

  // ------------------------------------------------------------------
  // Toy Bell-Jar & Balloon Model (SVG)
  // ------------------------------------------------------------------
  P._renderJar = function (f) {
    var rect = this.stage.getBoundingClientRect();
    var w = Math.max(220, Math.floor(rect.width || 300)), h = Math.max(240, Math.floor(rect.height || 300));
    this.svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    var cx = w * 0.46, cy = h * 0.48, sc = Math.min(w, h) / 330;

    var vf = clamp(f.vFast, 0, 1.2), vs = clamp(f.vSlow, 0, 1.2);
    var r1 = (24 + 26 * vf) * sc, r2 = (24 + 26 * vs) * sc;
    var pull = clamp(f.ab, -0.25, 0.95) * 44 * sc;
    var jarL = cx - 84 * sc, jarR = cx + 84 * sc, jarBot = cy + 72 * sc, jarTop = cy - 72 * sc;
    var sheetMid = jarBot - 16 * sc + pull * 1.15;
    var col2 = f.het > 0.05 ? AMBER : BLUE;
    var arrowDir = Math.abs(f.flow) < 0.03 ? 0 : (f.flow > 0 ? 1 : -1);

    var gx = cx + 108 * sc, gy = cy - 45 * sc, gh = 96 * sc;
    var palv = clamp(f.alv || 0, -6, 6);
    var gMid = gy + gh * 0.5, gBar = (palv / 6) * (gh * 0.46);
    var gCol = palv < 0 ? BLUE : ACCENT;

    var arrow = "";
    if (arrowDir !== 0) {
      var ay = cy - 132 * sc, col = arrowDir > 0 ? BLUE : ACCENT;
      var d = arrowDir > 0
        ? "M " + cx + " " + (ay - 10 * sc) + " L " + cx + " " + (ay + 10 * sc) + " M " + (cx - 5 * sc) + " " + (ay + 4 * sc) + " L " + cx + " " + (ay + 10 * sc) + " L " + (cx + 5 * sc) + " " + (ay + 4 * sc)
        : "M " + cx + " " + (ay + 10 * sc) + " L " + cx + " " + (ay - 10 * sc) + " M " + (cx - 5 * sc) + " " + (ay - 4 * sc) + " L " + cx + " " + (ay - 10 * sc) + " L " + (cx + 5 * sc) + " " + (ay - 4 * sc);
      arrow = '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (2.4 * sc) + '" stroke-linecap="round" stroke-linejoin="round"/>';
    }

    this.svg.innerHTML =
      '<path d="M ' + (cx - 22 * sc) + ' ' + (jarTop - 32 * sc) + ' L ' + (cx - 22 * sc) + ' ' + (jarTop - 6 * sc) +
        ' C ' + (cx - 64 * sc) + ' ' + (jarTop - 2 * sc) + ',' + jarL + ' ' + (jarTop + 18 * sc) + ',' + jarL + ' ' + (jarTop + 44 * sc) +
        ' L ' + jarL + ' ' + jarBot + ' M ' + (cx + 22 * sc) + ' ' + (jarTop - 32 * sc) + ' L ' + (cx + 22 * sc) + ' ' + (jarTop - 6 * sc) +
        ' C ' + (cx + 64 * sc) + ' ' + (jarTop - 2 * sc) + ',' + jarR + ' ' + (jarTop + 18 * sc) + ',' + jarR + ' ' + (jarTop + 44 * sc) +
        ' L ' + jarR + ' ' + jarBot + '" fill="none" stroke="' + INK + '" stroke-width="' + (2.2 * sc) + '"/>' +
      '<rect x="' + (cx - 20 * sc) + '" y="' + (jarTop - 36 * sc) + '" width="' + (40 * sc) + '" height="' + (16 * sc) + '" fill="#c7b299" stroke="' + INK + '" stroke-width="' + (1.2 * sc) + '"/>' +
      '<path d="M ' + cx + ' ' + (jarTop - 48 * sc) + ' L ' + cx + ' ' + (cy - 34 * sc) + ' L ' + (cx - 38 * sc) + ' ' + (cy - 14 * sc) +
        ' M ' + cx + ' ' + (cy - 34 * sc) + ' L ' + (cx + 38 * sc) + ' ' + (cy - 14 * sc) + '" fill="none" stroke="' + INK + '" stroke-width="' + (5.5 * sc) + '" stroke-linecap="round"/>' +
      '<path d="M ' + cx + ' ' + (jarTop - 48 * sc) + ' L ' + cx + ' ' + (cy - 34 * sc) + ' L ' + (cx - 38 * sc) + ' ' + (cy - 14 * sc) +
        ' M ' + cx + ' ' + (cy - 34 * sc) + ' L ' + (cx + 38 * sc) + ' ' + (cy - 14 * sc) + '" fill="none" stroke="#f5f1e7" stroke-width="' + (2.8 * sc) + '" stroke-linecap="round"/>' +
      (f.closed ? '<rect x="' + (cx - 11 * sc) + '" y="' + (jarTop - 48 * sc) + '" width="' + (22 * sc) + '" height="' + (7 * sc) + '" fill="' + ACCENT + '"/>' : "") +
      arrow +
      '<ellipse cx="' + (cx - 38 * sc) + '" cy="' + (cy + 14 * sc) + '" rx="' + r1 + '" ry="' + (r1 * 1.28) + '" fill="' + BLUE + '" opacity="0.34" stroke="' + BLUE + '" stroke-width="' + (2 * sc) + '"/>' +
      '<ellipse cx="' + (cx + 38 * sc) + '" cy="' + (cy + 14 * sc) + '" rx="' + r2 + '" ry="' + (r2 * 1.28) + '" fill="' + col2 + '" opacity="0.34" stroke="' + col2 + '" stroke-width="' + (2 * sc) + '"/>' +
      '<path d="M ' + jarL + ' ' + jarBot + ' Q ' + cx + ' ' + sheetMid + ' ' + jarR + ' ' + jarBot + '" fill="none" stroke="' + ACCENT + '" stroke-width="' + (5 * sc) + '" stroke-linecap="round"/>' +
      '<line x1="' + cx + '" y1="' + ((jarBot + sheetMid) * 0.5) + '" x2="' + cx + '" y2="' + ((jarBot + sheetMid) * 0.5 + 22 * sc) + '" stroke="' + INK + '" stroke-width="' + (2 * sc) + '"/>' +
      '<circle cx="' + cx + '" cy="' + ((jarBot + sheetMid) * 0.5 + 26 * sc) + '" r="' + (6 * sc) + '" fill="' + ACCENT + '"/>' +
      '<line x1="' + gx + '" y1="' + gy + '" x2="' + gx + '" y2="' + (gy + gh) + '" stroke="' + LINE + '" stroke-width="' + (5 * sc) + '" stroke-linecap="round"/>' +
      '<line x1="' + (gx - 6 * sc) + '" y1="' + gMid + '" x2="' + (gx + 6 * sc) + '" y2="' + gMid + '" stroke="' + MUTED + '" stroke-width="1"/>' +
      '<line x1="' + gx + '" y1="' + gMid + '" x2="' + gx + '" y2="' + (gMid - gBar) + '" stroke="' + gCol + '" stroke-width="' + (5 * sc) + '" stroke-linecap="round"/>' +
      '<text x="' + gx + '" y="' + (gy - 8 * sc) + '" text-anchor="middle" fill="' + MUTED + '" font-size="10.5" font-family="IBM Plex Sans, sans-serif">P_alv</text>' +
      '<text x="' + gx + '" y="' + (gy + gh + 14 * sc) + '" text-anchor="middle" fill="' + gCol + '" font-size="10.5" font-family="IBM Plex Sans, sans-serif">' + (palv >= 0 ? "+" : "") + palv.toFixed(1) + '</text>';
  };

  P.update = function (f) {
    if (!f) return;
    this.lastFrame = f;
    if (this.is3DMode() && this.threeReady) this._render3D(f);
    else if (this.mode === "jar") this._renderJar(f);
    else this._renderDiagram(f);

    var phase = "End-expiratory pause";
    if (f.closed && f.pmus > 0.4) phase = "Occluded airway \u00b7 180\u00b0 paradoxical effort";
    else if (f.closed) phase = "Glottis closed (hold / swallow)";
    else if (f.flow > 0.03) phase = "Breathing in";
    else if (f.flow < -0.03) phase = "Breathing out";
    else if (f.pmus === 0 && f.vol < 0.02) phase = "Central pause";
    var extra = f.clipped ? " \u00b7 belt clipped" : "";
    this.caption.textContent = phase + " (" + (f.flow >= 0 ? "+" : "") + f.flow.toFixed(2) + " L/s, " + f.vol.toFixed(2) + " L" + extra + ")";
  };

  if (typeof module !== "undefined" && module.exports) module.exports = BreathAnatomy;
  else root.BreathAnatomy = BreathAnatomy;
})(typeof globalThis !== "undefined" ? globalThis : this);

