/* Zippê Car — Painel de automação do robô. Ordem de carregamento definida em index.html. */
    // =====================================================================
    // CONFIGURAÇÕES DA ÁREA DO ROBÔ
    // Configurações persistentes são mantidas exclusivamente na nuvem.
    // O intervalo ativo é carregado do GitHub e só muda após confirmação do servidor.
    // =====================================================================
    const ZippeRobotPanel = (() => {
      const API = 'https://api.github.com/repos/zippecar10-hue/zippe-car';
      const WORKFLOW = 'robot.yml';
      const ALLOWED_INTERVALS = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440];
      let loading = false;
      let controlReady = false;
      let activeIntervalMinutes = 10;
      let activeDryRun = true;
      let dryRunSettingsReady = false;
      let workflowPaused = false;
      let statusRefreshTimer = null;
      let latestWorkflowRunId = null;
      let latestWorkflowRunStatus = null;
      let robotRetryPending = false;
      let robotStatusExpanded = false;
      let robotStatusClickBound = false;
      function setRobotExecutionIndicator(state, label) {
        const card = getElementSafe('robotStatusCard');
        if (card) {
          const palettes = {
            running: 'border-blue-300 bg-blue-50',
            success: 'border-emerald-300 bg-emerald-50',
            failed: 'border-rose-300 bg-rose-50',
            queued: 'border-amber-300 bg-amber-50',
            idle: 'border-slate-200 bg-slate-50'
          };
          card.className = 'self-start min-w-0 rounded-2xl border p-3.5 ' + (palettes[state] || palettes.idle);
        }
        const light = getElementSafe('robotExecutionLight');
        const text = getElementSafe('robotExecutionLabel');
        if (!light || !text) return;
        light.className = 'robot-status-light robot-status-' + state;
        text.textContent = label;
        const statusValue = getElementSafe('robotStatusValue');
        if (statusValue) statusValue.className = 'text-sm leading-snug font-extrabold mt-1 break-words ' + (robotStatusExpanded ? '' : 'line-clamp-4 ') + (state === 'failed' ? 'text-rose-900' : state === 'success' ? 'text-emerald-900' : state === 'running' ? 'text-blue-900' : state === 'queued' ? 'text-amber-900' : 'text-slate-800');
        text.className = 'text-sm font-extrabold ' + (state === 'running' || state === 'success' ? 'text-emerald-700' : state === 'failed' ? 'text-rose-700' : state === 'queued' ? 'text-amber-700' : 'text-slate-600');
      }
      function setWorkflowPaused(paused) {
        const wasPaused = workflowPaused;
        workflowPaused = Boolean(paused);
        if (wasPaused && !workflowPaused) paintNextRun();
        paintNextRun();
      }
      function calculateNextCronWindow(now, minutes) {
        const periodMs = minutes * 60 * 1000;
        const start = Math.floor(now / periodMs) * periodMs;
        const end = start + periodMs;
        return { start, end };
      }
      function paintNextRun() {
        const value = getElementSafe('robotNextRunValue');
        const note = getElementSafe('robotNextRunNote');
        const countdown = getElementSafe('robotNextRunCountdown');
        const bar = getElementSafe('robotNextRunBar');
        const track = getElementSafe('robotNextRunTrack');
        if (!value || !note) return;
        if (workflowPaused) {
          value.textContent = 'PAUSADO';
          note.textContent = 'O agendamento está suspenso até o robô ser retomado.';
          if (countdown) countdown.textContent = 'PAUSADO';
          if (bar) bar.style.width = '0%';
          if (track) track.setAttribute('aria-valuenow', '0');
          return;
        }
        const now = Date.now();
        const window = calculateNextCronWindow(now, activeIntervalMinutes);
        const remainingMs = Math.max(0, window.end - now);
        const elapsedPercent = Math.min(100, Math.max(0, ((now - window.start) / (window.end - window.start)) * 100));
        const totalSeconds = Math.ceil(remainingMs / 1000);
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        const pad = number => String(number).padStart(2, '0');
        const nextRun = window.end;
        value.textContent = new Date(nextRun).toLocaleTimeString('pt-BR', {
          timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit'
        });
        note.textContent = 'Próxima execução prevista para ' + new Date(nextRun).toLocaleDateString('pt-BR', {
          timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric'
        }) + '.';
        if (countdown) countdown.textContent = pad(hours) + ':' + pad(minutes) + ':' + pad(seconds);
        if (bar) bar.style.width = elapsedPercent.toFixed(2) + '%';
        if (track) track.setAttribute('aria-valuenow', String(Math.round(elapsedPercent)));
      }
      function setActiveInterval(minutes) {
        if (!ALLOWED_INTERVALS.includes(Number(minutes))) return;
        activeIntervalMinutes = Number(minutes);
        paintNextRun();
      }
      function calculateAutomaticReportPeriods() {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Sao_Paulo',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).formatToParts(new Date());
        const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
        const year = Number(values.year);
        const month = Number(values.month);
        const today = values.year + '-' + values.month + '-' + values.day;
        const currentMonthStart = new Date(Date.UTC(year, month - 1, 1));
        const previousMonthEnd = new Date(currentMonthStart.getTime() - 86400000);
        const previousYear = previousMonthEnd.getUTCFullYear();
        const previousMonth = String(previousMonthEnd.getUTCMonth() + 1).padStart(2, '0');
        return {
          previous: {
            start: previousYear + '-' + previousMonth + '-01',
            end: previousMonthEnd.toISOString().slice(0, 10)
          },
          current: {
            start: values.year + '-' + values.month + '-01',
            end: today
          }
        };
      }
      async function loadActualInterval() {
        try {
          const session = await ZippeCloudSync.getControlSession();
          if (!session?.access_token) throw new Error('Entre na conta autorizada para carregar as configurações da nuvem.');
          const response = await fetch('https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': 'sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw', 'Authorization': 'Bearer ' + session.access_token },
            body: JSON.stringify({ action: 'get_settings' })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok || result.source !== 'supabase_cloud') {
            throw new Error(result.error || 'A nuvem não confirmou as configurações do robô.');
          }
          const minutes = Number(result.settings?.intervalMinutes);
          if (!ALLOWED_INTERVALS.includes(minutes)) throw new Error('O intervalo salvo na nuvem não corresponde às opções do painel.');
          if (typeof result.dry_run !== 'boolean') throw new Error('A nuvem não confirmou o estado do DRY_RUN.');
          activeDryRun = result.dry_run;
          dryRunSettingsReady = true;
          renderDryRunSettings();
          setActiveInterval(minutes);
          const select = getElementSafe('robotIntervalSelect');
          if (select) select.value = String(minutes);
          const feedback = getElementSafe('robotSettingsFeedback');
          if (feedback) feedback.textContent = 'Configurações carregadas e confirmadas na nuvem: a cada ' + formatInterval(minutes) + '.';
          let periods = result.settings?.periods;
          let periodSyncError = null;
          const automaticPeriods = calculateAutomaticReportPeriods();
          const periodsMatch = periods
            && periods.previous?.start === automaticPeriods.previous.start
            && periods.previous?.end === automaticPeriods.previous.end
            && periods.current?.start === automaticPeriods.current.start
            && periods.current?.end === automaticPeriods.current.end;
          if (!periodsMatch) {
            try {
              const periodResponse = await fetch('https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'apikey': 'sb_publishable_t3Tp2nloMLqcmG2GwnhAuQ_aFC9mLIw', 'Authorization': 'Bearer ' + session.access_token },
                body: JSON.stringify({ action: 'set_periods', periods: automaticPeriods })
              });
              const periodResult = await periodResponse.json().catch(() => ({}));
              if (!periodResponse.ok || !periodResult.ok || periodResult.cloud_saved !== true
                  || periodResult.settings?.periods?.previous?.start !== automaticPeriods.previous.start
                  || periodResult.settings?.periods?.previous?.end !== automaticPeriods.previous.end
                  || periodResult.settings?.periods?.current?.start !== automaticPeriods.current.start
                  || periodResult.settings?.periods?.current?.end !== automaticPeriods.current.end) {
                throw new Error(periodResult.error || 'O Supabase não confirmou as datas automáticas.');
              }
              periods = periodResult.settings.periods;
            } catch (periodError) {
              periodSyncError = periodError.message || 'Falha ao atualizar os períodos automáticos.';
              console.warn('Falha ao sincronizar períodos oficiais automaticamente:', periodError);
            }
          }
          const periodFields = {
            robotPreviousStart: periods?.previous?.start || '',
            robotPreviousEnd: periods?.previous?.end || '',
            robotCurrentStart: periods?.current?.start || '',
            robotCurrentEnd: periods?.current?.end || ''
          };
          Object.entries(periodFields).forEach(([id, value]) => {
            const field = getElementSafe(id);
            if (field) field.value = value;
          });
          const periodStatus = getElementSafe('robotPeriodsStatus');
          if (periodStatus) periodStatus.textContent = periodSyncError
            ? 'ATENÇÃO: não foi possível salvar os períodos automáticos no Supabase: ' + periodSyncError
            : periods
              ? 'Períodos oficiais atualizados automaticamente e confirmados no Supabase (horário de Brasília).'
              : 'Ainda não há períodos cadastrados. O robô atualizará automaticamente antes da coleta.';
          const automaticBadge = getElementSafe('robotAutomaticPeriodsBadge');
          if (automaticBadge) {
            automaticBadge.className = 'inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-extrabold ' + (periodSyncError ? 'bg-rose-100 text-rose-700' : periods ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600');
            automaticBadge.innerHTML = '<span class="h-2.5 w-2.5 rounded-full ' + (periodSyncError ? 'bg-rose-500' : periods ? 'bg-emerald-500' : 'bg-slate-400') + '"></span>' + (periodSyncError ? 'AUTOMÁTICO COM FALHA' : periods ? 'AUTOMÁTICO ATIVADO' : 'AGUARDANDO PERÍODOS');
          }
          return true;
        } catch (error) {
          console.warn('Não foi possível carregar as configurações da nuvem:', error);
          const automaticBadge = getElementSafe('robotAutomaticPeriodsBadge');
          if (automaticBadge) {
            automaticBadge.className = 'inline-flex items-center gap-2 rounded-full bg-rose-100 px-3 py-1.5 text-xs font-extrabold text-rose-700';
            automaticBadge.innerHTML = '<span class="h-2.5 w-2.5 rounded-full bg-rose-500"></span>AUTOMÁTICO NÃO CONFIRMADO';
          }
          dryRunSettingsReady = false;
          const dryFeedback = getElementSafe('robotDryRunFeedback');
          if (dryFeedback) dryFeedback.textContent = 'NÃO FOI POSSÍVEL CONFIRMAR O ESTADO NA NUVEM. O controle fica bloqueado e o robô deve permanecer em modo seguro. ' + (error.message || '');
          renderDryRunSettings();
          const feedback = getElementSafe('robotSettingsFeedback');
          if (feedback) feedback.textContent = 'ERRO AO CARREGAR DA NUVEM. O painel mantém apenas o último valor em memória e não considera nenhuma alteração como salva. ' + (error.message || '');
          return false;
        }
      }
      function renderDryRunSettings() {
        const badge = getElementSafe('robotDryRunBadge');
        const state = getElementSafe('robotDryRunState');
        const description = getElementSafe('robotDryRunDescription');
        const button = getElementSafe('robotDryRunToggleButton');
        if (badge) {
          badge.textContent = dryRunSettingsReady ? (activeDryRun ? 'MODO DE TESTE ATIVO' : 'IMPORTAÇÃO REAL LIBERADA') : 'ESTADO NÃO CONFIRMADO';
          badge.className = 'rounded-full px-3 py-1.5 text-xs font-extrabold ' + (!dryRunSettingsReady ? 'bg-slate-200 text-slate-700' : activeDryRun ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800');
        }
        if (state) state.textContent = !dryRunSettingsReady ? 'Estado aguardando confirmação da nuvem' : activeDryRun ? 'DRY_RUN está ATIVADO' : 'DRY_RUN está DESATIVADO';
        if (description) description.textContent = !dryRunSettingsReady ? 'Por segurança, nenhuma mudança pode ser feita até confirmar a configuração.' : activeDryRun ? 'O robô coleta e valida os relatórios, mas não importa dados nem credita pontos.' : 'As próximas execuções poderão importar relatórios de motoristas e creditar pontos de passageiros.';
        if (button) {
          button.disabled = !dryRunSettingsReady;
          button.textContent = !dryRunSettingsReady ? 'Aguardando confirmação' : activeDryRun ? 'Desativar DRY_RUN' : 'Ativar DRY_RUN';
          button.className = 'shrink-0 rounded-xl px-4 py-3 text-xs font-extrabold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed ' + (activeDryRun ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700');
        }
      }
      async function toggleDryRun() {
        if (!dryRunSettingsReady) { showToast('Entre na conta autorizada e aguarde a confirmação da nuvem.', 'error'); return; }
        const nextDryRun = !activeDryRun;
        if (!nextDryRun && !confirm('ATENÇÃO: você está desativando o DRY_RUN. As próximas execuções poderão importar os dados dos motoristas e creditar pontos dos passageiros. Deseja continuar?')) return;
        if (nextDryRun && !confirm('Ativar o modo de teste? As próximas execuções apenas baixarão e validarão os CSVs, sem importações.')) return;
        const button = getElementSafe('robotDryRunToggleButton');
        const feedback = getElementSafe('robotDryRunFeedback');
        if (button) button.disabled = true;
        if (feedback) feedback.textContent = 'Salvando o novo modo na nuvem e conferindo a gravação…';
        try {
          const session = await ZippeCloudSync.getControlSession();
          if (!session?.access_token) throw new Error('Entre na conta Supabase autorizada para alterar o modo do robô.');
          const response = await fetch('https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': 'sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw', 'Authorization': 'Bearer ' + session.access_token },
            body: JSON.stringify({ action: 'set_dry_run', dryRun: nextDryRun })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok || result.verified !== true || result.cloud_saved !== true || result.dry_run !== nextDryRun || result.settings?.dryRun !== nextDryRun) throw new Error(result.error || 'A nuvem não confirmou a alteração do DRY_RUN.');
          activeDryRun = nextDryRun;
          dryRunSettingsReady = true;
          renderDryRunSettings();
          if (feedback) feedback.textContent = 'CONFIRMADO NA NUVEM: ' + (activeDryRun ? 'DRY_RUN ativado. Nenhuma importação real será executada.' : 'DRY_RUN desativado. As próximas execuções poderão importar dados reais.');
          showToast(activeDryRun ? 'Modo de teste ativado e confirmado na nuvem.' : 'DRY_RUN desativado e confirmado na nuvem.', 'success');
        } catch (error) {
          if (feedback) feedback.textContent = 'ALTERAÇÃO NÃO CONFIRMADA. O estado anterior continua ativo: ' + (activeDryRun ? 'DRY_RUN ligado. ' : 'DRY_RUN desligado. ') + (error.message || '');
          showToast(error.message || 'Falha ao salvar o modo de execução.', 'error');
        } finally { renderDryRunSettings(); }
      }
      function formatInterval(minutes) {
        return minutes < 60 ? minutes + ' minutos' : (minutes / 60) + (minutes === 60 ? ' hora' : ' horas');
      }
      function setControlAvailability(ready) {
        controlReady = Boolean(ready);
        const pauseButton = getElementSafe('robotPauseButton');
        const resumeButton = getElementSafe('robotResumeButton');
        const runButton = getElementSafe('robotRunButton');
        if (pauseButton) pauseButton.disabled = !controlReady || workflowPaused;
        if (resumeButton) resumeButton.disabled = !controlReady || !workflowPaused;
        if (runButton) runButton.disabled = !controlReady || workflowPaused || !dryRunSettingsReady;
        const badge = getElementSafe('robotControlStatusBadge');
        if (badge) {
          badge.textContent = !controlReady ? 'Integração pendente' : workflowPaused ? 'Integração ativa • robô pausado' : 'Integração ativa • robô liberado';
          badge.className = 'text-[11px] font-bold rounded-full px-3 py-1 ' +
            (controlReady ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800');
        }
      }
      function checkControlIntegration() {
        const feedback = getElementSafe('robotControlFeedback');
        if (controlReady) {
          if (feedback) feedback.textContent = 'Sessão e acesso ao GitHub confirmados pela consulta principal do painel.';
        } else {
          if (feedback) feedback.textContent = 'Aguardando a consulta principal confirmar a sessão e o acesso ao GitHub…';
        }
        setControlAvailability(controlReady);
      }
      function renderSettings() {
        const select = getElementSafe('robotIntervalSelect');
        const saveButton = getElementSafe('robotSaveIntervalButton');
        if (select) select.disabled = !dryRunSettingsReady;
        if (saveButton) saveButton.disabled = !dryRunSettingsReady;
        const feedback = getElementSafe('robotSettingsFeedback');
        if (feedback) feedback.textContent = dryRunSettingsReady
          ? 'Configuração confirmada na nuvem.'
          : 'Aguardando confirmação do intervalo salvo na nuvem…';
        if (!dryRunSettingsReady) {
          const value = getElementSafe('robotNextRunValue');
          const note = getElementSafe('robotNextRunNote');
          const countdown = getElementSafe('robotNextRunCountdown');
          if (value) value.textContent = '--:--';
          if (note) note.textContent = 'Aguardando confirmação do intervalo salvo na nuvem.';
          if (countdown) countdown.textContent = '--:--:--';
        }
      }
      function handleIntervalChange() {
        const select = getElementSafe('robotIntervalSelect');
        const feedback = getElementSafe('robotSettingsFeedback');
        if (!select || !feedback) return;
        const selected = Number(select.value);
        feedback.textContent = 'Você selecionou ' + formatInterval(selected) + '. Ainda não foi aplicado. O horário ativo confirmado continua sendo ' + formatInterval(activeIntervalMinutes) + '. Clique em Salvar intervalo para solicitar a alteração.';
      }
      async function save() {
        const select = getElementSafe('robotIntervalSelect');
        if (!select) return;
        const minutes = Number(select.value);
        if (!ALLOWED_INTERVALS.includes(minutes)) {
          showToast('Selecione um dos intervalos disponíveis.', 'error');
          return;
        }
        const button = getElementSafe('robotSaveIntervalButton');
        const feedback = getElementSafe('robotSettingsFeedback');
        if (button) button.disabled = true;
        if (feedback) feedback.textContent = 'Atualizando o agendamento real no GitHub…';
        try {
          const session = await ZippeCloudSync.getControlSession();
          if (!session?.access_token) throw new Error('Entre na conta Supabase autorizada para alterar o intervalo.');
          const response = await fetch('https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': 'sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw', 'Authorization': 'Bearer ' + session.access_token },
            body: JSON.stringify({ action: 'set_interval', intervalMinutes: minutes })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) throw new Error(result.error || 'O GitHub não confirmou a alteração.');
          if (result.verified !== true || result.cloud_saved !== true || Number(result.interval_minutes) !== minutes || Number(result.settings?.intervalMinutes) !== minutes) {
            throw new Error('O serviço não confirmou o horário no GitHub e o salvamento das configurações na nuvem.');
          }
          setActiveInterval(minutes);
          select.value = String(minutes);
          if (feedback) feedback.textContent = 'CONFIRMADO PELO GITHUB: ' + formatInterval(minutes) + '. O contador foi atualizado com o horário gravado.';
          showToast('Horário confirmado no GitHub: a cada ' + formatInterval(minutes) + '.', 'success');
        } catch (error) {
          select.value = String(activeIntervalMinutes);
          if (feedback) feedback.textContent = 'ALTERAÇÃO NÃO CONFIRMADA. O horário ativo permanece em ' + formatInterval(activeIntervalMinutes) + '. ' + (error.message || 'Não foi possível alterar o agendamento.');
          showToast(error.message || 'Falha ao atualizar o intervalo.', 'error');
        } finally {
          if (button) button.disabled = false;
        }
      }
      async function savePeriods() {
        const values = {
          previous: {
            start: getElementSafe('robotPreviousStart')?.value || '',
            end: getElementSafe('robotPreviousEnd')?.value || ''
          },
          current: {
            start: getElementSafe('robotCurrentStart')?.value || '',
            end: getElementSafe('robotCurrentEnd')?.value || ''
          }
        };
        const status = getElementSafe('robotPeriodsStatus');
        const button = getElementSafe('robotSavePeriodsButton');
        const isoDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'))
          && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
        if (!isoDate(values.previous.start) || !isoDate(values.previous.end)
            || !isoDate(values.current.start) || !isoDate(values.current.end)) {
          if (status) status.textContent = 'Preencha as quatro datas antes de salvar.';
          showToast('Preencha as quatro datas dos relatórios.', 'error');
          return;
        }
        if (values.previous.start > values.previous.end || values.current.start > values.current.end
            || values.previous.end >= values.current.start) {
          if (status) status.textContent = 'Períodos inválidos ou sobrepostos. Confira as datas.';
          showToast('O período da base deve terminar antes do início do período atual.', 'error');
          return;
        }
        if (button) button.disabled = true;
        if (status) status.textContent = 'Salvando e conferindo os períodos no Supabase…';
        try {
          const session = await ZippeCloudSync.getControlSession();
          if (!session?.access_token) throw new Error('Entre na conta Supabase autorizada para salvar os períodos.');
          const response = await fetch('https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': 'sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw', 'Authorization': 'Bearer ' + session.access_token },
            body: JSON.stringify({ action: 'set_periods', periods: values })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok || result.cloud_saved !== true
              || result.settings?.periods?.previous?.start !== values.previous.start
              || result.settings?.periods?.previous?.end !== values.previous.end
              || result.settings?.periods?.current?.start !== values.current.start
              || result.settings?.periods?.current?.end !== values.current.end) {
            throw new Error(result.error || 'O Supabase não confirmou o salvamento dos períodos.');
          }
          if (status) status.textContent = 'Períodos salvos e relidos do Supabase. O robô usará estas datas.';
          showToast('Períodos dos relatórios salvos no Supabase.', 'success');
        } catch (error) {
          if (status) status.textContent = 'NÃO CONFIRMADO: ' + (error.message || 'falha ao salvar.');
          showToast(error.message || 'Falha ao salvar períodos.', 'error');
        } finally {
          if (button) button.disabled = false;
        }
      }
      function formatDate(value) {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      }
      function setText(id, value) {
        const el = getElementSafe(id);
        if (el) {
          el.textContent = value;
          if (id === 'robotStatusValue') el.title = String(value ?? '');
        }
      }
      function addHistoryItem(container, run) {
        const row = document.createElement('div');
        row.className = 'flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 py-3 text-left';
        const info = document.createElement('div');
        const title = document.createElement('p');
        title.className = 'text-sm font-bold text-[#002366]';
        title.textContent = run.display_title || ('Execução #' + run.run_number);
        const meta = document.createElement('p');
        meta.className = 'text-xs text-slate-500 mt-1';
        meta.textContent = formatDate(run.updated_at || run.created_at) + ' • ' + (run.event === 'schedule' ? 'Agendada' : run.event === 'workflow_dispatch' ? 'Manual' : run.event);
        info.append(title, meta);
        const status = document.createElement('span');
        status.className = 'text-xs font-extrabold ' + (run.conclusion === 'success' ? 'text-emerald-700' : run.conclusion === 'failure' ? 'text-rose-700' : 'text-amber-700');
        status.textContent = run.status === 'in_progress' || run.status === 'queued' ? 'Em andamento' : run.conclusion === 'success' ? 'Concluída' : run.conclusion === 'failure' ? 'Falhou' : run.conclusion || run.status || '—';
        const link = document.createElement('a');
        link.href = run.html_url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'text-xs font-bold text-[#0066CC] underline';
        link.textContent = 'Ver execução no GitHub';
        const right = document.createElement('div');
        right.className = 'flex items-center gap-3 flex-wrap';
        right.append(status, link);
        row.append(info, right);
        container.appendChild(row);
      }
      async function loadFailureDetails(run) {
        const panel = getElementSafe('robotErrorPanel');
        const details = getElementSafe('robotErrorDetails');
        const title = getElementSafe('robotErrorTitle');
        const link = getElementSafe('robotErrorLink');
        if (!panel || !details || !title || !link) return;
        if (!run) { panel.classList.add('hidden'); return; }
        panel.classList.remove('hidden');
        title.textContent = 'Falha na execução #' + (run.run_number || '—');
        details.textContent = 'Buscando etapa e mensagem técnica…';
        link.href = run.html_url || 'https://github.com/zippecar10-hue/zippe-car/actions/workflows/robot.yml';
        const lines = ['Execução: #' + (run.run_number || '—'), 'Data: ' + formatDate(run.updated_at || run.created_at), 'Evento: ' + (run.event || '—'), 'Resultado: ' + (run.conclusion || run.status || '—')];
        try {
          if (run.jobs_url) {
            const jobsResponse = await fetch(run.jobs_url, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
            if (jobsResponse.ok) {
              const jobsPayload = await jobsResponse.json();
              const jobs = Array.isArray(jobsPayload.jobs) ? jobsPayload.jobs : [];
              const failedJob = jobs.find(job => job.conclusion === 'failure') || jobs[0];
              if (failedJob) {
                lines.push('Job: ' + (failedJob.name || '—'));
                const failedStep = Array.isArray(failedJob.steps) ? failedJob.steps.find(step => step.conclusion === 'failure') : null;
                if (failedStep) lines.push('Etapa: ' + failedStep.name);
                if (failedJob.check_run_url) {
                  const checkResponse = await fetch(failedJob.check_run_url, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
                  if (checkResponse.ok) {
                    const check = await checkResponse.json();
                    if (check.output?.summary) lines.push('', 'Resumo técnico:', check.output.summary);
                  }
                }
              }
            }
          }
        } catch (error) { lines.push('', 'Não foi possível carregar o resumo automaticamente: ' + (error.message || 'erro de consulta')); }
        if (lines.length <= 4) lines.push('', 'O GitHub ainda não disponibilizou o detalhe técnico nesta consulta. Abra os logs completos pelo link abaixo.');
        details.textContent = lines.join('\n');
      }
      let robotProgressLoading = false;
      async function loadFileProgress() {
        const list = getElementSafe('robotFileProgressList');
        if (!list || robotProgressLoading) return;
        robotProgressLoading = true;
        try {
          const response = await fetch('https://raw.githubusercontent.com/zippecar10-hue/zippe-car/robot-status/robot-progress.json?ts=' + Date.now(), { cache: 'no-store' });
          if (!response.ok) {
            if (response.status === 404) return;
            throw new Error('HTTP ' + response.status);
          }
          const data = await response.json();
          robotRetryPending = data.retry_pending === true;
          const files = Array.isArray(data.files) ? data.files : [];
          const updated = getElementSafe('robotProgressUpdated');
          if (data.retry_pending === true) {
            const retryAt = Date.parse(data.retry_at || '');
            const remaining = Number.isFinite(retryAt) ? Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)) : 0;
            const elapsed = Math.max(0, Math.min(900, 900 - remaining));
            const minutes = Math.floor(remaining / 60);
            const seconds = remaining % 60;
            const countdown = minutes + ':' + String(seconds).padStart(2, '0');
            const retryPanel = getElementSafe('robotRetryPanel');
            const retryMessage = getElementSafe('robotRetryMessage');
            const retryCountdown = getElementSafe('robotRetryCountdown');
            const retryElapsed = getElementSafe('robotRetryElapsed');
            const retryDots = getElementSafe('robotRetryDots');
            if (retryPanel) retryPanel.classList.remove('hidden');
            const retryLight = getElementSafe('robotRetryLight');
            if (retryLight) {
              retryLight.className = 'inline-block h-3.5 w-3.5 shrink-0 rounded-full bg-[#0066FF] shadow-[0_0_0_3px_rgba(0,102,255,.18),0_0_12px_rgba(0,102,255,.65)] animate-pulse';
              retryLight.setAttribute('aria-label', 'Recuperação ativa');
            }
            if (retryMessage) retryMessage.textContent = data.retry_reason || 'Falha temporária de rede/proxy reconhecida. O robô está aguardando para tentar baixar os CSVs novamente.';
            if (retryCountdown) retryCountdown.textContent = countdown;
            if (retryElapsed) retryElapsed.textContent = Math.floor(elapsed / 60) + ' de 15 minutos';
            if (retryDots) {
              retryDots.replaceChildren();
              for (let i = 0; i < 15; i++) {
                const dot = document.createElement('span');
                const fill = Math.max(0, Math.min(100, (elapsed - i * 60) / 60 * 100));
                dot.className = 'block w-5 h-5 rounded-full border border-blue-200';
                dot.style.background = 'conic-gradient(#0066CC ' + fill + '%, #DBEAFE ' + fill + '%)';
                dot.setAttribute('aria-label', 'Minuto ' + (i + 1) + (fill >= 100 ? ' concluído' : fill > 0 ? ' em andamento' : ' aguardando'));
                retryDots.appendChild(dot);
              }
              retryDots.setAttribute('aria-valuenow', String(elapsed));
            }
            const note = getElementSafe('robotOverallProgressNote');
            const percent = getElementSafe('robotOverallProgressPercent');
            const bar = getElementSafe('robotOverallProgressBar');
            if (percent) percent.textContent = '—';
            if (bar) bar.style.width = '0%';
            if (note) note.textContent = remaining > 0
              ? 'Falha de rede/proxy identificada. Nova tentativa automática em ' + countdown + '.'
              : 'Tempo concluído. Aguardando o GitHub iniciar a nova tentativa automática.';
            if (updated) updated.textContent = 'Aguardando reinicialização • ' + formatDate(data.updated_at);
            setRobotExecutionIndicator('running', remaining > 0 ? '2ª ETAPA — AGUARDANDO REINÍCIO' : '2ª ETAPA — INICIALIZANDO NOVA TENTATIVA');
            setText('robotStatusValue', remaining > 0
              ? 'Erro reconhecido — aguardando reinicialização em ' + countdown
              : 'Inicializando nova tentativa de coleta');
            return;
          }
          const retryPanel = getElementSafe('robotRetryPanel');
          const retryMessage = getElementSafe('robotRetryMessage');
          const retryCountdown = getElementSafe('robotRetryCountdown');
          const retryElapsed = getElementSafe('robotRetryElapsed');
          const retryDots = getElementSafe('robotRetryDots');
          const retryLight = getElementSafe('robotRetryLight');
          if (retryPanel) retryPanel.classList.remove('hidden');
          if (retryMessage) retryMessage.textContent = 'Nenhuma recuperação em andamento. A área ficará visível e será atualizada quando uma falha iniciar a espera.';
          if (retryCountdown) retryCountdown.textContent = '--:--';
          if (retryElapsed) retryElapsed.textContent = 'Aguardando falha';
          if (retryLight) {
            retryLight.className = 'inline-block h-3.5 w-3.5 shrink-0 rounded-full bg-slate-400 shadow-[0_0_0_3px_rgba(148,163,184,.16)]';
            retryLight.setAttribute('aria-label', 'Recuperação aguardando');
          }
          if (retryDots) {
            retryDots.replaceChildren();
            for (let i = 0; i < 15; i++) {
              const dot = document.createElement('span');
              dot.className = 'block w-5 h-5 rounded-full border border-slate-300 bg-slate-100';
              dot.setAttribute('aria-label', 'Minuto ' + (i + 1) + ' aguardando');
              retryDots.appendChild(dot);
            }
            retryDots.setAttribute('aria-valuenow', '0');
          }
          if (!files.length) return;
          const run = getElementSafe('robotProgressRun');
          const progressTime = Date.parse(data.updated_at || '');
          const ageSeconds = Number.isFinite(progressTime) ? Math.max(0, Math.floor((Date.now() - progressTime) / 1000)) : Infinity;
          const sameRun = !latestWorkflowRunId || String(data.run_id) === String(latestWorkflowRunId);
          if (!sameRun) {
            const note = getElementSafe('robotOverallProgressNote');
            if (note) note.textContent = 'Aguardando o progresso da execução atual; dados de execuções anteriores foram ignorados.';
            return;
          }
          const inProgress = files.some(file => file.status === 'in_progress');
          const failed = files.some(file => file.status === 'failed');
          const allCompleted = files.every(file => file.status === 'completed');
          const fresh = ageSeconds <= 15;
          const fallbackPercent = Math.round(files.reduce((sum, file) => sum + Math.max(0, Math.min(100, Number(file.percent) || 0)), 0) / files.length);
          const overallPercent = Math.max(0, Math.min(100, Number(data.overall?.percent ?? fallbackPercent) || 0));
          const overallPercentEl = getElementSafe('robotOverallProgressPercent');
          const overallBar = getElementSafe('robotOverallProgressBar');
          const overallNote = getElementSafe('robotOverallProgressNote');
          if (sameRun) {
            if (overallPercentEl) overallPercentEl.textContent = overallPercent + '%';
            if (overallBar) overallBar.style.width = overallPercent + '%';
            if (overallNote) overallNote.textContent = data.overall?.message || (allCompleted ? 'Todas as etapas dos relatórios foram concluídas.' : failed ? 'Execução com falha em uma ou mais etapas.' : inProgress ? 'Percentual calculado a partir das etapas reais informadas pelo robô.' : 'Último percentual real registrado para esta execução.');
          }
          if (updated) updated.textContent = (data.overall?.stage ? data.overall.stage + ' • ' : '') + 'Último sinal: ' + formatDate(data.updated_at) + (Number.isFinite(ageSeconds) ? ' • há ' + ageSeconds + ' s' : '');
          if (run) run.textContent = 'Execução #' + (data.run_id || '—');
          if (sameRun && latestWorkflowRunStatus === 'in_progress' && fresh && inProgress) {
            setRobotExecutionIndicator('running', 'ROBÔ TRABALHANDO');
            setText('robotStatusValue', files.find(file => file.status === 'in_progress')?.message || 'Executando etapa da coleta');
          } else if (sameRun && latestWorkflowRunStatus === 'in_progress' && !fresh) {
            setRobotExecutionIndicator('queued', 'SEM SINAL RECENTE');
            setText('robotStatusValue', 'Execução ativa, mas sem atualização há ' + (Number.isFinite(ageSeconds) ? ageSeconds + ' segundos' : 'tempo indeterminado'));
          } else if (sameRun && failed) {
            setRobotExecutionIndicator('failed', 'ERRO NA COLETA');
            setText('robotStatusValue', files.find(file => file.status === 'failed')?.message || 'Falha durante a coleta');
          } else if (sameRun && allCompleted && latestWorkflowRunStatus === 'completed') {
            setRobotExecutionIndicator('success', 'COLETA CONCLUÍDA');
            setText('robotStatusValue', 'Coleta dos relatórios concluída (DRY_RUN)');
          }
          list.replaceChildren();
          files.forEach(file => {
            const wrap = document.createElement('div');
            wrap.className = 'space-y-1.5';
            const top = document.createElement('div');
            top.className = 'flex flex-wrap items-center justify-between gap-2';
            const label = document.createElement('span');
            label.className = 'text-sm font-bold text-[#002366]';
            label.textContent = file.label || file.key;
            const status = document.createElement('span');
            status.className = 'text-xs font-bold ' + (file.status === 'completed' ? 'text-emerald-700' : file.status === 'in_progress' ? 'text-blue-700' : file.status === 'failed' ? 'text-rose-700' : 'text-slate-500');
            status.textContent = file.status === 'completed' ? 'Concluído' : file.status === 'in_progress' ? 'Em andamento' : file.status === 'failed' ? 'Falhou' : 'Na fila';
            const percent = document.createElement('span');
            percent.className = 'text-xs font-black tabular-nums text-[#002366]';
            percent.textContent = Math.max(0, Math.min(100, Number(file.percent) || 0)) + '%';
            top.append(label, status, percent);
            const track = document.createElement('div');
            track.className = 'h-2.5 rounded-full bg-blue-100 overflow-hidden';
            const bar = document.createElement('div');
            bar.className = 'h-full rounded-full transition-all duration-500 ' + (file.status === 'completed' ? 'bg-emerald-500' : file.status === 'failed' ? 'bg-rose-500' : 'bg-[#0066CC]');
            bar.style.width = Math.max(0, Math.min(100, Number(file.percent) || 0)) + '%';
            track.appendChild(bar);
            const message = document.createElement('p');
            message.className = 'text-[11px] text-slate-500';
            message.textContent = file.message || '';
            wrap.append(top, track, message);
            list.appendChild(wrap);
          });
        } catch (error) {
          console.warn('Não foi possível atualizar o progresso dos CSVs:', error);
        } finally {
          robotProgressLoading = false;
        }
      }
      function renderHealthChart(runs) {
        const host = getElementSafe('robotHealthChart');
        if (!host) return;
        const items = (Array.isArray(runs) ? runs : []).slice(0, 12).reverse();
        const completed = items.filter(run => run.status === 'completed');
        const successful = completed.filter(run => run.conclusion === 'success').length;
        const failed = completed.filter(run => ['failure', 'cancelled', 'timed_out'].includes(run.conclusion)).length;
        const durations = items.map(run => {
          const start = Date.parse(run.created_at || '');
          const end = Date.parse(run.updated_at || '');
          return Number.isFinite(start) && Number.isFinite(end) && end >= start ? (end - start) / 60000 : null;
        }).filter(value => value !== null);
        const avg = durations.length ? durations.reduce((sum, value) => sum + value, 0) / durations.length : null;
        const rate = completed.length ? Math.round(successful / completed.length * 100) : null;
        const rateEl = getElementSafe('robotHealthSuccessRate');
        const failuresEl = getElementSafe('robotHealthFailures');
        const averageEl = getElementSafe('robotHealthAverage');
        const updatedEl = getElementSafe('robotHealthUpdated');
        if (rateEl) rateEl.textContent = rate === null ? '—' : rate + '%';
        if (failuresEl) failuresEl.textContent = String(failed);
        if (averageEl) averageEl.textContent = avg === null ? '—' : (avg < 1 ? Math.round(avg * 60) + ' s' : avg.toFixed(1).replace('.', ',') + ' min');
        if (updatedEl) updatedEl.textContent = items.length + ' execuções disponíveis';
        host.replaceChildren();
        if (!items.length) {
          host.textContent = 'O GitHub ainda não forneceu execuções para montar o gráfico.';
          return;
        }

        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 1000 250');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', 'Gráfico de linhas da duração e resultado das últimas execuções');
        svg.setAttribute('class', 'w-full h-auto');
        const left = 54, right = 970, top = 22, bottom = 190;
        const chartHeight = bottom - top;
        const maxDuration = Math.max(1, ...durations);
        const yFor = value => bottom - (Math.max(0, value) / maxDuration) * (chartHeight - 8);
        const xFor = index => items.length === 1 ? (left + right) / 2 : left + index * ((right - left) / (items.length - 1));

        // Linhas de referência e escala vertical.
        for (let tick = 0; tick <= 4; tick++) {
          const value = maxDuration * tick / 4;
          const y = yFor(value);
          const grid = document.createElementNS(ns, 'line');
          grid.setAttribute('x1', String(left));
          grid.setAttribute('x2', String(right));
          grid.setAttribute('y1', String(y));
          grid.setAttribute('y2', String(y));
          grid.setAttribute('stroke', '#e2e8f0');
          grid.setAttribute('stroke-width', '1');
          svg.appendChild(grid);
          const label = document.createElementNS(ns, 'text');
          label.setAttribute('x', '44');
          label.setAttribute('y', String(y + 4));
          label.setAttribute('text-anchor', 'end');
          label.setAttribute('font-size', '11');
          label.setAttribute('fill', '#64748b');
          label.textContent = value < 1 ? Math.round(value * 60) + 's' : value.toFixed(1).replace('.', ',') + 'm';
          svg.appendChild(label);
        }

        // Linha média da duração.
        if (avg !== null) {
          const avgY = yFor(avg);
          const avgLine = document.createElementNS(ns, 'line');
          avgLine.setAttribute('x1', String(left));
          avgLine.setAttribute('x2', String(right));
          avgLine.setAttribute('y1', String(avgY));
          avgLine.setAttribute('y2', String(avgY));
          avgLine.setAttribute('stroke', '#f59e0b');
          avgLine.setAttribute('stroke-width', '2');
          avgLine.setAttribute('stroke-dasharray', '7 6');
          svg.appendChild(avgLine);
        }

        const points = items.map((run, index) => {
          const startTime = Date.parse(run.created_at || '');
          const endTime = Date.parse(run.updated_at || '');
          const duration = Number.isFinite(startTime) && Number.isFinite(endTime) && endTime >= startTime ? (endTime - startTime) / 60000 : 0;
          const isSuccess = run.status === 'completed' && run.conclusion === 'success';
          const isFailure = run.status === 'completed' && ['failure', 'cancelled', 'timed_out'].includes(run.conclusion);
          return { run, index, duration, x: xFor(index), y: yFor(duration), color: isFailure ? '#e11d48' : (isSuccess && index === items.length - 1 ? '#10b981' : '#0876d8') };
        });

        // Conecta os pontos em ordem cronológica; falhas ficam destacadas em vermelho.
        const path = document.createElementNS(ns, 'polyline');
        path.setAttribute('points', points.map(point => point.x + ',' + point.y).join(' '));
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', '#0876d8');
        path.setAttribute('stroke-width', '3.5');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);

        points.forEach(point => {
          const { run, index, duration, x, y, color } = point;
          const marker = document.createElementNS(ns, 'circle');
          marker.setAttribute('cx', String(x));
          marker.setAttribute('cy', String(y));
          marker.setAttribute('r', index === items.length - 1 ? '8' : '6');
          marker.setAttribute('fill', color);
          marker.setAttribute('stroke', '#ffffff');
          marker.setAttribute('stroke-width', '3');
          marker.setAttribute('tabindex', '0');
          marker.setAttribute('role', 'button');
          marker.setAttribute('aria-label', 'Execução ' + (run.run_number || run.id) + ', ' + (run.conclusion || run.status) + ', ' + duration.toFixed(1) + ' minutos');
          marker.style.cursor = 'pointer';
          const choose = () => {
            const detail = getElementSafe('robotHealthRunDetail');
            if (!detail) return;
            detail.replaceChildren();
            const title = document.createElement('p');
            title.className = 'font-extrabold text-[#002366]';
            title.textContent = 'Execução #' + (run.run_number || run.id) + ' • ' + (run.conclusion || run.status);
            const info = document.createElement('p');
            info.className = 'mt-1';
            info.textContent = formatDate(run.created_at) + ' • Duração: ' + (duration < 1 ? Math.round(duration * 60) + ' segundos' : duration.toFixed(1).replace('.', ',') + ' minutos') + ' • Evento: ' + (run.event || '—');
            detail.append(title, info);
            if (run.html_url) {
              const link = document.createElement('a');
              link.href = run.html_url;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              link.className = 'inline-block mt-2 font-bold text-[#0066CC] underline';
              link.textContent = 'Abrir esta execução no GitHub';
              detail.appendChild(link);
            }
          };
          marker.addEventListener('click', choose);
          marker.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); } });
          svg.appendChild(marker);

          const tick = document.createElementNS(ns, 'text');
          tick.setAttribute('x', String(x));
          tick.setAttribute('y', '211');
          tick.setAttribute('text-anchor', 'middle');
          tick.setAttribute('font-size', '11');
          tick.setAttribute('font-weight', '700');
          tick.setAttribute('fill', '#64748b');
          tick.textContent = run.run_number ? '#' + run.run_number : '#' + (index + 1);
          svg.appendChild(tick);
        });

        if (avg !== null) {
          const avgLabel = document.createElementNS(ns, 'text');
          avgLabel.setAttribute('x', String(right));
          avgLabel.setAttribute('y', '239');
          avgLabel.setAttribute('text-anchor', 'end');
          avgLabel.setAttribute('font-size', '11');
          avgLabel.setAttribute('font-weight', '800');
          avgLabel.setAttribute('fill', '#b45309');
          avgLabel.textContent = 'Média: ' + (avg < 1 ? Math.round(avg * 60) + ' s' : avg.toFixed(1).replace('.', ',') + ' min');
          svg.appendChild(avgLabel);
        }

        host.appendChild(svg);
        const legend = document.createElement('div');
        legend.className = 'flex flex-wrap gap-3 justify-center text-[10px] text-slate-500 pt-1';
        [['#0876d8', 'Execuções anteriores'], ['#10b981', 'Última execução bem-sucedida'], ['#e11d48', 'Execução com falha'], ['#f59e0b', 'Média de duração']].forEach(([color, label]) => {
          const item = document.createElement('span');
          item.className = 'inline-flex items-center gap-1.5';
          const dot = document.createElement('span');
          dot.className = 'inline-block w-2.5 h-2.5 rounded-full';
          dot.style.backgroundColor = color;
          item.append(dot, document.createTextNode(label));
          legend.appendChild(item);
        });
        host.appendChild(legend);

        const newest = items[items.length - 1];
        const detail = getElementSafe('robotHealthRunDetail');
        if (detail && detail.textContent.startsWith('Selecione')) {
          const startTime = Date.parse(newest.created_at || '');
          const endTime = Date.parse(newest.updated_at || '');
          const mins = Number.isFinite(startTime) && Number.isFinite(endTime) ? Math.max(0, (endTime - startTime) / 60000) : 0;
          detail.textContent = 'Última execução: #' + (newest.run_number || newest.id) + ' • ' + (newest.conclusion || newest.status) + ' • ' + (mins < 1 ? Math.round(mins * 60) + ' segundos' : mins.toFixed(1).replace('.', ',') + ' minutos') + '. Clique em um ponto para ver os detalhes.';
        }
      }
      async function refresh() {
        if (loading) return;
        loading = true;
        if (!robotRetryPending) setText('robotStatusValue', 'Consultando GitHub pelo servidor seguro…');
        try {
          const session = await ZippeCloudSync.getControlSession();
          if (!session?.access_token) throw new Error('Entre na conta Supabase autorizada para consultar o GitHub.');
          const response = await fetch('https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': 'sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw',
              'Authorization': 'Bearer ' + session.access_token
            },
            body: JSON.stringify({ action: 'status' }),
            cache: 'no-store'
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) throw new Error(result.error || 'O servidor não conseguiu confirmar o estado do GitHub.');
          const workflowState = result.workflow_state;
          const cloudInterval = Number(result.interval_minutes);
          const settingsConfirmed = result.settings_confirmed === true &&
            typeof result.dry_run === 'boolean' &&
            ALLOWED_INTERVALS.includes(cloudInterval);
          dryRunSettingsReady = settingsConfirmed;
          if (settingsConfirmed) {
            activeDryRun = result.dry_run;
            activeIntervalMinutes = cloudInterval;
            const intervalSelect = getElementSafe('robotIntervalSelect');
            const intervalSaveButton = getElementSafe('robotSaveIntervalButton');
            if (intervalSelect) {
              intervalSelect.value = String(cloudInterval);
              intervalSelect.disabled = false;
            }
            if (intervalSaveButton) intervalSaveButton.disabled = false;
            setActiveInterval(cloudInterval);
            const settingsFeedback = getElementSafe('robotSettingsFeedback');
            if (settingsFeedback) settingsFeedback.textContent = 'Configuração confirmada na nuvem e no GitHub: a cada ' + formatInterval(cloudInterval) + '.';
          } else {
            const intervalSelect = getElementSafe('robotIntervalSelect');
            const intervalSaveButton = getElementSafe('robotSaveIntervalButton');
            if (intervalSelect) intervalSelect.disabled = true;
            if (intervalSaveButton) intervalSaveButton.disabled = true;
            const settingsFeedback = getElementSafe('robotSettingsFeedback');
            if (settingsFeedback) settingsFeedback.textContent = 'ERRO: a nuvem não confirmou o intervalo e o DRY_RUN. Os controles permanecem bloqueados.';
          }
          renderDryRunSettings();
          const runs = Array.isArray(result.runs) ? result.runs : [];
          renderHealthChart(runs);
          setWorkflowPaused(workflowState !== 'active');
          controlReady = true;
          const controlFeedback = getElementSafe('robotControlFeedback');
          if (controlFeedback) controlFeedback.textContent = 'Sessão Supabase e acesso ao GitHub confirmados pelo servidor.';
          const badge = getElementSafe('robotConnectionBadge');
          if (badge) {
            badge.textContent = workflowState === 'active' ? 'GitHub conectado • Agendamento ativo' : 'Workflow ' + workflowState;
            badge.className = 'inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-xs font-extrabold';
          }
          const latest = runs[0] || null;
          latestWorkflowRunId = latest ? latest.id : null;
          latestWorkflowRunStatus = latest ? latest.status : null;
          setControlAvailability(controlReady);
          if (!robotRetryPending) {
            if (latest && latest.status === 'in_progress') setRobotExecutionIndicator('running', 'ROBÔ EM EXECUÇÃO');
            else if (latest && latest.status === 'queued') setRobotExecutionIndicator('queued', 'NA FILA DE EXECUÇÃO');
            else if (latest && latest.status === 'completed' && latest.conclusion === 'success') setRobotExecutionIndicator('success', 'ÚLTIMA EXECUÇÃO OK');
            else if (latest && latest.status === 'completed' && latest.conclusion === 'failure') setRobotExecutionIndicator('failed', 'ERRO NA EXECUÇÃO');
            else if (workflowState !== 'active') setRobotExecutionIndicator('idle', 'ROBÔ PAUSADO');
            else setRobotExecutionIndicator('idle', 'AGUARDANDO');
            setText('robotStatusValue', latest ? (latest.status === 'in_progress' || latest.status === 'queued' ? 'Executando' : latest.conclusion === 'success' ? 'Ativo • última execução OK' : latest.conclusion === 'failure' ? 'Atenção • última falhou' : latest.conclusion || latest.status) : (workflowState === 'active' ? 'Agendado • aguardando execução' : workflowState));
          }
          setText('robotLastRunValue', latest ? formatDate(latest.updated_at || latest.created_at) : 'Ainda não existe');
          const successful = latest && latest.status === 'completed' && latest.conclusion === 'success';
          await loadFailureDetails(latest && latest.status === 'completed' && latest.conclusion === 'failure' ? latest : null);
          setText('robotDriversValue', successful ? (result.dry_run === true ? 'Coleta concluída (DRY_RUN)' : result.dry_run === false ? 'Importação concluída' : 'Execução concluída') : latest ? 'Verificar execução' : 'Aguardando execução');
          setText('robotPassengersValue', successful ? 'Coleta concluída (DRY_RUN)' : latest ? 'Verificar execução' : 'Aguardando execução');
          const log = getElementSafe('robotActivityLog');
          if (log) {
            log.replaceChildren();
            if (!runs.length) {
              log.textContent = result.runs_error || 'O GitHub ainda não registrou execuções deste workflow.';
              log.className = 'p-6 text-center text-sm text-slate-500';
            } else {
              log.className = 'px-4 py-1';
              runs.forEach(run => addHistoryItem(log, run));
            }
          }
          const note = getElementSafe('robotIntegrationNotice');
          if (note) {
            const modeNotice = result.dry_run === true
              ? 'DRY_RUN ATIVO: coleta e valida os CSVs, sem importar repasses nem creditar pontos.'
              : result.dry_run === false
                ? 'ATENÇÃO: DRY_RUN DESATIVADO. As próximas execuções podem importar relatórios e creditar pontos.'
                : 'O estado do DRY_RUN ainda não foi confirmado na nuvem.';
            note.textContent = (result.runs_error
              ? 'Estado do workflow confirmado pelo servidor. ' + result.runs_error + ' '
              : 'Painel conectado ao GitHub Actions pelo servidor seguro. O token não é exposto no navegador. ') + modeNotice;
          }
          const modeTitle = getElementSafe('robotIntegrationTitle');
          if (modeTitle) modeTitle.textContent = result.dry_run === true
            ? 'Conectado ao GitHub Actions • modo de teste'
            : result.dry_run === false
              ? 'ATENÇÃO • importação real habilitada'
              : 'Conectado • modo de execução não confirmado';
        } catch (error) {
          console.error('Falha ao consultar GitHub Actions pelo servidor:', error);
          const message = error?.message || 'Não foi possível consultar o GitHub pelo servidor. Verifique a sessão autorizada e tente novamente.';
          dryRunSettingsReady = false;
          renderDryRunSettings();
          if (!robotRetryPending) {
            setText('robotStatusValue', 'Não foi possível confirmar o estado do GitHub');
            setRobotExecutionIndicator('idle', 'FALHA NA CONSULTA');
          }
          const badge = getElementSafe('robotConnectionBadge');
          if (badge) badge.textContent = 'Falha na consulta segura ao GitHub';
          const log = getElementSafe('robotActivityLog');
          if (log) log.textContent = message;
          const settingsFeedback = getElementSafe('robotSettingsFeedback');
          if (settingsFeedback) settingsFeedback.textContent = 'Falha ao consultar as configurações: ' + message;
          const integrationTitle = getElementSafe('robotIntegrationTitle');
          if (integrationTitle) integrationTitle.textContent = 'Falha na autenticação ou consulta';
          const integrationNotice = getElementSafe('robotIntegrationNotice');
          if (integrationNotice) integrationNotice.textContent = message;
          const controlFeedback = getElementSafe('robotControlFeedback');
          if (controlFeedback) controlFeedback.textContent = message;
          setControlAvailability(false);
        } finally { loading = false; }
      }
      async function control(action) {
        const labels = { pause: 'pausar a automação', resume: 'retomar a automação', run_now: activeDryRun ? 'solicitar uma execução manual em modo de teste' : 'solicitar uma execução manual com importação real' };
        if (!labels[action]) return;
        if (action === 'run_now' && !dryRunSettingsReady) {
          showToast('Execução manual bloqueada: aguarde a confirmação do estado do DRY_RUN na nuvem.', 'error');
          return;
        }
        const promptText = action === 'run_now'
          ? (activeDryRun
            ? 'Deseja iniciar uma execução manual em DRY_RUN? Ela fará apenas coleta e validação, sem importar repasses ou creditar pontos.'
            : 'ATENÇÃO: o DRY_RUN está DESATIVADO. Deseja iniciar uma execução REAL? Ela poderá importar relatórios de motoristas e creditar pontos de passageiros.')
          : action === 'pause'
            ? 'Deseja pausar o workflow? As execuções agendadas deixarão de ocorrer até você retomar.'
            : 'Deseja reativar o workflow? O intervalo configurado na seção acima será aplicado.';
        if (!window.confirm(promptText)) return;
        const ids = ['robotPauseButton', 'robotResumeButton', 'robotRunButton'];
        ids.forEach(id => { const button = getElementSafe(id); if (button) button.disabled = true; });
        const feedback = getElementSafe('robotControlFeedback');
        if (feedback) feedback.textContent = 'Enviando comando seguro ao GitHub…';
        try {
          const session = await ZippeCloudSync.getControlSession();
          if (!session?.access_token) throw new Error('Entre na conta Supabase autorizada para controlar o robô.');
          const response = await fetch('https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': 'sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw', 'Authorization': 'Bearer ' + session.access_token },
            body: JSON.stringify({ action })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) throw new Error(result.error || 'O serviço não confirmou o comando.');
          if (feedback) feedback.textContent = result.message || 'Comando aceito pelo GitHub.';
          showToast(result.message || 'Comando enviado ao GitHub.', 'success');
          await refresh();
        } catch (error) {
          console.error('Falha no controle do robô:', error);
          if (feedback) feedback.textContent = error.message || 'Não foi possível executar o comando.';
          showToast(error.message || 'Falha ao controlar o robô.', 'error');
        } finally { setControlAvailability(controlReady); }
      }
      function render() {
        const statusValue = getElementSafe('robotStatusValue');
        if (statusValue && !robotStatusClickBound) {
          const toggleStatusDetails = () => {
            robotStatusExpanded = !robotStatusExpanded;
            statusValue.classList.toggle('line-clamp-4', !robotStatusExpanded);
            statusValue.setAttribute('aria-expanded', String(robotStatusExpanded));
          };
          statusValue.addEventListener('click', toggleStatusDetails);
          statusValue.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleStatusDetails(); }
          });
          robotStatusClickBound = true;
        }
        renderSettings(); paintNextRun(); checkControlIntegration(); refresh(); loadFileProgress();
        if (window.robotNextRunTimer) window.clearInterval(window.robotNextRunTimer);
        window.robotNextRunTimer = window.setInterval(() => { if (!document.hidden) paintNextRun(); }, 1000);
        if (window.robotProgressTimer) window.clearInterval(window.robotProgressTimer);
        window.robotProgressTimer = window.setInterval(() => { if (!document.hidden) loadFileProgress(); }, 1000);
        if (statusRefreshTimer) window.clearInterval(statusRefreshTimer);
        statusRefreshTimer = window.setInterval(() => { if (!document.hidden) refresh(); }, 10000);
      }
      return { render, handleIntervalChange, save, savePeriods, refresh, control, toggleDryRun };
    })();
    // Expõe o acionador explicitamente no objeto window para os onclick do HTML.
    window.zippeRobotControl = function (action) { return ZippeRobotPanel.control(action); };
    zippeRobotPanelReady = true;
    function handleRobotIntervalChange() { ZippeRobotPanel.handleIntervalChange(); }
    function saveRobotSettings() { ZippeRobotPanel.save(); }
    function saveRobotPeriods() { ZippeRobotPanel.savePeriods(); }
    function toggleRobotDryRun() { ZippeRobotPanel.toggleDryRun(); }

    function switchView(viewName) {
      // Evita acessar módulos ainda não inicializados durante a carga inicial.
      if (viewName === 'robot' && !zippeRobotPanelReady) return;
      if ((viewName === 'driver' || viewName === 'admin') && !zippeFleetModuleReady) return;
      // Links públicos não podem alternar para áreas de outros perfis.
      const accessParams = new URLSearchParams(window.location.search);
      const isPassengerPublicLink = accessParams.get('view') === 'passenger';
      const isDriverPublicLink = !isPassengerPublicLink && Boolean(accessParams.get('token'));
      if (isDriverPublicLink && viewName !== 'driver') return;
      if (isPassengerPublicLink && viewName !== 'passenger') return;
      if (viewName === 'robot' && !isAdminSessionUnlocked()) {
        viewName = 'admin';
        showToast('Informe o PIN administrativo para acessar o monitoramento.', 'info');
      }

      const adminView = getElementSafe('adminView');
      const driverView = getElementSafe('driverView');
      const passengerView = getElementSafe('passengerView');
      const robotView = getElementSafe('robotView');
      const tabAdmin = getElementSafe('tabBtnAdmin');
      const tabDriver = getElementSafe('tabBtnDriver');
      const tabPassenger = getElementSafe('tabBtnPassenger');
      const tabRobot = getElementSafe('tabBtnRobot');

      const activeTabClass =
        'flex items-center justify-center gap-2 px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all bg-[#002366] text-white shadow-sm cursor-pointer';
      const inactiveTabClass =
        'flex items-center justify-center gap-2 px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all text-[#002366] hover:bg-white/80 cursor-pointer';

      if (adminView) {
        adminView.classList.add('hidden');
        adminView.style.display = 'none';
      }
      if (driverView) {
        driverView.classList.add('hidden');
        driverView.style.display = 'none';
      }
      if (passengerView) {
        passengerView.classList.add('hidden');
        passengerView.style.display = 'none';
      }
      if (robotView) {
        robotView.classList.add('hidden');
        robotView.style.display = 'none';
      }

      if (tabAdmin) tabAdmin.className = inactiveTabClass;
      if (tabDriver) tabDriver.className = inactiveTabClass;
      if (tabPassenger) tabPassenger.className = inactiveTabClass;
      if (tabRobot) tabRobot.className = inactiveTabClass;

      if (viewName === 'driver') {
        if (driverView) {
          driverView.classList.remove('hidden');
          driverView.style.display = '';
        }
        if (tabDriver) tabDriver.className = activeTabClass;
        const activeToken = ZippeFleetModule.getActiveDriverToken();
        if (activeToken) {
          ZippeFleetModule.lookupDriverByToken(activeToken);
        }
      } else if (viewName === 'passenger') {
        if (passengerView) {
          passengerView.classList.remove('hidden');
          passengerView.style.display = '';
        }
        if (tabPassenger) tabPassenger.className = activeTabClass;
        ZippePassengerLoyaltyModule.renderPassengerPublicView();
        try { zippeAdsLoadCloud(); zippeAdsApplyToPassenger(); } catch (_) {}
      } else if (viewName === 'robot') {
        if (robotView) {
          robotView.classList.remove('hidden');
          robotView.style.display = '';
        }
        if (tabRobot) tabRobot.className = activeTabClass;
        ZippeRobotPanel.render();
      } else {
        if (adminView) {
          adminView.classList.remove('hidden');
          adminView.style.display = '';
        }
        if (tabAdmin) tabAdmin.className = activeTabClass;
        syncAdminLockUI();
        if (isAdminSessionUnlocked()) {
          refreshAllViews();
        }
      }
    }

    function refreshAllViews() {
      if (!zippeFleetModuleReady) return;
      syncAdminLockUI();
      if (isAdminSessionUnlocked()) {
        ZippeFleetModule.renderKPIs();
        ZippeFleetModule.renderAdminTable();
        ZippeDriverBonusModule.renderBonusAdminSection();
        ZippePassengerLoyaltyModule.renderPassengerAdminSection();
        ZippeAnnualAnalyticsModule.renderAnnualAdminSection();
      }
      const activeToken = ZippeFleetModule.getActiveDriverToken();
      if (activeToken) {
        ZippeFleetModule.lookupDriverByToken(activeToken);
      }
      ZippePassengerLoyaltyModule.renderPassengerPublicView();
    }

