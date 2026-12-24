/* Zippê Car — Autenticação, segurança e interface administrativa. Ordem de carregamento definida em index.html. */
    // =====================================================================
    // 1. MÓDULO ISOLADO DE SEGURANÇA, MODAIS E NAVEGAÇÃO DO PAINEL
    // =====================================================================
    const ZippeAuthUI = (() => {
      const ADMIN_PIN_KEY = 'zippe_car_admin_pin_v1';
      const ADMIN_SESSION_KEY = 'zippe_car_admin_unlocked_v1';
      const DEFAULT_ADMIN_PIN = '2026';

      let memoryAdminPin = null;
      let memoryAdminUnlocked = false;
      let pendingModalAction = null;

      function sanitizePinValue(raw) {
        return String(raw || '').replace(/[\u200B-\u200D\uFEFF\s]+/g, '').trim();
      }

      function getAdminPin() {
        if (memoryAdminPin && String(memoryAdminPin).trim().length >= 4) {
          return String(memoryAdminPin).trim();
        }
        try {
          const stored = window.localStorage.getItem(ADMIN_PIN_KEY);
          if (stored && stored.trim().length >= 4) {
            memoryAdminPin = stored.trim();
            return memoryAdminPin;
          }
        } catch (e) {}
        memoryAdminPin = DEFAULT_ADMIN_PIN;
        return DEFAULT_ADMIN_PIN;
      }

      function saveAdminPin(newPin) {
        const clean = sanitizePinValue(newPin);
        memoryAdminPin = clean;
        try {
          window.localStorage.setItem(ADMIN_PIN_KEY, clean);
        } catch (e) {}
      }

      function isAdminSessionUnlocked() {
        if (memoryAdminUnlocked) return true;
        try {
          if (window.sessionStorage.getItem(ADMIN_SESSION_KEY) === '1') {
            memoryAdminUnlocked = true;
            return true;
          }
        } catch (e) {}
        return false;
      }

      function syncAdminLockUI() {
        const gateEl = getElementSafe('adminLockGate');
        const contentEl = getElementSafe('adminUnlockedContent');
        if (!gateEl || !contentEl) return;

        if (isAdminSessionUnlocked()) {
          gateEl.classList.add('hidden');
          contentEl.classList.remove('hidden');
        } else {
          contentEl.classList.add('hidden');
          gateEl.classList.remove('hidden');
        }
      }

      function setAdminSessionUnlocked(flag) {
        memoryAdminUnlocked = Boolean(flag);
        try {
          if (memoryAdminUnlocked) {
            window.sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
          } else {
            window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
          }
        } catch (e) {}
        syncAdminLockUI();
      }

      function handleAdminPinUnlock(event) {
        if (event && typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        const inputEl = getElementSafe('adminPinInput');
        const errorEl = getElementSafe('adminPinError');
        if (!inputEl) return false;

        const typed = sanitizePinValue(inputEl.value);
        const expected = sanitizePinValue(getAdminPin() || DEFAULT_ADMIN_PIN);

        if (typed && typed === expected) {
          if (errorEl) errorEl.classList.add('hidden');
          inputEl.value = '';
          setAdminSessionUnlocked(true);
          refreshAllViews();
          showToast('Painel Administrativo desbloqueado!');
        } else {
          if (errorEl) errorEl.classList.remove('hidden');
          inputEl.focus();
          inputEl.select();
        }
        return false;
      }

      function lockAdminPanel() {
        setAdminSessionUnlocked(false);
        showToast('Painel Administrativo bloqueado.', 'info');
      }

      function openChangePinModal() {
        const errBox = getElementSafe('changePinErrorBox');
        if (errBox) errBox.classList.add('hidden');
        setValueSafe('currentAdminPinField', '');
        setValueSafe('newAdminPinField', '');
        const modal = getElementSafe('changePinModal');
        if (modal) modal.classList.remove('hidden');
      }

      function closeChangePinModal() {
        const modal = getElementSafe('changePinModal');
        if (modal) modal.classList.add('hidden');
      }

      function handleSaveNewAdminPin(event) {
        event.preventDefault();
        const curTyped = sanitizePinValue(getElementSafe('currentAdminPinField')?.value || '');
        const newPin = sanitizePinValue(getElementSafe('newAdminPinField')?.value || '');
        const errBox = getElementSafe('changePinErrorBox');

        if (curTyped !== getAdminPin()) {
          if (errBox) {
            errBox.textContent = 'PIN atual incorreto.';
            errBox.classList.remove('hidden');
          }
          return;
        }

        if (newPin.length < 4) {
          if (errBox) {
            errBox.textContent = 'O novo PIN deve ter no mínimo 4 caracteres.';
            errBox.classList.remove('hidden');
          }
          return;
        }

        saveAdminPin(newPin);
        closeChangePinModal();
        showToast('PIN do Administrador atualizado com sucesso!');
      }

      function openConfirmDialog(title, desc, onConfirm) {
        setTextSafe('confirmModalTitle', title);
        setTextSafe('confirmModalDesc', desc);
        pendingModalAction = typeof onConfirm === 'function' ? onConfirm : null;
        const modal = getElementSafe('confirmModal');
        if (modal) modal.classList.remove('hidden');
      }

      function closeConfirmModal() {
        pendingModalAction = null;
        const modal = getElementSafe('confirmModal');
        if (modal) modal.classList.add('hidden');
      }

      function executeConfirmModalAction() {
        if (typeof pendingModalAction === 'function') {
          pendingModalAction();
        }
        closeConfirmModal();
      }

      return {
        isAdminSessionUnlocked,
        syncAdminLockUI,
        handleAdminPinUnlock,
        lockAdminPanel,
        openChangePinModal,
        closeChangePinModal,
        handleSaveNewAdminPin,
        openConfirmDialog,
        closeConfirmModal,
        executeConfirmModalAction
      };
    })();

    const {
      isAdminSessionUnlocked,
      syncAdminLockUI,
      handleAdminPinUnlock,
      lockAdminPanel,
      openChangePinModal,
      closeChangePinModal,
      handleSaveNewAdminPin,
      openConfirmDialog,
      closeConfirmModal
    } = ZippeAuthUI;

    getElementSafe('confirmModalActionBtn')?.addEventListener('click', () => {
      ZippeAuthUI.executeConfirmModalAction();
    });
