// node --test test/dialogue-colors.test.mjs   (from the extension folder; finds the Σ checkout beside it)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { addSpeaker, applyPreset, buildStylesheet, editGradient, startGradient, nextColor, normalizeRegistry, recolorAll, resolveKey, speakerClass } from '../client/core/registry.js';
import { cardRegistry, emptyDoc, normalizeDoc, overridesFor, setOverrides, updateEntry } from '../client/core/store.js';
import { attribute, expandNames, paintBody } from '../client/core/paint.js';
import { colorDistanceOklab } from '../client/vendor/dialogue-colors/gradients.js';
import { parseColorText } from '../client/core/colors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(here, '..');
const sigmaDir = [process.env.SIGMA_DIR, path.resolve(extDir, '../../../../ProjectSigma-main'), 'D:/ProjectSigma-main']
    .filter(Boolean).find(p => fs.existsSync(path.join(p, 'tools/extension-kit/index.mjs')));
const kit = (f) => pathToFileURL(path.join(sigmaDir, 'tools/extension-kit', f)).href;
const digest = (s) => { let h = 0x811c9dc5; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); };

// a reply body as the chat renders it: quotes as .cl-quote spans, *actions* as <em>
const BODY = '<p>Alice folded her arms.</p><p><span class="cl-quote">&quot;I am not doing this.&quot;</span></p>'
    + '<p>Bob laughed. <span class="cl-quote">&quot;You will,&quot;</span> he said. <em>She is so stubborn.</em></p>'
    + '<pre><code>"not a quote"</code></pre>';
const TEXT = 'Alice folded her arms.\n\n"I am not doing this."\n\nBob laughed. "You will," he said. *She is so stubborn.*\n\n```\n"not a quote"\n```';

// ---------- the speaker table ----------

test('new speakers take distinct palette colours; aliases resolve; unsafe names are refused', () => {
    const reg = Object.create(null);
    const a = addSpeaker(reg, 'Alice', { theme: 'pastel', dark: true });
    const b = addSpeaker(reg, 'Bob', { theme: 'pastel', dark: true });
    assert.ok(a.created && b.created);
    assert.ok(colorDistanceOklab(a.entry.color, b.entry.color) * 100 >= 8, 'two speakers never share a colour');
    assert.equal(addSpeaker(reg, 'alice').created, false, 'a name is matched without case');
    updateEntry(reg, 'bob', { aliases: ['Bobby', 'the stranger'] });
    assert.equal(resolveKey(reg, 'BOBBY'), 'bob');
    for (const bad of ['', '   ', 'A[b]', 'x=y', 'a,b', 'Name (nick)']) assert.equal(addSpeaker(reg, bad).entry, null, bad);
    assert.equal(Object.keys(reg).length, 2);
});

test('the palette walk lightens for a dark chat and darkens for a light one', () => {
    const dark = nextColor([], { theme: 'jewel', dark: true });
    const light = nextColor([], { theme: 'jewel', dark: false });
    assert.notEqual(dark, light);
    assert.match(dark, /^#[0-9a-f]{6}$/);
    const reg = normalizeRegistry({ a: { name: 'A', color: '#000000' }, b: { name: 'B', color: '#000000' } });
    recolorAll(reg, { theme: 'neon', dark: true });
    assert.notEqual(reg.a.color, reg.b.color);
});

test('the stylesheet paints solid colours, gradients and their motion, and outweighs the app\'s voices', () => {
    const reg = Object.create(null);
    addSpeaker(reg, 'Alice', { color: '#ff0000' });
    addSpeaker(reg, 'Bob', { color: '#00ff00' });
    reg.bob = applyPreset(reg.bob, 'aurora-drift');
    const css = buildStylesheet([reg], digest, { animate: true });
    const a = speakerClass('alice', digest);
    const b = speakerClass('bob', digest);
    assert.match(css, new RegExp(`:is\\(\\.chat-conv-msg-text \\.dc-q, \\.dc-preview\\)\\.${a} \\{ color: #ff0000;`));
    assert.match(css, new RegExp(`\\.${b} \\{ color: #[0-9a-f]{6}; background-image: linear-gradient\\(`));
    assert.match(css, /animation: dc-gradient-drift 10s linear infinite alternate-reverse/, 'aurora-drift moves, reversed');
    assert.doesNotMatch(buildStylesheet([reg], digest, { animate: false }), /animation:/, 'the setting stills every gradient');
    assert.match(a, /^dc-s-[0-9a-f]{8}$/, 'no name reaches a selector');
});

test('a gradient of the reader\'s own: up to five colours spread evenly, shape, direction and speed', () => {
    const entry = { name: 'Bob', color: '#ff0000' };
    let g = startGradient(entry);
    assert.equal(g.type, 'linear');
    assert.equal(g.stops.length, 1);
    assert.equal(g.stops[0].position, 100);
    for (let i = 0; i < 6; i++) g = editGradient(g, { kind: 'add' });
    assert.deepEqual(g.stops.map(s => s.position), [25, 50, 75, 100], 'the speaker\'s colour and four more at most, evenly spread');
    g = editGradient(g, { kind: 'stop', index: 1, color: '#00ff00' });
    assert.equal(g.stops[1].color, '#00ff00');
    g = editGradient(g, { kind: 'drop', index: 0 });
    assert.deepEqual(g.stops.map(s => s.color).slice(0, 1), ['#00ff00']);
    assert.deepEqual(g.stops.map(s => s.position), [33, 67, 100]);
    g = editGradient(g, { kind: 'type', value: 'conic' });
    g = editGradient(g, { kind: 'angle', value: '45' });
    g = editGradient(g, { kind: 'speed', value: '999' });
    assert.equal(g.type, 'conic');
    assert.equal(g.angle, 45);
    assert.equal(g.animation.duration, 120, 'the original\'s clamp');
    assert.equal(editGradient(g, { kind: 'type', value: 'url(x)' }).type, 'conic', 'an unknown shape is refused');
    let one = startGradient(entry);
    assert.equal(editGradient(one, { kind: 'drop', index: 0 }).stops.length, 1, 'the last extra colour stays');
    const css = buildStylesheet([{ bob: { ...entry, gradient: g } }], digest);
    assert.match(css, /conic-gradient\(from 45deg at 50% 50%, #ff0000 0%, #00ff00 33%/);
});

// ---------- the document ----------

test('a typed colour: hex, rgb(), hsl() or a name becomes #rrggbb; anything else is refused', () => {
    const names = { teal: '#008080', rebeccapurple: '#663399' };
    const read = (s) => parseColorText(s, (n) => names[n] ?? null);
    assert.equal(read('#FF8800'), '#ff8800');
    assert.equal(read('ff8800'), '#ff8800');
    assert.equal(read(' #f80 '), '#ff8800');
    assert.equal(read('#ff880080'), '#ff8800', 'alpha is dropped');
    assert.equal(read('#f808'), '#ff8800');
    assert.equal(read('rgb(255, 136, 0)'), '#ff8800');
    assert.equal(read('RGBA(255 136 0 / 0.5)'), '#ff8800');
    assert.equal(read('255, 136, 0'), '#ff8800');
    assert.equal(read('rgb(100%, 0%, 0%)'), '#ff0000');
    assert.equal(read('rgb(300, -5, 0)'), '#ff0000', 'channels clamp');
    assert.equal(read('hsl(32, 100%, 50%)'), '#ff8800');
    assert.equal(read('hsl(120deg 100% 25%)'), '#008000');
    assert.equal(read('Teal'), '#008080');
    assert.equal(read('RebeccaPurple'), '#663399');
    for (const bad of ['', '   ', '#12', '#12345', 'rgb(1, 2)', 'rgb(a, b, c)', 'notacolour', 'url(x)', '#ggg', 'x'.repeat(70)]) {
        assert.equal(read(bad), null, bad);
    }
    assert.equal(parseColorText('teal'), null, 'names only with a resolver');
});

test('the stored document keeps good rows and drops the rest', () => {
    const doc = normalizeDoc({
        cards: { c1: { x: { name: 'Alice', color: 'red', aliases: ['Al', 'Al', ''] }, y: { name: '' } }, '': { z: { name: 'Q' } } },
        overrides: { chat1: { 5: { d: 'abcd1234', s: { 0: 'Bob', x: 'Nope', 1: '' } }, bad: { d: 'x', s: { 0: 'A' } } } },
        junk: true,
    });
    assert.deepEqual(Object.keys(doc.cards), ['c1']);
    assert.equal(doc.cards.c1.alice.color, '#888888', 'a colour that is not #rrggbb falls back');
    assert.deepEqual(doc.cards.c1.alice.aliases, ['Al']);
    assert.deepEqual(doc.overrides, { chat1: { 5: { d: 'abcd1234', s: { 0: 'Bob' } } } });
    assert.equal('junk' in doc, false);
});

test('a reassignment applies only while the message shows the text it was made against', () => {
    const doc = emptyDoc();
    setOverrides(doc, 'chat1', 7, 'aaaa0000', { 1: 'Alice' });
    assert.deepEqual(overridesFor(doc, 'chat1', 7, 'aaaa0000'), { 1: 'Alice' });
    assert.equal(overridesFor(doc, 'chat1', 7, 'bbbb1111'), null, 'a swipe or an edit retires it');
    setOverrides(doc, 'chat1', 7, 'aaaa0000', {});
    assert.deepEqual(doc.overrides, {}, 'Reset to Auto drops the row and the empty chat');
    assert.ok(cardRegistry(doc, 'c9') === cardRegistry(doc, 'c9'));
});

// ---------- attribution and paint ----------

test('macros name speakers as the chat shows them', () => {
    assert.equal(expandNames('{{char}} waves at {{USER}}.', { charName: 'Mira', userName: 'Kai' }), 'Mira waves at Kai.');
});

test('a reply\'s quotes and actions go to the right speakers, and the body\'s elements carry them', async () => {
    const { createElement } = await import(kit('mini-dom.mjs'));
    const reg = Object.create(null);
    addSpeaker(reg, 'Alice');
    addSpeaker(reg, 'Bob');
    const segs = attribute(TEXT, 'Alice', reg);
    assert.deepEqual(segs.map(s => s.assignment?.name), ['Alice', 'Bob', 'Bob'], 'the code fence is skipped, as the chat skips it');
    const root = createElement('div');
    root.innerHTML = BODY;
    const painted = paintBody(root, segs, key => `dc-s-${key}`);
    assert.equal(painted, 3);
    const quotes = root.querySelectorAll('.cl-quote');
    assert.ok(quotes[0].classList.contains('dc-s-alice') && quotes[0].classList.contains('dc-q'));
    assert.ok(quotes[1].classList.contains('dc-s-bob'));
    assert.ok(root.querySelector('em').classList.contains('dc-s-bob'));
    assert.equal(root.querySelector('code').innerHTML.includes('dc-'), false);
});

test('each painted quote carries its speaker\'s colour as a color attribute, for Breeze TTS\'s rules', async () => {
    const { createElement } = await import(kit('mini-dom.mjs'));
    const reg = Object.create(null);
    addSpeaker(reg, 'Alice');
    addSpeaker(reg, 'Bob');
    reg.alice.color = '#E06C75';
    const root = createElement('div');
    root.innerHTML = BODY;
    paintBody(root, attribute(TEXT, 'Alice', reg), key => `dc-s-${key}`, key => (key === 'bob' ? 'url(x)' : reg[key]?.color));
    const quotes = root.querySelectorAll('.cl-quote');
    assert.equal(quotes[0].getAttribute('color'), '#e06c75', 'hex, lowercased');
    assert.ok(quotes[0].classList.contains('dc-s-alice'), 'the class stays');
    assert.ok(quotes[1].classList.contains('dc-s-bob'));
    assert.equal(quotes[1].getAttribute('color'), null, 'nothing that is not #rrggbb');
    const plain = createElement('div');
    plain.innerHTML = BODY;
    paintBody(plain, attribute(TEXT, 'Alice', reg), key => `dc-s-${key}`);
    assert.equal(plain.querySelector('.cl-quote').getAttribute('color'), null, 'no colorFor, no attribute');
});

test('a reassigned line beats the guess; quotes only when the thought marks are empty', async () => {
    const { createElement } = await import(kit('mini-dom.mjs'));
    const reg = Object.create(null);
    addSpeaker(reg, 'Alice');
    addSpeaker(reg, 'Bob');
    assert.equal(attribute(TEXT, 'Alice', reg, { overrides: { 1: 'Alice' } })[1].assignment.name, 'Alice');
    const quotesOnly = attribute(TEXT, 'Alice', reg, { thoughtSymbols: '' });
    assert.equal(quotesOnly.length, 2);
    const root = createElement('div');
    root.innerHTML = BODY;
    paintBody(root, quotesOnly, key => `dc-s-${key}`);
    assert.equal(root.querySelector('em').classList.contains('dc-q'), false);
});

test('a lone rewritten quote still finds its element; a quote the body lacks paints nothing', async () => {
    const { createElement } = await import(kit('mini-dom.mjs'));
    const reg = Object.create(null);
    addSpeaker(reg, 'Alice');
    const root = createElement('div');
    // a display script rewrote the only quote: the one segment and the one element still pair
    root.innerHTML = '<p><span class="cl-quote">&quot;Hi there, pal.&quot;</span> Alice said.</p>';
    assert.equal(paintBody(root, attribute('"Hello there, friend." Alice said.', 'Alice', reg), () => 'dc-s-a'), 1);
    // a script dropped the second quote: the first still pairs, nothing else is painted
    root.innerHTML = '<p><span class="cl-quote">&quot;One.&quot;</span> Alice said.</p>';
    assert.equal(paintBody(root, attribute('"One." Alice said. "Two."', 'Alice', reg), () => 'dc-s-a'), 1);
});

// ---------- the boundary checks and the page ----------

test('lintExtension passes', { skip: !sigmaDir && 'no Σ checkout' }, async () => {
    const { lintExtension } = await import(kit('lint.mjs'));
    assert.deepEqual(await lintExtension(extDir), []);
});

test('in Σ: the extension boots, paints a rendered reply through message.render and writes its stylesheet', { skip: !sigmaDir && 'no Σ checkout' }, async () => {
    const { startSigma } = await import(kit('index.mjs'));
    const sigma = await startSigma({ extensions: [extDir] });
    let page;
    try {
        await sigma.session.enable('dialogue-colors', true);
        page = await sigma.session.page();
        page.CoreAPI.getCharacterById = (id) => (id === 'card-1' ? { id, name: 'Alice' } : undefined);
        page.CoreAPI.syncActivePersonaName = async () => 'Kai';
        await page.boot();
        assert.ok(page.registry.hasHook('message.render'), 'the render hook is joined');

        const message = { name: 'Alice', is_user: false, mes: TEXT };
        // Bob is a side character: added by hand, as the window's Add does
        const out = page.registry.runFilter('message.render', BODY, { chatId: 'chat-1', charId: 'card-1', seq: 1, messageId: 1, message, format: s => s });
        assert.match(out, /class="cl-quote dc-q dc-s-[0-9a-f]{8}" color="#[0-9a-f]{6}"/, 'Alice\'s quote is painted, its colour on it for Breeze');
        const style = page.document.body.querySelector('#dc-speaker-styles');
        assert.ok(style, 'the stylesheet is on the page');
        assert.match(style.textContent, /\.dc-s-[0-9a-f]{8} \{ color: #[0-9a-f]{6};/);

        // narration left uncoloured: the switch, since Σ reads an empty marks setting as its default '*'
        page.settings['ext:dialogue-colors:thoughtSymbols'] = '';
        page.settings['ext:dialogue-colors:colorThoughts'] = false;
        const quotesOnly = page.registry.runFilter('message.render', BODY, { chatId: 'chat-1', charId: 'card-1', seq: 1, messageId: 1, message, format: s => s });
        assert.match(quotesOnly, /class="cl-quote dc-q/);
        assert.doesNotMatch(quotesOnly, /<em class="[^"]*dc-q/, 'narration stays the chat\'s own');
        page.settings['ext:dialogue-colors:colorThoughts'] = true;
        assert.match(page.registry.runFilter('message.render', BODY, { chatId: 'chat-1', charId: 'card-1', seq: 1, messageId: 1, message, format: s => s }), /<em class="[^"]*dc-q/,
            'an empty marks box falls back to *');

        // a user's message is left alone until their name is in the list
        const mine = { name: 'Kai', is_user: true, mes: '"Hi."' };
        assert.equal(page.registry.runFilter('message.render', '<p><span class="cl-quote">&quot;Hi.&quot;</span></p>', { chatId: 'chat-1', charId: 'card-1', seq: 2, messageId: 2, message: mine, format: s => s }),
            '<p><span class="cl-quote">&quot;Hi.&quot;</span></p>');

        // the new speaker is saved to the extension's document (debounced)
        let saved = null;
        for (let i = 0; i < 50 && !saved?.cards?.['card-1']?.alice; i++) {
            await new Promise(r => setTimeout(r, 50));
            const r = await sigma.session.api('/store/ext-dialogue-colors').catch(() => null);
            if (r?.status === 200) saved = r.body;
        }
        assert.ok(saved?.cards?.['card-1']?.alice, `the card's table is stored: ${JSON.stringify(saved)}`);

        // the colour box: a valid prefix ("#123") previews on the way to an invalid "#12345"; leaving
        // the box rolls the preview back to the saved colour instead of showing an unsaved one
        page.registry.fireEvent('conversation.changed', { chatId: 'chat-1', charId: 'card-1' });
        const win = page.host.getChatWindows().find(w => w.id === 'dialogue-colors:speakers' || w.id === 'speakers' || String(w.id).endsWith('speakers'));
        assert.ok(win, 'the speakers window is registered');
        const pane = page.document.createElement('div');
        page.document.body.appendChild(pane);
        // the kit's DOM has no isConnected; the window draws only into a connected root
        const createEl = page.document.createElement;
        page.document.createElement = (...args) => Object.assign(createEl.apply(page.document, args), { isConnected: true });
        try { win.render(pane, { chatId: 'chat-1', character: { id: 'card-1' } }); } finally { page.document.createElement = createEl; }
        const code = pane.querySelector('.dc-row[data-key="alice"] .dc-row-head .dc-code');
        const pick = pane.querySelector('.dc-row[data-key="alice"] .dc-row-head [data-dc="color"]');
        assert.ok(code && pick, 'Alice\'s row has a swatch and a code box');
        const savedColor = pick.value;
        const sheet = () => page.document.body.querySelector('#dc-speaker-styles').textContent;
        code.dispatchEvent({ type: 'focusin', bubbles: true });
        for (const typed of ['#1', '#12', '#123', '#1234', '#12345']) { code.value = typed; code.dispatchEvent({ type: 'input', bubbles: true }); }
        assert.equal(pick.value, '#112233', 'the valid prefix previews');
        assert.match(sheet(), /#112233/);
        code.dispatchEvent({ type: 'change', bubbles: true });
        assert.equal(pick.value, savedColor, 'the swatch is back on the saved colour');
        assert.equal(code.value, savedColor, 'and so is the box');
        assert.doesNotMatch(sheet(), /#112233/, 'no unsaved preview left in the stylesheet');
        // a valid entry still commits
        code.dispatchEvent({ type: 'focusin', bubbles: true });
        code.value = 'rgb(255, 136, 0)';
        code.dispatchEvent({ type: 'input', bubbles: true });
        code.dispatchEvent({ type: 'change', bubbles: true });
        assert.equal(pick.value, '#ff8800');
        assert.match(sheet(), /#ff8800/);
    } finally {
        await page?.CoreAPI && new Promise(r => setTimeout(r, 50));
        page?.close();
        await sigma.close();
    }
});
