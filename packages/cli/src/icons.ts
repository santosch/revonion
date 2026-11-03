// Icon files for the menu entries, made from the app's PNG icons: Windows and macOS both take a PNG
// as it is, inside their own container format.

/** An .ico holding one PNG (at most 256×256): a 6-byte header, one 16-byte entry, the PNG. */
export function icoFromPng(png: Uint8Array, size: number): Uint8Array {
  if (size > 256) throw new RangeError("An .ico image is at most 256×256.");
  const ico = new Uint8Array(22 + png.byteLength);
  const view = new DataView(ico.buffer);
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, 1, true); // one image
  view.setUint8(6, size % 256); // width (0 means 256)
  view.setUint8(7, size % 256); // height
  view.setUint16(10, 1, true); // colour planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, png.byteLength, true);
  view.setUint32(18, 22, true); // where the image starts
  ico.set(png, 22);
  return ico;
}

/** An .icns holding one 512×512 PNG (type ic09): an 8-byte header, then the entry with its 8-byte header. */
export function icnsFromPng(png512: Uint8Array): Uint8Array {
  const icns = new Uint8Array(16 + png512.byteLength);
  const view = new DataView(icns.buffer);
  const text = (at: number, value: string) => icns.set(new TextEncoder().encode(value), at);
  text(0, "icns");
  view.setUint32(4, icns.byteLength);
  text(8, "ic09");
  view.setUint32(12, 8 + png512.byteLength);
  icns.set(png512, 16);
  return icns;
}
