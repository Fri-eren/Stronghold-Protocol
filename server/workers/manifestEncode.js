// 取自 xinhai-ai/Stronghold-Protocol（GPL-3.0-or-later，同本仓库）。
import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs/promises';
import { assetCdnUrl } from '../../shared/assetCdn.js';

parentPort.on('message', async ({ id, payload: { file } }) => {
  try {
    const raw = await fs.readFile(file, 'utf8');
    const doc = JSON.parse(raw, (_key, value) => assetCdnUrl(value, workerData));
    const bytes = new TextEncoder().encode(JSON.stringify(doc));
    parentPort.postMessage({ id, value: bytes }, [bytes.buffer]);
  } catch (error) { parentPort.postMessage({ id, error: error.message }); }
});
