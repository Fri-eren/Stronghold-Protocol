import { useEffect, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { Img } from './gameComponents.js';
import { data, useData } from '../data.js';
import { previewState, requestPreview, subscribePreviews } from '../render/spinePreview.js';

/** Use the actual battle model, retaining the portrait if optional model assets are absent. */
export function OpeningModel({ assetId, skinId = '', fallback = null }) {
  useData('assets');
  const assets = data.get('assets');
  const [, redraw] = useState(0);
  useEffect(() => {
    const off = subscribePreviews(() => redraw(n => n + 1));
    requestPreview(assetId, skinId);
    return off;
  }, [assetId, skinId, assets]);
  return html`<${Img} class="opening-model" src=${previewState(assetId, skinId).url || fallback} alt="" />`;
}
