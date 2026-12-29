import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const map = {
  "butter-chicken": "butter-chicken-2.jpg",
  "chicken-biryani": "biryani-0.jpg",
  "paneer-butter-masala": "paneer-butter-masala-0.jpg",
  "palak-paneer": "palak-paneer-0.jpg",
  "paneer-tikka-masala": "paneer-tikka-masala-0.jpg",
  "garlic-naan": "garlic-naan-0.jpg",
  "masala-dosa": "masala-dosa-1.jpg",
  "veg-manchurian": "veg-manchurian-1.jpg",
  "samosa": "samosa-0.jpg",
  "tandoori-chicken": "tandoori-chicken-0.jpg",
  "gulab-jamun": "gulab-jamun-0.jpg",
  "kulfi-falooda": "kulfi-0.jpg",
  "mango-lassi": "mango-lassi-0.jpg",
  "masala-chai": "masala-chai-0.jpg",
};

const candidates = ".tmp/candidates";
const outDir = "public/demo";
fs.mkdirSync(outDir, { recursive: true });

const entries = new Map();
for (const file of fs.readdirSync(candidates)) {
  if (!file.endsWith(".json") && !file.endsWith(".jsonl")) continue;
  const text = fs.readFileSync(path.join(candidates, file), "utf8").trim();
  if (!text) continue;
  let parsed;
  if (file.endsWith(".json")) parsed = JSON.parse(text);
  else parsed = text.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
    entries.set(path.basename(item.file), item);
  }
}

const credits = [];
for (const [slug, source] of Object.entries(map)) {
  const input = path.join(candidates, source);
  const output = path.join(outDir, `${slug}.webp`);
  const info = await sharp(input)
    .rotate()
    .resize({ width: 800, height: 640, fit: "cover", withoutEnlargement: false })
    .webp({ quality: 76, effort: 4 })
    .toFile(output);
  const meta = entries.get(source);
  const artist = (meta?.artist ?? "Unknown")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  credits.push({
    slug,
    source: meta?.title ?? source,
    artist,
    license: meta?.license ?? "See source",
    page: meta?.page ?? "",
  });
  console.log(`${slug}.webp ${info.width}x${info.height} ${(info.size / 1024).toFixed(1)}KB`);
}

const lines = [
  "# Demo menu photography credits",
  "",
  "The demo menu photographs are sourced from Wikimedia Commons and resized/re-encoded to WebP for the seed menu.",
  "",
  "| Seed image | Original file | Author | License | Source |",
  "| --- | --- | --- | --- | --- |",
  ...credits.map(
    (c) =>
      `| \`${c.slug}.webp\` | ${c.source} | ${c.artist} | ${c.license} | [Commons](${c.page}) |`,
  ),
  "",
];
fs.writeFileSync(path.join(outDir, "CREDITS.md"), lines.join("\n"));
