// Shrinks the models and pictures and puts them into the app: node pack.mjs [names]
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const TO = '../apps/web/public/decks/';
const ALL = ['retro', 'classic', 'transparent', 'cyberpunk', 'neon', 'field', 'jaipur', 'record'];
const wanted = process.argv.slice(2);

for (const name of wanted.length ? wanted : ALL) {
  execFileSync(process.execPath, ['node_modules/@gltf-transform/cli/bin/cli.js', 'optimize', `out/${name}.glb`, `${TO}${name}.glb`,
    '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '1024',
    // The app looks parts up by name, so nothing may be merged
    '--flatten', 'false', '--join', 'false', '--instance', 'false', '--palette', 'false', '--simplify', 'false', '--prune-attributes', 'false'], { stdio: 'ignore' });
  if (name === 'record') continue;
  await sharp(`out/${name}-ao.png`).resize(1024).webp({ quality: 78 }).toFile(`${TO}${name}-ao.webp`);
  await sharp(`out/${name}.png`).trim({ threshold: 2 }).resize(300).webp({ quality: 84, alphaQuality: 90 }).toFile(`${TO}${name}.webp`);
}
if (!wanted.length) {
  for (const name of ['splatter', 'cosmic', 'wear', 'wear-label']) await sharp(`tex/${name}.png`).webp({ quality: name === 'wear' ? 62 : 80 }).toFile(`${TO}${name}.webp`);
  for (const name of ['groove-normal', 'groove-rough']) await sharp(`tex/${name}.png`).png({ compressionLevel: 9 }).toFile(`${TO}${name}.png`);
}
