class ChatSidebar extends HTMLElement {
  connectedCallback() {
    this.innerHTML = `
      <aside class="sidebar">
        <div class="sidebar-header">
          <div class="logo">
            <div class="logo-dot"></div>
            AXIOM
          </div>
          <div class="logo-sub">Intelligence Terminal</div>
        </div>

        <button class="new-chat-btn" id="newChatBtn">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M6.5 1v11M1 6.5h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          Nueva conversación
        </button>

        <div style="display: flex; align-items: center; justify-content: space-between; padding-right: 18px;">
          <div class="history-label">Proyectos</div>
          <div style="display: flex; align-items: center; gap: 6px; margin-top: 10px; margin-bottom: -5px;">
            <button class="action-btn new-project-btn" title="Nuevo Proyecto" style="padding: 2px 6px; border-color: transparent;">
              <svg width="12" height="12" viewBox="0 0 13 13" fill="none">
                <path d="M6.5 1v11M1 6.5h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              </svg>
            </button>
            <button class="action-btn archive-view-btn" title="Ver archivo clasificado" style="padding: 2px 6px; border-color: transparent;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>
            </button>
          </div>
        </div>

        <div class="history-list" id="historyList">
          <!-- Historial dinámico -->
        </div>
      </aside>
    `;

    // Event listener para el botón Nueva conversación
    const newChatBtn = this.querySelector('#newChatBtn');
    if (newChatBtn) {
      newChatBtn.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('axiom:new-chat'));
      });
    }

    const newProjectBtn = this.querySelector('.new-project-btn');
    if (newProjectBtn) {
      newProjectBtn.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('axiom:new-project'));
      });
    }

    const archiveBtn = this.querySelector('.archive-view-btn');
    if (archiveBtn) {
      archiveBtn.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('axiom:view-archived'));
      });
    }
  }
}

customElements.define('chat-sidebar', ChatSidebar);
