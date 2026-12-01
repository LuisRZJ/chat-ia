class ChatTopbar extends HTMLElement {
  connectedCallback() {
    this.innerHTML = `
      <div class="topbar">
        <div class="topbar-left">
          <div class="model-badge">
            <div class="model-indicator"></div>
            <span class="current-model-name">mistralai/mistral-small</span>
          </div>
          <div class="reasoning-wrapper">
            <button class="reasoning-btn" id="reasoningBtn" type="button" title="Nivel de razonamiento (se guarda por chat)" aria-haspopup="listbox" aria-expanded="false">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a7 7 0 0 1 7 7c0 2.4-1.2 3.9-2.3 5.3-.9 1.1-1.7 2-1.7 3.7h-6c0-1.7-.8-2.6-1.7-3.7C6.2 12.9 5 11.4 5 9a7 7 0 0 1 7-7z"/><line x1="9" y1="22" x2="15" y2="22"/></svg>
              <span class="current-reasoning-name">Default</span>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
            <div class="reasoning-dropdown" id="reasoningDropdown" role="listbox" aria-label="Nivel de razonamiento" hidden>
              <button class="reasoning-item" type="button" role="option" data-level="default"><span>Default</span><svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
              <button class="reasoning-item" type="button" role="option" data-level="minimal"><span>Minimal</span><svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
              <button class="reasoning-item" type="button" role="option" data-level="low"><span>Low</span><svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
              <button class="reasoning-item" type="button" role="option" data-level="medium"><span>Medium</span><svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
              <button class="reasoning-item" type="button" role="option" data-level="high"><span>High</span><svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
              <button class="reasoning-item" type="button" role="option" data-level="xhigh"><span>Xhigh</span><svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
              <button class="reasoning-item" type="button" role="option" data-level="max"><span>Max</span><svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></button>
            </div>
          </div>
          <div class="usage-wrapper">
            <button class="usage-btn" id="usageBtn" type="button" title="Uso de tokens y coste de esta conversación" aria-haspopup="dialog" aria-expanded="false">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>
              <span class="current-usage-label">0 tok · $0.0000</span>
            </button>
            <div class="usage-dropdown" id="usageDropdown" role="dialog" aria-label="Desglose de uso de tokens y coste" hidden>
              <div class="usage-title">Uso en esta conversación</div>
              <div class="usage-row">
                <span>Entrada</span>
                <span class="usage-row-tokens" data-field="promptTokens">0 tok</span>
                <span class="usage-row-cost" data-field="promptCost">$0.0000</span>
              </div>
              <div class="usage-row">
                <span>Salida</span>
                <span class="usage-row-tokens" data-field="completionTokens">0 tok</span>
                <span class="usage-row-cost" data-field="completionCost">$0.0000</span>
              </div>
              <div class="usage-row usage-row-sub">
                <span>Razonamiento*</span>
                <span class="usage-row-tokens" data-field="reasoningTokens">0 tok</span>
                <span class="usage-row-cost">incl. en salida</span>
              </div>
              <div class="usage-row">
                <span>Llamadas a la API</span>
                <span class="usage-row-tokens" data-field="apiCalls">0</span>
                <span class="usage-row-cost"></span>
              </div>
              <div class="usage-row">
                <span>Velocidad media</span>
                <span class="usage-row-tokens" data-field="tokPerSec">—</span>
                <span class="usage-row-cost" data-field="durationLabel"></span>
              </div>
              <div class="usage-row usage-row-total">
                <span>Total</span>
                <span class="usage-row-tokens" data-field="totalTokens">0 tok</span>
                <span class="usage-row-cost" data-field="cost">$0.0000</span>
              </div>
              <div class="usage-note" data-field="note"></div>
            </div>
          </div>
        </div>
        <div class="topbar-actions">
          <button class="icon-btn mobile-menu-btn" title="Menú Móvil">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
          </button>
          <button class="icon-btn export-chat-btn" title="Exportar chat al portapapeles" style="display: none;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
          </button>
          <button class="icon-btn settings-btn" title="Configuración" aria-label="Abrir ajustes" aria-haspopup="dialog">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </button>
        </div>
      </div>
    `;

    const menuBtn = this.querySelector('.mobile-menu-btn');
    if (menuBtn) {
      menuBtn.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('axiom:toggle-sidebar'));
      });
    }

    const exportBtn = this.querySelector('.export-chat-btn');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('axiom:export-chat'));
      });
    }

    const setBtn = this.querySelector('.settings-btn');
    if (setBtn) {
      setBtn.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('axiom:open-settings'));
      });
    }

    const reasoningBtn = this.querySelector('#reasoningBtn');
    const reasoningDropdown = this.querySelector('#reasoningDropdown');
    const reasoningItems = Array.from(this.querySelectorAll('.reasoning-item'));

    this.currentReasoning = 'default';
    this.setReasoning = (level) => {
      const valid = ['default', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
      this.currentReasoning = valid.includes(level) ? level : 'default';
      const label = this.querySelector('.current-reasoning-name');
      if (label) {
        const labels = { default: 'Default', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Xhigh', max: 'Max' };
        label.textContent = labels[this.currentReasoning];
      }
      reasoningItems.forEach((item) => {
        const isSelected = item.getAttribute('data-level') === this.currentReasoning;
        item.classList.toggle('selected', isSelected);
        item.setAttribute('aria-selected', String(isSelected));
      });
    };

    // Deshabilita el selector si el modelo activo no soporta razonamiento.
    this.setReasoningSupport = (supported) => {
      if (!reasoningBtn) return;
      const disabled = supported === false;
      reasoningBtn.disabled = disabled;
      reasoningBtn.classList.toggle('is-disabled', disabled);
      reasoningBtn.title = disabled
        ? 'Este modelo no soporta razonamiento'
        : 'Nivel de razonamiento (se guarda por chat)';
      if (disabled) closeReasoning();
    };

    const closeReasoning = () => {
      if (reasoningDropdown) reasoningDropdown.hidden = true;
      if (reasoningBtn) reasoningBtn.setAttribute('aria-expanded', 'false');
    };

    if (reasoningBtn && reasoningDropdown) {
      reasoningBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !reasoningDropdown.hidden;
        reasoningDropdown.hidden = isOpen;
        reasoningBtn.setAttribute('aria-expanded', String(!isOpen));
      });
    }

    reasoningItems.forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const level = item.getAttribute('data-level') || 'default';
        this.setReasoning(level);
        closeReasoning();
        document.dispatchEvent(new CustomEvent('axiom:set-reasoning', { detail: { level } }));
      });
    });

    document.addEventListener('click', (e) => {
      if (reasoningDropdown && !reasoningDropdown.hidden && !this.contains(e.target)) {
        closeReasoning();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeReasoning();
    });

    this.setReasoning('default');

    // --- Indicador global de tokens / coste de la conversación ---
    const usageBtn = this.querySelector('#usageBtn');
    const usageDropdown = this.querySelector('#usageDropdown');
    const usageFields = {};
    if (usageDropdown) {
      usageDropdown.querySelectorAll('[data-field]').forEach((el) => {
        usageFields[el.getAttribute('data-field')] = el;
      });
    }

    const formatTokens = (n) => Math.round(Number(n) || 0).toLocaleString('es-ES');
    const formatUsd = (n) => `$${(Number(n) || 0).toFixed(4)}`;

    const closeUsage = () => {
      if (usageDropdown) usageDropdown.hidden = true;
      if (usageBtn) usageBtn.setAttribute('aria-expanded', 'false');
    };

    this.setUsage = (totals) => {
      const t = totals || {};
      const formatSpeed = (value) => value >= 100 ? String(Math.round(value)) : Number(value).toFixed(1);
      const label = this.querySelector('.current-usage-label');
      if (label) {
        const speedSuffix = Number(t.tokPerSec) > 0 ? ` · ${formatSpeed(t.tokPerSec)} tok/s` : '';
        label.textContent = `${formatTokens(t.totalTokens)} tok · ${formatUsd(t.cost)}${speedSuffix}`;
      }
      if (usageFields.promptTokens) usageFields.promptTokens.textContent = `${formatTokens(t.promptTokens)} tok`;
      if (usageFields.completionTokens) usageFields.completionTokens.textContent = `${formatTokens(t.completionTokens)} tok`;
      if (usageFields.reasoningTokens) usageFields.reasoningTokens.textContent = `${formatTokens(t.reasoningTokens)} tok`;
      if (usageFields.totalTokens) usageFields.totalTokens.textContent = `${formatTokens(t.totalTokens)} tok`;
      if (usageFields.apiCalls) usageFields.apiCalls.textContent = `${formatTokens(t.apiCalls)} ${Number(t.apiCalls) === 1 ? 'llamada' : 'llamadas'}`;
      if (usageFields.tokPerSec) {
        usageFields.tokPerSec.textContent = Number(t.tokPerSec) > 0 ? `${formatSpeed(t.tokPerSec)} tok/s` : '—';
      }
      if (usageFields.durationLabel) {
        usageFields.durationLabel.textContent = Number(t.durationMs) > 0 ? `en ${(Number(t.durationMs) / 1000).toFixed(1)}s` : '';
      }
      if (usageFields.promptCost) usageFields.promptCost.textContent = formatUsd(t.promptCost);
      if (usageFields.completionCost) usageFields.completionCost.textContent = formatUsd(t.completionCost);
      if (usageFields.cost) usageFields.cost.textContent = formatUsd(t.cost);
      if (usageFields.note) {
        if (!t.repliesWithUsage) {
          usageFields.note.textContent = 'Aún no hay datos de uso reportados en esta conversación. Los nuevos mensajes de la IA mostrarán aquí sus tokens y coste reales.';
        } else if (t.pricedReplies < t.repliesWithUsage) {
          usageFields.note.textContent = 'El total usa el coste reportado por la API; el desglose usa el precio del catálogo de OpenRouter cuando está disponible.';
        } else {
          usageFields.note.textContent = 'Tokens y coste reales reportados por OpenRouter en cada respuesta. *El razonamiento ya está incluido en los tokens de salida.';
        }
      }
    };

    if (usageBtn && usageDropdown) {
      usageBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !usageDropdown.hidden;
        usageDropdown.hidden = isOpen;
        usageBtn.setAttribute('aria-expanded', String(!isOpen));
      });
      usageDropdown.addEventListener('click', (e) => e.stopPropagation());
    }

    document.addEventListener('click', (e) => {
      if (usageDropdown && !usageDropdown.hidden && !this.contains(e.target)) {
        closeUsage();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeUsage();
    });

    this.setUsage({});
  }
}

customElements.define('chat-topbar', ChatTopbar);
