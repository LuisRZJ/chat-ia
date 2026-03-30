class ChatTopbar extends HTMLElement {
  connectedCallback() {
    this.innerHTML = `
      <div class="topbar">
        <div class="model-badge">
          <div class="model-indicator"></div>
          <span class="current-model-name">mistralai/mistral-small</span>
        </div>
        <div class="topbar-actions">
          <button class="icon-btn mobile-menu-btn" title="Menú Móvil">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
          </button>
          <button class="icon-btn export-chat-btn" title="Exportar chat al portapapeles" style="display: none;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
          </button>
          <button class="icon-btn settings-btn" title="Configuración">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="2" stroke="currentColor" stroke-width="1.3"/>
              <path d="M7 1v2M7 11v2M1 7h2M11 7h2M2.93 2.93l1.41 1.41M9.66 9.66l1.41 1.41M2.93 11.07l1.41-1.41M9.66 4.34l1.41-1.41" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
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
  }
}

customElements.define('chat-topbar', ChatTopbar);
