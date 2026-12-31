// Isolated synthetic extraction inputs; no installed game files are required.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function fxFixture(t) {
  const parent = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'sp-fx-test-'));
  t.after(() => {
    if (path.dirname(root) !== parent) throw new Error('fixture escaped temporary directory');
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    put(relative, value) {
      const file = path.resolve(root, relative);
      if (!file.startsWith(root + path.sep)) throw new Error('fixture path escaped root');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
      return file;
    },
  };
}
