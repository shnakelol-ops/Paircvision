import { describe, expect, it } from "vitest";
import { PerspectiveMesh, Texture } from "pixi.js";

// The lens detaches by destroying its mesh AND the mesh's geometry buffers
// (Pixi's Mesh.destroy() leaves the geometry, and so its GL buffers, behind).
// These tests pin the ownership assumption that makes `geometry.destroy(true)`
// safe: every PerspectiveMesh builds its own geometry, and the texture is untouched.
describe("Goal View mesh disposal ownership", () => {
  const tex = () => new Texture({ source: Texture.EMPTY.source });

  it("each PerspectiveMesh owns a private geometry and vertex buffers", () => {
    const texture = tex();
    const a = new PerspectiveMesh({ texture, verticesX: 8, verticesY: 8 });
    const b = new PerspectiveMesh({ texture, verticesX: 8, verticesY: 8 });
    expect(a.geometry).not.toBe(b.geometry);
    expect(a.geometry.buffers[0]).not.toBe(b.geometry.buffers[0]);
    expect(a.geometry.indexBuffer).not.toBe(b.geometry.indexBuffer);
  });

  it("destroying one mesh's geometry leaves a sibling mesh and the shared texture intact", () => {
    const texture = tex();
    const a = new PerspectiveMesh({ texture, verticesX: 8, verticesY: 8 });
    const b = new PerspectiveMesh({ texture, verticesX: 8, verticesY: 8 });
    const geo = a.geometry;
    const bBuffer = b.geometry.buffers[0];
    a.destroy();
    geo.destroy(true);
    expect(geo.buffers).toBeNull();
    expect(b.geometry.buffers[0]).toBe(bBuffer);
    expect(bBuffer.destroyed).toBe(false);
    expect(texture.source.destroyed).toBe(false);
  });
});
