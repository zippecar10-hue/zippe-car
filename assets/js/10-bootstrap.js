/* Zippê Car — Inicialização e atualização dos portais. Ordem de carregamento definida em index.html. */
    // =====================================================================
    async function bootstrapZippeApp() {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const tokenParam = urlParams.get('token');
        const viewParam = urlParams.get('view');
        const authErrorCode = hashParams.get('error_code');
        if (authErrorCode === 'otp_expired' || hashParams.get('error') === 'access_denied') {
          showToast('O link de recuperação expirou ou já foi utilizado. Solicite um novo e-mail de recuperação.', 'error');
          window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
        }
        if (!tokenParam && viewParam !== 'passenger' && !authErrorCode && hashParams.get('error') !== 'access_denied') {
          const loaded = await ZippeCloudSync.initializeAdmin({
            fleet: (data) => ZippeFleetModule.hydrateRemoteState(data),
            driver_bonus: (data) => ZippeDriverBonusModule.hydrateRemoteState(data),
            passenger_loyalty: (data) => ZippePassengerLoyaltyModule.hydrateRemoteState(data),
            annual_analytics: (data) => ZippeAnnualAnalyticsModule.hydrateRemoteState(data)
          });
          if (!loaded) showToast('Acesso à nuvem não autenticado. Entre com o Supabase para sincronizar os dados.', 'error');
          else ZippeDriverBonusModule.syncPublicRideCounts();
        }
        ZippeAnnualAnalyticsModule.ensureInitialized();

        if (viewParam === 'passenger') {
          switchView('passenger');
        } else if (tokenParam) {
          switchView('driver');
          setTimeout(() => {
            const inputEl = getElementSafe('driverTokenInput');
            if (inputEl) {
              inputEl.value = tokenParam.toUpperCase();
              ZippeFleetModule.lookupDriverByToken(tokenParam);
            }
          }, 80);
        } else {
          switchView('admin');
        }
        refreshAllViews();
      } catch (err) {
        console.error('Erro ao inicializar Zippê Car:', err);
      }
    }

    // Portal público do motorista: atualiza ao retornar ao navegador/celular
    // e consulta novamente em intervalos curtos, sem alterar os outros portais.
    (function setupDriverPortalRefresh() {
      const params = new URLSearchParams(window.location.search);
      const publicDriverToken = params.get('token');
      if (!publicDriverToken) return;

      let refreshTimer = null;
      const refreshDriver = () => {
        if (document.visibilityState === 'hidden') return;
        const inputEl = getElementSafe('driverTokenInput');
        if (inputEl) inputEl.value = publicDriverToken.toUpperCase();
        ZippeFleetModule.lookupDriverByToken(publicDriverToken);
      };

      window.addEventListener('pageshow', refreshDriver);
      window.addEventListener('focus', refreshDriver);
      document.addEventListener('visibilitychange', refreshDriver);
      refreshTimer = window.setInterval(refreshDriver, 30000);
    })();

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootstrapZippeApp);
    } else {
      bootstrapZippeApp();
    }
  