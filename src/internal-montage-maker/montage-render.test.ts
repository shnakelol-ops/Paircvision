import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaProbeError, probeImage, snapshotFile } from "./montage-render";

// A File from Android's picker is a live reference to the gallery entry. Once the entry changes after picking,
// Chrome rejects every read of that File; createImageBitmap reports it as this InvalidStateError.
const stale = new WeakSet<Blob>();
const undecodable = () => new DOMException("The source image could not be decoded.", "InvalidStateError");

beforeEach(() => {
  vi.stubGlobal("createImageBitmap", async (src: Blob) => {
    if (stale.has(src)) throw undecodable();
    return { width: 4032, height: 3024, close: () => undefined };
  });
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      width: number;
      height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      getContext() {
        return { drawImage: () => undefined };
      }
      async convertToBlob() {
        return new Blob(["thumb"], { type: "image/jpeg" });
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const jpeg = (name: string) => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], name, { type: "image/jpeg", lastModified: 1234 });

describe("snapshotFile", () => {
  it("copies the bytes, name, type and date into a separate in-memory File", async () => {
    const picked = jpeg("60999.jpg");
    const copy = await snapshotFile(picked);
    expect(copy).not.toBe(picked);
    expect(copy).toMatchObject({ name: "60999.jpg", type: "image/jpeg", lastModified: 1234, size: picked.size });
    expect(new Uint8Array(await copy.arrayBuffer())).toEqual(new Uint8Array(await picked.arrayBuffer()));
  });
});

describe("probeImage", () => {
  it("returns an in-memory copy that still decodes, repeatedly, after the picked file goes stale", async () => {
    const picked = [jpeg("60999.jpg"), jpeg("60951.jpg"), new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "screen.png", { type: "image/png" })];
    const probed = await Promise.all(picked.map((p) => probeImage(p)));
    for (const p of picked) stale.add(p);
    for (const [i, im] of probed.entries()) {
      expect(im).toMatchObject({ kind: "image", width: 4032, height: 3024 });
      expect(im.file).not.toBe(picked[i]);
      expect(im.file.name).toBe(picked[i].name);
      await expect(createImageBitmap(picked[i])).rejects.toThrow("could not be decoded");
      for (let run = 0; run < 2; run++) await expect(createImageBitmap(im.file, { imageOrientation: "from-image" })).resolves.toMatchObject({ width: 4032 });
    }
  });

  it("checks the image decodes at import and names the file when it cannot be read", async () => {
    const broken = jpeg("60999.jpg");
    vi.spyOn(broken, "arrayBuffer").mockRejectedValue(new DOMException("The file could not be read.", "NotReadableError"));
    await expect(probeImage(broken)).rejects.toThrow(MediaProbeError);
    await expect(probeImage(broken)).rejects.toThrow(/60999\.jpg: could not read this image/);
    vi.stubGlobal("createImageBitmap", async () => {
      throw undecodable();
    });
    await expect(probeImage(jpeg("60951.jpg"))).rejects.toThrow(/60951\.jpg: could not read this image \(InvalidStateError/);
  });
});
