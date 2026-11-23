export type FileKind = "jpeg" | "png" | "webp" | "heic" | "pdf";

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((b, i) => bytes[offset + i] === b);
const ascii = (bytes: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...bytes.subarray(from, to));

/** Identifies a file by its first bytes — never by its name or the type the browser claims. */
export function sniffFileKind(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "webp";
  if (
    ascii(bytes, 4, 8) === "ftyp" &&
    /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(ascii(bytes, 8, 12))
  )
    return "heic";
  if (ascii(bytes, 0, 5) === "%PDF-") return "pdf";
  return null;
}

/** Vercel functions accept request bodies up to 4.5 MB, so uploads are capped just below that. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
