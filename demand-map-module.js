/* Mapa de demanda Zippê Car — módulo isolado.
 * Lê o CSV anual sem modificar a consolidação existente.
 * Só persiste coordenadas arredondadas e contagens agregadas; nunca endereços.
 */
(() => {
  'use strict';
  const SUPABASE_URL = 'https://vbnonbvymyfygvfxrabd.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw';
  const MAP_ID = 'zippeDemandMapOverlay';
  let leafletPromise = null;
  let mapInstance = null;
  let geocodeCache = new Map();

  const $ = id => document.getElementById(id);
  const clean = value => String(value ?? '').replace(/^\uFEFF/, '').trim();
  const fold = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const parseCsv = raw => {
    const first = (raw.split(/\r?\n/, 1)[0] || '');
    const delimiter = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '"' && quoted && raw[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = !quoted;
      else if (ch === delimiter && !quoted) { row.push(cell); cell = ''; }
      else if ((ch === '\n' || ch === '\r') && !quoted) {
        if (ch === '\r' && raw[i + 1] === '\n') i++;
        row.push(cell); if (row.some(v => clean(v))) rows.push(row);
        row = []; cell = '';
      } else cell += ch;
    }
    row.push(cell); if (row.some(v => clean(v))) rows.push(row);
    return rows;
  };
  const headerIndex = (headers, names) => headers.findIndex(h => {
    const header = fold(h).replace(/[^a-z0-9]+/g, ' ').trim();
    return names.some(name => {
      const candidate = fold(name).replace(/[^a-z0-9]+/g, ' ').trim();
      return header === candidate || header.includes(candidate);
    });
  });
  const cityFromAddress = (value, suppliedCity) => {
    const supplied = clean(suppliedCity);
    if (supplied) return supplied;
    const text = fold(value);
    const known = [
      ['cândido mota', 'Cândido Mota'],
      ['assis', 'Assis'],
      ['tarumã', 'Tarumã'],
      ['palmital', 'Palmital']
    ];
    const found = known.find(([needle]) => new RegExp('(^|[^a-z])' + fold(needle) + '([^a-z]|$)').test(text));
    return found ? found[1] : '';
  };
  const streetOnly = value => {
    let s = clean(value);
    const f = fold(s);
    if (!s || /informad[oa] pelo passageiro|informad[oa] pelo motorista|^obs\.?$|^obs:|tel\.? pass|nome\/tel|central zipper|nao informado|sem endereco|^\(?referencia|^\(?ref\b/.test(f)) return '';
    const road = s.match(/\b(?:Rua|R\.|Avenida|Av\.|Praça|Praca|Estrada|Rodovia|Alameda|Travessa|Tv\.)\s+[^,]+/i);
    if (road) s = road[0];
    else s = s.split(',')[0].split(' - ')[0];
    s = s.replace(/\s+-\s+(?:Cândido Mota|Assis|Tarumã|Palmital)\b.*$/i, '');
    s = s.replace(/\s*#.*$/, '').replace(/,?\s+\d+[A-Za-zºª\/-]?.*$/, '').trim();
    if (s.length < 5 || !/[A-Za-zÀ-ÿ]/.test(s) || /^(partida|destino|referencia|cândido mota|assis|tarumã|palmital|obs\.?)/i.test(s)) return '';
    return s.replace(/\s+/g, ' ');
  };
  function extractDemand(raw) {
    const rows = parseCsv(raw);
    if (rows.length < 2) throw new Error('O conteúdo não parece ser um CSV com cabeçalho e corridas.');
    const headers = rows[0].map(clean);
    const ix = {
      status: headerIndex(headers, ['situacao','status da corrida','status']),
      origin: headerIndex(headers, ['endereco de origem','local de origem','origem','endereco de partida','partida']),
      destination: headerIndex(headers, ['endereco de destino','local de destino','destino','endereco de chegada','chegada']),
      city: headerIndex(headers, ['cidade','municipio'])
    };
    if (ix.status < 0 || (ix.origin < 0 && ix.destination < 0)) throw new Error('Não encontrei as colunas Situação, Origem e Destino neste arquivo.');
    const counts = new Map();
    let completed = 0, usable = 0;
    for (const cells of rows.slice(1)) {
      if (ix.status < 0 || ix.status >= cells.length) continue;
      const rideStatus = fold(cells[ix.status]);
      if (/cancel|rejeitad|expirad|nao compareceu/.test(rideStatus) || !/finalizad|conclu[ií]d|complet|realizad/.test(rideStatus)) continue;
      completed++;
      const originRaw = ix.origin >= 0 ? clean(cells[ix.origin]) : '';
      const destinationRaw = ix.destination >= 0 ? clean(cells[ix.destination]) : '';
      const suppliedCity = ix.city >= 0 ? clean(cells[ix.city]) : '';
      for (const col of [ix.origin, ix.destination]) {
        if (col < 0 || col >= cells.length) continue;
        const rawAddress = col === ix.origin ? originRaw : destinationRaw;
        const street = streetOnly(rawAddress);
        if (!street) continue;
        const city = cityFromAddress(rawAddress, suppliedCity);
        if (!city) continue;
        const key = fold(street) + '|' + fold(city);
        const item = counts.get(key) || { street, city, count: 0 };
        item.count++; counts.set(key, item); usable++;
      }
    }
    return { items: [...counts.values()].sort((a,b) => b.count-a.count), completed, usable };
  }
  async function loadLeaflet() {
    if (leafletPromise) return leafletPromise;
    leafletPromise = (async () => {
      if (!document.querySelector('link[data-zippe-leaflet]')) {
        const css = document.createElement('link'); css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; css.dataset.zippeLeaflet = '1';
        document.head.appendChild(css);
      }
      if (!window.L) await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.onload = resolve; script.onerror = () => reject(new Error('Não foi possível carregar o mapa.'));
        document.head.appendChild(script);
      });
      if (!window.L.heatLayer) await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js';
        script.onload = resolve; script.onerror = () => reject(new Error('Não foi possível carregar a camada de mapa de calor.'));
        document.head.appendChild(script);
      });
    })();
    try { await leafletPromise; } catch (error) { leafletPromise = null; throw error; }
  }
  function ensureOverlay() {
    if ($(MAP_ID)) return;
    const overlay = document.createElement('div');
    overlay.id = MAP_ID;
    overlay.className = 'hidden fixed inset-0 z-[100] bg-slate-950/95 p-2 sm:p-5';
    overlay.innerHTML = '<div class="mx-auto flex h-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-blue-400/30 bg-slate-950 shadow-2xl"><div class="flex flex-wrap items-center justify-between gap-3 border-b border-blue-900/70 px-4 py-3 text-white"><div><div class="text-sm font-black tracking-wide text-blue-200">ZIPPÊ CAR • MAPA DE DEMANDA</div><div id="zippeDemandMapSubtitle" class="mt-1 text-xs text-slate-300">Demanda agregada por região</div></div><button type="button" onclick="ZippeDemandMap.close()" class="rounded-xl border border-slate-600 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800">Fechar ✕</button></div><div id="zippeDemandMapStatus" class="px-4 py-2 text-xs text-blue-200">Carregando mapa…</div><div class="relative min-h-0 flex-1"><div id="zippeDemandLeaflet" class="absolute inset-0"></div><div class="absolute bottom-4 left-4 z-[500] rounded-xl border border-blue-300/20 bg-slate-950/90 p-3 text-[10px] font-bold text-white shadow-xl"><div class="mb-2 text-blue-200">INTENSIDADE DE DEMANDA</div><div class="flex items-center gap-2"><i class="h-2.5 w-5 rounded-full bg-sky-300"></i> Concentração baixa</div><div class="mt-1 flex items-center gap-2"><i class="h-2.5 w-5 rounded-full bg-blue-500"></i> Concentração média</div><div class="mt-1 flex items-center gap-2"><i class="h-2.5 w-5 rounded-full bg-blue-800"></i> Concentração alta</div></div></div></div>';
    document.body.appendChild(overlay);
  }
  async function renderMap(points, subtitle, status) {
    ensureOverlay();
    await loadLeaflet();
    const overlay = $(MAP_ID); overlay.classList.remove('hidden');
    $('zippeDemandMapSubtitle').textContent = subtitle || 'Demanda agregada por região';
    $('zippeDemandMapStatus').textContent = status || (points.length ? points.length + ' regiões agregadas • mapa de calor com zoom e arraste' : 'Ainda não há dados de demanda disponíveis.');
    if (mapInstance) { mapInstance.remove(); mapInstance = null; }
    mapInstance = window.L.map('zippeDemandLeaflet', { zoomControl: true, scrollWheelZoom: true }).setView([-22.75, -50.38], 13);
    window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO', subdomains: 'abcd', maxZoom: 19
    }).addTo(mapInstance);
    const valid = (points || []).filter(p => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)) && Number(p.count) > 0);
    const maxCount = Math.max(1, ...valid.map(p => Number(p.count)));
    const heatPoints = valid.map(p => [
      Number(p.lat), Number(p.lon),
      Math.max(0.18, Math.min(1, Number(p.count) / maxCount))
    ]);
    if (heatPoints.length) {
      window.L.heatLayer(heatPoints, {
        radius: 38, blur: 30, maxZoom: 16, minOpacity: 0.22,
        gradient: { 0.18: '#93c5fd', 0.42: '#3b82f6', 0.68: '#1261d8', 1: '#082f91' }
      }).addTo(mapInstance);
      const bounds = valid.map(p => [Number(p.lat), Number(p.lon)]);
      mapInstance.fitBounds(bounds, { padding: [35, 35], maxZoom: 15 });
    }
    setTimeout(() => mapInstance && mapInstance.invalidateSize(), 120);
  }
  async function geocodeStreet(item) {
    const key = fold(item.street + '|' + item.city);
    if (geocodeCache.has(key)) return geocodeCache.get(key);
    if (!item.city) return null;
    const query = [item.street, item.city, 'SP', 'Brasil'].filter(Boolean).join(', ');
    const url = 'https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(query) + '&lat=-22.75&lon=-50.38';
    try {
      const response = await fetch(url, { headers: { 'Accept': 'application/json' } });
      if (!response.ok) return null;
      const data = await response.json();
      const coords = data?.features?.[0]?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) return null;
      const point = { lat: Math.round(Number(coords[1]) * 1000) / 1000, lon: Math.round(Number(coords[0]) * 1000) / 1000 };
      geocodeCache.set(key, point); return point;
    } catch (_) { return null; }
  }
  async function saveAggregated(points, stats) {
    const session = await window.ZippeCloudSync?.getControlSession?.();
    if (!session?.access_token || !session?.user?.id) throw new Error('Entre na conta administrativa autorizada para salvar o mapa.');
    const response = await fetch(SUPABASE_URL + '/rest/v1/zippe_demand_map?on_conflict=id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', apikey: SUPABASE_KEY,
        Authorization: 'Bearer ' + session.access_token,
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify({ id: 1, owner_id: session.user.id, updated_at: new Date().toISOString(), data: { points, stats, generated_at: new Date().toISOString() } })
    });
    if (!response.ok) throw new Error('Não foi possível salvar os dados agregados no Supabase (' + response.status + ').');
  }
  async function loadForDriver(token) {
    const response = await fetch(SUPABASE_URL + '/rest/v1/rpc/zippe_public_demand_map', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
      body: JSON.stringify({ p_token: token })
    });
    if (!response.ok) throw new Error('Não foi possível consultar o mapa compartilhado.');
    const result = await response.json();
    if (!result || !result.data) throw new Error('Mapa ainda não publicado pela administração.');
    return result;
  }
  async function buildFromAnnualCsv() {
    const raw = $('annualRawTextarea')?.value || '';
    if (!raw.trim()) throw new Error('Primeiro carregue o CSV na área Desempenho Anual (Sócios).');
    const extracted = extractDemand(raw);
    if (!extracted.items.length) throw new Error('Não encontrei origens ou destinos válidos nas corridas finalizadas.');
    const totalStreetMentions = extracted.items.reduce((sum, item) => sum + item.count, 0);
    const candidates = extracted.items.slice(0, 120);
    const selectedMentions = candidates.reduce((sum, item) => sum + item.count, 0);
    const coveragePercent = totalStreetMentions ? Math.round(selectedMentions / totalStreetMentions * 1000) / 10 : 0;
    const pointsByCell = new Map();
    let geocoded = 0, processed = 0;
    ensureOverlay(); $(MAP_ID).classList.remove('hidden');
    $('zippeDemandMapStatus').textContent = 'Preparando as ' + candidates.length + ' ruas mais recorrentes. A seleção representa ' + coveragePercent.toLocaleString('pt-BR') + '% dos endereços válidos; números de casas são removidos antes da consulta.';
    await loadLeaflet();
    if (mapInstance) { mapInstance.remove(); mapInstance = null; }
    mapInstance = window.L.map('zippeDemandLeaflet').setView([-22.75, -50.38], 13);
    window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { attribution: '&copy; OpenStreetMap &copy; CARTO', subdomains: 'abcd', maxZoom: 19 }).addTo(mapInstance);
    for (const item of candidates) {
      const point = await geocodeStreet(item);
      processed++;
      if (point) {
        geocoded++;
        const cell = point.lat.toFixed(3) + '|' + point.lon.toFixed(3);
        const current = pointsByCell.get(cell) || { ...point, count: 0 };
        current.count += item.count; pointsByCell.set(cell, current);
      }
      $('zippeDemandMapStatus').textContent = 'Localizando regiões: ' + processed + '/' + candidates.length + ' • ' + geocoded + ' ruas localizadas';
      if (processed < candidates.length) await new Promise(resolve => setTimeout(resolve, 1000));
    }
    const points = [...pointsByCell.values()].filter(p => p.count >= 3);
    if (!points.length) throw new Error('Não foi possível localizar áreas suficientes para montar o mapa.');
    const stats = { completed_rides: extracted.completed, usable_address_mentions: extracted.usable, identifiable_city_mentions: totalStreetMentions, selected_mentions: selectedMentions, coverage_percent: coveragePercent, streets_considered: candidates.length, streets_geocoded: geocoded, points: points.length };
    await saveAggregated(points, stats);
    await renderMap(points, 'Histórico anual • ' + extracted.completed.toLocaleString('pt-BR') + ' corridas finalizadas', 'Mapa compartilhado • ' + geocoded + '/' + candidates.length + ' ruas localizadas • cobertura selecionada de ' + coveragePercent.toLocaleString('pt-BR') + '% dos endereços identificáveis • ' + points.length + ' áreas agregadas.');
  }
  async function openDriverMap() {
    const token = clean(window.ZippeFleetModule?.getActiveDriverToken?.() || new URLSearchParams(window.location.search).get('token') || $('driverTokenInput')?.value).toUpperCase();
    if (!token) throw new Error('Acesse primeiro seu painel com o token individual.');
    const result = await loadForDriver(token);
    const data = result.data;
    await renderMap(data.points || [], 'Mapa compartilhado da demanda • atualizado em ' + new Date(data.generated_at || result.updated_at || Date.now()).toLocaleString('pt-BR'));
  }
  function close() {
    if (mapInstance) { mapInstance.remove(); mapInstance = null; }
    $(MAP_ID)?.classList.add('hidden');
  }
  async function openAdmin() {
    try {
      $('zippeDemandMapStatus') && ($('zippeDemandMapStatus').textContent = 'Lendo o CSV anual e agrupando a demanda…');
      await buildFromAnnualCsv();
    } catch (error) {
      ensureOverlay(); $(MAP_ID).classList.remove('hidden');
      $('zippeDemandMapStatus').textContent = error.message || 'Falha ao montar o mapa.';
      if (window.showToast) window.showToast(error.message || 'Falha ao montar o mapa.', 'error');
    }
  }
  async function openDriver() {
    ensureOverlay(); $(MAP_ID).classList.remove('hidden');
    $('zippeDemandMapStatus').textContent = 'Consultando mapa compartilhado…';
    try { await openDriverMap(); }
    catch (error) { $('zippeDemandMapStatus').textContent = error.message; if (window.showToast) window.showToast(error.message, 'error'); }
  }
  window.ZippeDemandMap = { openAdmin, openDriver, close };
})();
