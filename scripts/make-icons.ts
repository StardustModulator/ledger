/** Renders the app icon PNGs into public/icons. Run once after changing the logo: `pnpm tsx scripts/make-icons.ts`. */
import sharp from "sharp";

const mark = (pad: number) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#4f46e5"/>
  <g transform="translate(${pad} ${pad}) scale(${(512 - 2 * pad) / 48})">
    <path d="M16 12v20a4 4 0 0 0 4 4h13" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="33" cy="15" r="3" fill="#fff" opacity="0.7"/>
  </g>
</svg>`;

async function main() {
  const jobs: [string, number, number][] = [
    ["icon-192.png", 192, 40],
    ["icon-512.png", 512, 40],
    // Maskable icons need a wider safe zone because the OS crops them to its own shape.
    ["maskable-512.png", 512, 104],
    ["apple-touch-icon.png", 180, 40],
  ];
  for (const [file, size, pad] of jobs) {
    await sharp(Buffer.from(mark(pad)))
      .resize(size, size)
      .png()
      .toFile(`public/icons/${file}`);
    console.log(`public/icons/${file}`);
  }
}

void main();
