import * as THREE from 'three';

/**
 * Generates a standard little-endian Binary STL buffer from a Three.js BufferGeometry.
 * Shifts geometry cleanly so boundingBox.min.z === 0 (flat on 3D printer build plate).
 */
export function generateBinarySTL(
  geometry: THREE.BufferGeometry,
  headerLabel = 'WardMesh Watertight Key STL (mm)',
): ArrayBuffer {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  if (!posAttr) return new ArrayBuffer(84);

  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  const offsetX = bb ? -(bb.min.x + bb.max.x) * 0.5 : 0;
  const offsetY = bb ? -(bb.min.y + bb.max.y) * 0.5 : 0;
  const offsetZ = bb ? -bb.min.z : 0;

  const arr = posAttr.array as Float32Array;
  const triCount = Math.floor(arr.length / 9);
  const bufferLength = 84 + triCount * 50;
  const buffer = new ArrayBuffer(bufferLength);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const encoder = new TextEncoder();
  const headerBytes = encoder.encode(headerLabel.slice(0, 79));
  for (let i = 0; i < headerBytes.length; i++) {
    view.setUint8(i, headerBytes[i]);
  }
  view.setUint32(80, triCount, true);

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const i = t * 9;
    const ax = arr[i] + offsetX,
      ay = arr[i + 1] + offsetY,
      az = arr[i + 2] + offsetZ;
    const bx = arr[i + 3] + offsetX,
      by = arr[i + 4] + offsetY,
      bz = arr[i + 5] + offsetZ;
    const cx = arr[i + 6] + offsetX,
      cy = arr[i + 7] + offsetY,
      cz = arr[i + 8] + offsetZ;

    // Face normal
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
      nx /= len;
      ny /= len;
      nz /= len;
    }

    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);

    view.setFloat32(offset + 12, ax, true);
    view.setFloat32(offset + 16, ay, true);
    view.setFloat32(offset + 20, az, true);

    view.setFloat32(offset + 24, bx, true);
    view.setFloat32(offset + 28, by, true);
    view.setFloat32(offset + 32, bz, true);

    view.setFloat32(offset + 36, cx, true);
    view.setFloat32(offset + 40, cy, true);
    view.setFloat32(offset + 44, cz, true);

    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return buffer;
}

/**
 * Generates a human-readable ASCII STL string from a Three.js BufferGeometry.
 */
export function generateAsciiSTL(
  geometry: THREE.BufferGeometry,
  solidName = 'wardmesh_key',
): string {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
  if (!posAttr) return `solid ${solidName}\nendsolid ${solidName}\n`;

  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  const offsetX = bb ? -(bb.min.x + bb.max.x) * 0.5 : 0;
  const offsetY = bb ? -(bb.min.y + bb.max.y) * 0.5 : 0;
  const offsetZ = bb ? -bb.min.z : 0;

  const arr = posAttr.array as Float32Array;
  const triCount = Math.floor(arr.length / 9);
  const lines: string[] = [`solid ${solidName}`];

  for (let t = 0; t < triCount; t++) {
    const i = t * 9;
    const ax = arr[i] + offsetX,
      ay = arr[i + 1] + offsetY,
      az = arr[i + 2] + offsetZ;
    const bx = arr[i + 3] + offsetX,
      by = arr[i + 4] + offsetY,
      bz = arr[i + 5] + offsetZ;
    const cx = arr[i + 6] + offsetX,
      cy = arr[i + 7] + offsetY,
      cz = arr[i + 8] + offsetZ;

    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
      nx /= len;
      ny /= len;
      nz /= len;
    }

    lines.push(
      `  facet normal ${nx.toFixed(6)} ${ny.toFixed(6)} ${nz.toFixed(6)}`,
      '    outer loop',
      `      vertex ${ax.toFixed(4)} ${ay.toFixed(4)} ${az.toFixed(4)}`,
      `      vertex ${bx.toFixed(4)} ${by.toFixed(4)} ${bz.toFixed(4)}`,
      `      vertex ${cx.toFixed(4)} ${cy.toFixed(4)} ${cz.toFixed(4)}`,
      '    endloop',
      '  endfacet',
    );
  }

  lines.push(`endsolid ${solidName}`, '');
  return lines.join('\n');
}

export function downloadSTLFile(
  geometry: THREE.BufferGeometry,
  filename: string,
  format: 'binary' | 'ascii',
) {
  const blob =
    format === 'binary'
      ? new Blob([generateBinarySTL(geometry)], { type: 'application/octet-stream' })
      : new Blob([generateAsciiSTL(geometry)], { type: 'text/plain;charset=utf-8' });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.stl') ? filename : `${filename}.stl`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
