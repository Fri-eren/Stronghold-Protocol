// Test-only preload: source tests must not depend on a retained deployment build.
// 词表已改为明文：测试用一份临时生成的固定词表，避免断言随仓库 words.txt 的编辑而漂移。
import './moderation-fixture.js';

// Integration fixtures model multiple players on loopback; session-quota tests opt in explicitly.
process.env.SP_FOREIGN_SESSION_LIMIT ??= 'off';

if (!process.argv.includes('--source-client')) process.argv.push('--source-client');
