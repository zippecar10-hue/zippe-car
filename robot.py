import asyncio
import calendar
import csv
import hashlib
import logging
import json
import os
import re
import shutil
import socket
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from urllib.parse import parse_qs, urlparse

from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError, Error as PlaywrightError

BASE_URL = "https://svrbr.xyz"
LOGIN_URL = f"{BASE_URL}/admin/login.php"
PASSENGER_URL = f"{BASE_URL}/admin/encerradas"
DRIVER_URL = f"{BASE_URL}/admin/relatorio_viagens_v2.php"
ANNUAL_URL = f"{BASE_URL}/admin/todas?dias=365&status=todas&pag=todos&desc=todos&tipo=todas"
PANEL_URL = os.getenv("ZIPPE_PANEL_URL", "https://zippecar10-hue.github.io/zippe-car/")
TZ = ZoneInfo("America/Sao_Paulo")
DOWNLOAD_DIR = Path("tmp_reports")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("zippe-robot")

# Publica somente o estado técnico do andamento (sem CSVs ou dados de corridas)
# em uma branch separada, para o painel acompanhar a execução em tempo quase real.
import base64
import urllib.error
import urllib.request

PROGRESS_BRANCH = "robot-status"
PROGRESS_PATH = "robot-progress.json"
PROGRESS_FILES = {}
PROGRESS_RUN_ID = os.getenv("GITHUB_RUN_ID", "local")
PROGRESS_OVERALL = {"percent": 0, "stage": "Inicializando", "message": "Preparando a execução"}


def set_overall_progress(percent, stage, message):
    """Publica o avanço geral real da execução, sem voltar percentuais."""
    value = max(0, min(100, int(percent)))
    if value < PROGRESS_OVERALL["percent"]:
        value = PROGRESS_OVERALL["percent"]
    PROGRESS_OVERALL.update({
        "percent": value,
        "stage": str(stage),
        "message": str(message),
    })
    publish_progress()


def publish_progress():
    token = os.getenv("GITHUB_TOKEN")
    if not token:
        log.warning("GITHUB_TOKEN indisponível; o progresso não será publicado no painel.")
        return
    payload = {
        "run_id": PROGRESS_RUN_ID,
        "updated_at": datetime.now(TZ).isoformat(),
        "overall": dict(PROGRESS_OVERALL),
        "files": list(PROGRESS_FILES.values()),
    }
    api = "https://api.github.com/repos/zippecar10-hue/zippe-car"
    headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "zippe-car-report-robot",
    }

    def request_json(url, method="GET", body=None):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(
            url, data=data,
            headers={**headers, "Content-Type": "application/json"},
            method=method,
        )
        with urllib.request.urlopen(req, timeout=20) as response:
            raw = response.read()
            return json.loads(raw.decode("utf-8")) if raw else {}

    try:
        try:
            request_json(f"{api}/git/ref/heads/{PROGRESS_BRANCH}")
        except urllib.error.HTTPError as exc:
            if exc.code != 404:
                raise
            main_ref = request_json(f"{api}/git/ref/heads/main")
            try:
                request_json(f"{api}/git/refs", "POST", {
                    "ref": f"refs/heads/{PROGRESS_BRANCH}",
                    "sha": main_ref["object"]["sha"],
                })
            except urllib.error.HTTPError as create_exc:
                if create_exc.code != 422:
                    raise
                # Outra execução pode ter criado a branch entre o GET e o POST.
                request_json(f"{api}/git/ref/heads/{PROGRESS_BRANCH}")

        file_url = f"{api}/contents/{PROGRESS_PATH}?ref={PROGRESS_BRANCH}"
        encoded_payload = base64.b64encode(
            json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
        ).decode("ascii")

        # Reconsulta o SHA a cada tentativa para resolver conflitos concorrentes.
        # Backoff progressivo evita repetir o PUT enquanto outra atualização está em curso.
        max_attempts = 6
        for attempt in range(1, max_attempts + 1):
            try:
                existing = request_json(file_url)
                sha = existing.get("sha")
            except urllib.error.HTTPError as exc:
                if exc.code != 404:
                    raise
                sha = None

            body = {
                "message": f"Atualiza progresso do robô (execução {PROGRESS_RUN_ID})",
                "content": encoded_payload,
                "branch": PROGRESS_BRANCH,
            }
            if sha:
                body["sha"] = sha

            try:
                request_json(f"{api}/contents/{PROGRESS_PATH}", "PUT", body)
                log.info("Progresso publicado no painel (execução %s).", PROGRESS_RUN_ID)
                return
            except urllib.error.HTTPError as exc:
                if exc.code != 409 or attempt == max_attempts:
                    raise
                delay = min(2 ** (attempt - 1), 16)
                log.warning(
                    "Conflito HTTP 409 ao publicar progresso; novo SHA será consultado "
                    "antes da tentativa %s/%s (aguardando %s s).",
                    attempt + 1, max_attempts, delay,
                )
                import time
                time.sleep(delay)
    except urllib.error.HTTPError as exc:
        try:
            detail = exc.read().decode("utf-8", errors="replace")[:500]
        except Exception:
            detail = ""
        log.warning(
            "Não foi possível publicar progresso no painel: HTTP %s %s. %s",
            exc.code, exc.reason, detail,
        )
    except Exception as exc:
        log.warning(
            "Não foi possível publicar progresso no painel: %s",
            str(exc).splitlines()[0],
        )

def progress_update(key, label, percent, status, message):
    PROGRESS_FILES[key] = {
        "key": key,
        "label": label,
        "percent": max(0, min(100, int(percent))),
        "status": status,
        "message": message,
    }
    log.info("PROGRESSO | %s | %s%% | %s", label, percent, message)
    if PROGRESS_FILES:
        average = sum(item["percent"] for item in PROGRESS_FILES.values()) / len(PROGRESS_FILES)
        collection_percent = 5 + round(average * 0.65)
        set_overall_progress(collection_percent, "Coleta dos relatórios", message)
    else:
        publish_progress()


def initialize_progress(run_base):
    PROGRESS_FILES.clear()
    PROGRESS_OVERALL.update({"percent": 0, "stage": "Inicializando", "message": "Preparando a execução"})
    if run_base:
        progress_update("drivers_previous", "Motoristas — mês anterior (base)", 0, "queued", "Aguardando coleta")
    progress_update("drivers_current", "Motoristas — mês atual", 0, "queued", "Aguardando coleta")
    progress_update("passengers_current", "Passageiros — mês atual", 0, "queued", "Aguardando coleta")
    progress_update("annual_partners", "Desempenho Anual (Sócios)", 0, "queued", "Aguardando coleta")



def today_br():
    return datetime.now(TZ).date()


def iso(value):
    return value.strftime("%Y-%m-%d")


FILE_SHA256 = {}

def sha256_file(path):
    """Calcula a impressão digital dos bytes, sem interpretar nem alterar o CSV."""
    digest = hashlib.sha256()
    with Path(path).open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def remember_downloaded_file(path):
    file_path = Path(path)
    digest = sha256_file(file_path)
    FILE_SHA256[str(file_path)] = digest
    log.info("CSV original salvo: %s bytes | SHA-256=%s", file_path.stat().st_size, digest)
    return digest


def verify_original_file(path):
    file_path = Path(path)
    expected = FILE_SHA256.get(str(file_path))
    actual = sha256_file(file_path)
    if not expected or actual != expected:
        raise RuntimeError(
            f"O arquivo CSV {file_path.name} foi alterado ou não corresponde ao download original. "
            "Envio cancelado para preservar a integridade."
        )
    log.info("Integridade do CSV confirmada antes do envio: %s | SHA-256=%s", file_path.name, actual)


def current_month_key(current_period_start):
    """Identifica a competência pelo período configurado no Supabase, não pelo relógio do runner."""
    return current_period_start.strftime("%Y-%m")


async def fill_first(page, selectors, value, description):
    for selector in selectors:
        locator = page.locator(selector).first
        try:
            if await locator.count() and await locator.is_visible():
                await locator.fill(value)
                log.info("Campo preenchido: %s", description)
                return
        except Exception:
            continue
    raise RuntimeError(f"Campo de {description} não encontrado no SVRBR.")


async def click_text(page, patterns, description):
    for pattern in patterns:
        for locator in (
            page.get_by_role("button", name=re.compile(pattern, re.I)).first,
            page.get_by_role("link", name=re.compile(pattern, re.I)).first,
            page.get_by_text(re.compile(pattern, re.I), exact=True).first,
        ):
            try:
                if await locator.count() and await locator.is_visible():
                    await locator.click()
                    log.info("Ação executada: %s", description)
                    return
            except Exception:
                continue
    raise RuntimeError(f"Ação '{description}' não encontrada.")


async def click_generate_report(page):
    """Clica no submit visível cujo texto seja Gerar, após preencher as datas."""
    locator = page.locator('button[type="submit"]:visible')
    await locator.first.wait_for(state="visible", timeout=20000)
    details = await locator.evaluate_all(
        """els => els.map((e, i) => ({
            index: i,
            text: (e.innerText || e.textContent || '').trim(),
            classes: e.className,
            type: e.getAttribute('type'),
            visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)
        }))"""
    )
    log.info("Botões submit visíveis no relatório de motoristas: %s", json.dumps(details, ensure_ascii=False))
    for item in details:
        label = " ".join(str(item.get("text") or "").split()).casefold()
        if label == "gerar":
            await locator.nth(item["index"]).click()
            log.info("Ação executada: botão Gerar do formulário de motoristas.")
            return
    raise RuntimeError("Nenhum botão submit visível com texto exato Gerar. Consulte os botões registrados no log.")

def log_runner_network_context():
    """Registra dados não secretos para comparar a rede dos runners entre execuções."""
    log.info(
        "Ambiente do runner: OS=%s | arquitetura=%s | ambiente=%s | nome=%s | imagem=%s",
        os.getenv("RUNNER_OS", "indisponível"),
        os.getenv("RUNNER_ARCH", "indisponível"),
        os.getenv("RUNNER_ENVIRONMENT", "indisponível"),
        os.getenv("RUNNER_NAME", "indisponível"),
        os.getenv("ImageVersion", "indisponível"),
    )
    try:
        request = urllib.request.Request(
            "https://api.ipify.org",
            headers={"User-Agent": "zippe-car-robot-network-diagnostic"},
        )
        with urllib.request.urlopen(request, timeout=8) as response:
            egress_ip = response.read(64).decode("ascii", errors="ignore").strip()
        if re.fullmatch(r"[0-9a-fA-F:.]+", egress_ip):
            log.info("IP público de saída do runner (antes do proxy): %s", egress_ip)
        else:
            log.warning("O serviço de diagnóstico retornou um formato de IP inesperado.")
    except Exception as exc:
        log.warning(
            "Não foi possível consultar o IP público de saída do runner: %s",
            str(exc).splitlines()[0],
        )


class ProxyEndpointConnectionError(RuntimeError):
    """Falha ao abrir conexão TCP com o endpoint do proxy GTI."""


async def check_proxy_endpoint(host, port, attempts=12):
    """Aguarda o proxy GTI com janela ampliada para oscilações temporárias de rede."""
    retry_delay = 15
    connect_timeout = 15
    last_error = None

    for attempt in range(1, attempts + 1):
        try:
            set_overall_progress(4, "Conectando ao SVRBR", f"Testando conexão com proxy GTI — tentativa {attempt}/{attempts}")
            log.info(
                "Verificando conexão TCP com o proxy GTI (tentativa %s/%s; timeout %ss).",
                attempt, attempts, connect_timeout
            )
            connection = await asyncio.to_thread(
                socket.create_connection, (host, port), connect_timeout
            )
            connection.close()
            log.info("Conexão TCP com o proxy GTI confirmada; iniciando acesso ao SVRBR.")
            return
        except OSError as exc:
            last_error = exc
            log.warning(
                "Proxy GTI ainda indisponível (tentativa %s/%s): %s",
                attempt, attempts, str(exc).splitlines()[0]
            )
            if attempt < attempts:
                log.info(
                    "Aguardando %s segundos antes de testar novamente o endpoint GTI.",
                    retry_delay
                )
                await asyncio.sleep(retry_delay)

    raise ProxyEndpointConnectionError(
        "O runner do GitHub Actions não conseguiu abrir uma conexão TCP com o endpoint "
        f"do proxy GTI ({host}:{port}) após {attempts} tentativas, durante cerca de "
        f"{attempts * connect_timeout + (attempts - 1) * retry_delay} segundos. "
        "Isso não confirma falha de usuário/senha. Compare o IP público e a região do runner "
        "com os registros do provedor GTI e verifique bloqueios/limites de conexão."
    ) from last_error


async def goto_with_retry(page, url, description, attempts=5):
    """Repete navegações do SVRBR com timeout maior e espera progressiva para falhas de rede/proxy."""
    last_error = None
    delays_ms = (15000, 30000, 45000, 60000)
    for attempt in range(1, attempts + 1):
        try:
            set_overall_progress(PROGRESS_OVERALL["percent"], "Acessando sistema", f"Abrindo {description} — tentativa {attempt}/{attempts}")
            log.info("Abrindo %s (tentativa %s/%s).", description, attempt, attempts)
            # 'commit' evita esperar indefinidamente por recursos secundários do site.
            await page.goto(url, wait_until="commit", timeout=60000)
            try:
                await page.wait_for_load_state("domcontentloaded", timeout=25000)
            except PlaywrightTimeoutError:
                log.warning(
                    "A resposta de %s começou, mas o carregamento DOM demorou; "
                    "seguindo para validar a página.",
                    description
                )
            log.info("Página acessada: %s | URL=%s", description, page.url)
            return
        except (PlaywrightTimeoutError, PlaywrightError) as exc:
            last_error = exc
            error_text = str(exc).splitlines()[0]
            log.warning(
                "Falha de navegação em %s (tentativa %s/%s): %s",
                description, attempt, attempts, error_text
            )
            if attempt < attempts:
                delay = delays_ms[min(attempt - 1, len(delays_ms) - 1)]
                log.info("Aguardando %s segundos antes de tentar novamente.", delay // 1000)
                await asyncio.sleep(delay / 1000)
    raise RuntimeError(
        f"Não foi possível abrir {description} após {attempts} tentativas; "
        "verifique a disponibilidade do SVRBR e a conexão do proxy residencial."
    ) from last_error


async def login_svrbr(page):
    await goto_with_retry(page, LOGIN_URL, "login do SVRBR")
    await page.wait_for_timeout(800)
    log.info("Página de login SVRBR: URL=%s | título=%s", page.url, await page.title())
    input_info = await page.locator("input").evaluate_all(
        """els => els.map(e => ({
            type: e.getAttribute('type'),
            name: e.getAttribute('name'),
            id: e.id,
            placeholder: e.getAttribute('placeholder'),
            visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)
        }))"""
    )
    log.info("Campos encontrados na página SVRBR: %s", json.dumps(input_info, ensure_ascii=False))
    body_preview = (await page.locator("body").inner_text())[:1200]
    log.info("Texto inicial da página SVRBR: %s", body_preview.replace("\n", " | "))
    await fill_first(
        page,
        [
            'input[name="username"]',
            'input[name="usuario"]',
            'input[name="login"]',
            'input[id*="user" i]',
            'input[id*="login" i]',
            'input[placeholder*="usuário" i]',
            'input[type="email"]',
            'input[type="text"]',
        ],
        os.environ["ZIPCAR_USERNAME"],
        "usuário SVRBR",
    )
    await fill_first(
        page,
        [
            'input[name="password"]',
            'input[name="senha"]',
            'input[id*="pass" i]',
            'input[placeholder*="senha" i]',
            'input[type="password"]',
        ],
        os.environ["ZIPCAR_PASSWORD"],
        "senha SVRBR",
    )
    # O SVRBR pode redirecionar após autenticar. Aguarda a navegação iniciada
    # pelo clique, em vez de consultar o DOM durante a troca de documento.
    try:
        async with page.expect_navigation(wait_until="domcontentloaded", timeout=30000):
            await click_text(
                page,
                [r"entrar no sistema", r"^entrar$", r"acessar", r"login"],
                "login SVRBR",
            )
        log.info("Navegação após envio do login SVRBR concluída.")
    except PlaywrightTimeoutError:
        # Algumas versões do painel respondem sem navegação tradicional (SPA/AJAX).
        log.info("O login não iniciou navegação tradicional; verificando a página atual.")
    try:
        await page.wait_for_load_state("load", timeout=20000)
    except PlaywrightTimeoutError:
        log.warning("A página ainda não concluiu todos os recursos após o login; validando a sessão.")
    await page.wait_for_timeout(1000)
    # Não consulta page.title() aqui: durante redirecionamentos tardios o contexto
    # pode ser destruído mesmo depois de DOMContentLoaded.
    log.info("Após envio do login SVRBR: URL=%s", page.url)
    if "login.php" in page.url.lower():
        post_login_text = (await page.locator("body").inner_text())[:1600]
        post_login_inputs = await page.locator("input").evaluate_all(
            """els => els.map(e => ({
                type: e.getAttribute('type'),
                name: e.getAttribute('name'),
                id: e.id,
                visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)
            }))"""
        )
        log.error("O SVRBR permaneceu na tela de login. Texto após envio: %s", post_login_text.replace("\\n", " | "))
        log.error("Campos após envio: %s", json.dumps(post_login_inputs, ensure_ascii=False))
        raise RuntimeError("O SVRBR permaneceu na tela de login. Verifique no log se apareceu mensagem de usuário/senha inválidos; nenhum dado secreto foi registrado.")
    log.info("Login no SVRBR confirmado.")


async def set_date_field(page, name, value, labels, fallback_index):
    selectors = [
        f'input[name="{name}"]',
        f'input[id="{name}"]',
        f'input[name*="{name}" i]',
        f'input[type="date"][name*="{name}" i]',
    ]
    for selector in selectors:
        locator = page.locator(selector).first
        try:
            if await locator.count() and await locator.is_visible():
                await locator.fill(value)
                return
        except Exception:
            pass

    for label in labels:
        try:
            locator = page.get_by_label(re.compile(label, re.I)).first
            if await locator.count() and await locator.is_visible():
                await locator.fill(value)
                return
        except Exception:
            pass

    dates = page.locator('input[type="date"]:visible')
    if await dates.count() > fallback_index:
        await dates.nth(fallback_index).fill(value)
        return
    raise RuntimeError(f"Campo de data '{name}' não encontrado na página de passageiros.")


async def download_passenger_csv(page, start, end, target, progress_key="passengers_current"):
    progress_update(progress_key, "Passageiros — mês atual", 10, "in_progress", "Abrindo relatório no SVRBR")
    await goto_with_retry(page, PASSENGER_URL, "relatório de passageiros")
    progress_update(progress_key, "Passageiros — mês atual", 35, "in_progress", "Aplicando período e filtros")
    await set_date_field(page, "data_inicio", iso(start), [r"data início", r"de", r"data inicial"], 0)
    await set_date_field(page, "data_fim", iso(end), [r"data fim", r"até", r"data final"], 1)
    await click_text(page, [r"aplicar filtros"], "Aplicar filtros (passageiros)")
    await page.wait_for_load_state("domcontentloaded")
    progress_update(progress_key, "Passageiros — mês atual", 70, "in_progress", "Relatório pronto; baixando CSV")
    async with page.expect_download(timeout=60000) as download_info:
        await click_text(page, [r"baixar csv"], "Baixar CSV (passageiros)")
    await (await download_info.value).save_as(target)
    remember_downloaded_file(target)
    progress_update(progress_key, "Passageiros — mês atual", 100, "completed", f"CSV original baixado ({target.stat().st_size} bytes)")


async def download_annual_csv(page, target):
    """Baixa o CSV integral de 365 dias sem interpretar ou modificar seus dados."""
    progress_update("annual_partners", "Desempenho Anual (Sócios)", 10, "in_progress", "Abrindo relatório anual no SVRBR")
    await goto_with_retry(page, ANNUAL_URL, "relatório anual de corridas (Sócios)")
    export_link = page.locator('a[href*="todas.php"][href*="exportar=csv"]').first
    await export_link.wait_for(state="visible", timeout=30000)
    href = await export_link.get_attribute("href")
    if not href or "exportar=csv" not in href or "todas.php" not in href:
        raise RuntimeError("O link de exportação do relatório anual não corresponde ao CSV esperado.")
    progress_update("annual_partners", "Desempenho Anual (Sócios)", 55, "in_progress", "Relatório anual pronto; baixando CSV original")
    async with page.expect_download(timeout=90000) as download_info:
        await export_link.click()
    await (await download_info.value).save_as(target)
    remember_downloaded_file(target)
    with target.open("r", encoding="utf-8-sig", newline="") as source:
        header = source.readline().strip().casefold()
    required_columns = ("data;", "hora;", "situa", "motorista", "passageiro", "km;")
    if not all(column in header for column in required_columns):
        raise RuntimeError("O CSV anual não apresenta o cabeçalho esperado. Envio cancelado.")
    if target.stat().st_size < 100:
        raise RuntimeError("O CSV anual baixado está vazio ou incompleto; envio cancelado.")
    progress_update("annual_partners", "Desempenho Anual (Sócios)", 65, "in_progress", f"CSV anual original baixado e validado ({target.stat().st_size} bytes)")


async def wait_for_driver_table_ready(page, timeout=60000):
    """Aguarda a tabela de motoristas terminar de carregar e estabilizar antes da exportação."""
    table = page.locator("#tabelaRepasses")
    await table.wait_for(state="visible", timeout=timeout)

    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout / 1000
    previous_signature = None
    stable_samples = 0
    last_state = None

    while loop.time() < deadline:
        last_state = await table.evaluate("""table => {
            const rows = Array.from(table.querySelectorAll("tbody tr"));
            const processingSelectors = [
                "#tabelaRepasses_processing",
                "#tabelaRepasses_wrapper .dataTables_processing",
                "#tabelaRepasses_wrapper .dt-processing"
            ];
            const processing = processingSelectors.some(selector => {
                const el = document.querySelector(selector);
                if (!el) return false;
                const style = window.getComputedStyle(el);
                return style.display !== "none" && style.visibility !== "hidden"
                    && (el.offsetWidth > 0 || el.offsetHeight > 0);
            });
            const rowTexts = rows.map(row => (row.innerText || row.textContent || "").trim());
            const hasRealRows = rowTexts.some(text =>
                text && !/^(nenhum registro|no matching records|sem registros)/i.test(text)
            );
            return {
                processing,
                rowCount: rows.length,
                hasRealRows,
                rowTexts
            };
        }""")

        signature = json.dumps({
            "rowCount": last_state["rowCount"],
            "rowTexts": last_state["rowTexts"],
        }, ensure_ascii=False, sort_keys=True)
        if not last_state["processing"] and last_state["hasRealRows"] and signature == previous_signature:
            stable_samples += 1
        else:
            stable_samples = 0

        if stable_samples >= 3:
            log.info(
                "Tabela tabelaRepasses pronta e estável: %s linhas de conteúdo.",
                last_state["rowCount"],
            )
            return

        previous_signature = signature
        await asyncio.sleep(0.5)

    raise RuntimeError(
        "A tabela tabelaRepasses não ficou pronta/estável antes do prazo. "
        f"Último estado: {json.dumps(last_state, ensure_ascii=False)}"
    )


def normalize_export_cell(value):
    """Normaliza apenas espaços para comparar a tabela com o CSV, sem alterar o arquivo."""
    return " ".join(str(value or "").replace("\ufeff", "").split())


async def capture_driver_table_snapshot(page):
    """Captura cabeçalho e todas as linhas da tabela original do SVRBR."""
    snapshot = await page.locator("#tabelaRepasses").evaluate("""table => {
        const headerRow = Array.from(table.querySelectorAll("thead tr")).slice(-1)[0];
        if (!headerRow) throw new Error("Cabeçalho da tabela de motoristas não encontrado.");
        // Captura também colunas ocultas: o CSV do DataTables pode exportar
        // campos que não aparecem visualmente na tabela.
        const headers = Array.from(headerRow.querySelectorAll("th"))
            .map(cell => (cell.innerText || cell.textContent || "").trim());
        const rows = Array.from(table.querySelectorAll("tbody tr"))
            .filter(row => !row.querySelector("td.dataTables_empty"))
            .map(row => Array.from(row.querySelectorAll("td"))
                .map(cell => (cell.innerText || cell.textContent || "").trim()))
            .filter(row => row.some(value => value.trim()));
        return { headers, rows };
    }""")
    headers = [normalize_export_cell(value) for value in snapshot.get("headers", [])]
    rows = [
        [normalize_export_cell(value) for value in row]
        for row in snapshot.get("rows", [])
        if any(normalize_export_cell(value) for value in row)
    ]
    if not headers or not rows:
        raise RuntimeError(
            "A conferência foi bloqueada: a tabela original do SVRBR não apresentou "
            "cabeçalho ou linhas válidas para comparação."
        )
    if any(len(row) != len(headers) for row in rows):
        raise RuntimeError(
            "A conferência foi bloqueada: a quantidade de colunas das linhas da tabela "
            "não corresponde ao cabeçalho do SVRBR."
        )
    return headers, rows


def normalize_driver_header(value):
    """Reconhece somente os dois rótulos alternativos usados pelo exportador SVRBR."""
    header = normalize_export_cell(value).casefold()
    aliases = {
        "gordura. dinheiro/pix": "fat. dinheiro/pix",
        "gordura. cartão": "fat. cartão",
    }
    return aliases.get(header, header)


def verify_driver_csv_matches_table(path, table_snapshot):
    """Compara o CSV baixado com a tabela original; não regrava nem modifica o arquivo."""
    table_headers, table_rows = table_snapshot
    try:
        with Path(path).open("r", encoding="utf-8-sig", newline="") as source:
            csv_rows = [
                [normalize_export_cell(value) for value in row]
                for row in csv.reader(source)
                if row and any(normalize_export_cell(value) for value in row)
            ]
    except (OSError, UnicodeError, csv.Error) as exc:
        raise RuntimeError(
            f"A conferência foi bloqueada: não foi possível ler o CSV original ({type(exc).__name__})."
        ) from exc

    if len(csv_rows) < 2:
        raise RuntimeError("A conferência foi bloqueada: o CSV de motoristas está vazio ou incompleto.")

    csv_headers, csv_data = csv_rows[0], csv_rows[1:]
    normalized_table_headers = [normalize_driver_header(value) for value in table_headers]
    normalized_csv_headers = [normalize_driver_header(value) for value in csv_headers]
    if normalized_csv_headers != normalized_table_headers:
        differences = [
            f"coluna {index + 1}: tabela={table!r} | CSV={exported!r}"
            for index, (table, exported) in enumerate(zip(table_headers, csv_headers))
            if normalize_driver_header(table) != normalize_driver_header(exported)
        ]
        if len(table_headers) != len(csv_headers):
            differences.append(
                f"quantidade de colunas: tabela={len(table_headers)} | CSV={len(csv_headers)}"
            )
        log.error(
            "CONFERÊNCIA REPROVADA: cabeçalhos incompatíveis. %s",
            " ; ".join(differences) or "diferença estrutural não identificada",
        )
        raise RuntimeError(
            "CSV de motoristas bloqueado: os cabeçalhos exportados não correspondem "
            "aos cabeçalhos da tabela original do SVRBR."
        )
    log.info(
        "Cabeçalhos conferidos: 12 colunas; aliases reconhecidos apenas para "
        "'Gordura. Dinheiro/PIX'/'Fat. Dinheiro/PIX' e 'Gordura. Cartão'/'Fat. Cartão'."
    )

    if any(len(row) != len(csv_headers) for row in csv_data):
        raise RuntimeError(
            "CSV de motoristas bloqueado: existe linha com quantidade incorreta de colunas."
        )

    # Ordenar as linhas evita falso alerta caso o navegador/exportador mude apenas a ordenação.
    expected = sorted(tuple(row) for row in table_rows)
    actual = sorted(tuple(row) for row in csv_data)
    if actual != expected:
        expected_set, actual_set = set(expected), set(actual)
        missing_rows = sum(max(0, expected.count(row) - actual.count(row)) for row in expected_set)
        extra_rows = sum(max(0, actual.count(row) - expected.count(row)) for row in actual_set)
        log.error(
            "CONFERÊNCIA REPROVADA: tabela e CSV divergentes. "
            "Linhas na tabela=%s; linhas no CSV=%s; ausentes=%s; extras=%s.",
            len(expected), len(actual), missing_rows, extra_rows,
        )
        raise RuntimeError(
            "CSV de motoristas bloqueado: os registros baixados não correspondem "
            "integralmente às linhas exibidas na tabela original do SVRBR."
        )

    log.info(
        "CONFERÊNCIA APROVADA: CSV original corresponde à tabela do SVRBR "
        "(%s coluna(s), %s motorista(s)/linha(s)).",
        len(csv_headers), len(csv_data),
    )


async def set_driver_report_dates(page, start, end):
    """Preenche e confirma os campos reais de data do relatório de motoristas."""
    expected = {"date1": iso(start), "date2": iso(end)}
    for name, value in expected.items():
        locator = page.locator(f'input[type="date"][name="{name}"]')
        count = await locator.count()
        if count != 1:
            raise RuntimeError(
                f"Esperado exatamente um campo de data '{name}', encontrados: {count}."
            )
        if not await locator.is_visible():
            raise RuntimeError(f"Campo de data '{name}' não está visível.")

        await locator.fill(value)
        actual = await locator.input_value()
        if actual != value:
            raise RuntimeError(
                f"Data '{name}' não foi aplicada corretamente: esperado {value}, "
                f"campo retornou {actual or '(vazio)'}."
            )
        log.info("Campo real %s confirmado: %s", name, actual)

    log.info(
        "Período confirmado nos campos reais do SVRBR: %s até %s.",
        expected["date1"], expected["date2"],
    )


async def download_driver_csv(page, start, end, target, progress_key="drivers_current", progress_label="Motoristas — mês atual"):
    progress_update(progress_key, progress_label, 10, "in_progress", "Abrindo relatório no SVRBR")
    url = f"{DRIVER_URL}?date1={iso(start)}&date2={iso(end)}"
    await goto_with_retry(page, url, "relatório de motoristas")
    await page.wait_for_timeout(500)
    progress_update(progress_key, progress_label, 30, "in_progress", "Preenchendo e conferindo as datas reais")
    await set_driver_report_dates(page, start, end)

    # O botão Gerar precisa concluir uma navegação real do formulário.
    # Sem isso, a tabela antiga poderia continuar visível e parecer "estável".
    try:
        async with page.expect_navigation(
            wait_until="domcontentloaded",
            timeout=30000,
        ) as navigation_info:
            await click_generate_report(page)
    except PlaywrightTimeoutError as exc:
        raise RuntimeError(
            "Relatório de motoristas bloqueado: o botão Gerar foi acionado, "
            "mas o SVRBR não confirmou uma nova navegação. Nenhum CSV será baixado."
        ) from exc

    navigation_response = await navigation_info.value
    if navigation_response is None:
        raise RuntimeError(
            "Relatório de motoristas bloqueado: não foi recebida uma resposta "
            "de navegação do SVRBR após clicar em Gerar."
        )

    request = navigation_response.request
    request_url = urlparse(request.url)
    allowed_report_paths = {
        urlparse(DRIVER_URL).path,
        urlparse(DRIVER_URL).path.removesuffix(".php"),
    }
    if request_url.path not in allowed_report_paths:
        raise RuntimeError(
            "Relatório de motoristas bloqueado: após Gerar, o navegador foi "
            f"direcionado para uma página inesperada ({request_url.path})."
        )

    submitted_dates = parse_qs(request_url.query)
    if request.post_data:
        submitted_dates.update(parse_qs(request.post_data))
    expected_dates = {"date1": iso(start), "date2": iso(end)}
    for field, expected_value in expected_dates.items():
        received_values = submitted_dates.get(field, [])
        if expected_value not in received_values:
            raise RuntimeError(
                "Relatório de motoristas bloqueado: a requisição confirmada pelo "
                f"SVRBR não contém {field}={expected_value}. Recebido: {received_values!r}."
            )

    if navigation_response.status >= 400:
        raise RuntimeError(
            "Relatório de motoristas bloqueado: o SVRBR respondeu com HTTP "
            f"{navigation_response.status} após Gerar."
        )

    log.info(
        "GERAÇÃO CONFIRMADA: SVRBR respondeu HTTP %s para o período %s até %s "
        "(método %s).",
        navigation_response.status, expected_dates["date1"],
        expected_dates["date2"], request.method,
    )
    progress_update(progress_key, progress_label, 55, "in_progress", "Relatório confirmado pelo SVRBR; aguardando tabela")

    # Aguarda também o fim das requisições assíncronas (AJAX/DataTables).
    try:
        await page.wait_for_load_state("networkidle", timeout=20000)
    except PlaywrightTimeoutError:
        log.warning(
            "A página não atingiu networkidle após Gerar; "
            "a prontidão será confirmada diretamente na tabela."
        )

    # Garante que a comparação inclua todas as linhas, não apenas a página visível.
    try:
        await page.evaluate("""() => {
            const table = document.querySelector("#tabelaRepasses");
            const $ = window.jQuery;
            if ($ && $.fn && $.fn.dataTable && $.fn.dataTable.isDataTable(table)) {
                $(table).DataTable().page.len(-1).draw();
            }
        }""")
    except Exception as exc:
        raise RuntimeError(
            "A conferência foi bloqueada: não foi possível preparar todas as linhas "
            "da tabela original do SVRBR."
        ) from exc

    # Não basta o botão CSV aparecer: a tabela precisa estar sem processamento
    # e com o conteúdo estabilizado em leituras consecutivas.
    await wait_for_driver_table_ready(page)
    table_snapshot = await capture_driver_table_snapshot(page)

    # CSV e Excel compartilham a classe; diferencia pelo texto exato do span interno.
    csv_locator = page.locator(
        'button.buttons-csv[aria-controls="tabelaRepasses"]:has(span:text-is("CSV"))'
    )
    try:
        await csv_locator.wait_for(state="visible", timeout=30000)
        if await csv_locator.count() != 1:
            raise RuntimeError(f"Esperado exatamente um botão CSV, encontrados: {await csv_locator.count()}")
    except PlaywrightTimeoutError:
        body_after_generate = (await page.locator("body").inner_text())[:5000]
        log.error("Botão CSV exato da tabela tabelaRepasses não apareceu. URL=%s | título=%s", page.url, await page.title())
        log.error("Texto da página após Gerar: %s", body_after_generate.replace("\\n", " | "))
        raise RuntimeError("O botão CSV da tabela de repasses não apareceu após Gerar.")

    # Exporta somente CSV; não aciona Excel, PDF ou impressão.
    progress_update(progress_key, progress_label, 75, "in_progress", "CSV disponível; iniciando download")
    async with page.expect_download(timeout=60000) as download_info:
        await csv_locator.click()
    await (await download_info.value).save_as(target)
    remember_downloaded_file(target)

    # Regra de segurança: qualquer divergência interrompe a execução antes do painel.
    verify_driver_csv_matches_table(target, table_snapshot)

    progress_update(
        progress_key, progress_label, 100, "completed",
        f"CSV original baixado e conferido ({target.stat().st_size} bytes)",
    )


def is_recoverable_network_error(exc):
    """Reconhece falhas de transporte; não mascara erros de credenciais ou de lógica."""
    if isinstance(exc, ProxyEndpointConnectionError):
        return True

    network_markers = (
        "err_tunnel_connection_failed",
        "err_proxy_connection_failed",
        "err_connection_reset",
        "err_connection_closed",
        "err_connection_refused",
        "err_connection_timed_out",
        "err_timed_out",
        "err_name_not_resolved",
        "proxy server",
        "proxy connection",
        "tunnel connection",
        "connection reset",
        "connection refused",
        "connection aborted",
        "remote end closed connection",
        "http 502",
        "http 503",
        "http 504",
        "bad gateway",
        "service unavailable",
        "gateway timeout",
    )
    pending = [exc]
    seen = set()
    while pending:
        current = pending.pop()
        if current is None or id(current) in seen:
            continue
        seen.add(id(current))
        message = str(current).lower()
        if any(marker in message for marker in network_markers):
            return True
        pending.extend((getattr(current, "__cause__", None), getattr(current, "__context__", None)))
    return False


async def collect_svrbr_reports(
    playwright, proxy_host, proxy_port, run_base,
    previous_start, previous_end, current_start, current_end, passenger_file,
    driver_current_file, driver_previous_file, annual_file,
):
    """Coleta CSVs com uma recuperação completa de navegador em falhas de rede."""
    proxy_server = f"http://{proxy_host}:{proxy_port}"
    proxy_config = {
        "server": proxy_server,
        "username": os.environ["PROXY_USERNAME"],
        "password": os.environ["PROXY_PASSWORD"],
    }
    max_browser_cycles = 2
    last_error = None

    set_overall_progress(2, "Preparando conexão", "Verificando a rede e preparando o acesso ao SVRBR")
    for cycle in range(1, max_browser_cycles + 1):
        browser = None
        try:
            if cycle == 1:
                log_runner_network_context()
            else:
                log.warning(
                    "AUTORRECUPERAÇÃO: iniciando ciclo %s/%s; "
                    "o navegador anterior será substituído.",
                    cycle, max_browser_cycles,
                )
                await asyncio.sleep(20)

            # Revalida o endpoint antes de abrir um navegador novo.
            set_overall_progress(4, "Conectando ao SVRBR", f"Validando proxy GTI — ciclo {cycle}/{max_browser_cycles}")
            await check_proxy_endpoint(proxy_host, proxy_port)
            set_overall_progress(5, "Conectando ao SVRBR", "Proxy GTI conectado; abrindo navegador")
            browser = await playwright.chromium.launch(
                headless=True,
                proxy=proxy_config,
            )
            context = await browser.new_context(accept_downloads=True)
            source_page = await context.new_page()
            set_overall_progress(5, "Acessando o SVRBR", "Fazendo login no sistema de relatórios")
            await login_svrbr(source_page)
            set_overall_progress(7, "Coletando relatórios", "Login no SVRBR confirmado; iniciando relatórios")

            if run_base:
                log.info(
                    "PERÍODO BASE - MOTORISTAS (SUPABASE): %s até %s.",
                    iso(previous_start), iso(previous_end)
                )
                await download_driver_csv(
                    source_page, previous_start, previous_end,
                    driver_previous_file, "drivers_previous",
                    "Motoristas — mês anterior (base)",
                )

            log.info(
                "PERÍODO ATUAL - MOTORISTAS: %s até %s.",
                iso(current_start), iso(current_end)
            )
            await download_driver_csv(
                source_page, current_start, current_end,
                driver_current_file, "drivers_current",
                "Motoristas — mês atual",
            )

            log.info(
                "PERÍODO ATUAL - PASSAGEIROS: %s até %s.",
                iso(current_start), iso(current_end)
            )
            await download_passenger_csv(
                source_page, current_start, current_end,
                passenger_file, "passengers_current",
            )
            try:
                await download_annual_csv(source_page, annual_file)
            except Exception as annual_download_exc:
                annual_message = str(annual_download_exc).splitlines()[0][:220] or annual_download_exc.__class__.__name__
                progress_update(
                    "annual_partners", "Desempenho Anual (Sócios)",
                    PROGRESS_FILES.get("annual_partners", {}).get("percent", 0),
                    "failed", "Falha isolada no download anual: " + annual_message,
                )
                log.exception("Falha isolada ao baixar o CSV anual; as etapas de motoristas e passageiros continuarão.")
            log.info("AUTORRECUPERAÇÃO: coleta dos relatórios concluída no ciclo %s.", cycle)
            return
        except Exception as exc:
            last_error = exc
            if browser:
                try:
                    await browser.close()
                except Exception as close_exc:
                    log.warning("Falha ao fechar navegador durante recuperação: %s", close_exc)

            if cycle >= max_browser_cycles or not is_recoverable_network_error(exc):
                if not is_recoverable_network_error(exc):
                    log.error(
                        "AUTORRECUPERAÇÃO não será acionada: erro não classificado "
                        "como falha de rede. Tipo=%s | detalhe=%s",
                        type(exc).__name__, str(exc).splitlines()[0][:240],
                    )
                raise

            log.warning(
                "AUTORRECUPERAÇÃO: falha de rede identificada no ciclo %s/%s "
                "(%s). O robô vai revalidar o proxy, abrir outro navegador, "
                "refazer o login e repetir somente os downloads.",
                cycle, max_browser_cycles,
                str(exc).splitlines()[0][:240],
            )

    if last_error:
        raise last_error


async def login_panel_supabase(page):
    email = os.environ["SUPABASE_EMAIL"]
    password = os.environ["SUPABASE_PASSWORD"]
    dialog_count = 0

    async def handle_dialog(dialog):
        nonlocal dialog_count
        message = (dialog.message or "").lower()
        if "e-mail de acesso ao supabase" in message or "email de acesso ao supabase" in message:
            await dialog.accept(email)
        elif "senha do supabase" in message:
            await dialog.accept(password)
        else:
            await dialog.dismiss()
            raise RuntimeError("O painel exibiu uma caixa de diálogo inesperada durante o login.")
        dialog_count += 1

    page.on("dialog", handle_dialog)
    page.on("pageerror", lambda error: log.error("Erro JavaScript no painel durante autenticação: %s", str(error)[:300]))
    page.on("console", lambda message: log.error("Console do painel: %s", message.text[:300]) if message.type == "error" else None)
    # O PIN do painel fica no localStorage do navegador. Como o runner é
    # descartável, injeta o segredo antes de carregar o HTML, sem expô-lo em logs.
    pin_json = json.dumps(os.environ["ZIPPE_ADMIN_PIN"])
    await page.add_init_script(
        f"localStorage.setItem('zippe_car_admin_pin_v1', {pin_json});"
    )
    await goto_with_retry(page, PANEL_URL, "painel Zippê Car", attempts=3)
    # Não basta existir uma chave auth-token: aguardamos o próprio painel terminar
    # o login e carregar os módulos administrativos da nuvem.
    try:
        await page.wait_for_function(
            "() => typeof ZippeCloudSync !== 'undefined' && ZippeCloudSync.ready === true",
            timeout=60000,
        )
    except Exception as exc:
        diagnostic = await page.evaluate("""() => ({
          title: document.title,
          url: location.href,
          cloudModule: typeof ZippeCloudSync,
          cloudReady: typeof ZippeCloudSync !== 'undefined' ? ZippeCloudSync.ready : null,
          authKeys: Object.keys(localStorage).filter(key => key.includes('auth-token')),
          body: (document.body?.innerText || '').slice(0, 700)
        })""")
        log.error(
            "Autenticação do painel não foi concluída. prompts=%s; diagnóstico=%s",
            dialog_count, json.dumps(diagnostic, ensure_ascii=False)[:1600],
        )
        raise RuntimeError(
            "O painel não concluiu a autenticação/carregamento dos módulos da nuvem. "
            "Consulte o diagnóstico acima no log do GitHub Actions."
        ) from exc
    if dialog_count < 2:
        log.info("Sessão Supabase já existente ou autenticação recuperada sem prompts.")
    log.info("Autenticação Supabase e carregamento dos módulos confirmados pelo painel.")



async def load_robot_dry_run(page):
    """Lê modo e períodos oficiais no Supabase; ausência ou inconsistência interrompe a execução."""
    result = await page.evaluate("""async () => {
      if (typeof ZippeCloudSync === "undefined") {
        throw new Error("Módulo de sessão da nuvem não está disponível no painel.");
      }
      const session = await ZippeCloudSync.getControlSession();
      if (!session?.access_token) throw new Error("Sessão Supabase ausente ao consultar o modo do robô.");
      const response = await fetch("https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": "sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw",
          "Authorization": "Bearer " + session.access_token
        },
        body: JSON.stringify({ action: "get_settings" })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok || payload.source !== "supabase_cloud") {
        throw new Error(payload.error || "A nuvem não confirmou o modo de execução.");
      }
      if (typeof payload.dry_run !== "boolean") {
        throw new Error("A nuvem não retornou um estado DRY_RUN válido.");
      }
      const periods = payload.settings?.periods;
      const validDate = value => typeof value === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(value)
        && !Number.isNaN(Date.parse(value + "T00:00:00Z"))
        && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
      if (!periods || !validDate(periods.previous?.start) || !validDate(periods.previous?.end)
          || !validDate(periods.current?.start) || !validDate(periods.current?.end)) {
        throw new Error("Os períodos oficiais dos relatórios não estão configurados no Supabase. Configure as quatro datas na Área do Robô.");
      }
      if (periods.previous.start > periods.previous.end || periods.current.start > periods.current.end
          || periods.previous.end >= periods.current.start) {
        throw new Error("Os períodos salvos no Supabase são inválidos ou se sobrepõem. Corrija as datas na Área do Robô.");
      }
      return { dry_run: payload.dry_run, periods, updated_at: payload.updated_at };
    }""")
    if not isinstance(result, dict) or not isinstance(result.get("dry_run"), bool):
        raise RuntimeError("Não foi possível validar o DRY_RUN na nuvem; execução interrompida por segurança.")
    periods = result.get("periods")
    try:
        previous_start = date.fromisoformat(periods["previous"]["start"])
        previous_end = date.fromisoformat(periods["previous"]["end"])
        current_start = date.fromisoformat(periods["current"]["start"])
        current_end = date.fromisoformat(periods["current"]["end"])
    except (TypeError, KeyError, ValueError):
        raise RuntimeError("Os períodos oficiais dos relatórios não estão configurados corretamente no Supabase.")
    if previous_start > previous_end or current_start > current_end or previous_end >= current_start:
        raise RuntimeError("Os períodos salvos no Supabase são inválidos ou se sobrepõem. Nenhum relatório será enviado.")
    # Mantém os períodos oficiais sincronizados automaticamente com o calendário
    # de Brasília: mês anterior completo e mês atual do dia 1 até hoje.
    today_brasilia = datetime.now(TZ).date()
    automatic_current_start = today_brasilia.replace(day=1)
    automatic_previous_end = automatic_current_start - timedelta(days=1)
    automatic_previous_start = automatic_previous_end.replace(day=1)
    automatic_periods = {
        "previous": {
            "start": iso(automatic_previous_start),
            "end": iso(automatic_previous_end),
        },
        "current": {
            "start": iso(automatic_current_start),
            "end": iso(today_brasilia),
        },
    }
    saved_periods = {
        "previous": {
            "start": iso(previous_start),
            "end": iso(previous_end),
        },
        "current": {
            "start": iso(current_start),
            "end": iso(current_end),
        },
    }
    if saved_periods != automatic_periods:
        log.info(
            "Atualizando períodos oficiais no Supabase automaticamente: base %s até %s | atual %s até %s.",
            automatic_periods["previous"]["start"], automatic_periods["previous"]["end"],
            automatic_periods["current"]["start"], automatic_periods["current"]["end"],
        )
        save_result = await page.evaluate("""async (periods) => {
          if (typeof ZippeCloudSync === "undefined") {
            throw new Error("Módulo de sessão da nuvem não está disponível para atualizar os períodos.");
          }
          const session = await ZippeCloudSync.getControlSession();
          if (!session?.access_token) throw new Error("Sessão Supabase ausente ao atualizar os períodos.");
          const response = await fetch("https://vbnonbvymyfygvfxrabd.supabase.co/functions/v1/zippe-robot-control", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "apikey": "sb_publishable_t3Tp2nloMLqcmG2gwnhAuQ_aFC9mLIw",
              "Authorization": "Bearer " + session.access_token
            },
            body: JSON.stringify({ action: "set_periods", periods })
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok || !payload.ok || payload.cloud_saved !== true || payload.verified !== true) {
            throw new Error(payload.error || "O Supabase não confirmou a atualização automática dos períodos.");
          }
          const saved = payload.settings?.periods;
          for (const key of ["previous", "current"]) {
            for (const edge of ["start", "end"]) {
              if (saved?.[key]?.[edge] !== periods[key][edge]) {
                throw new Error("A conferência dos períodos atualizados no Supabase não corresponde ao calendário.");
              }
            }
          }
          return { periods: saved, updated_at: payload.updated_at };
        }""", automatic_periods)
        if not isinstance(save_result, dict) or save_result.get("periods") != automatic_periods:
            raise RuntimeError("O Supabase não confirmou a gravação automática dos períodos. Execução interrompida por segurança.")
        previous_start = automatic_previous_start
        previous_end = automatic_previous_end
        current_start = automatic_current_start
        current_end = today_brasilia
        log.info("Períodos automáticos gravados e relidos do Supabase (atualizado em %s).", save_result.get("updated_at", "data não informada"))
    else:
        log.info("Períodos oficiais já estão atualizados para a data de Brasília (%s).", iso(today_brasilia))

    periods = {
        "previous": (previous_start, previous_end),
        "current": (current_start, current_end),
    }
    dry_run = result["dry_run"]
    log.info(
        "Modo operacional confirmado na nuvem: %s (atualizado em %s).",
        "DRY_RUN ATIVO — somente coleta/validação" if dry_run else "IMPORTAÇÃO REAL AUTORIZADA",
        result.get("updated_at", "data não informada"),
    )
    log.info(
        "PERÍODOS OFICIAIS LIDOS DO SUPABASE: base %s até %s | atual %s até %s.",
        iso(previous_start), iso(previous_end), iso(current_start), iso(current_end),
    )
    return {"dry_run": dry_run, "periods": periods}


async def unlock_panel_admin(page):
    pin = page.locator("#adminPinInput")
    if await pin.count() and await pin.is_visible():
        await pin.fill(os.environ["ZIPPE_ADMIN_PIN"])
        await page.locator("#adminUnlockSubmitBtn").click()
        await page.wait_for_function(
            "() => !document.getElementById('adminUnlockedContent')?.classList.contains('hidden')",
            timeout=15000,
        )
    await page.evaluate("() => { if (typeof switchView === 'function') switchView('admin'); }")
    await page.wait_for_timeout(1000)
    if not await page.locator("#pdfFileInput").count() or not await page.locator("#paxRidesReportFileInput").count() or not await page.locator("#annualCsvFileInput").count():
        raise RuntimeError("Não foi possível liberar o painel administrativo ou localizar os importadores.")
    log.info("Painel Zippê Car autenticado e desbloqueado.")


async def panel_has_previous_base_for_current_month(page, current_period_start):
    """Consulta o histórico persistido no painel para a competência configurada no Supabase."""
    history = await page.evaluate("""() => {
      if (typeof ZippeFleetModule === "undefined" ||
          typeof ZippeFleetModule.getImportHistory !== "function") {
        throw new Error("O painel não disponibilizou o histórico de importações da frota.");
      }
      return ZippeFleetModule.getImportHistory();
    }""")
    if not isinstance(history, list):
        raise RuntimeError("O painel retornou um histórico de importações inválido.")

    month_key = current_month_key(current_period_start)
    for item in history:
        if not isinstance(item, dict) or item.get("period") != "previous":
            continue
        imported_at = item.get("importedAt")
        if not imported_at:
            continue
        try:
            imported_date = datetime.fromisoformat(str(imported_at).replace("Z", "+00:00"))
            if imported_date.tzinfo is None:
                imported_date = imported_date.replace(tzinfo=TZ)
            if imported_date.astimezone(TZ).strftime("%Y-%m") == month_key:
                log.info(
                    "Histórico do painel confirma que a base do mês anterior já foi salva "
                    "neste mês (%s; arquivo=%s; origem=%s).",
                    imported_at, item.get("fileName", "não informado"),
                    item.get("source", "não informada"),
                )
                return True
        except (TypeError, ValueError):
            log.warning("Registro de histórico com data inválida ignorado: %r", imported_at)

    log.info(
        "O histórico do painel não contém uma base do mês anterior salva em %s; "
        "o robô fará a exportação e o primeiro envio.",
        month_key,
    )
    return False


async def load_driver_csv(page, file_path, period):
    """Importa o CSV original no fluxo próprio do painel e aguarda confirmação na nuvem."""
    verify_original_file(file_path)
    await page.locator("#accumulateImportCheckbox").uncheck()
    await page.locator("#rawPdfTextarea").fill("")
    await page.evaluate("() => { window.__zippeCsvImportSource = 'robot'; }")
    await page.locator("#pdfFileInput").set_input_files(str(file_path))
    await page.wait_for_function(
        "() => (document.getElementById('rawPdfTextarea')?.value || '').trim().length > 0",
        timeout=60000,
    )
    await page.wait_for_function(
        r"""() => /\d+\s+motorista/.test(document.getElementById('pdfPreviewCount')?.textContent || '')""",
        timeout=60000,
    )
    preview_count_text = await page.locator("#pdfPreviewCount").inner_text()
    count_match = re.search(r"(\d+)\s+motorista", preview_count_text, re.I)
    if not count_match or int(count_match.group(1)) <= 0:
        raise RuntimeError(
            f"O painel não identificou motoristas no CSV original {file_path.name}. "
            f"Prévia: {preview_count_text!r}. Importação cancelada."
        )

    if period == "previous":
        stage = "Salvando base mensal"
        button_pattern = r"1º salvar como mês anterior"
        description = "Salvar como Mês Anterior (Base)"
        expected_label = "Mês Anterior (Base):"
    elif period == "current":
        stage = "Importando mês atual"
        button_pattern = r"2º importar como mês atual"
        description = "Importar como Mês Atual (Calcular Repasse)"
        expected_label = "Mês Atual (Cálculo de Repasse):"
    else:
        raise ValueError(f"Período de importação inválido: {period!r}")

    set_overall_progress(
        PROGRESS_OVERALL["percent"],
        stage,
        f"Enviando {file_path.name} ao importador do painel",
    )
    await click_text(page, [button_pattern], description)
    await page.wait_for_function(
        """(label) => {
          const text = document.getElementById("toastContainer")?.textContent || "";
          return text.includes(label) && text.includes("Dados confirmados na nuvem.");
        }""",
        arg=expected_label,
        timeout=60000,
    )
    log.info(
        "Importação de %s confirmada na nuvem: %s motorista(s), arquivo original %s.",
        period, int(count_match.group(1)), file_path.name,
    )
    await page.evaluate("() => { delete window.__zippeCsvImportSource; }")


async def load_passenger_csv(page, file_path):
    """Importa o CSV original de corridas na área de passageiros e aguarda o resultado."""
    verify_original_file(file_path)
    await page.locator("#adminSubTabPassengerBonusBtn").click()
    await page.wait_for_timeout(500)
    await page.locator("#paxRidesRawTextarea").fill("")
    await page.locator("#paxRidesReportFileInput").set_input_files(str(file_path))
    await page.wait_for_function(
        "() => (document.getElementById('paxRidesRawTextarea')?.value || '').trim().length > 0",
        timeout=60000,
    )
    await page.wait_for_function(
        "() => !/Carregue um CSV/.test(document.getElementById('paxRidesPreviewList')?.textContent || '')",
        timeout=60000,
    )
    preview_text = await page.locator("#paxRidesPreviewBadge").inner_text()
    log.info("CSV original de passageiros carregado; prévia do painel: %s.", preview_text)

    await page.locator("#toastContainer").evaluate("(el) => el.replaceChildren()")
    await click_text(
        page,
        [r"processar relatório.*creditar pontos"],
        "Processar Relatório & Creditar Pontos",
    )
    await page.wait_for_function(
        """() => {
          const text = document.getElementById("toastContainer")?.textContent || "";
          return (/corrida\\(s\\) processada\\(s\\)/i.test(text) && /dados confirmados na nuvem/i.test(text))
            || /nenhuma corrida nova para pontuar/i.test(text)
            || /corrida\\(s\\) finalizada\\(s\\) registrada\\(s\\)/i.test(text)
            || /nenhuma linha de corrida válida encontrada/i.test(text)
            || /nenhuma corrida elegível encontrada/i.test(text);
        }""",
        timeout=60000,
    )
    result_text = (await page.locator("#toastContainer").inner_text()).strip()
    if re.search(
        r"nenhuma linha de corrida válida encontrada|nenhuma corrida elegível encontrada",
        result_text,
        re.I,
    ):
        raise RuntimeError(
            "O painel não encontrou corridas elegíveis no CSV de passageiros: "
            + result_text[:220]
        )
    if re.search(r"corrida\\(s\\) processada\\(s\\)", result_text, re.I) and not re.search(r"dados confirmados na nuvem", result_text, re.I):
        raise RuntimeError("O painel calculou os pontos, mas não confirmou a gravação do saldo na nuvem.")
    log.info("Processamento do CSV de passageiros confirmado pelo painel e pela nuvem: %s", result_text[:220])


async def load_annual_csv(page, file_path):
    """Entrega o CSV original à área anual; o painel interpreta e calcula tudo."""
    verify_original_file(file_path)
    await page.locator("#adminSubTabAnnualBtn").click()
    await page.wait_for_function(
        "() => !!document.getElementById('annualCsvFileInput') && !!document.getElementById('annualRawTextarea')",
        timeout=30000,
    )
    await page.locator("#annualRawTextarea").fill("")
    await page.locator("#toastContainer").evaluate("(el) => el.replaceChildren()")
    await page.locator("#annualCsvFileInput").set_input_files(str(file_path))
    await page.wait_for_function(
        "() => (document.getElementById('annualRawTextarea')?.value || '').trim().length > 0",
        timeout=90000,
    )
    set_overall_progress(PROGRESS_OVERALL["percent"], "Atualizando Desempenho Anual (Sócios)", "Enviando o CSV original para o painel consolidar as estatísticas")
    await click_text(page, [r"consolidar mês fechado.*atualizar gráfico"], "Consolidar Mês Fechado & Atualizar Gráfico")
    await page.wait_for_function(
        r"""() => {
          const text = document.getElementById("toastContainer")?.textContent || "";
          return /mês\(es\) fechado\(s\) consolidado/i.test(text)
            || /nenhuma data ou mês válido/i.test(text)
            || /erro/i.test(text);
        }""",
        timeout=90000,
    )
    result_text = (await page.locator("#toastContainer").inner_text()).strip()
    if not re.search(r"mês\(es\) fechado\(s\) consolidado", result_text, re.I):
        raise RuntimeError("O painel não confirmou a consolidação do Desempenho Anual (Sócios): " + result_text[:220])
    log.info("Painel confirmou a atualização do Desempenho Anual (Sócios): %s", result_text[:220])


async def main():
    required = (
        "ZIPCAR_USERNAME",
        "ZIPCAR_PASSWORD",
        "ZIPPE_ADMIN_PIN",
        "SUPABASE_EMAIL",
        "SUPABASE_PASSWORD",
        "PROXY_HOST",
        "PROXY_PORT",
        "PROXY_USERNAME",
        "PROXY_PASSWORD",
    )
    missing = [key for key in required if not os.getenv(key)]
    if missing:
        raise RuntimeError("Secrets obrigatórios ausentes: " + ", ".join(missing))

    DOWNLOAD_DIR.mkdir(exist_ok=True)
    passenger_file = DOWNLOAD_DIR / "passageiros.csv"
    annual_file = DOWNLOAD_DIR / "desempenho_anual_socios.csv"
    driver_current_file = DOWNLOAD_DIR / "motoristas_mes_atual.csv"
    driver_previous_file = DOWNLOAD_DIR / "motoristas_mes_anterior.csv"

    browser = None
    panel_browser = None
    try:
        async with async_playwright() as playwright:
            # Primeiro consulta o histórico persistido no painel. Assim a decisão
            # não depende do arquivo local do GitHub runner, que é descartável.
            set_overall_progress(5, "Autenticando no painel", "Consultando o histórico de bases mensais")
            panel_browser = await playwright.chromium.launch(headless=True)
            panel_context = await panel_browser.new_context(accept_downloads=True)
            panel_page = await panel_context.new_page()
            await login_panel_supabase(panel_page)
            robot_settings = await load_robot_dry_run(panel_page)
            dry_run = robot_settings["dry_run"]
            previous_start, previous_end = robot_settings["periods"]["previous"]
            current_start, current_end = robot_settings["periods"]["current"]
            await unlock_panel_admin(panel_page)
            base_ja_salva = await panel_has_previous_base_for_current_month(panel_page, current_start)
            run_base = not base_ja_salva
            initialize_progress(run_base)

            proxy_host = os.environ["PROXY_HOST"]
            proxy_port = int(os.environ["PROXY_PORT"])
            await collect_svrbr_reports(
                playwright, proxy_host, proxy_port, run_base,
                previous_start, previous_end, current_start, current_end, passenger_file,
                driver_current_file, driver_previous_file, annual_file,
            )

            set_overall_progress(82, "Validando relatórios", "CSVs coletados; painel autenticado e pronto")
            if dry_run:
                log.info(
                    "DRY_RUN ativo: arquivos originais baixados e validados; "
                    "nenhuma importação ou crédito será executado."
                )
                for key, label in (
                    ("drivers_previous", "Motoristas — mês anterior (base)"),
                    ("drivers_current", "Motoristas — mês atual"),
                    ("passengers_current", "Passageiros — mês atual"),
                    ("annual_partners", "Desempenho Anual (Sócios)"),
                ):
                    if key in PROGRESS_FILES:
                        progress_update(key, label, 100, "completed", "CSV original validado; DRY_RUN não altera o painel")
                set_overall_progress(100, "Teste concluído", "CSVs originais coletados e validados; painel não alterado")
            else:
                if run_base:
                    set_overall_progress(83, "Enviando base mensal", "Importando o CSV original do mês anterior")
                    await load_driver_csv(panel_page, driver_previous_file, "previous")
                    progress_update(
                        "drivers_previous", "Motoristas — mês anterior (base)",
                        100, "completed", "Base anterior salva e confirmada na nuvem",
                    )
                else:
                    log.info("Base do mês anterior já existe; não será sobrescrita nesta execução.")

                set_overall_progress(88, "Importando motoristas", "Importando o CSV original do mês atual")
                await load_driver_csv(panel_page, driver_current_file, "current")
                progress_update(
                    "drivers_current", "Motoristas — mês atual",
                    100, "completed", "Importação do mês atual confirmada na nuvem",
                )

                set_overall_progress(94, "Processando passageiros", "Enviando o CSV original de corridas à área de passageiros")
                await load_passenger_csv(panel_page, passenger_file)
                progress_update(
                    "passengers_current", "Passageiros — mês atual",
                    100, "completed", "Relatório processado pelo painel; resultado confirmado",
                )

                if annual_file.exists() and PROGRESS_FILES.get("annual_partners", {}).get("status") != "failed":
                    set_overall_progress(97, "Atualizando Desempenho Anual (Sócios)", "Enviando o CSV anual original ao painel")
                    progress_update(
                        "annual_partners", "Desempenho Anual (Sócios)", 70,
                        "in_progress", "CSV original baixado; aguardando envio ao painel",
                    )
                    try:
                        await load_annual_csv(panel_page, annual_file)
                        progress_update(
                            "annual_partners", "Desempenho Anual (Sócios)",
                            100, "completed", "CSV enviado; consolidação e gráficos confirmados pelo painel",
                        )
                    except Exception as annual_exc:
                        annual_message = str(annual_exc).splitlines()[0][:220] or annual_exc.__class__.__name__
                        progress_update(
                            "annual_partners", "Desempenho Anual (Sócios)",
                            PROGRESS_FILES.get("annual_partners", {}).get("percent", 0),
                            "failed", "Falha isolada no envio anual: " + annual_message,
                        )
                        log.exception("Falha isolada na importação anual; motoristas e passageiros já concluídos.")
                else:
                    log.warning("Etapa anual ignorada porque o download do CSV falhou; motoristas e passageiros permanecem concluídos.")

                set_overall_progress(100, "Execução concluída", "Etapas de motoristas e passageiros confirmadas; etapa anual registrada")
                log.info("Execução concluída com sucesso; todos os passos foram confirmados.")
    except Exception as exc:
        error_summary = str(exc).splitlines()[0][:180] or exc.__class__.__name__
        for item in list(PROGRESS_FILES.values()):
            if item.get("status") == "completed":
                continue
            if item.get("status") == "queued":
                message = "Não iniciado: a execução foi interrompida. Causa: " + error_summary
            else:
                message = "Falha: " + error_summary
            progress_update(
                item["key"],
                item["label"],
                item.get("percent", 0) if item.get("status") == "in_progress" else 0,
                "failed",
                message[:220],
            )
        set_overall_progress(PROGRESS_OVERALL["percent"], "Execução com falha", error_summary)
        raise
    finally:
        if panel_browser:
            await panel_browser.close()
        if browser:
            await browser.close()
        shutil.rmtree(DOWNLOAD_DIR, ignore_errors=True)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except PlaywrightTimeoutError:
        log.error("Tempo limite aguardando página, filtro, autenticação ou download.")
        raise
