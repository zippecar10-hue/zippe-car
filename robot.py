import asyncio
import calendar
import logging
import os
import re
import shutil
from datetime import date, timedelta
from pathlib import Path
from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError

BASE_URL = "https://svrbr.xyz"
LOGIN_URL = f"{BASE_URL}/admin/login.php"
PASSENGER_URL = f"{BASE_URL}/admin/encerradas"
DRIVER_URL = f"{BASE_URL}/admin/relatorio_viagens_v2.php"
PANEL_URL = os.getenv("ZIPPE_PANEL_URL", "https://zippecar10-hue.github.io/zippe-car/")
DOWNLOAD_DIR = Path("tmp_reports")
STATE_FILE = Path(".robot_state/processed_base_month.txt")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("zippe-robot")

def iso(d): return d.strftime("%Y-%m-%d")
def current_month_dates():
    today = date.today()
    return date(today.year, today.month, 1), today
def previous_month_dates():
    first = date.today().replace(day=1)
    end = first - timedelta(days=1)
    return date(end.year, end.month, 1), end
def is_first_base_run():
    key = date.today().strftime("%Y-%m")
    return not STATE_FILE.exists() or STATE_FILE.read_text(encoding="utf-8").strip() != key
def mark_base_processed():
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(date.today().strftime("%Y-%m"), encoding="utf-8")

async def fill_first(page, selectors, value, description):
    for selector in selectors:
        loc = page.locator(selector).first
        try:
            if await loc.count() and await loc.is_visible():
                await loc.fill(value)
                log.info("Campo preenchido: %s", description)
                return
        except Exception:
            pass
    raise RuntimeError(f"Campo de {description} não encontrado no SVRBR.")

async def click_text(page, patterns, description):
    for pattern in patterns:
        for loc in (page.get_by_role("button", name=re.compile(pattern, re.I)).first,
                    page.get_by_text(re.compile(pattern, re.I), exact=True).first):
            try:
                if await loc.count() and await loc.is_visible():
                    await loc.click()
                    log.info("Ação executada: %s", description)
                    return
            except Exception:
                pass
    raise RuntimeError(f"Ação '{description}' não encontrada no SVRBR.")

async def login_svrbr(page):
    await page.goto(LOGIN_URL, wait_until="domcontentloaded")
    await fill_first(page, [
        'input[name="username"]','input[name="usuario"]','input[name="login"]',
        'input[id*="user" i]','input[id*="login" i]','input[type="email"]','input[type="text"]'
    ], os.environ["ZIPCAR_USERNAME"], "usuário")
    await fill_first(page, [
        'input[name="password"]','input[name="senha"]','input[id*="pass" i]','input[type="password"]'
    ], os.environ["ZIPCAR_PASSWORD"], "senha")
    await click_text(page, [r"entrar",r"acessar",r"login"], "login")
    await page.wait_for_load_state("domcontentloaded")
    await page.wait_for_timeout(1200)
    if "login.php" in page.url.lower():
        raise RuntimeError("Login no SVRBR não confirmado. Confira os Secrets ZIPCAR_USERNAME e ZIPCAR_PASSWORD.")
    log.info("Login no SVRBR confirmado.")

async def set_date_field(page, name, value, labels):
    for selector in (f'input[name="{name}"]', f'input[id="{name}"]', f'input[name*="{name}" i]'):
        loc = page.locator(selector).first
        try:
            if await loc.count() and await loc.is_visible():
                await loc.fill(value)
                return
        except Exception:
            pass
    for label in labels:
        try:
            loc = page.get_by_label(re.compile(label, re.I)).first
            if await loc.count() and await loc.is_visible():
                await loc.fill(value)
                return
        except Exception:
            pass
    raise RuntimeError(f"Campo de data '{name}' não encontrado.")

async def download_passenger_csv(page, start, end, target):
    await page.goto(PASSENGER_URL, wait_until="domcontentloaded")
    await set_date_field(page, "data_inicio", iso(start), [r"\bDe\b",r"data inicial"])
    await set_date_field(page, "data_fim", iso(end), [r"\bAté\b",r"data final"])
    await click_text(page, [r"aplicar filtros"], "Aplicar filtros (passageiros)")
    await page.wait_for_load_state("domcontentloaded")
    async with page.expect_download(timeout=60000) as info:
        await click_text(page, [r"baixar csv"], "Baixar CSV (passageiros)")
    await (await info.value).save_as(target)
    log.info("CSV de passageiros baixado.")

async def download_driver_csv(page, start, end, target):
    await page.goto(f"{DRIVER_URL}?date1={iso(start)}&date2={iso(end)}", wait_until="domcontentloaded")
    for name, value in (("date1",iso(start)),("date2",iso(end))):
        loc=page.locator(f'input[name="{name}"],input[id="{name}"]').first
        try:
            if await loc.count() and await loc.is_visible(): await loc.fill(value)
        except Exception: pass
    async with page.expect_download(timeout=60000) as info:
        await click_text(page, [r"^gerar$"], "Gerar CSV (motoristas)")
    await (await info.value).save_as(target)
    log.info("CSV de motoristas baixado.")

async def unlock_panel_admin(page):
    await page.goto(PANEL_URL, wait_until="domcontentloaded")
    await page.wait_for_timeout(2500)
    pin=page.locator("#adminPinInput")
    if await pin.count() and await pin.is_visible():
        await pin.fill(os.environ["ZIPPE_ADMIN_PIN"])
        await page.locator("#adminUnlockForm").evaluate("(f)=>f.requestSubmit()")
        await page.wait_for_timeout(800)
    await page.evaluate("()=>{if(typeof switchView==='function')switchView('admin')}")
    await page.wait_for_timeout(700)
    if not await page.locator("#pdfFileInput").count() or not await page.locator("#paxRidesReportFileInput").count():
        raise RuntimeError("Importadores não encontrados; acesso administrativo ao painel não foi liberado.")
    log.info("Painel Zippê Car aberto.")

async def import_driver_csv(page, file_path, period):
    await page.locator("#accumulateImportCheckbox").uncheck()
    await page.locator("#pdfFileInput").set_input_files(str(file_path))
    await page.wait_for_function("()=>(document.getElementById('rawPdfTextarea')?.value||'').length>0",timeout=60000)
    await page.evaluate("(p)=>processParsedReport(p)",period)
    await page.wait_for_timeout(1800)
    log.info("Importação de motoristas concluída: %s.",period)

async def import_passenger_csv(page, file_path):
    await page.locator("#paxRidesReportFileInput").set_input_files(str(file_path))
    await page.wait_for_function("()=>(document.getElementById('paxRidesRawTextarea')?.value||'').length>0",timeout=60000)
    await page.evaluate("()=>processPassengerRidesReport()")
    await page.wait_for_timeout(1800)
    log.info("Processamento de passageiros concluído.")

async def main():
    for key in ("ZIPCAR_USERNAME","ZIPCAR_PASSWORD","ZIPPE_ADMIN_PIN"):
        if not os.getenv(key): raise RuntimeError(f"Secret obrigatório ausente: {key}")
    DOWNLOAD_DIR.mkdir(exist_ok=True)
    run_base=is_first_base_run()
    cur_start,cur_end=current_month_dates()
    pax_file=DOWNLOAD_DIR/"passageiros.csv"
    current_file=DOWNLOAD_DIR/"motoristas_mes_atual.csv"
    previous_file=DOWNLOAD_DIR/"motoristas_mes_anterior.csv"
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        context=await browser.new_context(accept_downloads=True)
        source=await context.new_page()
        await login_svrbr(source)
        if run_base:
            prev_start,prev_end=previous_month_dates()
            await download_driver_csv(source,prev_start,prev_end,previous_file)
        await download_driver_csv(source,cur_start,cur_end,current_file)
        await download_passenger_csv(source,cur_start,cur_end,pax_file)
        panel=await context.new_page()
        await unlock_panel_admin(panel)
        if run_base: await import_driver_csv(panel,previous_file,"previous")
        await import_driver_csv(panel,current_file,"current")
        await import_passenger_csv(panel,pax_file)
        await browser.close()
    if run_base: mark_base_processed()
    log.info("Execução concluída.")

if __name__=="__main__":
    try: asyncio.run(main())
    except PlaywrightTimeoutError:
        log.error("Tempo limite aguardando página, filtro ou download.")
        raise
    finally: shutil.rmtree(DOWNLOAD_DIR,ignore_errors=True)
