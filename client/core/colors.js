// A colour typed as text: the code box beside each colour swatch. Phones' own colour pickers
// (Android's in particular) offer only sliders, no hex, RGB or eyedropper, so the box is how a
// reader puts in an exact colour there. DOM-free; the page passes a name resolver for CSS names.

import { hslToHex } from '../vendor/dialogue-colors/utils.js';

const hex2 = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
// a number, or a percentage of `full`
const channel = (s, full) => (s.endsWith('%') ? (parseFloat(s) / 100) * full : parseFloat(s));
const NUM = /^-?(?:\d+\.?\d*|\.\d+)%?$/;

/**
 * '#rrggbb' for what the reader typed, or null when it isn't a colour. Takes hex with or without
 * '#' (3, 4, 6 or 8 digits; alpha is dropped), rgb()/rgba(), a bare "r, g, b", hsl()/hsla(), and,
 * when `resolveName` is given, anything else the browser reads as a colour (names like "teal").
 */
export function parseColorText(text, resolveName = null) {
    const s = String(text ?? '').trim().toLowerCase();
    if (!s || s.length > 60) return null;
    let m = /^#?([0-9a-f]{3,8})$/.exec(s);
    if (m && [3, 4, 6, 8].includes(m[1].length)) {
        const h = m[1].length <= 4 ? [...m[1].slice(0, 3)].map(c => c + c).join('') : m[1].slice(0, 6);
        return `#${h}`;
    }
    m = /^(rgba?|hsla?)?\s*\(?\s*([^()]*?)\s*\)?$/.exec(s);
    if (m && (m[1] || /^[\d.\s,%]+$/.test(m[2]))) {
        const parts = m[2].split(/[\s,/]+/).filter(Boolean);
        if ((parts.length === 3 || parts.length === 4) && parts.every(p => NUM.test(p.replace(/deg$/, '')))) {
            if (m[1]?.startsWith('hsl')) {
                const [h, sat, l] = [parseFloat(parts[0]), parseFloat(parts[1]), parseFloat(parts[2])];
                if ([h, sat, l].every(Number.isFinite)) return hslToHex(((h % 360) + 360) % 360, Math.max(0, Math.min(100, sat)), l);
            } else if (!parts.slice(0, 3).some(p => p.endsWith('deg'))) {
                return `#${parts.slice(0, 3).map(p => hex2(channel(p, 255))).join('')}`;
            }
        }
    }
    if (resolveName && /^[a-z]+$/.test(s)) {
        const named = resolveName(s);
        return typeof named === 'string' && /^#[0-9a-f]{6}$/i.test(named) ? named.toLowerCase() : null;
    }
    return null;
}
