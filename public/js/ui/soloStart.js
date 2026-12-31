import { store } from '../store.js';
import { net } from '../net.js';
import { canSendSettings } from './loadoutSync.js';

let prepare = async () => {};
export function setSoloStartPreparation(fn) { prepare = fn; }

// Keep the mode picker mounted while the internal solo room is prepared.
export async function startSolo(options) {
  if (store.get().ui.soloStarting) return;
  store.patch('ui', { soloStarting: true });
  let created = false;
  try {
    await net.request('room.create', { ...options, mode: 'solo' });
    created = true;
    const end = Date.now() + 12000;
    while (!store.get().room || !canSendSettings()) {
      if (Date.now() > end) throw new Error('Solo content not ready');
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    await prepare();
    const cs = store.get().room?.content?.cs;
    if (cs) await net.request('room.contentReady', { cs, ok: true });
    await net.request('room.start', {});
  } catch (error) {
    if (created && !store.get().room?.inMatch) await net.request('room.leave', {}).catch(() => {});
    throw error;
  } finally {
    store.patch('ui', { soloStarting: false });
  }
}
