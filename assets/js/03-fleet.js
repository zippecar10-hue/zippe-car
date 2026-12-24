/* Zippê Car — Frota, relatórios e portal do motorista. Ordem de carregamento definida em index.html. */
    // =====================================================================
    // 2. MÓDULO ISOLADO DE FROTA, REPASSE (15% -> 14% -> 13%) & PORTAL MOTORISTA
    // =====================================================================
    const ZippeFleetModule = (() => {
      const STORAGE_KEY = 'zippe_car_fleet_state_v4';
      const SAMPLE_MOBILITY_REPORT = `#1\tJoão Carlos Silva\tR$ 2.150,00\tR$ 1.820,00
#2\tMariana Souza Costa\tR$ 1.940,00\tR$ 1.680,00
#3\tRafael Oliveira Santos\tR$ 1.620,00\tR$ 1.290,00
#4\tLucas Pereira Lima\tR$ 1.480,00\tR$ 1.110,00
#5\tFernanda Alves Rocha\tR$ 1.320,00\tR$ 990,00
#6\tBruno Henrique Martins\tR$ 980,00\tR$ 740,00`;

      let memoryState = null;
      let activeDriverToken = null;
      let showAllTokens = false;
      const revealedTokenDriverIds = new Set();

      function normalizeTokenQuery(raw) {
        return String(raw || '').toUpperCase().replace(/\s+/g, '').trim();
      }

      function computeDeterministicToken(name, existingDrivers = []) {
        const clean = getCanonicalDriverKey(name);
        let hash = 2166136261;
        for (let i = 0; i < clean.length; i++) {
          hash ^= clean.charCodeAt(i);
          hash = Math.imul(hash, 16777619);
        }
        let num = (Math.abs(hash) % 9000) + 1000;
        const usedTokens = new Set(existingDrivers.map((d) => String(d.token || '').toUpperCase()));
        let candidate = `ZIP-${num}`;
        let guard = 0;
        while (usedTokens.has(candidate) && guard < 9000) {
          num = num >= 9999 ? 1000 : num + 1;
          candidate = `ZIP-${num}`;
          guard++;
        }
        return candidate;
      }

      function generateUniqueRandomToken(existingDrivers = [], excludeToken = '') {
        const usedTokens = new Set(existingDrivers.map((d) => String(d.token || '').toUpperCase()));
        if (excludeToken) usedTokens.add(String(excludeToken).toUpperCase());
        let num = Math.floor(1000 + Math.random() * 9000);
        let candidate = `ZIP-${num}`;
        let guard = 0;
        while (usedTokens.has(candidate) && guard < 9000) {
          num = num >= 9999 ? 1000 : num + 1;
          candidate = `ZIP-${num}`;
          guard++;
        }
        return candidate;
      }

      function createDefaultFleetState() {
        return {
          tier1RatePercent: 15,
          tier2RatePercent: 14,
          tier3RatePercent: 13,
          meta14Percent: 25,
          meta13Percent: 30,
          maxDropTolerancePercent: 25,
          officialPortalUrl: '',
          drivers: [],
          importHistory: []
        };
      }

      function loadFleetState() {
        if (memoryState) return memoryState;
        memoryState = createDefaultFleetState();
        return memoryState;
      }

      let fleetState = loadFleetState();
      let currentImportFileMeta = null;

      function saveState(target = fleetState) {
        memoryState = target;
        ZippeCloudSync.save('fleet', target);
      }

      function hydrateRemoteState(data) {
        if (!data || typeof data !== 'object') return;
        fleetState = {
          ...createDefaultFleetState(),
          ...data,
          drivers: Array.isArray(data.drivers) ? data.drivers : [],
          importHistory: Array.isArray(data.importHistory) ? data.importHistory : []
        };
        memoryState = fleetState;
      }

      function getDrivers() {
        return Array.isArray(fleetState.drivers) ? fleetState.drivers : [];
      }

      function getImportHistory() {
        return Array.isArray(fleetState.importHistory)
          ? fleetState.importHistory.map((item) => ({ ...item }))
          : [];
      }

      function getActiveDriverToken() {
        return activeDriverToken;
      }

      function getOfficialPortalUrl() {
        return String(fleetState.officialPortalUrl || '').trim();
      }

      function evaluateDriverCommission(driver) {
        const curr = round2(Number(driver.currGross || 0));
        const hasBaseline = driver.prevGross !== null && driver.prevGross !== undefined && Number(driver.prevGross) > 0;
        const prev = hasBaseline ? round2(Number(driver.prevGross)) : 0;

        let growthPct = null;
        let dropPct = 0;
        let isSharpDrop = false;
        const maxDropTolerance = Number(fleetState.maxDropTolerancePercent) || 25;

        if (hasBaseline) {
          growthPct = ((curr - prev) / prev) * 100;
          if (growthPct < 0) {
            dropPct = Math.abs(growthPct);
            if (dropPct > maxDropTolerance) {
              isSharpDrop = true;
            }
          }
        }

        const baseRate = Number(fleetState.tier1RatePercent ?? fleetState.baseRatePercent) || 15;
        const tier2Rate = Number(fleetState.tier2RatePercent) || 14;
        const tier3Rate = Number(fleetState.tier3RatePercent) || 13;
        let rate = baseRate;
        if (hasBaseline && growthPct !== null && !isSharpDrop) {
          const m13 = Number(fleetState.meta13Percent) || 30;
          const m14 = Number(fleetState.meta14Percent) || 25;
          if (growthPct >= m13) {
            rate = tier3Rate;
          } else if (growthPct >= m14) {
            rate = tier2Rate;
          }
        }

        const repasse = round2(curr * (rate / 100));
        const baseRepasse = round2(curr * (baseRate / 100));
        const savings = round2(Math.max(0, baseRepasse - repasse));

        return {
          curr,
          prev,
          hasBaseline,
          growthPct,
          dropPct,
          isSharpDrop,
          maxDropTolerance,
          rate,
          repasse,
          savings
        };
      }

      function getCanonicalDriverKey(name) {
        return normalizeText(name)
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }

      function parsePtBrNumberStrict(raw) {
        const clean = String(raw || '')
          .replace(/R\$/gi, '')
          .replace(/\s+/g, '')
          .trim();
        if (!/^-?\d{1,3}(?:\.\d{3})*,\d{2}$/.test(clean) && !/^-?\d+,\d{2}$/.test(clean)) {
          return null;
        }
        const normalized = clean.replace(/\./g, '').replace(',', '.');
        const parsed = parseFloat(normalized);
        if (Number.isNaN(parsed)) return null;
        return Math.round(parsed * 100) / 100;
      }

      function sumCentsExact(a, b) {
        const centsA = Math.round((Number(a) || 0) * 100);
        const centsB = Math.round((Number(b) || 0) * 100);
        return (centsA + centsB) / 100;
      }

      function normalizeExtractedCurrencySpacing(line) {
        return String(line || '')
          .replace(/R\$\s*[\t ]+(-?\d{1,3}(?:\.\d{3})*,\d{2})/gi, 'R$ $1')
          .replace(/R\$\s*[\t ]+(-?\d+,\d{2})/gi, 'R$ $1');
      }

      function parseBRLTokens(text) {
        const normalizedLine = normalizeExtractedCurrencySpacing(text);
        const explicitBrlMatches = normalizedLine.match(/R\$\s*-?\d{1,3}(?:\.\d{3})*,\d{2}|R\$\s*-?\d+,\d{2}/gi);
        if (explicitBrlMatches && explicitBrlMatches.length > 0) {
          return explicitBrlMatches
            .map((m) => parsePtBrNumberStrict(m))
            .filter((n) => n !== null);
        }

        const decimalMatches = normalizedLine.match(/(?:^|[\s\t;|])(-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2})(?=$|[\s\t;|])/g);
        if (decimalMatches && decimalMatches.length > 0) {
          return decimalMatches
            .map((m) => parsePtBrNumberStrict(m))
            .filter((n) => n !== null);
        }
        return [];
      }

      function splitFleetCsvRow(line, sep) {
        const out = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
              cur += '"';
              i++;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (ch === sep && !inQuotes) {
            out.push(cur.replace(/\uFEFF/g, '').trim());
            cur = '';
          } else {
            cur += ch;
          }
        }
        out.push(cur.replace(/\uFEFF/g, '').trim());
        return out;
      }

      function detectFleetRowSeparator(line) {
        if (line.includes('\t')) return '\t';
        if (line.includes(';')) return ';';
        if (line.includes('|')) return '|';
        if (/","/.test(line) || (line.match(/,/g) || []).length >= 3) return ',';
        return null;
      }

      function detectFleetHeaderColumns(cols) {
        const normCols = cols.map((c) => normalizeText(c.replace(/^['"]+|['"]+$/g, '')));
        const driverIdx = normCols.findIndex((c) => c === 'motorista' || c.includes('nome do motorista'));
        const cashPixIdx = normCols.findIndex(
          (c) => (c.includes('dinheiro') || c.includes('pix')) && !c.includes('taxa')
        );
        const cardIdx = normCols.findIndex(
          (c) => c.includes('cartao') && !c.includes('taxa')
        );
        const grossIdx = normCols.findIndex(
          (c) => c === 'faturamento bruto' || c === 'bruto total' || c === 'faturamento'
        );

        if (driverIdx !== -1 && (cashPixIdx !== -1 || cardIdx !== -1 || grossIdx !== -1)) {
          return { driverIdx, cashPixIdx, cardIdx, grossIdx };
        }
        return null;
      }

      function cleanExtractedDriverName(rawLine) {
        let cleaned = String(rawLine || '')
          .replace(/R\$\s*-?\d{1,3}(?:\.\d{3})*,\d{2}/gi, ' ')
          .replace(/R\$\s*-?\d+,\d{2}/gi, ' ')
          .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, ' ')
          .replace(/\b\d{6}-\d{5}\b/g, ' ')
          .replace(/\b\d{11}\b/g, ' ')
          .replace(/(?:^|[\s\t;|])-?\d{1,3}(?:\.\d{3})*,\d{2}(?=$|[\s\t;|])/g, ' ')
          .replace(/#?\b\d+\b/g, ' ')
          .replace(/["|•;:\t.,\-/]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        const lower = normalizeText(cleaned);
        const ignoreWords = [
          'ranking',
          'motorista',
          'faturamento',
          'dinheiro',
          'cartao',
          'total',
          'totais',
          'subtotal',
          'sub total',
          'resumo',
          'consolidado',
          'sistema de mobilidade',
          'pagina',
          'relatorio',
          'periodo',
          'corridas',
          'viagens',
          'distancia',
          'tempo',
          'absorvido',
          'a receber',
          'a pagar',
          'saldo liquido',
          'liquido',
          'bruto',
          'cpf'
        ];
        if (!cleaned || cleaned.length < 3) return '';
        if (ignoreWords.some((w) => lower === w || lower.startsWith(w + ' '))) return '';
        return cleaned;
      }

      function parseMobilityReportText(rawText) {
        const rawLines = String(rawText || '')
          .replace(/\uFEFF/g, '')
          .split(/\r?\n/)
          .map((l) => normalizeExtractedCurrencySpacing(l).trim())
          .filter(Boolean);

        // Junta eventuais quebras de linha de nome longo dentro do PDF
        const mergedLines = [];
        for (let i = 0; i < rawLines.length; i++) {
          const cur = rawLines[i];
          const hasMoney = /R\$\s*-?\d|(?:\b\d{1,3}(?:\.\d{3})*,\d{2}\b)/.test(cur);
          const isPureNameFragment =
            !hasMoney &&
            !/\d/.test(cur) &&
            /^[A-Za-zÀ-ÿ\s]{2,40}$/.test(cur) &&
            cleanExtractedDriverName(cur).length >= 2;

          if (isPureNameFragment && mergedLines.length > 0) {
            const prev = mergedLines[mergedLines.length - 1];
            const prevHasMoney = /R\$\s*-?\d|(?:\b\d{1,3}(?:\.\d{3})*,\d{2}\b)/.test(prev);
            if (prevHasMoney) {
              const sep = detectFleetRowSeparator(prev);
              if (sep) {
                const cols = splitFleetCsvRow(prev, sep);
                const nameColIdx = cols.findIndex((c) => cleanExtractedDriverName(c).length >= 3);
                if (nameColIdx !== -1) {
                  cols[nameColIdx] = `${cols[nameColIdx]} ${cur}`.replace(/\s+/g, ' ').trim();
                  mergedLines[mergedLines.length - 1] = cols.join(sep);
                  continue;
                }
              }
            }
          }
          mergedLines.push(cur);
        }

        const deduplicated = new Map();
        let activeHeaderMap = null;

        mergedLines.forEach((line) => {
          const normLine = normalizeText(line.replace(/"/g, ''));
          const sep = detectFleetRowSeparator(line);

          if (sep) {
            const rawCols = splitFleetCsvRow(line, sep).map((c) => c.replace(/^['"]+|['"]+$/g, '').trim());
            const detectedHeader = detectFleetHeaderColumns(rawCols);
            if (detectedHeader) {
              activeHeaderMap = detectedHeader;
              return;
            }
          }

          if (
            (normLine.includes('motorista') &&
              (normLine.includes('faturamento') || normLine.includes('dinheiro') || normLine.includes('valor') || normLine.includes('saldo'))) ||
            normLine.startsWith('ranking;') ||
            normLine.startsWith('motorista;') ||
            normLine.startsWith('#;') ||
            normLine.startsWith('#,')
          ) {
            return;
          }

          let name = '';
          let cashPix = 0;
          let card = 0;
          let gross = 0;
          let resolved = false;

          if (sep) {
            const cols = splitFleetCsvRow(line, sep).map((c) => c.replace(/^['"]+|['"]+$/g, '').trim());

            if (activeHeaderMap && cols.length > activeHeaderMap.driverIdx) {
              name = cleanExtractedDriverName(cols[activeHeaderMap.driverIdx]);
              if (name) {
                if (activeHeaderMap.cashPixIdx !== -1 || activeHeaderMap.cardIdx !== -1) {
                  const cashVal =
                    activeHeaderMap.cashPixIdx !== -1 && cols[activeHeaderMap.cashPixIdx] !== undefined
                      ? parsePtBrNumberStrict(cols[activeHeaderMap.cashPixIdx])
                      : 0;
                  const cardVal =
                    activeHeaderMap.cardIdx !== -1 && cols[activeHeaderMap.cardIdx] !== undefined
                      ? parsePtBrNumberStrict(cols[activeHeaderMap.cardIdx])
                      : 0;
                  if (cashVal !== null || cardVal !== null) {
                    cashPix = cashVal !== null ? cashVal : 0;
                    card = cardVal !== null ? cardVal : 0;
                    gross = sumCentsExact(cashPix, card);
                    resolved = true;
                  }
                } else if (activeHeaderMap.grossIdx !== -1 && cols[activeHeaderMap.grossIdx] !== undefined) {
                  const grossVal = parsePtBrNumberStrict(cols[activeHeaderMap.grossIdx]);
                  if (grossVal !== null) {
                    cashPix = grossVal;
                    card = 0;
                    gross = grossVal;
                    resolved = true;
                  }
                }
              }
            }

            if (!resolved) {
              const explicitMoneyCols = [];
              const plainDecimalCols = [];
              const nameCandidates = [];

              cols.forEach((c) => {
                if (!c) return;
                if (/^R\$\s*-?\d/i.test(c)) {
                  const num = parsePtBrNumberStrict(c);
                  if (num !== null) explicitMoneyCols.push(num);
                } else if (/^-?\d{1,3}(?:\.\d{3})*,\d{2}$/.test(c) || /^-?\d+,\d{2}$/.test(c)) {
                  const num = parsePtBrNumberStrict(c);
                  if (num !== null) plainDecimalCols.push(num);
                } else if (
                  !/^#?\d+$/.test(c) &&
                  !/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(c) &&
                  !/^\d{6}-\d{5}$/.test(c) &&
                  !/^\d{2}\/\d{2}\/\d{4}/.test(c) &&
                  c.length >= 3
                ) {
                  nameCandidates.push(c);
                }
              });

              const moneyCols = explicitMoneyCols.length > 0 ? explicitMoneyCols : plainDecimalCols;
              if (moneyCols.length > 0 && nameCandidates.length > 0) {
                name = cleanExtractedDriverName(nameCandidates[0]);
                if (name) {
                  cashPix = moneyCols[0];
                  card = moneyCols.length >= 2 ? moneyCols[1] : 0;
                  gross = sumCentsExact(cashPix, card);
                  resolved = true;
                }
              }
            }
          }

          if (!resolved) {
            const moneyValues = parseBRLTokens(line);
            if (moneyValues.length === 0) return;
            name = cleanExtractedDriverName(line);
            if (!name) return;

            cashPix = moneyValues[0];
            card = moneyValues.length >= 2 ? moneyValues[1] : 0;
            gross = sumCentsExact(cashPix, card);
          }

          if (!name) return;
          const key = getCanonicalDriverKey(name);
          if (!key) return;

          // Consolida todas as linhas do mesmo motorista. Alguns relatórios podem
          // trazer mais de uma linha por motorista; descartar as seguintes perde faturamento.
          if (!deduplicated.has(key)) {
            deduplicated.set(key, {
              key,
              name,
              cashPix,
              card,
              gross
            });
          } else {
            const existing = deduplicated.get(key);
            existing.cashPix = sumCentsExact(existing.cashPix, cashPix);
            existing.card = sumCentsExact(existing.card, card);
            existing.gross = sumCentsExact(existing.gross, gross);
          }
        });

        return Array.from(deduplicated.values());
      }

      function renderPdfPreview() {
        const raw = getElementSafe('rawPdfTextarea')?.value || '';
        const entries = parseMobilityReportText(raw);
        setTextSafe('pdfPreviewCount', `${entries.length} motorista(s) identificado(s)`);

        const container = getElementSafe('pdfPreviewList');
        if (!container) return;

        if (entries.length === 0) {
          container.innerHTML = `<p class="p-3 text-slate-400 italic">Nenhum dado identificado ainda. Cole a tabela ou carregue um PDF.</p>`;
          return;
        }

        container.innerHTML = `
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-blue-50/90 text-[#002366] text-[10px] font-extrabold uppercase tracking-wider border-b border-blue-100">
                <th class="py-2 px-3">Motorista</th>
                <th class="py-2 px-3 text-right">Dinheiro/PIX</th>
                <th class="py-2 px-3 text-right">Cartão</th>
                <th class="py-2 px-3 text-right">Bruto Total</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-xs">
              ${entries
                .map(
                  (item) => `
                <tr class="hover:bg-blue-50/40">
                  <td class="py-2 px-3 font-bold text-[#002366]">${item.name}</td>
                  <td class="py-2 px-3 text-right text-slate-600">${formatBRL(item.cashPix)}</td>
                  <td class="py-2 px-3 text-right text-slate-600">${formatBRL(item.card)}</td>
                  <td class="py-2 px-3 text-right font-extrabold text-[#0066CC]">${formatBRL(item.gross)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `;
      }

      const debouncedRenderPdfPreview = debounce(renderPdfPreview, 150);

      function loadSampleReport() {
        currentImportFileMeta = null;
        setValueSafe('rawPdfTextarea', SAMPLE_MOBILITY_REPORT);
        renderPdfPreview();
        showToast('Exemplo real carregado! Escolha salvar como Mês Anterior ou Mês Atual.', 'info');
      }

      function clearPdfTextarea() {
        currentImportFileMeta = null;
        setValueSafe('rawPdfTextarea', '');
        setTextSafe('pdfFileStatus', 'Você também pode colar o texto copiado do PDF/CSV diretamente na caixa abaixo.');
        renderPdfPreview();
      }

      async function processParsedReport(targetPeriod) {
        const raw = getElementSafe('rawPdfTextarea')?.value || '';
        const entries = parseMobilityReportText(raw);

        if (entries.length === 0) {
          showToast('Nenhum motorista com valores em R$ foi identificado no texto.', 'error');
          return;
        }

        const previousState = JSON.parse(JSON.stringify(fleetState));
        const csvImportMeta = currentImportFileMeta && /\.csv$/i.test(currentImportFileMeta.name || '')
          ? { ...currentImportFileMeta }
          : null;
        const accumulate = Boolean(getElementSafe('accumulateImportCheckbox')?.checked);
        let updatedCount = 0;
        let createdCount = 0;

        entries.forEach((entry) => {
          const existing = fleetState.drivers.find((d) => getCanonicalDriverKey(d.name) === entry.key);
          if (existing) {
            existing.name = entry.name;
            existing.active = true;
            if (targetPeriod === 'previous') {
              existing.prevGross = accumulate ? round2((existing.prevGross || 0) + entry.gross) : entry.gross;
            } else {
              existing.currGross = accumulate ? round2((existing.currGross || 0) + entry.gross) : entry.gross;
            }
            updatedCount++;
          } else {
            const newDriver = {
              id: `drv-${entry.key.replace(/\s+/g, '-')}-${Date.now()}`,
              name: entry.name,
              token: computeDeterministicToken(entry.name, fleetState.drivers),
              prevGross: targetPeriod === 'previous' ? entry.gross : null,
              currGross: targetPeriod === 'current' ? entry.gross : 0,
              active: true
            };
            fleetState.drivers.push(newDriver);
            createdCount++;
          }
        });

        if (csvImportMeta) {
          const importedAt = new Date().toISOString();
          const grossTotalCents = entries.reduce((sum, entry) => sum + Math.round((Number(entry.gross) || 0) * 100), 0);
          fleetState.importHistory = [
            ...(Array.isArray(fleetState.importHistory) ? fleetState.importHistory : []),
            {
              importedAt,
              fileName: csvImportMeta.name,
              period: targetPeriod,
              driverCount: entries.length,
              grossTotal: grossTotalCents / 100,
              source: window.__zippeCsvImportSource === 'robot' ? 'Robô' : 'Painel'
            }
          ].slice(-100);
        }

        try {
          await ZippeCloudSync.saveNow('fleet', fleetState);
          if (csvImportMeta) currentImportFileMeta = null;
          memoryState = fleetState;
          refreshAllViews();
          const periodLabel = targetPeriod === 'previous' ? 'Mês Anterior (Base)' : 'Mês Atual (Cálculo de Repasse)';
          showToast(`${periodLabel}: ${updatedCount} atualizado(s) e ${createdCount} novo(s) motorista(s)! Dados confirmados na nuvem.`, 'success');
        } catch (error) {
          fleetState = previousState;
          memoryState = previousState;
          refreshAllViews();
          console.error('Falha ao confirmar importação de motoristas na nuvem:', error);
          showToast('Importação não confirmada: ' + (error?.message || 'falha ao salvar na nuvem.'), 'error');
        }
      }

      function handleDragOver(event) {
        event.preventDefault();
        getElementSafe('pdfDropzone')?.classList.add('dropzone-active');
      }

      function handleDragLeave(event) {
        event.preventDefault();
        getElementSafe('pdfDropzone')?.classList.remove('dropzone-active');
      }

      function handleFileDrop(event) {
        event.preventDefault();
        getElementSafe('pdfDropzone')?.classList.remove('dropzone-active');
        const files = event.dataTransfer && event.dataTransfer.files;
        if (files && files.length > 0) {
          extractTextFromMobilityFile(files[0]);
        }
      }

      function handlePdfFileSelect(event) {
        const file = event.target.files && event.target.files[0];
        if (file) {
          extractTextFromMobilityFile(file);
        }
        event.target.value = '';
      }

      async function extractTextFromMobilityFile(file) {
        const isCsvOrText = /\.(csv|txt)$/i.test(file.name) || file.type === 'text/csv' || file.type === 'text/plain';
        currentImportFileMeta = { name: String(file.name || 'arquivo-sem-nome'), type: isCsvOrText ? 'CSV/TXT' : 'PDF' };
        if (isCsvOrText) {
          setTextSafe('pdfFileStatus', `Lendo planilha CSV "${file.name}"...`);
          const reader = new FileReader();
          reader.onload = (e) => {
            const content = String(e.target.result || '').replace(/^\uFEFF/, '');
            setValueSafe('rawPdfTextarea', content);
            renderPdfPreview();
            setTextSafe('pdfFileStatus', `CSV "${file.name}" processado com sucesso!`);
            showToast(`CSV "${file.name}" lido com sucesso!`);
          };
          reader.onerror = () => {
            setTextSafe('pdfFileStatus', 'Erro ao ler o arquivo CSV. Cole o conteúdo abaixo.');
            showToast('Não foi possível ler este arquivo CSV.', 'error');
          };
          reader.readAsText(file, 'UTF-8');
          return;
        }

        setTextSafe('pdfFileStatus', `Lendo arquivo "${file.name}"...`);
        try {
          const fullText = await extractRowsTextFromPdfFile(file);
          setValueSafe('rawPdfTextarea', fullText);
          renderPdfPreview();
          setTextSafe('pdfFileStatus', `Arquivo "${file.name}" processado com sucesso!`);
          showToast(`PDF "${file.name}" lido com sucesso!`);
        } catch (err) {
          console.error(err);
          setTextSafe('pdfFileStatus', 'Não foi possível ler automaticamente este PDF. Copie e cole o texto abaixo.');
          showToast('Cole o texto do PDF diretamente na caixa abaixo.', 'info');
        }
      }

      function selectTierTab(tabNum) {
        [1, 2, 3].forEach((n) => {
          const btn = getElementSafe(`tierTab${n}Btn`);
          const panel = getElementSafe(`tierPanel${n}`);
          if (!btn || !panel) return;
          if (n === tabNum) {
            btn.className = 'py-2 px-2 rounded-lg text-xs font-extrabold transition-all bg-[#002366] text-white shadow-sm cursor-pointer';
            panel.classList.remove('hidden');
          } else {
            btn.className = 'py-2 px-2 rounded-lg text-xs font-extrabold transition-all text-[#002366] hover:bg-white cursor-pointer';
            panel.classList.add('hidden');
          }
        });
      }

      function updateTierThresholds() {
        const rate1 = Number(getElementSafe('tier1RateInput')?.value);
        const rate2 = Number(getElementSafe('tier2RateInput')?.value);
        const rate3 = Number(getElementSafe('tier3RateInput')?.value);
        const m14 = Number(getElementSafe('meta14Input')?.value);
        const m13 = Number(getElementSafe('meta13Input')?.value);
        const maxDrop = Number(getElementSafe('maxDropToleranceInput')?.value);
        if (!Number.isNaN(rate1) && rate1 > 0 && rate1 <= 100) fleetState.tier1RatePercent = rate1;
        if (!Number.isNaN(rate2) && rate2 > 0 && rate2 <= 100) fleetState.tier2RatePercent = rate2;
        if (!Number.isNaN(rate3) && rate3 > 0 && rate3 <= 100) fleetState.tier3RatePercent = rate3;
        if (!Number.isNaN(m14) && m14 > 0) fleetState.meta14Percent = m14;
        if (!Number.isNaN(m13) && m13 > 0) fleetState.meta13Percent = m13;
        if (!Number.isNaN(maxDrop) && maxDrop > 0) fleetState.maxDropTolerancePercent = maxDrop;

        saveState();
        refreshAllViews();
      }

      function handleManualDriverSubmit(event) {
        event.preventDefault();
        const name = String(getElementSafe('manualNameInput')?.value || '').trim();
        if (!name) return;

        const prevRaw = getElementSafe('manualPrevInput')?.value;
        const currRaw = getElementSafe('manualCurrInput')?.value;

        const prevVal = prevRaw !== '' && prevRaw !== null ? round2(parseFloat(prevRaw)) : null;
        const currVal = currRaw !== '' && currRaw !== null ? round2(parseFloat(currRaw)) : 0;

        const key = getCanonicalDriverKey(name);
        const existing = fleetState.drivers.find((d) => getCanonicalDriverKey(d.name) === key);

        if (existing) {
          existing.name = name;
          existing.active = true;
          if (prevVal !== null) existing.prevGross = prevVal;
          existing.currGross = currVal;
          showToast(`Cadastro de "${name}" atualizado sem duplicidade!`);
        } else {
          fleetState.drivers.push({
            id: `drv-${key.replace(/\s+/g, '-')}-${Date.now()}`,
            name,
            token: computeDeterministicToken(name, fleetState.drivers),
            prevGross: prevVal,
            currGross: currVal,
            active: true
          });
          showToast(`Motorista "${name}" adicionado com sucesso!`);
        }

        setValueSafe('manualNameInput', '');
        setValueSafe('manualPrevInput', '');
        setValueSafe('manualCurrInput', '');

        saveState();
        refreshAllViews();
      }

      function updateDriverGrossInline(driverId, field, rawValue) {
        const driver = fleetState.drivers.find((d) => d.id === driverId);
        if (!driver) return;

        if (rawValue === '' || rawValue === null) {
          if (field === 'prevGross') {
            driver.prevGross = null;
          } else {
            driver.currGross = 0;
          }
        } else {
          const parsed = parseFloat(String(rawValue).replace(',', '.'));
          if (!Number.isNaN(parsed) && parsed >= 0) {
            driver[field] = round2(parsed);
          }
        }

        saveState();
        refreshAllViews();
      }

      function toggleAllTokensVisibility() {
        showAllTokens = !showAllTokens;
        if (!showAllTokens) {
          revealedTokenDriverIds.clear();
        }
        setTextSafe('toggleAllTokensLabel', showAllTokens ? 'Ocultar Tokens' : 'Mostrar Tokens');
        renderAdminTable();
      }

      function toggleSingleTokenVisibility(driverId) {
        if (revealedTokenDriverIds.has(driverId)) {
          revealedTokenDriverIds.delete(driverId);
        } else {
          revealedTokenDriverIds.add(driverId);
        }
        renderAdminTable();
      }

      function regenerateDriverToken(driverId) {
        const driver = fleetState.drivers.find((d) => d.id === driverId);
        if (!driver) return;
        const oldToken = driver.token;
        driver.token = generateUniqueRandomToken(fleetState.drivers, oldToken);
        revealedTokenDriverIds.add(driver.id);
        saveState();
        refreshAllViews();
        showToast(`Novo token ${driver.token} gerado para ${driver.name}!`, 'info');
      }

      function copyDriverToken(token) {
        copyTextToClipboard(token, `Token ${token} copiado para a área de transferência!`);
      }

      function updateOfficialPortalUrl(rawUrl) {
        fleetState.officialPortalUrl = String(rawUrl || '').trim();
        saveState();
      }

      function getDriverPortalShareUrl(token) {
        const customBase = getOfficialPortalUrl();
        if (customBase && /^https?:\/\//i.test(customBase)) {
          const cleanBase = customBase.replace(/\/+$/, '');
          return `${cleanBase}/?token=${encodeURIComponent(token)}`;
        }
        const currentHref = String(window.location.href || '');
        if (
          /^https?:\/\//i.test(currentHref) &&
          !currentHref.includes('scf.usercontent.goog') &&
          !currentHref.includes('srcdoc') &&
          currentHref.length < 180
        ) {
          const url = new URL(currentHref);
          url.searchParams.set('token', token);
          return url.toString();
        }
        return '';
      }

      function copyDriverPublicLink(token, driverName) {
        const shareUrl = getDriverPortalShareUrl(token);
        if (shareUrl) {
          const msg = `Olá, ${driverName}! Acesse o seu Portal Zippê Car para acompanhar seu faturamento e metas:\nLink: ${shareUrl}\nCódigo de Acesso: ${token}`;
          copyTextToClipboard(msg, `Link e token de ${driverName} copiados para envio no WhatsApp!`);
        } else {
          const msg = `Olá, ${driverName}! Acesse o Portal do Motorista Zippê Car e informe o seu Código de Acesso exclusivo: *${token}*`;
          copyTextToClipboard(msg, `Mensagem com o token ${token} copiada! (Para incluir link direto, preencha o campo "Link Oficial do Portal" acima).`);
        }
      }

      function exportFleetSummaryCsv() {
        const header = 'Motorista;Token;Mes_Anterior;Mes_Atual;Crescimento_Pct;Taxa_Repasse_Pct;Repasse_Zippe_Car;Economia_Gerada\n';
        const rows = fleetState.drivers
          .map((drv) => {
            const ev = evaluateDriverCommission(drv);
            const growthStr = ev.growthPct !== null ? ev.growthPct.toFixed(1).replace('.', ',') + '%' : `Novo (Base ${Number(fleetState.tier1RatePercent ?? fleetState.baseRatePercent) || 15}%)`;
            return [
              drv.name,
              drv.token,
              ev.hasBaseline ? ev.prev.toFixed(2).replace('.', ',') : '',
              ev.curr.toFixed(2).replace('.', ','),
              growthStr,
              ev.rate + '%',
              ev.repasse.toFixed(2).replace('.', ','),
              ev.savings.toFixed(2).replace('.', ',')
            ].join(';');
          })
          .join('\n');

        const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'zippe-car-repasses-frota.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('Planilha CSV da frota exportada com sucesso!');
      }

      function confirmRemoveDriver(driverId) {
        const driver = fleetState.drivers.find((d) => d.id === driverId);
        if (!driver) return;

        openConfirmDialog(
          'Desligar / Remover Motorista',
          `Deseja desligar "${driver.name}" (${driver.token})? O token será imediatamente revogado e removido da lista de motoristas ativos.`,
          () => {
            fleetState.drivers = fleetState.drivers.filter((d) => d.id !== driverId);
            saveState();
            refreshAllViews();
            showToast(`Motorista "${driver.name}" desligado e token revogado.`, 'info');
          }
        );
      }

      function openRolloverConfirmModal() {
        openConfirmDialog(
          'Virar Mês (Mês Atual → Mês Anterior)',
          'Esta ação moverá o Faturamento do Mês Atual de todos os motoristas ativos para o Mês Anterior (Base) e zerará o Mês Atual para iniciar o novo ciclo de fechamento. Confirmar?',
          () => {
            fleetState.drivers.forEach((d) => {
              d.prevGross = round2(d.currGross);
              d.currGross = 0;
            });
            saveState();
            refreshAllViews();
            showToast('Virada de mês concluída! O mês anterior agora é a nova base.');
          }
        );
      }

      function openResetConfirmModal() {
        openConfirmDialog(
          'Zerar / Resetar Frota',
          'Atenção: todos os dados atuais da frota serão apagados e a aba de repasse voltará para uma base limpa pronta para receber novos PDFs. Deseja continuar?',
          () => {
            fleetState = {
              tier1RatePercent: 15,
              tier2RatePercent: 14,
              tier3RatePercent: 13,
              meta14Percent: 25,
              meta13Percent: 30,
              maxDropTolerancePercent: 25,
              officialPortalUrl: fleetState.officialPortalUrl || '',
              drivers: [],
              importHistory: Array.isArray(fleetState.importHistory) ? fleetState.importHistory : []
            };
            saveState();
            clearPdfTextarea();
            refreshAllViews();
            showToast('Frota zerada com sucesso! Pronto para importar novos PDFs.', 'info');
          }
        );
      }

      async function persistCsvImportHistory(nextHistory) {
        const previousHistory = fleetState.importHistory;
        const nextState = { ...fleetState, importHistory: nextHistory };
        try {
          await ZippeCloudSync.saveNow('fleet', nextState);
          fleetState = nextState;
          memoryState = nextState;
          renderCsvImportHistory();
          showToast('Histórico atualizado e confirmado no Supabase.', 'success');
        } catch (error) {
          console.error('Falha ao excluir registro do histórico CSV:', error);
          fleetState = { ...fleetState, importHistory: previousHistory };
          memoryState = fleetState;
          renderCsvImportHistory();
          showToast('Não foi possível excluir no Supabase. O histórico foi mantido.', 'error');
        }
      }

      function deleteCsvImportHistoryEntry(sortedIndex) {
        const history = (Array.isArray(fleetState.importHistory) ? fleetState.importHistory : [])
          .slice().sort((a, b) => Date.parse(b.importedAt || 0) - Date.parse(a.importedAt || 0));
        const target = history[Number(sortedIndex)];
        if (!target) return;
        openConfirmDialog(
          'Apagar este registro?',
          'Somente este item será removido do histórico de CSVs no Supabase. Os dados dos motoristas e repasses serão preservados.',
          async () => {
            const nextHistory = (Array.isArray(fleetState.importHistory) ? fleetState.importHistory : [])
              .filter((item) => item !== target);
            await persistCsvImportHistory(nextHistory);
          }
        );
      }

      function deleteAllCsvImportHistory() {
        const history = Array.isArray(fleetState.importHistory) ? fleetState.importHistory : [];
        if (!history.length) {
          showToast('O histórico já está vazio.', 'info');
          return;
        }
        openConfirmDialog(
          'Apagar todo o histórico?',
          'Todos os registros de importação CSV serão removidos do Supabase. Motoristas, repasses e configurações da frota não serão apagados.',
          async () => { await persistCsvImportHistory([]); }
        );
      }

      function renderCsvImportHistory() {
        const container = getElementSafe('fleetCsvImportHistory');
        if (!container) return;
        const history = (Array.isArray(fleetState.importHistory) ? fleetState.importHistory : [])
          .slice()
          .sort((a, b) => Date.parse(b.importedAt || 0) - Date.parse(a.importedAt || 0));
        if (!history.length) {
          container.innerHTML = '<p class="p-4 text-xs text-slate-400">Nenhum CSV registrado no histórico.</p>';
          return;
        }
        const safeText = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
          '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[ch]);
        container.innerHTML = `
          <table class="w-full min-w-[760px] text-left border-collapse">
            <thead><tr class="bg-blue-50 text-[10px] uppercase tracking-wide text-[#002366]">
              <th class="px-3 py-2">Data</th><th class="px-3 py-2">Horário</th>
              <th class="px-3 py-2">Arquivo CSV</th><th class="px-3 py-2">Importação</th>
              <th class="px-3 py-2 text-right">Motoristas</th><th class="px-3 py-2 text-right">Valor bruto</th>
              <th class="px-3 py-2 text-center">Ação</th>
            </tr></thead>
            <tbody class="divide-y divide-slate-100 text-xs">
              ${history.map((item, index) => {
                const date = new Date(item.importedAt);
                const validDate = !Number.isNaN(date.getTime());
                const dateLabel = validDate ? date.toLocaleDateString('pt-BR') : '—';
                const timeLabel = validDate ? date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
                const periodLabel = item.period === 'previous' ? 'Mês anterior (base)' : 'Mês atual';
                return `<tr class="hover:bg-blue-50/50">
                  <td class="px-3 py-2.5 whitespace-nowrap font-semibold text-slate-700">${dateLabel}</td>
                  <td class="px-3 py-2.5 whitespace-nowrap tabular-nums text-slate-600">${timeLabel}</td>
                  <td class="px-3 py-2.5 max-w-[220px] truncate text-slate-600" title="${safeText(item.fileName)}">${safeText(item.fileName)}</td>
                  <td class="px-3 py-2.5 whitespace-nowrap"><span class="rounded-md bg-blue-50 px-2 py-1 text-[10px] font-bold text-[#0066CC]">${safeText(item.source || 'Painel')} • ${periodLabel}</span></td>
                  <td class="px-3 py-2.5 text-right tabular-nums text-slate-600">${Number(item.driverCount) || 0}</td>
                  <td class="px-3 py-2.5 text-right whitespace-nowrap font-extrabold tabular-nums text-[#002366]">${formatBRL(Number(item.grossTotal) || 0)}</td>
                  <td class="px-3 py-2.5 text-center"><button type="button" onclick="deleteCsvImportHistoryEntry(${index})" class="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50">Apagar</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>`;
      }

      function renderKPIs() {
        renderCsvImportHistory();
        let totalGross = 0;
        let totalPrev = 0;
        let totalRepasse = 0;
        let totalSavings = 0;

        fleetState.drivers.forEach((d) => {
          const evalRes = evaluateDriverCommission(d);
          totalGross += evalRes.curr;
          if (evalRes.hasBaseline) totalPrev += evalRes.prev;
          totalRepasse += evalRes.repasse;
          totalSavings += evalRes.savings;
        });

        setTextSafe('kpiTotalGross', formatBRL(totalGross));
        setTextSafe('kpiPrevGrossSub', `Mês anterior: ${formatBRL(totalPrev)}`);
        setTextSafe('kpiTotalRepasse', formatBRL(totalRepasse));
        setTextSafe('kpiActiveDrivers', String(fleetState.drivers.length));
        setTextSafe('kpiTotalSavings', formatBRL(totalSavings));

        const rate1 = Number(fleetState.tier1RatePercent ?? fleetState.baseRatePercent) || 15;
        const rate2 = Number(fleetState.tier2RatePercent) || 14;
        const rate3 = Number(fleetState.tier3RatePercent) || 13;
        setValueSafe('tier1RateInput', rate1);
        setValueSafe('tier2RateInput', rate2);
        setValueSafe('tier3RateInput', rate3);
        setTextSafe('tier1RateBadge', `Repasse: ${rate1}%`);
        setTextSafe('tier2RateBadge', `Repasse: ${rate2}%`);
        setTextSafe('tier3RateBadge', `Repasse: ${rate3}%`);
        setTextSafe('tierTab1Btn', `Aba 1 • ${rate1}%`);
        setTextSafe('tierTab2Btn', `Aba 2 • ${rate2}%`);
        setTextSafe('tierTab3Btn', `Aba 3 • ${rate3}%`);
        setTextSafe('tier1ExampleValue', formatBRL(1000 * rate1 / 100));
        setTextSafe('tier2ExampleValue', formatBRL(1000 * rate2 / 100));
        setTextSafe('tier3ExampleValue', formatBRL(1000 * rate3 / 100));
        setTextSafe('tier2ExampleSaving', formatBRL(Math.max(0, 1000 * (rate1 - rate2) / 100)));
        setTextSafe('tier3ExampleSaving', formatBRL(Math.max(0, 1000 * (rate1 - rate3) / 100)));
        setValueSafe('meta14Input', fleetState.meta14Percent);
        setValueSafe('meta13Input', fleetState.meta13Percent);
        setValueSafe('maxDropToleranceInput', fleetState.maxDropTolerancePercent || 25);
        setValueSafe('officialPortalUrlInput', fleetState.officialPortalUrl || '');
        setTextSafe(
          'activeRulesSummary',
          `Base ${rate1}% • ≥${fleetState.meta14Percent}% → ${rate2}% • ≥${fleetState.meta13Percent}% → ${rate3}% • Alerta queda >${fleetState.maxDropTolerancePercent || 25}%`
        );
      }

      function renderAdminTable() {
        const tbody = getElementSafe('adminDriversTableBody');
        if (!tbody) return;

        const query = normalizeText(getElementSafe('adminSearchInput')?.value || '');
        const filtered = fleetState.drivers.filter((d) => {
          if (!query) return true;
          return normalizeText(d.name).includes(query) || normalizeText(d.token).includes(query);
        });

        if (filtered.length === 0) {
          tbody.innerHTML = `
            <tr>
              <td colspan="8" class="py-10 px-4 text-center text-xs sm:text-sm text-slate-400">
                Nenhum motorista ativo encontrado. Importe um PDF do Sistema de Mobilidade Urbana ou cadastre acima.
              </td>
            </tr>
          `;
          return;
        }

        tbody.innerHTML = filtered
          .map((drv) => {
            const ev = evaluateDriverCommission(drv);
            const isTokenVisible = showAllTokens || revealedTokenDriverIds.has(drv.id);
            const displayTokenText = isTokenVisible ? drv.token : 'ZIP-••••';

            let growthHtml = `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-slate-600">Novo (Sem base)</span>`;
            if (ev.hasBaseline && ev.growthPct !== null) {
              const sign = ev.growthPct >= 0 ? '+' : '';
              if (ev.isSharpDrop) {
                growthHtml = `
                  <div class="space-y-0.5">
                    <span class="font-extrabold text-amber-700">${sign}${ev.growthPct.toFixed(1).replace('.', ',')}%</span>
                    <span class="block text-[10px] font-extrabold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                      ⚠️ Queda &gt;${ev.maxDropTolerance}% (Base protegida)
                    </span>
                  </div>
                `;
              } else {
                const colorClass = ev.growthPct >= 0 ? 'text-emerald-600' : 'text-rose-600';
                growthHtml = `<span class="font-extrabold ${colorClass}">${sign}${ev.growthPct.toFixed(1).replace('.', ',')}%</span>`;
              }
            }

            let rateBadgeClass = 'bg-[#002366] text-white';
            if (ev.hasBaseline && !ev.isSharpDrop && ev.growthPct >= Number(fleetState.meta13Percent || 30)) rateBadgeClass = 'bg-emerald-600 text-white';
            else if (ev.hasBaseline && !ev.isSharpDrop && ev.growthPct >= Number(fleetState.meta14Percent || 25)) rateBadgeClass = 'bg-[#0066CC] text-white';

            return `
              <tr class="hover:bg-[#F0F5FF]/50 transition-colors">
                <td class="py-3.5 px-4">
                  <div class="font-extrabold text-[#002366]">${drv.name}</div>
                  <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Ativo
                  </span>
                </td>

                <td class="py-3.5 px-4">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-[#F0F5FF] text-[#002366] border border-blue-200 select-all">
                      ${displayTokenText}
                    </span>
                    <button
                      type="button"
                      onclick="toggleSingleTokenVisibility('${drv.id}')"
                      class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                      title="${isTokenVisible ? 'Ocultar token' : 'Mostrar token'}"
                    >
                      ${isTokenVisible ? 'Ocultar' : 'Ver'}
                    </button>
                    <button
                      type="button"
                      onclick="copyDriverToken('${drv.token}')"
                      class="px-2 py-1 rounded-lg text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-[#0066CC] transition-colors cursor-pointer"
                      title="Copiar código"
                    >
                      Copiar
                    </button>
                    <button
                      type="button"
                      onclick="regenerateDriverToken('${drv.id}')"
                      class="px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 transition-colors cursor-pointer"
                      title="Gerar novo token único"
                    >
                      Novo
                    </button>
                  </div>
                </td>

                <td class="py-3.5 px-4">
                  <div class="flex items-center gap-1">
                    <span class="text-xs text-slate-400">R$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value="${ev.hasBaseline ? ev.prev.toFixed(2) : ''}"
                      placeholder="Sem base"
                      onchange="updateDriverGrossInline('${drv.id}', 'prevGross', this.value)"
                      class="w-28 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0066CC] focus:bg-white"
                    />
                  </div>
                </td>

                <td class="py-3.5 px-4">
                  <div class="flex items-center gap-1">
                    <span class="text-xs text-slate-400">R$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value="${ev.curr.toFixed(2)}"
                      onchange="updateDriverGrossInline('${drv.id}', 'currGross', this.value)"
                      class="w-28 rounded-lg border border-blue-200 bg-[#F0F5FF]/60 px-2.5 py-1.5 text-xs font-extrabold text-[#002366] focus:outline-none focus:ring-2 focus:ring-[#0066CC] focus:bg-white"
                    />
                  </div>
                </td>

                <td class="py-3.5 px-4">${growthHtml}</td>

                <td class="py-3.5 px-4">
                  <span class="inline-block px-2.5 py-1 rounded-lg text-xs font-black ${rateBadgeClass}">
                    ${ev.rate}%
                  </span>
                </td>

                <td class="py-3.5 px-4">
                  <div class="font-black text-sm text-[#002366]">${formatBRL(ev.repasse)}</div>
                  ${
                    ev.savings > 0
                      ? `<div class="text-[11px] font-bold text-emerald-600">Economia: ${formatBRL(ev.savings)}</div>`
                      : ''
                  }
                </td>

                <td class="py-3.5 px-4 text-right">
                  <div class="inline-flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onclick="copyDriverPublicLink('${drv.token}', '${drv.name.replace(/'/g, "\\'")}')"
                      class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#F0F5FF] text-[#0066CC] border border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer"
                    >
                      Link Público
                    </button>
                    <button
                      type="button"
                      onclick="confirmRemoveDriver('${drv.id}')"
                      class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition-colors cursor-pointer"
                    >
                      Desligar
                    </button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('');
      }

      const debouncedRenderAdminTable = debounce(renderAdminTable, 150);

      function logoutDriverSession() {
        activeDriverToken = null;
        setValueSafe('driverTokenInput', '');
        getElementSafe('driverResultCard')?.classList.add('hidden');
        getElementSafe('driverErrorBox')?.classList.add('hidden');
        getElementSafe('driverSharpDropWarning')?.classList.add('hidden');
        getElementSafe('driverLoginForm')?.classList.remove('hidden');
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete('token');
          window.history.replaceState({}, '', url.toString());
        } catch (e) {}
        showToast('Sessão encerrada. Informe outro código para consultar.', 'info');
      }

      function copyDriverStatementSummary() {
        if (!activeDriverToken) return;
        const driver = fleetState.drivers.find((d) => String(d.token).toUpperCase() === activeDriverToken);
        if (!driver) return;
        const ev = evaluateDriverCommission(driver);
        const netDriver = round2(Math.max(0, ev.curr - ev.repasse));
        const lines = [
          `📊 *Extrato Zippê Car — ${driver.name}*`,
          `🔑 Token: ${driver.token}`,
          `💵 Faturamento Mês Atual: ${formatBRL(ev.curr)}`,
          `📉 Taxa Vigente de Repasse: ${ev.rate}%`,
          `🏦 Repasse à Zippê Car: ${formatBRL(ev.repasse)}`,
          `✅ Líquido do Motorista: ${formatBRL(netDriver)}`
        ];
        if (ev.savings > 0) {
          lines.push(`🎉 Economia gerada pela meta: ${formatBRL(ev.savings)}`);
        }
        copyTextToClipboard(lines.join('\n'), 'Resumo financeiro copiado com sucesso!');
      }

      function handleDriverLogin(event) {
        event.preventDefault();
        const rawToken = getElementSafe('driverTokenInput')?.value || '';
        const token = normalizeTokenQuery(rawToken);
        setValueSafe('driverTokenInput', token);
        if (!token) return;
        lookupDriverByToken(token);
      }

      function renderDriverProgressCharts(ev) {
        const noBaseEl = getElementSafe('drvNoBaselineNotice');
        const barWrapper = getElementSafe('drvProgressBarWrapper');
        const compBox = getElementSafe('drvComparisonChartBox');
        const compBars = getElementSafe('drvComparisonBars');

        const baseRate = Number(fleetState.tier1RatePercent ?? fleetState.baseRatePercent) || 15;
        const tier2Rate = Number(fleetState.tier2RatePercent) || 14;
        const tier3Rate = Number(fleetState.tier3RatePercent) || 13;
        const meta14 = Number(fleetState.meta14Percent) || 25;
        const meta13 = Number(fleetState.meta13Percent) || 30;
        setTextSafe('drvTier1RateLabel', `Taxa ${baseRate}%`);
        setTextSafe('drvTier2RateLabel', `Taxa ${tier2Rate}%`);
        setTextSafe('drvTier3RateLabel', `Taxa ${tier3Rate}%`);
        setTextSafe('drvNoBaselineRate', `${baseRate}%`);

        if (!ev.hasBaseline) {
          setTextSafe('drvGoalHeadline', `Construindo sua base para liberar ${tier2Rate}% e ${tier3Rate}%`);
          setTextSafe('drvGoalBadge', `Taxa Inicial: ${baseRate}%`);
          if (noBaseEl) noBaseEl.classList.remove('hidden');
          if (barWrapper) barWrapper.classList.add('hidden');
          if (compBox) compBox.classList.add('hidden');
          return;
        }

        if (noBaseEl) noBaseEl.classList.add('hidden');
        if (barWrapper) barWrapper.classList.remove('hidden');
        if (compBox) compBox.classList.remove('hidden');

        const targetGross14 = round2(ev.prev * (1 + meta14 / 100));
        const targetGross13 = round2(ev.prev * (1 + meta13 / 100));

        setTextSafe('drvTarget14Value', `Meta: +${meta14}%`);
        setTextSafe('drvTarget13Value', `Meta: +${meta13}%`);

        const currentGrowth = ev.growthPct !== null ? ev.growthPct : 0;
        const currentTier = !ev.hasBaseline || ev.isSharpDrop || currentGrowth < meta14 ? 1 : (currentGrowth >= meta13 ? 3 : 2);
        const sign = currentGrowth >= 0 ? '+' : '';
        setTextSafe('drvBarCurrentLabel', `${sign}${currentGrowth.toFixed(1).replace('.', ',')}%`);

        const progressBar = getElementSafe('drvProgressFill');
        const box14 = getElementSafe('drvMilestone14Box');
        const box13 = getElementSafe('drvMilestone13Box');

        if (box14) {
          box14.className =
            currentTier >= 2
              ? 'rounded-xl bg-[#0066CC] text-white p-2 text-center shadow-sm'
              : 'rounded-xl bg-blue-50/70 border border-blue-200 p-2 text-center';
        }
        if (box13) {
          box13.className =
            currentTier === 3
              ? 'rounded-xl bg-emerald-600 text-white p-2 text-center shadow-sm'
              : 'rounded-xl bg-emerald-50/70 border border-emerald-200 p-2 text-center';
        }

        if (currentTier === 3) {
          setTextSafe('drvGoalHeadline', `Parabéns! Você atingiu a taxa da Faixa 3 (${tier3Rate}%)!`);
          setTextSafe('drvGoalBadge', `Nível Máximo: ${tier3Rate}%`);
          setTextSafe('drvBarMissingLabel', 'Meta máxima conquistada!');
          if (progressBar) progressBar.style.width = '100%';
        } else if (currentTier === 2) {
          const missingPctTo13 = Math.max(0.1, meta13 - currentGrowth);
          const missingPctFormatted = `${missingPctTo13.toFixed(1).replace('.', ',')}%`;
          const pctProgress = Math.min(99, Math.max(55, (ev.curr / targetGross13) * 100));
          setTextSafe('drvGoalHeadline', `Falta apenas ${missingPctFormatted} para baixar sua taxa para ${tier3Rate}%`);
          setTextSafe('drvGoalBadge', `Próximo nível: ${tier3Rate}%`);
          setTextSafe('drvBarMissingLabel', `Falta ${missingPctFormatted} para ${tier3Rate}%`);
          if (progressBar) progressBar.style.width = `${pctProgress.toFixed(1)}%`;
        } else {
          const missingPctTo14 = Math.max(0.1, meta14 - currentGrowth);
          const missingPctFormatted = `${missingPctTo14.toFixed(1).replace('.', ',')}%`;
          const pctProgress = Math.min(48, Math.max(6, (ev.curr / targetGross14) * 50));
          setTextSafe('drvGoalHeadline', `Falta ${missingPctFormatted} para reduzir sua taxa de ${baseRate}% para ${tier2Rate}%`);
          setTextSafe('drvGoalBadge', `Próximo nível: ${tier2Rate}%`);
          setTextSafe('drvBarMissingLabel', `Falta ${missingPctFormatted} para ${tier2Rate}%`);
          if (progressBar) progressBar.style.width = `${pctProgress.toFixed(1)}%`;
        }

        if (compBars) {
          const simGross = ev.curr > 0 ? ev.curr : targetGross14;
          const repBase = round2(simGross * (baseRate / 100));
          const rep14 = round2(simGross * (tier2Rate / 100));
          const rep13 = round2(simGross * (tier3Rate / 100));

          compBars.innerHTML = `
            <div class="space-y-1">
              <div class="flex justify-between text-[11px] font-bold">
                <span class="text-slate-600">Faixa Inicial (${baseRate}%)</span>
                <span class="text-[#002366]">${formatBRL(repBase)}</span>
              </div>
              <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full bg-[#002366] rounded-full" style="width: 100%"></div>
              </div>
            </div>

            <div class="space-y-1">
              <div class="flex justify-between text-[11px] font-bold">
                <span class="text-[#0066CC]">Faixa 1ª Meta (${tier2Rate}%) — Economia de ${formatBRL(round2(repBase - rep14))}</span>
                <span class="text-[#0066CC]">${formatBRL(rep14)}</span>
              </div>
              <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full bg-[#0066CC] rounded-full" style="width: ${baseRate > 0 ? Math.min(100, (tier2Rate / baseRate) * 100) : 0}%"></div>
              </div>
            </div>

            <div class="space-y-1">
              <div class="flex justify-between text-[11px] font-bold">
                <span class="text-emerald-700">Faixa Alta Performance (${tier3Rate}%) — Economia de ${formatBRL(round2(repBase - rep13))}</span>
                <span class="text-emerald-700">${formatBRL(rep13)}</span>
              </div>
              <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full bg-emerald-600 rounded-full" style="width: ${baseRate > 0 ? Math.min(100, (tier3Rate / baseRate) * 100) : 0}%"></div>
              </div>
            </div>
          `;
        }
      }

      function renderDriverByTokenLocal(tokenOverride) {
        const token = normalizeTokenQuery(tokenOverride || getElementSafe('driverTokenInput')?.value || '');
        const errorBox = getElementSafe('driverErrorBox');
        const resultCard = getElementSafe('driverResultCard');
        const dropWarningBox = getElementSafe('driverSharpDropWarning');

        if (!token) {
          if (errorBox) errorBox.classList.remove('hidden');
          if (resultCard) resultCard.classList.add('hidden');
          if (dropWarningBox) dropWarningBox.classList.add('hidden');
          return;
        }

        const driver = fleetState.drivers.find((d) => d.active && String(d.token).toUpperCase() === token);

        if (!driver) {
          activeDriverToken = null;
          if (errorBox) errorBox.classList.remove('hidden');
          if (resultCard) resultCard.classList.add('hidden');
          if (dropWarningBox) dropWarningBox.classList.add('hidden');
          getElementSafe('driverLoginForm')?.classList.remove('hidden');
          return;
        }

        activeDriverToken = token;
        if (errorBox) errorBox.classList.add('hidden');
        getElementSafe('driverLoginForm')?.classList.add('hidden');

        const ev = evaluateDriverCommission(driver);
        const netDriver = round2(Math.max(0, ev.curr - ev.repasse));

        setTextSafe('drvResName', driver.name);
        setTextSafe('drvResToken', `Token: ${driver.token}`);
        setTextSafe('drvResRateBadge', `${ev.rate}%`);
        setTextSafe('drvResPrevGross', ev.hasBaseline ? formatBRL(ev.prev) : 'Primeiro mês');
        setTextSafe('drvResGross', formatBRL(ev.curr));
        setTextSafe('drvResNetDriverNote', `Líquido motorista: ${formatBRL(netDriver)}`);
        setTextSafe('drvResRepasse', formatBRL(ev.repasse));

        if (dropWarningBox) {
          if (ev.isSharpDrop) {
            setTextSafe('drvDropPctBadge', `-${ev.dropPct.toFixed(1).replace('.', ',')}%`);
            setTextSafe(
              'drvDropWarningText',
              `Seu faturamento atual (${formatBRL(ev.curr)}) teve queda de ${ev.dropPct.toFixed(1).replace('.', ',')}% em relação ao mês anterior (${formatBRL(ev.prev)}), ultrapassando a variação sazonal normal de até ${ev.maxDropTolerance}%. Para manter a justiça nas metas, a base anterior permanece protegida até a retomada do seu volume habitual.`
            );
            dropWarningBox.classList.remove('hidden');
          } else {
            dropWarningBox.classList.add('hidden');
          }
        }

        const savingsEl = getElementSafe('drvResSavingsNote');
        if (savingsEl) {
          if (ev.savings > 0) {
            savingsEl.textContent = `Você economizou ${formatBRL(ev.savings)} neste fechamento!`;
            savingsEl.classList.remove('hidden');
          } else {
            savingsEl.classList.add('hidden');
          }
        }

        renderDriverProgressCharts(ev);
        ZippeDriverBonusModule.renderDriverBonusCard(driver);
        ZippeAnnualAnalyticsModule.renderDriverDemandNotification();

        if (resultCard) resultCard.classList.remove('hidden');
      }

      let driverLookupSequence = 0;
      async function lookupDriverByToken(tokenOverride) {
        const token = normalizeTokenQuery(tokenOverride || getElementSafe('driverTokenInput')?.value || '');
        const sequence = ++driverLookupSequence;
        const errorBox = getElementSafe('driverErrorBox');
        const resultCard = getElementSafe('driverResultCard');
        if (!token) return renderDriverByTokenLocal(token);

        // Nunca usa dados antigos do navegador como se fossem dados atuais do motorista.
        try {
          const remote = await ZippeCloudSync.lookupDriver(token);
          if (sequence !== driverLookupSequence) return;
          if (remote && remote.driver) {
            const settings = remote.fleetSettings || {};
            // Mantém os demais motoristas já carregados no painel administrativo.
            // No link público, sem lista prévia, carrega somente o motorista do token.
            const currentDrivers = Array.isArray(fleetState.drivers) ? fleetState.drivers : [];
            const mergedDrivers = currentDrivers.filter((driver) => normalizeTokenQuery(driver.token) !== token);
            mergedDrivers.push(remote.driver);
            hydrateRemoteState({ ...settings, drivers: mergedDrivers });

            // A consulta pública atualiza os dados necessários ao portal sem apagar
            // o histórico de bônus que já estava carregado no navegador administrativo.
            ZippeDriverBonusModule.hydrateRemoteState({
              campaigns: remote.campaigns || [],
              driverExtras: remote.driverExtras || {},
              payoutRequests: remote.payoutRequests || [],
              bonusHistory: ZippeDriverBonusModule.getBonusHistory()
            });
            renderDriverByTokenLocal(token);
            return;
          }

          activeDriverToken = null;
          if (resultCard) resultCard.classList.add('hidden');
          if (errorBox) {
            errorBox.textContent = 'Código não encontrado ou motorista desligado. Confira seu token com a central Zippê Car.';
            errorBox.classList.remove('hidden');
          }
        } catch (error) {
          if (sequence !== driverLookupSequence) return;
          console.error('Consulta do motorista no Supabase:', error);
          activeDriverToken = null;
          if (resultCard) resultCard.classList.add('hidden');
          if (errorBox) {
            errorBox.textContent = 'Não foi possível carregar seus dados agora. Verifique a internet e toque para atualizar a página. Se continuar, avise a central Zippê Car.';
            errorBox.classList.remove('hidden');
          }
        }
      }

      return {
        hydrateRemoteState,
        getDrivers,
        getImportHistory,
        deleteCsvImportHistoryEntry,
        deleteAllCsvImportHistory,
        getActiveDriverToken,
        getOfficialPortalUrl,
        renderPdfPreview,
        debouncedRenderPdfPreview,
        loadSampleReport,
        clearPdfTextarea,
        processParsedReport,
        handleDragOver,
        handleDragLeave,
        handleFileDrop,
        handlePdfFileSelect,
        selectTierTab,
        updateTierThresholds,
        handleManualDriverSubmit,
        updateDriverGrossInline,
        toggleAllTokensVisibility,
        toggleSingleTokenVisibility,
        regenerateDriverToken,
        copyDriverToken,
        updateOfficialPortalUrl,
        copyDriverPublicLink,
        exportFleetSummaryCsv,
        confirmRemoveDriver,
        openRolloverConfirmModal,
        openResetConfirmModal,
        renderKPIs,
        renderAdminTable,
        debouncedRenderAdminTable,
        logoutDriverSession,
        copyDriverStatementSummary,
        handleDriverLogin,
        lookupDriverByToken
      };
    })();
    zippeFleetModuleReady = true;
    window.deleteCsvImportHistoryEntry = (index) => ZippeFleetModule.deleteCsvImportHistoryEntry(index);
    window.deleteAllCsvImportHistory = () => ZippeFleetModule.deleteAllCsvImportHistory();
