// test/ui/chat-panel-css.test.js — the two chat panels (大厅交流 ui/serverChat.js in lobby.css, 房间交流 ui/roomChat.js in
// room.css) are capped flex columns: head / message list / emote picker / input row. The list is the only flexible row, so the
// picker must not shrink with the history — a long history used to squeeze the emote grid (the art is width:100%/height:auto, so
// every line of history made the emotes smaller; community report of 2026-10-29). The list also drops its minimum height while
// the picker is open, so head + picker + input still fit the panel's max-height on a short viewport.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = (f) => readFileSync(new URL(`../../public/css/screens/${f}`, import.meta.url), 'utf8');
/** The body of the first rule whose selector is exactly `sel`. */
function ruleOf(text, sel) {
  const i = text.indexOf(`${sel} {`);
  assert.ok(i >= 0, `${sel} rule present`);
  return text.slice(i, text.indexOf('}', i));
}
const PANELS = [
  ['lobby.css', 'lobbychat'],
  ['room.css', 'roomchat'],
];

test('a chat panel\'s head, emote picker and input row never shrink with the history; only the list flexes', () => {
  for (const [file, cls] of PANELS) {
    const text = css(file);
    for (const part of ['head', 'emotes', 'form']) {
      const rule = ruleOf(text, `.${cls}__${part}`);
      assert.match(rule, /flex:\s*none/, `${file} .${cls}__${part}: flex none`);
    }
    assert.match(ruleOf(text, `.${cls}__list`), /flex:\s*1 1 auto/, `${file}: only the list flexes`);
    // square, non-distorting cells: the grid keeps its row height whatever the panel does
    assert.match(ruleOf(text, `.${cls}__emote`), /aspect-ratio:\s*1/, `${file}: square emote cell`);
    assert.match(text, new RegExp(`\\.${cls}__panel:has\\(\\.${cls}__emotes\\) \\.${cls}__list \\{[^}]*min-height: 0`), `${file}: the list yields its minimum while the picker is open`);
  }
});

test('the emote art fills its square cell instead of pushing the row taller', () => {
  for (const [file, cls] of PANELS) {
    const rule = ruleOf(css(file), `.${cls}__emote .eart`);
    assert.match(rule, /height:\s*100%/, `${file}: art height 100 %`);
    assert.match(rule, /object-fit:\s*contain/, `${file}: art object-fit contain`);
  }
});
