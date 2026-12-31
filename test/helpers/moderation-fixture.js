// Explicit test/smoke preload only. Never imported by production or shipped in release packages.
// 词表改为明文后，测试仍需要一份**可预期的**词表（而不是仓库里那份可被部署者随意编辑的词表），
// 否则断言会随 words.txt 的内容漂移。这里生成一份临时明文词表并通过 SP_MODERATION_LEXICON_FILE 指过去。
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function installTestLexicon({ force = false } = {}) {
  // 显式指定了词表就尊重它（CI 用独立词库时不覆盖）。
  if (!force && process.env.SP_MODERATION_LEXICON_FILE !== undefined) return;
  const words = ['\u50bb\u903c', '\u50bbb', '\u64cd\u4f60\u5988', '\u64cd\u4f60\u5abd', '\u7ea6\u70ae', '\u88f8\u804a',
    '\u4e60\u8fd1\u5e73', '\u7fd2\u8fd1\u5e73', '\u6cd5\u8f2a\u529f', '\u9999\u6e2f\u7368\u7acb', '\u5929\u5b89\u9580\u5c60\u6bba',
    ...Buffer.from('ZnVjayxiaXRjaCxubXNsLDg5NjQsMTk4OTA2MDQseGlqaW5waW5n', 'base64').toString().split(',')].sort();
  const dir = mkdtempSync(path.join(tmpdir(), 'sp-moderation-test-'));
  const file = path.join(dir, 'test-words.txt');
  writeFileSync(file, words.join('\n') + '\n');
  process.env.SP_MODERATION_LEXICON_FILE = file;
  process.on('exit', () => { try { unlinkSync(file); rmdirSync(dir); } catch { /* ignore */ } });
}
installTestLexicon();
