'use strict';
/**
 * Rhino Manager: drawing the reserve boundary and reading boundary files in the browser.
 *
 * Shared by the setup page and the Settings page. Draws the outline as SVG (no map service
 * is needed, so nothing about the reserve leaves the PC) and reads the files a person
 * chooses into the { name, data } form the program expects.
 */
window.RhinoBoundaryView = (function boundaryView() {
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const PADDING = 0.06;
    const CHUNK = 0x8000;
    const DEG = Math.PI / 180;

    /**
     * Read chosen files as base64.
     *
     * @param {FileList|File[]} files The files.
     * @returns {Promise<Array<{name: string, data: string}>>} Name and base64 contents.
     */
    async function readFiles(files) {
        const out = [];
        for (const file of Array.from(files)) {
            const bytes = new Uint8Array(await file.arrayBuffer());
            let binary = '';
            for (let i = 0; i < bytes.length; i += CHUNK) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
            }
            out.push({ name: file.name, data: window.btoa(binary) });
        }
        return out;
    }

    /**
     * Draw a boundary, and optionally points, into an SVG element. Longitude is squeezed by the
     * cosine of the latitude so the shape is not stretched.
     *
     * @param {SVGElement} svg The element.
     * @param {Object} boundary The boundary (rings of [lon, lat], bbox).
     * @param {Array<number[]>} [points] Points [lon, lat] to show as dots.
     * @returns {void}
     */
    function draw(svg, boundary, points) {
        while (svg.firstChild) {
            svg.removeChild(svg.firstChild);
        }
        if (!boundary) {
            return;
        }
        const box = boundary.bbox;
        const squeeze = Math.cos(((box[1] + box[3]) / 2) * DEG);
        const width = (box[2] - box[0]) * squeeze;
        const height = box[3] - box[1];
        const pad = Math.max(width, height) * PADDING;
        const x = lon => (lon - box[0]) * squeeze;
        const y = lat => box[3] - lat;
        svg.setAttribute('viewBox', [-pad, -pad, width + 2 * pad, height + 2 * pad].join(' '));
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('class', 'outline');
        path.setAttribute(
            'd',
            boundary.rings
                .map(ring => {
                    return (
                        'M' +
                        ring.map(p => x(p[0]).toFixed(6) + ' ' + y(p[1]).toFixed(6)).join('L') +
                        'Z'
                    );
                })
                .join('')
        );
        svg.appendChild(path);
        const radius = Math.max(width, height) / 220;
        (points || []).forEach(p => {
            const dot = document.createElementNS(SVG_NS, 'circle');
            dot.setAttribute('class', 'dot');
            dot.setAttribute('cx', x(p[0]));
            dot.setAttribute('cy', y(p[1]));
            dot.setAttribute('r', radius);
            svg.appendChild(dot);
        });
    }

    /**
     * Make a drop zone: click to choose files, or drag them onto it.
     *
     * @param {Element} zone The drop-zone element (it holds an <input type="file">).
     * @param {function(FileList): void} onFiles Called with the files.
     * @returns {void}
     */
    function dropZone(zone, onFiles) {
        const input = zone.querySelector('input[type=file]');
        zone.addEventListener('click', event => {
            if (event.target !== input) {
                input.click();
            }
        });
        input.addEventListener('change', () => {
            if (input.files.length > 0) {
                onFiles(input.files);
            }
        });
        zone.addEventListener('dragover', event => {
            event.preventDefault();
            zone.classList.add('over');
        });
        zone.addEventListener('dragleave', () => zone.classList.remove('over'));
        zone.addEventListener('drop', event => {
            event.preventDefault();
            zone.classList.remove('over');
            if (event.dataTransfer.files.length > 0) {
                onFiles(event.dataTransfer.files);
            }
        });
    }

    return { readFiles, draw, dropZone };
})();
