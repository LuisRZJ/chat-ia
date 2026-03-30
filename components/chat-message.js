class ChatMessage extends HTMLElement {
  connectedCallback() {
    if (this.classList.contains('initialized')) return;
    this.classList.add('initialized');

    const role = this.getAttribute('role'); // 'user' o 'ai'
    const name = this.getAttribute('name') || (role === 'user' ? 'Luis' : 'Axiom');
    const time = this.getAttribute('time') || '';
    const index = this.getAttribute('data-index') || '';
    
    // Almacenamos el contenido original y lo limpiamos
    const content = this.innerHTML;
    this.innerHTML = '';

    // Convertir el propio elemento en el contenedor del mensaje
    this.className = `message ${role}`;

    let avatarHtml = '';
    if (role === 'user') {
      avatarHtml = `<div class="msg-avatar user-av">L</div>`;
    } else {
      avatarHtml = `
        <div class="msg-avatar ai-av">
          <svg class="axiom-icon" viewBox="0 0 18 18" fill="none">
            <path d="M9 2L2 6.5v5L9 16l7-4.5v-5L9 2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
            <path d="M9 2v14M2 6.5L9 11l7-4.5" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
          </svg>
        </div>
      `;
    }

    const isArchived = this.getAttribute('archived') === 'true';

    let actionsHtml = '';
    if (!isArchived) {
      if (role === 'user') {
        actionsHtml = `
          <div class="msg-actions">
            <button class="action-btn edit-action" data-index="${index}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
              Editar
            </button>
            <button class="action-btn copy-action">
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M1 1h4v4H1zM6 1h4v4H6zM1 6h4v4H1zM6 6h4v4H6z" stroke="currentColor" stroke-width="1.2"/></svg>
              Copiar
            </button>
          </div>
        `;
      } else {
        actionsHtml = `
          <div class="msg-actions">
            <button class="action-btn regen-action" data-index="${index}">
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M2 2l7 7M9 2L2 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
              Regenerar
            </button>
            <button class="action-btn copy-action">
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M1 1h4v4H1zM6 1h4v4H6zM1 6h4v4H1zM6 6h4v4H6z" stroke="currentColor" stroke-width="1.2"/></svg>
              Copiar
            </button>
          </div>
        `;
      }
    } else {
      actionsHtml = `
        <div class="msg-actions">
          <button class="action-btn copy-action">
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M1 1h4v4H1zM6 1h4v4H6zM1 6h4v4H1zM6 6h4v4H6z" stroke="currentColor" stroke-width="1.2"/></svg>
            Copiar Recuerdo
          </button>
        </div>
      `;
    }
    
    this.innerHTML = `
      ${avatarHtml}
      <div class="msg-content">
        <div class="msg-header">
          <span class="msg-name ${role === 'ai' ? 'ai-name' : ''}">${name}</span>
          <span class="msg-time">${time}</span>
        </div>
        <div class="msg-text">
          ${content}
        </div>
        ${actionsHtml}
      </div>
    `;

    // Event listeners para los botones de acción
    const copyBtn = this.querySelector('.copy-action');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        const textContent = this.querySelector('.msg-text').innerText;
        
        try {
          const textarea = document.createElement('textarea');
          textarea.value = textContent;
          // Hacerlo invisible
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          document.execCommand('copy');
          document.body.removeChild(textarea);

          const originalText = copyBtn.innerHTML;
          copyBtn.innerHTML = "¡Copiado!";
          setTimeout(() => copyBtn.innerHTML = originalText, 2000);
        } catch (err) {
          console.error('Error al copiar: ', err);
          const originalText = copyBtn.innerHTML;
          copyBtn.innerHTML = "Error";
          setTimeout(() => copyBtn.innerHTML = originalText, 2000);
        }
      });
    }

    // Botones de copiar bloques de código generados localmente
    const codeCopyBtns = this.querySelectorAll('.copy-code-action');
    codeCopyBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const codeBlock = e.target.closest('.code-block').querySelector('pre code');
        if (!codeBlock) return;
        
        try {
          const textarea = document.createElement('textarea');
          // .textContent para recuperar el texto ya decodificado
          textarea.value = codeBlock.textContent;
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          document.execCommand('copy');
          document.body.removeChild(textarea);

          const originalText = btn.innerHTML;
          btn.innerHTML = "¡Copiado!";
          setTimeout(() => btn.innerHTML = originalText, 2000);
        } catch (err) {
          console.error('Error al copiar bloque: ', err);
          const originalText = btn.innerHTML;
          btn.innerHTML = "Error";
          setTimeout(() => btn.innerHTML = originalText, 2000);
        }
      });
    });

    // Botones de ejecución HTML
    const runBtns = this.querySelectorAll('.run-code-action');
    runBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const codeBlock = btn.closest('.code-block');
        const pre = codeBlock.querySelector('pre');
        
        if (btn.innerText === "Ejecutar") {
          // Extraer código (que ya viene limpio del raw y des-escapado URI)
          const rawHTML = decodeURIComponent(btn.getAttribute('data-raw') || '');
          if (!rawHTML) return;

          // Mutar Botón
          btn.innerHTML = "Detener Web";
          btn.style.color = "var(--red-400, #f87171)";
          
          // Ocultar pre y revelar Iframe
          pre.style.display = 'none';

          const iframe = document.createElement('iframe');
          iframe.className = 'preview-iframe';
          iframe.setAttribute('sandbox', 'allow-scripts allow-modals');
          
          const unescapedHTML = rawHTML.replace(/&lt;/g, '<').replace(/&gt;/g, '>');

          // Script protector para evitar que enlaces o formularios recarguen el iframe
          const interceptorStr = `<script>
            document.addEventListener('click', e => {
              const a = e.target.closest('a');
              if (a) {
                e.preventDefault();
                const h = a.getAttribute('href');
                if (h && h.startsWith('#')) {
                  const target = document.querySelector(h);
                  if (target) target.scrollIntoView();
                }
              }
            });
            document.addEventListener('submit', e => {
              e.preventDefault();
            });
          </script>`;

          // Forzar fondo blanco y reseteo interno
          let safeContent = unescapedHTML;
          if(!safeContent.includes('<body') && !safeContent.includes('<html')) {
             safeContent = `<html><head><style>body{margin:0;padding:15px;}</style>${interceptorStr}</head><body>${unescapedHTML}</body></html>`;
          } else {
             if (safeContent.includes('</body>')) {
                 safeContent = safeContent.replace('</body>', `${interceptorStr}</body>`);
             } else {
                 safeContent += interceptorStr;
             }
          }
          iframe.srcdoc = safeContent;
          codeBlock.appendChild(iframe);

        } else {
          // Mutar Botón de Reversa
          btn.innerHTML = "Ejecutar";
          btn.style.color = "var(--amber)";
          
          // Eliminar Iframe y reabrir `pre`
          const activeIframe = codeBlock.querySelector('.preview-iframe');
          if (activeIframe) {
            codeBlock.removeChild(activeIframe);
          }
          pre.style.display = 'block';
        }
      });
    });

    // Botones de copiar Tablas Markdown generadas
    const tableCopyBtns = this.querySelectorAll('.copy-table-action');
    tableCopyBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const rawContent = decodeURIComponent(btn.getAttribute('data-raw') || '');
        if (!rawContent) return;
        
        try {
          const textarea = document.createElement('textarea');
          textarea.value = rawContent;
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          document.execCommand('copy');
          document.body.removeChild(textarea);

          const originalText = btn.innerHTML;
          btn.innerHTML = "¡Copiado!";
          setTimeout(() => btn.innerHTML = originalText, 2000);
        } catch (err) {
          console.error('Error al copiar tabla: ', err);
          const originalText = btn.innerHTML;
          btn.innerHTML = "Error";
          setTimeout(() => btn.innerHTML = originalText, 2000);
        }
      });
    });

    const regenBtn = this.querySelector('.regen-action');
    if (regenBtn) {
      regenBtn.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('axiom:regenerate-message', {
          detail: { index: this.getAttribute('data-index') }
        }));
      });
    }

    const editBtn = this.querySelector('.edit-action');
    if (editBtn) {
      editBtn.addEventListener('click', () => {
        const msgTextContainer = this.querySelector('.msg-text');
        const rawText = decodeURIComponent(this.getAttribute('data-raw') || '');
        const currentActions = this.querySelector('.msg-actions');
        
        currentActions.style.display = 'none';

        const editContainer = document.createElement('div');
        editContainer.style.width = '100%';
        editContainer.style.marginTop = '8px';

        const textarea = document.createElement('textarea');
        textarea.className = 'chat-input';
        textarea.style.width = '100%';
        textarea.style.minHeight = '70px';
        textarea.style.padding = '12px 14px';
        textarea.style.border = '1px solid var(--amber-dim)';
        textarea.style.borderRadius = 'var(--radius)';
        textarea.style.background = 'var(--bg)';
        textarea.style.color = 'var(--text)';
        textarea.style.fontFamily = 'inherit';
        textarea.style.fontSize = '14px';
        textarea.style.resize = 'vertical';
        textarea.style.outline = 'none';
        textarea.value = rawText;

        const btnGroup = document.createElement('div');
        btnGroup.style.display = 'flex';
        btnGroup.style.justifyContent = 'flex-end';
        btnGroup.style.gap = '8px';
        btnGroup.style.marginTop = '10px';

        const cancelBtn = document.createElement('button');
        cancelBtn.innerText = 'Cancelar';
        cancelBtn.style.padding = '6px 14px';
        cancelBtn.style.background = 'transparent';
        cancelBtn.style.border = '1px solid var(--border)';
        cancelBtn.style.color = 'var(--text-muted)';
        cancelBtn.style.borderRadius = 'var(--radius)';
        cancelBtn.style.cursor = 'pointer';

        const saveBtn = document.createElement('button');
        saveBtn.innerText = 'Guardar & Enviar';
        saveBtn.style.padding = '6px 14px';
        saveBtn.style.background = 'var(--amber)';
        saveBtn.style.border = 'none';
        saveBtn.style.color = '#0f0e0d';
        saveBtn.style.fontWeight = '500';
        saveBtn.style.borderRadius = 'var(--radius)';
        saveBtn.style.cursor = 'pointer';

        btnGroup.appendChild(cancelBtn);
        btnGroup.appendChild(saveBtn);
        editContainer.appendChild(textarea);
        editContainer.appendChild(btnGroup);

        const originalContentNode = Array.from(msgTextContainer.childNodes);
        msgTextContainer.innerHTML = '';
        msgTextContainer.appendChild(editContainer);

        textarea.style.height = Math.min(textarea.scrollHeight, 250) + 'px';
        setTimeout(() => textarea.focus(), 50);

        cancelBtn.addEventListener('click', () => {
          msgTextContainer.innerHTML = '';
          originalContentNode.forEach(node => msgTextContainer.appendChild(node));
          currentActions.style.display = 'flex';
        });

        saveBtn.addEventListener('click', () => {
          const newText = textarea.value.trim();
          if (newText && newText !== rawText) {
            document.dispatchEvent(new CustomEvent('axiom:edit-message', {
              detail: { index: this.getAttribute('data-index'), newContent: newText }
            }));
          } else {
            cancelBtn.click();
          }
        });
      });
    }
  }
}

customElements.define('chat-message', ChatMessage);
