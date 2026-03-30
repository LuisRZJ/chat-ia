class ChatDivider extends HTMLElement {
  connectedCallback() {
    if (this.classList.contains('initialized')) return;
    this.classList.add('initialized');

    const text = this.getAttribute('text') || 'Continuación';
    this.className = 'divider';
    
    this.innerHTML = `
      <div class="divider-line"></div>
      <div class="divider-text">${text}</div>
      <div class="divider-line"></div>
    `;
  }
}

customElements.define('chat-divider', ChatDivider);
