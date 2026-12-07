import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve(process.cwd(), 'dist/content.css');
if (!fs.existsSync(target)) {
  console.error('dist/content.css not found');
  process.exit(1);
}

const css = fs.readFileSync(target, 'utf8');
// YouTube sets html { font-size: 10px }, which shrinks all Tailwind rem units to 62.5%.
// Convert rem to fixed px (1rem = 16px) in Shadow DOM content.css so sizing is OS & host-CSS independent.
const converted = css.replace(/(-?\d*\.?\d+)rem\b/g, (_m, num) => {
  const px = Math.round(parseFloat(num) * 16 * 100) / 100;
  return `${px}px`;
});

fs.writeFileSync(target, converted, 'utf8');
console.log('Converted rem -> px in dist/content.css');
