let THREE;

try {
    THREE = await import('https://cdn.jsdelivr.net/npm/three@0.172.0/build/three.module.js');
} catch {
    THREE = null;
}

let disposeCurrent = () => {};

function isLowResourceDevice() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        (Number.isFinite(navigator.deviceMemory) && navigator.deviceMemory <= 2);
}

function dispose() {
    disposeCurrent();
    disposeCurrent = () => {};
}

function render(host, terrain) {
    dispose();
    if (!THREE || isLowResourceDevice() || !host || !terrain) return false;

    try {
        const { Scene, PerspectiveCamera, WebGLRenderer, BufferGeometry, Float32BufferAttribute,
            Mesh, MeshStandardMaterial, Color, HemisphereLight, DirectionalLight, Group, Vector3 } = THREE;
        const size = terrain.size;
        const values = terrain.elevationsMeters;
        if (!Number.isInteger(size) || size < 3 || values.length !== size * size) return false;

        const canvas = document.createElement('canvas');
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `${terrain.site} interactive 3D elevation terrain; drag to rotate and scroll to zoom`);
        host.replaceChildren(canvas);
        const scene = new Scene();
        const camera = new PerspectiveCamera(38, 1, 0.1, 50);
        camera.position.set(2.4, 2.4, 3.2);
        camera.lookAt(0, 0, 0);

        const renderer = new WebGLRenderer({
            canvas,
            antialias: false,
            alpha: true,
            powerPreference: 'low-power'
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setClearColor(0x06100c, 1);

        const minimum = terrain.minimumMeters;
        const range = Math.max(1, terrain.maximumMeters - minimum);
        const positions = [];
        const colors = [];
        for (let row = 0; row < size; row += 1) {
            for (let column = 0; column < size; column += 1) {
                const index = row * size + column;
                const normalizedHeight = (values[index] - minimum) / range;
                positions.push(
                    (column / (size - 1) - 0.5) * 2,
                    normalizedHeight * 0.8,
                    (row / (size - 1) - 0.5) * 2
                );
                const color = new Color().setHSL(
                    0.27 + normalizedHeight * 0.22,
                    0.5,
                    0.24 + normalizedHeight * 0.3
                );
                colors.push(color.r, color.g, color.b);
            }
        }

        const indices = [];
        for (let row = 0; row < size - 1; row += 1) {
            for (let column = 0; column < size - 1; column += 1) {
                const topLeft = row * size + column;
                const topRight = topLeft + 1;
                const bottomLeft = topLeft + size;
                const bottomRight = bottomLeft + 1;
                indices.push(topLeft, bottomLeft, topRight, bottomLeft, bottomRight, topRight);
            }
        }

        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        const terrainMesh = new Mesh(
            geometry,
            new MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 })
        );
        const group = new Group();
        group.add(terrainMesh);
        group.rotation.x = -0.55;
        scene.add(group);
        scene.add(new HemisphereLight(0xdfffe9, 0x18251d, 2.2));
        const sun = new DirectionalLight(0xffffff, 1.7);
        sun.position.set(-2, 4, 3);
        scene.add(sun);

        const resize = () => {
            const bounds = host.getBoundingClientRect();
            if (!bounds.width || !bounds.height) return;
            renderer.setSize(bounds.width, bounds.height, false);
            camera.aspect = bounds.width / bounds.height;
            camera.updateProjectionMatrix();
            renderer.render(scene, camera);
        };
        let dragStart = null;
        const pointerDown = event => {
            dragStart = { x: event.clientX, y: event.clientY };
            host.setPointerCapture(event.pointerId);
        };
        const pointerMove = event => {
            if (!dragStart) return;
            const deltaX = event.clientX - dragStart.x;
            const deltaY = event.clientY - dragStart.y;
            group.rotation.y += deltaX * 0.008;
            group.rotation.x = Math.max(-1.25, Math.min(0.1, group.rotation.x + deltaY * 0.005));
            dragStart = { x: event.clientX, y: event.clientY };
            renderer.render(scene, camera);
        };
        const pointerUp = () => { dragStart = null; };
        const wheel = event => {
            event.preventDefault();
            const distance = Math.max(2.4, Math.min(7, camera.position.length() + Math.sign(event.deltaY) * 0.25));
            camera.position.setLength(distance);
            camera.lookAt(new Vector3(0, 0, 0));
            renderer.render(scene, camera);
        };
        host.addEventListener('pointerdown', pointerDown);
        host.addEventListener('pointermove', pointerMove);
        host.addEventListener('pointerup', pointerUp);
        host.addEventListener('pointercancel', pointerUp);
        host.addEventListener('wheel', wheel, { passive: false });
        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(host);
        resize();

        disposeCurrent = () => {
            resizeObserver.disconnect();
            host.removeEventListener('pointerdown', pointerDown);
            host.removeEventListener('pointermove', pointerMove);
            host.removeEventListener('pointerup', pointerUp);
            host.removeEventListener('pointercancel', pointerUp);
            host.removeEventListener('wheel', wheel);
            geometry.dispose();
            terrainMesh.material.dispose();
            renderer.dispose();
            host.replaceChildren();
        };
        return true;
    } catch {
        dispose();
        return false;
    }
}

window.AgriMindTerrain = { render, dispose, isLowResourceDevice };
window.dispatchEvent(new CustomEvent('agrimind:three-ready', { detail: { available: Boolean(THREE) } }));
