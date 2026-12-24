/* Zippê Car — Utilitários compartilhados. Ordem de carregamento definida em index.html. */
    // =====================================================================
    // 0. UTILITÁRIOS COMPARTILHADOS PUROS (SEM ESTADO DE NEGÓCIO)
    // =====================================================================
    let zippeFleetModuleReady = false;
    let zippeRobotPanelReady = false;

    const ZippeCore = (() => {
      function getElementSafe(id) {
        return document.getElementById(id);
      }

      function setTextSafe(id, value) {
        const el = getElementSafe(id);
        if (el) el.textContent = value;
      }

      function setValueSafe(id, value) {
        const el = getElementSafe(id);
        if (el) el.value = value;
      }

      function round2(val) {
        return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
      }

      function formatBRL(val) {
        return round2(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      }

      function debounce(fn, delay) {
        let timer = null;
        return function (...args) {
          clearTimeout(timer);
          timer = setTimeout(() => fn.apply(this, args), delay);
        };
      }

      function normalizeText(str) {
        return String(str || '')
          .replace(/\uFEFF/g, '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();
      }

      function getCanonicalKey(name) {
        return normalizeText(name)
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }

      function showToast(message, type = 'success') {
        const container = getElementSafe('toastContainer');
        if (!container) return;
        const el = document.createElement('div');
        const palette =
          type === 'error'
            ? 'bg-rose-600 text-white'
            : type === 'info'
            ? 'bg-[#002366] text-white'
            : 'bg-emerald-600 text-white';

        el.className = `${palette} pointer-events-auto rounded-2xl px-4 py-3 text-xs sm:text-sm font-bold shadow-lg transition-all`;
        el.textContent = message;
        container.appendChild(el);

        setTimeout(() => {
          el.style.opacity = '0';
          setTimeout(() => el.remove(), 300);
        }, 3400);
      }

      function fallbackCopyText(text, successMsg) {
        const temp = document.createElement('textarea');
        temp.value = text;
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        try {
          document.execCommand('copy');
          showToast(successMsg);
        } catch (e) {
          showToast('Não foi possível copiar automaticamente.', 'error');
        }
        document.body.removeChild(temp);
      }

      function copyTextToClipboard(text, successMsg) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard
            .writeText(text)
            .then(() => showToast(successMsg))
            .catch(() => fallbackCopyText(text, successMsg));
        } else {
          fallbackCopyText(text, successMsg);
        }
      }

      function ensurePdfJsLoaded() {
        return new Promise((resolve, reject) => {
          if (window.pdfjsLib) {
            resolve(window.pdfjsLib);
            return;
          }
          const script = document.createElement('script');
          script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
          script.onload = () => {
            if (window.pdfjsLib) {
              window.pdfjsLib.GlobalWorkerOptions.workerSrc =
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
              resolve(window.pdfjsLib);
            } else {
              reject(new Error('Falha ao carregar PDF.js'));
            }
          };
          script.onerror = () => reject(new Error('Erro de rede ao carregar PDF.js'));
          document.head.appendChild(script);
        });
      }

      async function extractRowsTextFromPdfFile(file) {
        const pdfjsLib = await ensurePdfJsLoaded();
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        let fullText = '';

        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
          const page = await pdf.getPage(pageNum);
          const content = await page.getTextContent();
          const rows = [];
          content.items.forEach((item) => {
            const str = String(item.str || '').trim();
            if (!str) return;
            const y = Math.round(item.transform[5]);
            let row = rows.find((r) => Math.abs(r.y - y) <= 4);
            if (!row) {
              row = { y, items: [] };
              rows.push(row);
            }
            row.items.push({ x: item.transform[4], str });
          });
          rows.sort((a, b) => b.y - a.y);
          rows.forEach((r) => {
            r.items.sort((a, b) => a.x - b.x);
            fullText += r.items.map((i) => i.str).join('\t') + '\n';
          });
        }
        return fullText.trim();
      }

      return {
        getElementSafe,
        setTextSafe,
        setValueSafe,
        round2,
        formatBRL,
        debounce,
        normalizeText,
        getCanonicalKey,
        showToast,
        copyTextToClipboard,
        ensurePdfJsLoaded,
        extractRowsTextFromPdfFile
      };
    })();

    const {
      getElementSafe,
      setTextSafe,
      setValueSafe,
      round2,
      formatBRL,
      debounce,
      normalizeText,
      showToast,
      copyTextToClipboard,
      ensurePdfJsLoaded,
      extractRowsTextFromPdfFile
    } = ZippeCore;
    const getCanonicalDriverKey = ZippeCore.getCanonicalKey;
