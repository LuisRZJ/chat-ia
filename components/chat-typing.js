class ChatTyping extends HTMLElement {
  connectedCallback() {
    if (this.classList.contains('initialized')) return;
    this.classList.add('initialized');

    this.className = "typing-indicator";

    this.innerHTML = `
      <div class="msg-avatar ai-av">
        <svg class="axiom-icon" viewBox="0 0 18 18" fill="none">
          <path d="M9 2L2 6.5v5L9 16l7-4.5v-5L9 2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
          <path d="M9 2v14M2 6.5L9 11l7-4.5" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        </svg>
      </div>
      <div>
        <div class="msg-header">
          <span class="msg-name ai-name">Axiom</span>
        </div>
        <div class="typing-dots">
          <div class="dot"></div>
          <div class="dot"></div>
          <div class="dot"></div>
        </div>
      </div>
    `;
  }
}

customElements.define('chat-typing', ChatTyping);
