// i18n-ignore-file: private server configuration and diagnostics.
import { readFileSync } from 'node:fs';

// 词表是纯 UTF-8 文本：一行一个词条，空行与 # 开头的注释行会被忽略（见 nickname.js）。
// 文件位置：server/moderation/lexicon/words.txt（随仓库分发，本机可自行增删）。
// 可用 SP_MODERATION_LEXICON_FILE 指向另一份词表。
export const DEFAULT_LEXICON = new URL('./lexicon/words.txt', import.meta.url);

export function loadLexicon(env = process.env) {
  return readFileSync(env.SP_MODERATION_LEXICON_FILE || DEFAULT_LEXICON);
}
