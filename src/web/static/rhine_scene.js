import * as THREE from "./vendor/three.module.min.js";
/**
 * Rhine Lab 3D Archive Bank (inspired by LBEILC/RhineLabUI)
 * - Telephoto low-FOV perspective camera (azimuth ~59deg, elevation ~19deg)
 * - Parallel columns (6 CS domains + flanking reserve columns)
 * - Frosted warm-ivory acrylic cartridges with metallic corner pins,
 *   printed Rhine Lab micro-labels, and warm apricot-gold active edge glow
 * - Critically-damped smooth vertical extraction + neighbor shoulder wave
 *
 * TypeScript 移植自原 Python 项目的 web/static/rhine_scene.js（行为保持一致）。
 */
const CARD_W = 5.0;
const CARD_H = 3.7;
const CARD_D = 0.24;
const COL_SPACING = 5.45;
const ROW_SPACING = 0.64;
const THEME_PALETTES = {
    day: {
        bg: 0xf4f0e8,
        fog: 0xf4f0e8,
        hemiSky: 0xffffff,
        hemiGround: 0xd5c4ae,
        hemiInt: 0.98,
        keyColor: 0xfff8ee,
        keyInt: 1.75,
        fillColor: 0xffffff,
        fillInt: 0.65,
        slabColor: 0xfbf8f2,
        slabActive: 0xfffdf9,
        topCap: 0xf5efe5,
        pinColor: 0x9b9488,
        spineIdle: 0xf0e9dc,
        spineActive: 0xebbb6b,
        spineEmissive: 0xe0a23e,
        floorColor: 0xede7dc,
    },
    night: {
        bg: 0x0b1220,
        fog: 0x0b1220,
        hemiSky: 0xc2dcff,
        hemiGround: 0x1e2c45,
        hemiInt: 1.05,
        keyColor: 0xd4e7ff, // Crisp silver-blue moonlight key
        keyInt: 2.35,
        fillColor: 0x7cb0f8, // Cool lunar rim backlight
        fillInt: 1.35,
        slabColor: 0x2c3b54, // Moonlit frosted slate-glass (clearly visible!)
        slabActive: 0x4b638a, // Luminous highlighted active cartridge
        slabActiveEmissive: 0x1c2d4a,
        topCap: 0x627ba6, // Silver-blue moonlit top bevel catchlight
        topCapActive: 0xa6c4ee, // Bright moonlit silver top edge on active card
        pinColor: 0xb8d0f2,
        spineIdle: 0x415678,
        spineActive: 0xffba57, // Warm golden-amber signal spine
        spineEmissive: 0xf2992e,
        floorColor: 0x09101c,
        exposure: 1.22,
    },
};
function makeLabelTexture(fileCode, domainLabel, level) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#faf8f4";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "rgba(24,24,24,0.28)";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 124);
    ctx.fillStyle = "#181818";
    ctx.font = "700 18px Consolas, monospace";
    ctx.fillText("RHINE LAB, LLC", 14, 30);
    // Mini barcode block
    ctx.fillRect(190, 16, 48, 12);
    ctx.fillStyle = "rgba(24,24,24,0.22)";
    ctx.fillRect(14, 42, 228, 2);
    ctx.fillStyle = "#181818";
    ctx.font = "800 32px Consolas, monospace";
    ctx.fillText(`NO.${fileCode}`, 14, 84);
    ctx.fillStyle = "#c97e24";
    ctx.font = "700 18px Consolas, monospace";
    ctx.fillText(`${domainLabel.toUpperCase()} · L${level}`, 14, 112);
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    return tex;
}
export class RhineArchiveScene {
    constructor(canvas, container, options = {}) {
        this.theme = "day";
        this.columns = []; // [{ domain, label, cards: [...] }]
        this.activeCol = 0;
        this.activeRow = 0;
        this.detailOpen = false;
        this.extractMode = false;
        this.isActive = false;
        this._rafId = null;
        this.cardMeshes = []; // interactive card entries (windowed around activeRow)
        this.decoMeshes = []; // flanking decorative slabs
        this.labelTexCache = new Map();
        this.windowAnchorRow = -999;
        this.raycaster = new THREE.Raycaster();
        this.pointer = new THREE.Vector2();
        // Smooth camera state
        this.camTarget = new THREE.Vector3(0, 1.5, 0);
        this.camCurrentTarget = new THREE.Vector3(0, 1.5, 0);
        this.camDetailBlend = 0;
        this.extractBlend = 0;
        this.canvas = canvas;
        this.container = container;
        this.onSelectCard = options.onSelectCard;
        this.onOpenActiveCard = options.onOpenActiveCard;
        this._initRenderer();
        this._initLighting();
        this._bindEvents();
    }
    _getSize() {
        const w = Math.max(320, this.container.clientWidth || window.innerWidth);
        const h = Math.max(320, this.container.clientHeight || window.innerHeight);
        return { w, h };
    }
    resize() {
        const { w, h } = this._getSize();
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
    }
    setActive(active) {
        this.isActive = !!active;
        if (this.isActive) {
            this.resize();
            if (!this._rafId) {
                this._animate();
            }
        }
        else if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
    }
    _initRenderer() {
        const { w, h } = this._getSize();
        this.renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            antialias: true,
            alpha: false,
            powerPreference: "high-performance",
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(w, h, false);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;
        this.scene = new THREE.Scene();
        const p = THEME_PALETTES[this.theme];
        this.scene.background = new THREE.Color(p.bg);
        this.scene.fog = new THREE.Fog(p.fog, 26, 62);
        // Telephoto low-FOV camera inspired by RhineLabUI (fov 24, azimuth ~58deg, elevation ~19.5deg)
        this.camera = new THREE.PerspectiveCamera(24, w / h, 0.5, 160);
        this.archiveGroup = new THREE.Group();
        this.scene.add(this.archiveGroup);
        // Subtle matte studio floor
        const floorGeo = new THREE.PlaneGeometry(180, 180);
        this.floorMat = new THREE.MeshStandardMaterial({
            color: p.floorColor,
            roughness: 0.92,
            metalness: 0.0,
        });
        const floor = new THREE.Mesh(floorGeo, this.floorMat);
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = -0.05;
        floor.receiveShadow = true;
        this.scene.add(floor);
    }
    _initLighting() {
        const p = THEME_PALETTES[this.theme];
        this.hemiLight = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiInt);
        this.scene.add(this.hemiLight);
        this.keyLight = new THREE.DirectionalLight(p.keyColor, p.keyInt);
        this.keyLight.position.set(-10, 18, 8);
        this.keyLight.castShadow = true;
        this.keyLight.shadow.mapSize.width = 2048;
        this.keyLight.shadow.mapSize.height = 2048;
        this.keyLight.shadow.camera.near = 2;
        this.keyLight.shadow.camera.far = 65;
        const d = 24;
        this.keyLight.shadow.camera.left = -d;
        this.keyLight.shadow.camera.right = d;
        this.keyLight.shadow.camera.top = d;
        this.keyLight.shadow.camera.bottom = -d;
        this.keyLight.shadow.bias = -0.0005;
        this.scene.add(this.keyLight);
        this.fillLight = new THREE.DirectionalLight(p.fillColor, p.fillInt);
        this.fillLight.position.set(12, 10, -10);
        this.scene.add(this.fillLight);
        // Dynamic warm-lunar highlight point light that tracks the active cartridge in Night Mode
        this.activePointLight = new THREE.PointLight(0xffd394, 0, 12, 1.5);
        this.activePointLight.position.set(0, 4, 0);
        this.scene.add(this.activePointLight);
        // Soft cool lunar rim light from upper-right sky (active in Night Mode)
        this.moonRimLight = new THREE.DirectionalLight(0xa8ceff, 0);
        this.moonRimLight.position.set(18, 22, 12);
        this.scene.add(this.moonRimLight);
    }
    setTheme(theme) {
        this.theme = theme === "night" ? "night" : "day";
        const p = THEME_PALETTES[this.theme];
        const isNight = this.theme === "night";
        this.renderer.toneMappingExposure = p.exposure || 1.15;
        this.scene.background.setHex(p.bg);
        this.scene.fog.color.setHex(p.fog);
        this.floorMat.color.setHex(p.floorColor);
        this.hemiLight.color.setHex(p.hemiSky);
        this.hemiLight.groundColor.setHex(p.hemiGround);
        this.hemiLight.intensity = p.hemiInt;
        this.keyLight.color.setHex(p.keyColor);
        this.keyLight.intensity = p.keyInt;
        this.fillLight.color.setHex(p.fillColor);
        this.fillLight.intensity = p.fillInt;
        this.moonRimLight.intensity = isNight ? 1.1 : 0;
        this.activePointLight.intensity = isNight ? 4.2 : 0;
        for (const item of this.cardMeshes) {
            item.topMat.color.setHex(p.topCap);
            item.pinMat.color.setHex(p.pinColor);
        }
        for (const dm of this.decoMeshes) {
            dm.bodyMat.color.setHex(p.slabColor);
            dm.topMat.color.setHex(p.topCap);
        }
        this._refreshCardMaterials();
    }
    setDetailOpen(open) {
        this.detailOpen = !!open;
    }
    setExtractMode(extracting) {
        this.extractMode = !!extracting;
    }
    _buildCartridgeGroup(isInteractive, meta = null) {
        const p = THEME_PALETTES[this.theme];
        const group = new THREE.Group();
        // Main frosted acrylic slab body
        const bodyGeo = new THREE.BoxGeometry(CARD_W, CARD_H, CARD_D);
        const bodyMat = new THREE.MeshPhysicalMaterial({
            color: p.slabColor,
            roughness: 0.28,
            metalness: 0.02,
            clearcoat: 0.45,
            clearcoatRoughness: 0.24,
            transparent: true,
            opacity: isInteractive ? 0.94 : 0.82,
        });
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.position.y = CARD_H / 2;
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);
        // Top recessed bevel rail
        const topGeo = new THREE.BoxGeometry(CARD_W - 0.16, 0.06, CARD_D - 0.04);
        const topMat = new THREE.MeshStandardMaterial({
            color: p.topCap,
            roughness: 0.35,
            metalness: 0.06,
        });
        const topCap = new THREE.Mesh(topGeo, topMat);
        topCap.position.y = CARD_H + 0.03;
        topCap.castShadow = true;
        group.add(topCap);
        // Metallic corner rivets on top edge
        const pinGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10);
        const pinMat = new THREE.MeshStandardMaterial({
            color: p.pinColor,
            roughness: 0.25,
            metalness: 0.75,
        });
        for (const px of [-CARD_W / 2 + 0.28, CARD_W / 2 - 0.28]) {
            const pin = new THREE.Mesh(pinGeo, pinMat);
            pin.position.set(px, CARD_H + 0.065, 0);
            group.add(pin);
        }
        // Left vertical apricot-gold illumination spine (Rhine Lab signature selected bar)
        const spineGeo = new THREE.BoxGeometry(0.11, CARD_H - 0.18, CARD_D + 0.02);
        const spineMat = new THREE.MeshStandardMaterial({
            color: p.spineIdle,
            emissive: 0x000000,
            emissiveIntensity: 0.0,
            roughness: 0.3,
        });
        const spine = new THREE.Mesh(spineGeo, spineMat);
        spine.position.set(-CARD_W / 2 + 0.06, CARD_H / 2, 0);
        group.add(spine);
        if (isInteractive && meta) {
            // Printed Rhine Lab micro-label on front face near top-left (cached per card)
            const texKey = `${meta.fileCode}:${meta.domain}:${meta.level}`;
            let labelTex = this.labelTexCache.get(texKey);
            if (!labelTex) {
                labelTex = makeLabelTexture(meta.fileCode, meta.domain, meta.level);
                if (this.labelTexCache.size > 160) {
                    const firstKey = this.labelTexCache.keys().next().value;
                    const old = this.labelTexCache.get(firstKey);
                    if (old)
                        old.dispose();
                    this.labelTexCache.delete(firstKey);
                }
                this.labelTexCache.set(texKey, labelTex);
            }
            const labelGeo = new THREE.PlaneGeometry(1.15, 0.56);
            const labelMat = new THREE.MeshBasicMaterial({ map: labelTex });
            const label = new THREE.Mesh(labelGeo, labelMat);
            label.position.set(-CARD_W / 2 + 0.92, CARD_H - 0.52, CARD_D / 2 + 0.006);
            group.add(label);
            // Attach raycast metadata
            body.userData = { colIdx: meta.colIdx, rowIdx: meta.rowIdx };
            topCap.userData = { colIdx: meta.colIdx, rowIdx: meta.rowIdx };
            spine.userData = { colIdx: meta.colIdx, rowIdx: meta.rowIdx };
        }
        return { group, body, bodyMat, topMat, pinMat, spineMat };
    }
    setColumns(columns) {
        this.columns = columns;
        const numCols = columns.length;
        this.activeCol = Math.min(this.activeCol, Math.max(0, numCols - 1));
        this.activeRow = 0;
        this.windowAnchorRow = -999;
        this._rebuildWindow(0);
        this.select(this.activeCol, 0, true);
    }
    _rebuildWindow(anchorRow) {
        // Virtualize 3D archive bank to a crisp 16-row sliding window around anchorRow
        // so 800+ real cards render at silky 60fps with constant GPU memory.
        while (this.archiveGroup.children.length > 0) {
            this.archiveGroup.remove(this.archiveGroup.children[0]);
        }
        this.cardMeshes = [];
        this.decoMeshes = [];
        this.windowAnchorRow = anchorRow;
        const numCols = this.columns.length;
        const halfWin = 7; // 15 slots: anchorRow - 7 .. anchorRow + 7
        for (let c = -2; c < numCols + 2; c++) {
            const colX = c * COL_SPACING;
            const isRealCol = c >= 0 && c < numCols;
            const realCards = isRealCol ? this.columns[c].cards : [];
            for (let slot = -halfWin; slot <= halfWin; slot++) {
                const cardIdx = isRealCol ? anchorRow + slot : -1;
                const hasRealCard = isRealCol && cardIdx >= 0 && cardIdx < realCards.length;
                const rowZ = -(slot + halfWin) * ROW_SPACING;
                if (hasRealCard) {
                    const card = realCards[cardIdx];
                    const built = this._buildCartridgeGroup(true, {
                        colIdx: c,
                        rowIdx: cardIdx,
                        fileCode: card.fileCode,
                        domain: card.domain,
                        level: card.level,
                    });
                    built.group.position.set(colX, 0, rowZ);
                    this.archiveGroup.add(built.group);
                    this.cardMeshes.push({
                        ...built,
                        colIdx: c,
                        rowIdx: cardIdx,
                        card,
                        baseY: 0,
                        currentY: cardIdx === this.activeRow && c === this.activeCol ? 1.65 : 0,
                        velocityY: 0,
                    });
                }
                else {
                    const built = this._buildCartridgeGroup(false);
                    built.group.position.set(colX, 0, rowZ);
                    this.archiveGroup.add(built.group);
                    this.decoMeshes.push({
                        ...built,
                        colIdx: c,
                        rowIdx: cardIdx,
                        currentY: 0,
                    });
                }
            }
        }
        this._refreshCardMaterials();
    }
    select(colIdx, rowIdx, immediate = false) {
        if (!this.columns.length)
            return;
        this.activeCol = (colIdx + this.columns.length) % this.columns.length;
        const colCards = this.columns[this.activeCol].cards;
        if (colCards.length > 0) {
            this.activeRow = (rowIdx + colCards.length) % colCards.length;
        }
        else {
            this.activeRow = 0;
        }
        // Re-center 3D sliding window when moving outside the middle of the current window
        if (Math.abs(this.activeRow - this.windowAnchorRow) > 3) {
            this._rebuildWindow(this.activeRow);
        }
        const activeEntry = this.cardMeshes.find((m) => m.colIdx === this.activeCol && m.rowIdx === this.activeRow);
        if (activeEntry) {
            this.camTarget.set(activeEntry.group.position.x + 1.15, 2.6, activeEntry.group.position.z - 0.2);
            if (immediate) {
                this.camCurrentTarget.copy(this.camTarget);
            }
        }
        this._refreshCardMaterials();
    }
    _refreshCardMaterials() {
        const p = THEME_PALETTES[this.theme];
        const isNight = this.theme === "night";
        for (const item of this.cardMeshes) {
            const isSelected = item.colIdx === this.activeCol && item.rowIdx === this.activeRow;
            item.bodyMat.color.setHex(isSelected ? p.slabActive : p.slabColor);
            item.bodyMat.emissive.setHex(isSelected && isNight ? (p.slabActiveEmissive || 0x1c2d4a) : 0x000000);
            item.bodyMat.emissiveIntensity = isSelected && isNight ? 0.55 : 0.0;
            item.topMat.color.setHex(isSelected && p.topCapActive ? p.topCapActive : p.topCap);
            item.spineMat.color.setHex(isSelected ? p.spineActive : p.spineIdle);
            item.spineMat.emissive.setHex(isSelected ? p.spineEmissive : 0x000000);
            item.spineMat.emissiveIntensity = isSelected ? (isNight ? 1.45 : 0.55) : 0.0;
        }
    }
    _bindEvents() {
        if (typeof ResizeObserver !== "undefined") {
            this._ro = new ResizeObserver(() => {
                if (this.isActive)
                    this.resize();
            });
            this._ro.observe(this.container);
        }
        window.addEventListener("resize", () => {
            if (this.isActive)
                this.resize();
        });
        this.canvas.addEventListener("pointerdown", (e) => {
            if (e.button !== 0)
                return;
            const rect = this.canvas.getBoundingClientRect();
            this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
            this.raycaster.setFromCamera(this.pointer, this.camera);
            const targets = [];
            for (const m of this.cardMeshes)
                targets.push(m.body);
            const hits = this.raycaster.intersectObjects(targets, false);
            if (hits.length > 0) {
                const { colIdx, rowIdx } = hits[0].object.userData;
                if (colIdx === this.activeCol && rowIdx === this.activeRow) {
                    if (this.onOpenActiveCard)
                        this.onOpenActiveCard();
                }
                else {
                    if (this.onSelectCard)
                        this.onSelectCard(colIdx, rowIdx);
                }
            }
        });
    }
    _animate() {
        if (!this.isActive) {
            this._rafId = null;
            return;
        }
        this._rafId = requestAnimationFrame(() => this._animate());
        // 1. Critically-damped lift for active card + sympathetic shoulder wave on neighbors
        // When extractMode is true, the active cartridge fully extracts out of the rack and angles toward the camera!
        this.extractBlend += ((this.extractMode ? 1 : 0) - this.extractBlend) * 0.11;
        for (const item of this.cardMeshes) {
            const isSelected = item.colIdx === this.activeCol && item.rowIdx === this.activeRow;
            let targetY = 0;
            let targetRotY = 0;
            if (isSelected) {
                targetY = 1.65 + this.extractBlend * 3.15; // Rises cleanly above entire rack (up to ~4.8 units)
                targetRotY = this.extractBlend * 0.26; // Gently presents front face & Rhine Lab label to viewer
            }
            else if (item.colIdx === this.activeCol) {
                const dist = Math.abs(item.rowIdx - this.activeRow);
                const waveScale = 1 - this.extractBlend * 0.7;
                if (dist === 1)
                    targetY = 0.34 * waveScale;
                else if (dist === 2)
                    targetY = 0.12 * waveScale;
            }
            else if (Math.abs(item.colIdx - this.activeCol) === 1) {
                const dist = Math.abs(item.rowIdx - this.activeRow);
                if (dist === 0)
                    targetY = 0.16 * (1 - this.extractBlend * 0.7);
            }
            item.currentY += (targetY - item.currentY) * 0.14;
            item.group.position.y = item.currentY;
            item.group.rotation.y += (targetRotY - item.group.rotation.y) * 0.12;
            if (isSelected && this.activePointLight) {
                this.activePointLight.position.set(item.group.position.x - 1.2, item.currentY + CARD_H * 0.72, item.group.position.z + 1.8);
            }
        }
        // 2. Smooth camera glide:
        // Idle: azimuth ~58deg, elevation ~19.5deg, radius 21.5
        // Extracted hero close-up: azimuth ~16deg, elevation ~12.5deg, radius 11.4 (RhineLabUI 39s close-up!)
        this.camDetailBlend += ((this.detailOpen ? 1 : 0) - this.camDetailBlend) * 0.1;
        this.camCurrentTarget.lerp(this.camTarget, 0.12);
        const ex = this.extractBlend;
        const azimuth = THREE.MathUtils.degToRad(58 - this.camDetailBlend * 14 - ex * 42);
        const elevation = THREE.MathUtils.degToRad(19.5 - this.camDetailBlend * 2.5 - ex * 7.0);
        const radius = 21.5 - this.camDetailBlend * 3.0 - ex * 10.1;
        const lookX = this.camCurrentTarget.x - ex * 1.15 + this.camDetailBlend * 1.9;
        const lookY = this.camCurrentTarget.y + ex * 3.85 + this.camDetailBlend * 0.35;
        const lookZ = this.camCurrentTarget.z + ex * 0.2;
        this.camera.position.set(lookX + radius * Math.cos(elevation) * Math.sin(azimuth), lookY + radius * Math.sin(elevation), lookZ + radius * Math.cos(elevation) * Math.cos(azimuth));
        this.camera.lookAt(lookX, lookY, lookZ);
        // Move key light with camera target so shadows stay crisp on any column
        this.keyLight.position.set(lookX - 10, 18, lookZ + 8);
        this.keyLight.target.position.set(lookX, 0, lookZ);
        this.keyLight.target.updateMatrixWorld();
        this.renderer.render(this.scene, this.camera);
    }
}
