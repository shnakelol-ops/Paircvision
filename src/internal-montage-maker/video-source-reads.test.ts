// @vitest-environment node
// Gallery videos are read with short slice reads (Match Clipper's createFileSource), never with Mediabunny's
// BlobSource, whose long-lived blob.stream() readers caused NotReadableError on Android (PR #383, field test R1).
// Real Mediabunny on real MP4 bytes (the Clipper's fixtures): only the browser's decoders are absent here.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MediaProbeError, probeVideo } from "./montage-render";

const bytes = readFileSync(new URL("../internal-match-clipper/__fixtures__/aac-faststart.mp4", import.meta.url));
const gallery = (name = "match.mp4") => new File([bytes], name, { type: "video/mp4" });

afterEach(() => vi.restoreAllMocks());

describe("gallery video reads", () => {
  it("never opens a long-lived stream on the picked file", async () => {
    const stream = vi.spyOn(Blob.prototype, "stream").mockImplementation(() => {
      throw new DOMException("The requested file could not be read", "NotReadableError");
    });
    // No decoders in Node, so probing stops at "cannot decode": it got past opening and parsing the container by slice reads alone.
    await expect(probeVideo(gallery())).rejects.toThrow(/cannot decode/);
    expect(stream).not.toHaveBeenCalled();
  });

  it("names the failure when the phone stops letting the page read the file", async () => {
    const failing = {
      size: bytes.byteLength,
      type: "video/mp4",
      name: "match.mp4",
      slice: () => ({ arrayBuffer: async () => { throw new DOMException("The requested file could not be read", "NotReadableError"); } }),
    } as unknown as File;
    const err = await probeVideo(failing).catch((e) => e);
    expect(err).toBeInstanceOf(MediaProbeError);
    expect(String(err.message)).toMatch(/match\.mp4/);
    expect(String(err.message)).toMatch(/NotReadableError/);
  });

  it("keeps BlobSource off every gallery video input in the renderer", () => {
    const src = readFileSync(new URL("./montage-render.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/BlobSource\(item\.file\)/);
    expect(src.match(/galleryVideoSource\(mb, /g)?.length).toBe(4);
  });
});
