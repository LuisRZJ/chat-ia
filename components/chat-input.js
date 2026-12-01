class ChatInput extends HTMLElement {
  constructor() {
    super();
    this.selectedFiles = [];
    this.activeTool = null; // null | 'escenarios'
    this.dropdownOpen = false;
    this.scenarioOptions = ['', ''];
  }

  connectedCallback() {
    this.innerHTML = `
      <div class="input-area">
        <div class="attachments-preview" id="attachmentsPreview" style="display: none;"></div>
        <div id="scenarioBadge" class="scenario-badge" style="display: none;">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
          Modo Escenarios activo · clic para desactivar
        </div>
        <div id="canvasBadge" class="scenario-badge" style="display: none;">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
          Canvas activo · clic para desactivar
        </div>
        <div class="input-wrapper">
          <textarea
            class="chat-input"
            id="chatInput"
            placeholder="Escribe un mensaje..."
            rows="1"
            onkeydown="handleKey(event)"
            oninput="autoResize(this)"
          ></textarea>
          <div class="input-footer">
            <div class="input-tools">
              <input type="file" id="fileUploader" multiple style="display: none;" accept="image/*, application/pdf, .txt, .md, .csv, .json, .js, .py, .html, .css, .xml">
              <button class="tool-btn" id="attachBtn" title="Adjuntar (Imágenes, PDF, Texto, Código) · o pega con Ctrl+V">
                <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                  <path d="M12 7.5l-5 5a3.5 3.5 0 01-5-5l6-6a2 2 0 013 3L5 10a.5.5 0 01-1-1l5.5-5.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
              <button class="tool-btn disabled" title="Búsqueda web temporalmente fuera de servicio" disabled>
                <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                  <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.3"/>
                  <path d="M10.5 10.5l3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                </svg>
              </button>
              <div class="tools-btn-wrapper" id="toolsBtnWrapper">
                <button class="tools-btn" id="toolsBtn" type="button">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                  Herramientas
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                </button>
              </div>
            </div>
            <button class="send-btn" id="sendBtn" onclick="sendMessage()">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 12V2M2 7l5-5 5 5" stroke="#0f0e0d" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
          </div>
        </div>
        <div id="scenarioFields" class="scenario-fields" style="display: none;">
          <div id="scenarioOptionsList"></div>
          <button id="scenarioAddOption" class="scenario-add-option" type="button">+ Agregar opción</button>
        </div>
        <p class="hint">Enter para enviar · Shift+Enter para nueva línea · Ctrl+V para pegar imágenes/archivos</p>
      </div>
    `;

    const attachBtn = this.querySelector('#attachBtn');
    const fileUploader = this.querySelector('#fileUploader');
    const toolsBtn = this.querySelector('#toolsBtn');
    const toolsWrapper = this.querySelector('#toolsBtnWrapper');
    const scenarioBadge = this.querySelector('#scenarioBadge');
    const canvasBadge = this.querySelector('#canvasBadge');
    const scenarioAddBtn = this.querySelector('#scenarioAddOption');
    
    attachBtn.addEventListener('click', () => fileUploader.click());

    // Pegar desde el portapapeles (Ctrl+V / Cmd+V): imágenes, capturas,
    // PDF y archivos de texto/código se añaden como adjuntos sin abrir el
    // explorador de archivos.
    const supportedExtensions = ['.txt', '.md', '.csv', '.json', '.js', '.py', '.html', '.css', '.xml'];
    const isSupportedPastedFile = (file) => {
      if (!file) return false;
      if (file.type && (file.type.startsWith('image/') || file.type === 'application/pdf' || file.type.startsWith('text/'))) return true;
      const name = (file.name || '').toLowerCase();
      return supportedExtensions.some((ext) => name.endsWith(ext));
    };

    const handlePaste = (e) => {
      const files = e.clipboardData ? Array.from(e.clipboardData.files || []) : [];
      if (!files.length) return;

      // No robar el pegado dentro de modales (ajustes, memoria, etc.).
      const settingsModal = document.getElementById('settingsModal');
      if (settingsModal && settingsModal.style.display === 'flex') return;
      if (document.getElementById('appDialogOverlay')) return;
      if (document.querySelector('.memory-modal-overlay')) return;

      // No interceptar campos de texto ajenos a este input.
      const target = e.target;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') && !this.contains(target)) return;

      const supportedFiles = files.filter(isSupportedPastedFile);
      if (!supportedFiles.length) return;

      e.preventDefault();
      supportedFiles.forEach((file) => {
        if (!this.selectedFiles.some((f) => f.name === file.name && f.size === file.size && f.type === file.type)) {
          this.selectedFiles.push(file);
        }
      });
      this.renderAttachments();
      const chatInput = this.querySelector('#chatInput');
      if (chatInput) chatInput.focus({ preventScroll: true });
    };

    document.addEventListener('paste', handlePaste);
    
    fileUploader.addEventListener('change', (e) => {
      const files = Array.from(e.target.files);
      if (files.length > 0) {
        files.forEach(file => {
           if(!this.selectedFiles.some(f => f.name === file.name && f.size === file.size)) {
              this.selectedFiles.push(file);
           }
        });
        this.renderAttachments();
      }
      e.target.value = '';
    });

    // Tools dropdown
    toolsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleDropdown();
    });

    // Scenario badge — deactivate on click
    scenarioBadge.addEventListener('click', () => {
      this.deactivateScenarios();
    });

    // Canvas badge — deactivate on click
    if (canvasBadge) {
      canvasBadge.addEventListener('click', () => {
        this.deactivateCanvas();
      });
    }

    if (scenarioAddBtn) {
      scenarioAddBtn.addEventListener('click', () => {
        this.addScenarioOption();
      });
    }

    // Close dropdown on outside click
    document.addEventListener('click', (e) => {
      if (this.dropdownOpen && !toolsWrapper.contains(e.target)) {
        this.closeDropdown();
      }
    });

    this.renderScenarioOptions();
  }

  getScenarioOptionLabel(index) {
    let value = index;
    let label = '';
    do {
      label = String.fromCharCode(65 + (value % 26)) + label;
      value = Math.floor(value / 26) - 1;
    } while (value >= 0);
    return label;
  }

  renderScenarioOptions() {
    const list = this.querySelector('#scenarioOptionsList');
    if (!list) return;

    const accentPalette = ['#6b9fd4', '#6bc47a', '#d39f6b', '#b88ae6', '#e67d9d', '#7dcfc9'];
    list.innerHTML = '';

    this.scenarioOptions.forEach((value, index) => {
      const label = this.getScenarioOptionLabel(index);
      const accent = accentPalette[index % accentPalette.length];

      const field = document.createElement('div');
      field.className = 'scenario-option-field';
      field.style.setProperty('--scenario-accent', accent);

      const header = document.createElement('div');
      header.className = 'scenario-option-header';

      const labelEl = document.createElement('span');
      labelEl.className = 'scenario-option-label';
      labelEl.textContent = `OPCION ${label}`;

      header.appendChild(labelEl);

      if (this.scenarioOptions.length > 2) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'scenario-option-remove';
        removeBtn.textContent = 'Quitar';
        removeBtn.addEventListener('click', () => {
          this.removeScenarioOption(index);
        });
        header.appendChild(removeBtn);
      }

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'scenario-option-input';
      input.placeholder = index === 0
        ? 'Ej: Aumentar el presupuesto en I+D'
        : (index === 1 ? 'Ej: Reducir costos operativos ahora' : `Ej: Alternativa ${label}`);
      input.value = value;
      input.addEventListener('input', (e) => {
        this.scenarioOptions[index] = e.target.value;
      });

      field.appendChild(header);
      field.appendChild(input);
      list.appendChild(field);
    });
  }

  addScenarioOption() {
    this.scenarioOptions.push('');
    this.renderScenarioOptions();
    const allInputs = this.querySelectorAll('.scenario-option-input');
    const last = allInputs[allInputs.length - 1];
    if (last) last.focus();
  }

  removeScenarioOption(index) {
    if (this.scenarioOptions.length <= 2) return;
    this.scenarioOptions.splice(index, 1);
    this.renderScenarioOptions();
  }

  toggleDropdown() {
    if (this.dropdownOpen) {
      this.closeDropdown();
    } else {
      this.openDropdown();
    }
  }

  openDropdown() {
    const wrapper = this.querySelector('#toolsBtnWrapper');
    let dd = document.querySelector('.tools-dropdown');
    if (dd) { dd.remove(); }

    const isScenariosActive = this.activeTool === 'escenarios';
    const isCanvasActive = this.activeTool === 'canvas';
    dd = document.createElement('div');
    dd.className = 'tools-dropdown';
    dd.innerHTML = `
      <button class="tools-dropdown-item ${isScenariosActive ? 'selected' : ''}" data-tool="escenarios" type="button">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
        Escenarios
        <svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
      <button class="tools-dropdown-item ${isCanvasActive ? 'selected' : ''}" data-tool="canvas" type="button">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
        Canvas
        <svg class="check-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
    `;

    // Portal: el dropdown vive en <body> con posición fija para que el
    // overflow:hidden del input no recorte su parte superior.
    document.body.appendChild(dd);
    this.positionDropdown(dd);
    this.dropdownOpen = true;
    this._dropdownResizeHandler = () => this.positionDropdown(dd);
    window.addEventListener('resize', this._dropdownResizeHandler);
    window.addEventListener('scroll', this._dropdownResizeHandler, true);

    dd.querySelector('[data-tool="escenarios"]').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.activeTool === 'escenarios') {
        this.deactivateScenarios();
      } else {
        this.activateScenarios();
      }
      this.closeDropdown();
    });

    dd.querySelector('[data-tool="canvas"]').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.activeTool === 'canvas') {
        this.deactivateCanvas();
      } else {
        this.activateCanvas();
      }
      this.closeDropdown();
    });
  }

  positionDropdown(dd) {
    const wrapper = this.querySelector('#toolsBtnWrapper');
    if (!wrapper || !dd) return;
    const rect = wrapper.getBoundingClientRect();
    dd.style.position = 'fixed';
    dd.style.left = `${rect.left}px`;
    dd.style.bottom = `${window.innerHeight - rect.top + 6}px`;
    dd.style.top = 'auto';
  }

  closeDropdown() {
    const dd = document.querySelector('.tools-dropdown');
    if (dd) dd.remove();
    this.dropdownOpen = false;
    if (this._dropdownResizeHandler) {
      window.removeEventListener('resize', this._dropdownResizeHandler);
      window.removeEventListener('scroll', this._dropdownResizeHandler, true);
      this._dropdownResizeHandler = null;
    }
  }

  activateScenarios() {
    if (this.activeTool === 'canvas') this.deactivateCanvas();
    this.activeTool = 'escenarios';
    const input = this.querySelector('#chatInput');
    const fields = this.querySelector('#scenarioFields');
    const badge = this.querySelector('#scenarioBadge');
    const btn = this.querySelector('#toolsBtn');

    input.placeholder = 'Describe el escenario...';
    fields.style.display = 'flex';
    badge.style.display = 'flex';
    btn.classList.add('active');
    this.renderScenarioOptions();
  }

  deactivateScenarios() {
    if (this.activeTool !== 'escenarios') return;
    this.activeTool = null;
    const input = this.querySelector('#chatInput');
    const fields = this.querySelector('#scenarioFields');
    const badge = this.querySelector('#scenarioBadge');
    const btn = this.querySelector('#toolsBtn');

    input.placeholder = 'Escribe un mensaje...';
    fields.style.display = 'none';
    badge.style.display = 'none';
    btn.classList.remove('active');
    this.scenarioOptions = ['', ''];
    this.renderScenarioOptions();
  }

  activateCanvas() {
    if (this.activeTool === 'escenarios') this.deactivateScenarios();
    this.activeTool = 'canvas';
    const input = this.querySelector('#chatInput');
    const badge = this.querySelector('#canvasBadge');
    const btn = this.querySelector('#toolsBtn');

    input.placeholder = 'Describe lo que quieres crear en el canvas...';
    if (badge) badge.style.display = 'flex';
    btn.classList.add('active');
    input.focus({ preventScroll: true });
  }

  deactivateCanvas() {
    if (this.activeTool !== 'canvas') return;
    this.activeTool = null;
    const input = this.querySelector('#chatInput');
    const badge = this.querySelector('#canvasBadge');
    const btn = this.querySelector('#toolsBtn');

    input.placeholder = 'Escribe un mensaje...';
    if (badge) badge.style.display = 'none';
    btn.classList.remove('active');
  }

  getToolData() {
    if (this.activeTool === 'canvas') {
      return { tool: 'canvas', valid: true };
    }
    if (this.activeTool !== 'escenarios') return null;

    const scenario = (this.querySelector('#chatInput')?.value || '').trim();
    const options = this.scenarioOptions.map(opt => (opt || '').trim());
    const hasEmptyOption = options.some(opt => !opt);

    if (!scenario) {
      return { tool: 'escenarios', valid: false, reason: 'Debes describir el escenario.' };
    }

    if (options.length < 2) {
      return { tool: 'escenarios', valid: false, reason: 'Debes tener al menos 2 opciones.' };
    }

    if (hasEmptyOption) {
      return { tool: 'escenarios', valid: false, reason: 'Todas las opciones deben estar completas.' };
    }

    return {
      tool: 'escenarios',
      valid: true,
      scenario,
      options,
      optionA: options[0] || '',
      optionB: options[1] || ''
    };
  }

  clearTool() {
    if (this.activeTool === 'escenarios') {
      this.scenarioOptions = ['', ''];
      this.renderScenarioOptions();
    }
    // Keep tool active so user can continue using it
  }

  renderAttachments() {
    const previewContainer = this.querySelector('#attachmentsPreview');
    if (this.selectedFiles.length === 0) {
      previewContainer.style.display = 'none';
      previewContainer.innerHTML = '';
      return;
    }
    
    previewContainer.style.display = 'flex';
    previewContainer.innerHTML = '';

    this.selectedFiles.forEach((file, index) => {
      const pill = document.createElement('div');
      pill.className = 'attachment-pill';
      
      let iconSvg = '';
      if (file.type.startsWith('image/')) {
         iconSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`;
      } else if (file.type === 'application/pdf') {
         iconSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>`;
      } else {
         iconSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>`;
      }

      pill.innerHTML = `
        <div class="attachment-icon">${iconSvg}</div>
        <span class="attachment-name">${file.name}</span>
        <span class="attachment-size">${(file.size / 1024).toFixed(1)} KB</span>
        <button class="attachment-remove" data-index="${index}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
      `;
      previewContainer.appendChild(pill);
    });

    const removeBtns = previewContainer.querySelectorAll('.attachment-remove');
    removeBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const i = parseInt(btn.getAttribute('data-index'));
        this.selectedFiles.splice(i, 1);
        this.renderAttachments();
      });
    });
  }

  getFiles() {
    return [...this.selectedFiles];
  }

  clearFiles() {
    this.selectedFiles = [];
    this.renderAttachments();
  }
}

customElements.define('chat-input', ChatInput);
