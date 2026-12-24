/* Zippê Car — Infraestrutura de sincronização com Supabase. Ordem de carregamento definida em index.html. */

    // Ponte segura com Supabase: somente chave publicável no navegador.
    const ZippeCloudSync = (() => {
      const URL = 'https://vbnonbvymyfygvfxrabd.supabase.co';
      const KEY = 'sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw';
      const MODULES = ['fleet', 'driver_bonus', 'passenger_loyalty', 'annual_analytics'];
      const client = window.supabase?.createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
      let ready = false;
      let applyingRemote = false;
      const pending = new Map();
      const timers = new Map();
      function notify(message) {
        const el = document.getElementById('toastContainer');
        if (el) { const item = document.createElement('div'); item.className = 'rounded-xl bg-slate-900 text-white px-4 py-3 text-xs font-bold shadow-lg'; item.textContent = message; el.appendChild(item); setTimeout(() => item.remove(), 4500); }
      }

      // Exibe a tela de definição de senha quando o Supabase confirma
      // um link válido de recuperação (evento PASSWORD_RECOVERY).
      function showPasswordRecoveryForm() {
        if (document.getElementById('zippePasswordRecoveryOverlay')) return;
        const overlay = document.createElement('div');
        overlay.id = 'zippePasswordRecoveryOverlay';
        overlay.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4';
        overlay.innerHTML = `
          <form id="zippePasswordRecoveryForm" class="w-full max-w-md space-y-4 rounded-3xl border border-blue-100 bg-white p-6 shadow-2xl">
            <div class="text-center">
              <h2 class="text-xl font-black text-[#002366]">Criar nova senha</h2>
              <p class="mt-2 text-sm text-slate-600">Digite e confirme sua nova senha de acesso ao Supabase.</p>
            </div>
            <div>
              <label for="zippeNewPassword" class="mb-1 block text-xs font-bold text-slate-700">Nova senha</label>
              <input id="zippeNewPassword" type="password" autocomplete="new-password" minlength="6" required class="w-full rounded-xl border border-slate-300 px-3 py-3 text-sm focus:border-[#0066CC] focus:outline-none" placeholder="Digite a nova senha">
            </div>
            <div>
              <label for="zippeConfirmPassword" class="mb-1 block text-xs font-bold text-slate-700">Confirme a nova senha</label>
              <input id="zippeConfirmPassword" type="password" autocomplete="new-password" minlength="6" required class="w-full rounded-xl border border-slate-300 px-3 py-3 text-sm focus:border-[#0066CC] focus:outline-none" placeholder="Digite novamente a senha">
            </div>
            <p id="zippePasswordRecoveryError" class="hidden rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700"></p>
            <button id="zippePasswordRecoverySubmit" type="submit" class="w-full rounded-xl bg-[#0066CC] px-4 py-3 text-sm font-extrabold text-white hover:bg-[#002366]">Salvar nova senha</button>
          </form>`;
        document.body.appendChild(overlay);
        const form = document.getElementById('zippePasswordRecoveryForm');
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const password = document.getElementById('zippeNewPassword').value;
          const confirmation = document.getElementById('zippeConfirmPassword').value;
          const errorBox = document.getElementById('zippePasswordRecoveryError');
          const submit = document.getElementById('zippePasswordRecoverySubmit');
          errorBox.classList.add('hidden');
          if (password !== confirmation) {
            errorBox.textContent = 'As duas senhas não são iguais. Confira e tente novamente.';
            errorBox.classList.remove('hidden');
            return;
          }
          submit.disabled = true;
          submit.textContent = 'Salvando...';
          try {
            const { error } = await client.auth.updateUser({ password });
            if (error) throw error;
            overlay.remove();
            notify('Senha atualizada com sucesso. Seu acesso ao Supabase está autenticado.');
          } catch (error) {
            errorBox.textContent = error?.message || 'Não foi possível atualizar a senha. Solicite um novo link de recuperação.';
            errorBox.classList.remove('hidden');
            submit.disabled = false;
            submit.textContent = 'Salvar nova senha';
          }
        });
      }

      if (client) {
        client.auth.onAuthStateChange((event) => {
          if (event === 'PASSWORD_RECOVERY') {
            window.setTimeout(showPasswordRecoveryForm, 0);
          }
        });
      }

      let ensureSessionPromise = null;
      async function ensureSession() {
        if (ensureSessionPromise) return ensureSessionPromise;
        ensureSessionPromise = (async () => {
          if (!client) throw new Error('Biblioteca do Supabase não carregou. Verifique a conexão com a internet.');
          let { data: { session } } = await client.auth.getSession();
          if (!session) {
            const email = window.prompt('E-mail de acesso ao Supabase:', 'zippecar1.0@gmail.com');
            if (!email) return null;
            const password = window.prompt('Digite a senha do Supabase (não é o PIN do painel):');
            if (!password) return null;
            const result = await client.auth.signInWithPassword({ email: email.trim(), password });
            if (result.error) throw result.error;
            session = result.data.session;
          }
          return session;
        })();
        try { return await ensureSessionPromise; }
        finally { ensureSessionPromise = null; }
      }
      async function initializeAdmin(handlers) {
        const session = await ensureSession();
        if (!session) return false;
        applyingRemote = true;
        try {
          for (const moduleName of MODULES) {
            const { data, error } = await client.rpc('zippe_admin_load_state', { p_module: moduleName });
            if (error) throw error;
            handlers[moduleName](data && typeof data === 'object' ? data : {});
          }
          ready = true;
          return true;
        } finally { applyingRemote = false; }
      }
      async function save(moduleName, value) {
        if (!ready || applyingRemote || !client) return;
        pending.set(moduleName, value);
        clearTimeout(timers.get(moduleName));
        timers.set(moduleName, setTimeout(async () => {
          const latest = pending.get(moduleName);
          try {
            const { error } = await client.rpc('zippe_admin_save_state', { p_module: moduleName, p_data: latest });
            if (error) throw error;
          } catch (error) {
            console.error('Falha ao salvar no Supabase:', moduleName, error);
            notify('Não foi possível salvar na nuvem. Confira a conexão e entre novamente.');
          }
        }, 450));
      }
      async function saveNow(moduleName, value) {
        if (!ready || applyingRemote || !client) {
          throw new Error('Painel ainda não está conectado à nuvem; importação não confirmada.');
        }
        clearTimeout(timers.get(moduleName));
        pending.delete(moduleName);
        const saved = await client.rpc('zippe_admin_save_state', { p_module: moduleName, p_data: value });
        if (saved.error) throw saved.error;
        const loaded = await client.rpc('zippe_admin_load_state', { p_module: moduleName });
        if (loaded.error) throw loaded.error;
        const canonical = (item) => {
          if (Array.isArray(item)) return item.map(canonical);
          if (item && typeof item === 'object') {
            return Object.fromEntries(Object.keys(item).sort().map((key) => [key, canonical(item[key])]));
          }
          return item;
        };
        if (JSON.stringify(canonical(loaded.data)) !== JSON.stringify(canonical(value))) {
          throw new Error('A nuvem não confirmou a gravação integral dos dados importados.');
        }
        return true;
      }
      async function loadPublicAd() {
        if (!client) throw new Error('Biblioteca do Supabase não carregou.');
        const { data, error } = await client.from('zippe_public_ads').select('config').eq('id', 1).maybeSingle();
        if (error) throw error;
        return data?.config || { type: 'off' };
      }
      async function publishPublicAd(config) {
        if (!ready || !client) throw new Error('Painel ainda não está conectado à nuvem. Entre na conta administrativa e tente novamente.');
        const canonical = (value) => {
          if (Array.isArray(value)) return value.map(canonical);
          if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
          return value;
        };
        const { data, error } = await client.rpc('zippe_admin_publish_public_ad', { p_config: config });
        if (error) throw error;
        if (JSON.stringify(canonical(data)) !== JSON.stringify(canonical(config))) throw new Error('O Supabase não confirmou a programação enviada.');
        const persisted = await loadPublicAd();
        if (JSON.stringify(canonical(persisted)) !== JSON.stringify(canonical(config))) throw new Error('A leitura de confirmação não encontrou a programação salva na nuvem.');
        return persisted;
      }
      async function uploadPublicAdImage(file) {
        if (!ready || !client) throw new Error('Entre na conta administrativa do Supabase antes de enviar uma imagem.');
        const extension = (String(file.name || '').split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
        const unique = window.crypto?.randomUUID?.() || (Date.now() + '-' + Math.random().toString(36).slice(2));
        const path = 'banners/' + unique + '.' + extension;
        const { error } = await client.storage.from('zippe-public-ads').upload(path, file, { cacheControl: '3600', contentType: file.type || 'image/jpeg', upsert: false });
        if (error) throw error;
        const { data } = client.storage.from('zippe-public-ads').getPublicUrl(path);
        if (!data?.publicUrl) throw new Error('O Supabase não retornou o endereço público do banner.');
        return data.publicUrl;
      }
      async function lookupDriver(token) {
        if (!client) return null;
        const { data, error } = await client.rpc('zippe_public_driver_lookup', { p_token: token });
        if (error) throw error;
        return data;
      }
      async function submitDriverPayout(token, campaignId, pixKey) {
        if (!client) throw new Error('Biblioteca do Supabase não carregou. Verifique a conexão.');
        const { data, error } = await client.rpc('zippe_public_driver_submit_payout', {
          p_token: String(token || '').trim().toUpperCase(),
          p_campaign_id: String(campaignId || ''),
          p_pix_key: String(pixKey || '').trim()
        });
        if (error) throw error;
        return data;
      }
      async function lookupPassenger(query) {
        if (!client) throw new Error('Biblioteca do Supabase não carregou. Verifique a conexão.');
        const { data, error } = await client.rpc('zippe_public_passenger_lookup', { p_query: query });
        if (error) throw error;
        return data;
      }
      async function registerPassenger(name, phone) {
        if (!client) throw new Error('Biblioteca do Supabase não carregou. Verifique a conexão.');
        const { data, error } = await client.rpc('zippe_public_passenger_register', {
          p_name: String(name || '').trim(),
          p_phone: String(phone || '').trim()
        });
        if (error) throw error;
        return data;
      }
      async function redeemPassenger(token, rewardId) {
        if (!client) throw new Error('Biblioteca do Supabase não carregou. Verifique a conexão.');
        const { data, error } = await client.rpc('zippe_public_passenger_redeem', {
          p_token: String(token || '').trim().toUpperCase(),
          p_reward_id: String(rewardId || '')
        });
        if (error) throw error;
        return data;
      }
      async function deletePassenger(passengerId) {
        if (!ready || !client) throw new Error('Painel ainda não está conectado à nuvem.');
        const { data, error } = await client.rpc('zippe_admin_delete_passenger_v2', {
          p_passenger_id: String(passengerId || '')
        });
        if (error) throw error;
        if (data !== true) throw new Error('O Supabase não confirmou a remoção do passageiro.');
        return true;
      }
      async function clearPassengerRegistry() {
        if (!ready || !client) throw new Error('Painel ainda não está conectado à nuvem.');
        const { data, error } = await client.rpc('zippe_admin_clear_passenger_registry');
        if (error) throw error;
        if (data !== true) throw new Error('O Supabase não confirmou a limpeza do cadastro de passageiros.');
        return true;
      }
      return { initializeAdmin, save, saveNow, loadPublicAd, publishPublicAd, uploadPublicAdImage, lookupDriver, submitDriverPayout, lookupPassenger, registerPassenger, redeemPassenger, deletePassenger, clearPassengerRegistry, getControlSession: ensureSession, get ready() { return ready; } };
    })();

    window.onerror = function (msg, url, lineNo, columnNo, error) {
      console.error('Erro capturado:', msg, lineNo, error);
      return true;
    };
