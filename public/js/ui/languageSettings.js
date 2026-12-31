// The lobby's single language entry opens independent interface and operator-voice preferences.
import { useState } from '../../vendor/hooks.module.js';
import { html, Button, Icon, MicroLabel, Modal, Fragment } from './components.js';
import { LangToggle, useLang, machineTranslationNote } from './lang.js';
import { useVoiceLanguage, setVoiceLanguage } from './voiceLanguage.js';
import { t, N_ } from '../../../shared/i18n.js';

const VOICE_OPTIONS = [
  { code: 'cn', label: N_('中文') },
  { code: 'jp', label: N_('日语') },
  { code: 'en', label: N_('英语') },
  { code: 'kr', label: N_('韩语') },
];

/**
 * The interface and voice dropdowns, with an independent native-dub switch in Settings.
 * @param {{ mode?: 'all'|'interface'|'voice', native?: boolean, onNativeChange?: (on: boolean) => void }} [props]
 */
export function LanguageSettings({ mode = 'all', native = false, onNativeChange = null } = {}) {
  useLang();
  const voice = useVoiceLanguage();
  const note = machineTranslationNote();
  const canPickNative = typeof onNativeChange === 'function';
  const interfaceRow = html`<div class="set-row language-options__row">
    <span class="set-row__label">${mode === 'all' ? html`<${Icon} name="signal" />` : null}${t(mode === 'interface' ? N_('语言') : N_('界面语言'))}<${MicroLabel}>${mode === 'interface' ? 'LANGUAGE' : 'INTERFACE'}<//></span>
    <${LangToggle} class="set-lang" maxButtons=${mode === 'interface' ? 5 : undefined} />
  </div>
  ${note ? html`<p class="set-hint set-lang-note" data-testid="lang-mt-note">${note}</p>` : null}`;
  if (mode === 'interface') return interfaceRow;
  return html`<section class="language-options" aria-label=${t('语言与配音')}>
    ${mode === 'all' ? interfaceRow : null}
    <div class="set-row language-options__row">
      <span class="set-row__label"><${Icon} name="mic" />${t('干员配音')}<${MicroLabel}>VOICE<//></span>
      <div class="language-options__voice-controls">
        <label class="set-seg lang-toggle lang-select" data-testid="voice-language-toggle">
          <select aria-label=${t('干员配音')} value=${voice} onChange=${(e) => setVoiceLanguage(e.currentTarget.value)}>
            ${VOICE_OPTIONS.map(option => html`<option key=${option.code} value=${option.code} selected=${voice === option.code}>${t(option.label)}</option>`)}
          </select>
        </label>
        ${canPickNative ? html`<button type="button" class=${`set-toggle language-options__native${native ? ' is-on' : ''}`}
          role="switch" aria-checked=${native} onClick=${() => onNativeChange(!native)}>
          <i aria-hidden="true"></i><span>${t('干员母语')}</span>
        </button>` : null}
      </div>
    </div>
    <p class="set-hint language-options__hint">${t('界面语言与配音分别保存，仅影响本浏览器，不改变队友的设置。')}</p>
    <p class="set-hint language-options__hint">${t('所选配音缺失时使用中文配音。仅有日配的干员始终使用日语。')}</p>
    ${canPickNative ? html`<p class="set-hint language-options__hint">${t('开启「干员母语」后，优先使用干员的本土配音。')}</p>` : null}
  </section>`;
}

export function LanguageButton({ class: cls }) {
  useLang();
  const [open, setOpen] = useState(false);
  return html`<${Fragment}>
    <${Button} variant="secondary" size="sm" icon="mic" class=${`lobby-language${cls ? ` ${cls}` : ''}`} data-testid="lobby-language"
      aria-haspopup="dialog" title=${t('语言与配音')} onClick=${() => setOpen(true)}>${t('语言')}<//>
    <${Modal} open=${open} onClose=${() => setOpen(false)} title=${t('语言与配音')} micro="LANGUAGE & VOICE"
      class="language-dialog lobby-dialog" ariaLabel=${t('语言与配音')} trapFocus=${true}
      actions=${html`<${Button} variant="primary" icon="check" onClick=${() => setOpen(false)}>${t('完成')}<//>`}>
      <${LanguageSettings} />
    <//>
  <//>`;
}
