// Small PNG pictures for the tests: a gradient, so that each post looks different in the screenshots.
import { crc32, deflateSync } from "node:zlib";

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, sum]);
}

export function png(seed, width = 240, height = 320) {
  const tones = [0, 1, 2].map((index) => 60 + ((seed * (47 + index * 31) + index * 70) % 160));
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const light = (x / width + y / height) * 45 - 45 + (Math.hypot(x - width / 2, y - height * 0.45) < width * 0.26 ? 55 : 0);
    for (let tone = 0; tone < 3; tone += 1) rows[y * (width * 3 + 1) + 1 + x * 3 + tone] = Math.max(0, Math.min(255, tones[tone] + light));
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
