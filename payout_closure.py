import asyncio
import json
import logging
import os
import sys

from playwright.async_api import async_playwright

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("zippe-payout-closure")
PANEL_URL = os.getenv("ZIPPE_PANEL_URL", "https://zippecar10-hue.github.io/zippe-car/")

async def main():
    email = os.environ["SUPABASE_EMAIL"]
    password = os.environ["SUPABASE_PASSWORD"]
    admin_pin = os.environ["ZIPPE_ADMIN_PIN"]

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(timezone_id="America/Sao_Paulo")
        page = await context.new_page()
        page.set_default_timeout(20000)

        async def handle_dialog(dialog):
            message = (dialog.message or "").lower()
            if "e-mail de acesso ao supabase" in message or "email de acesso ao supabase" in message:
                await dialog.accept(email)
            elif "senha do supabase" in message:
                await dialog.accept(password)
            else:
                await dialog.dismiss()
                raise RuntimeError("O painel exibiu uma caixa de diálogo inesperada durante a autenticação.")

        page.on("dialog", handle_dialog)
        pin_json = json.dumps(admin_pin)
        await page.add_init_script(f"localStorage.setItem('zippe_car_admin_pin_v1', {pin_json});")

        try:
            log.info("Abrindo o painel Zippê Car com fuso de Brasília.")
            await page.goto(PANEL_URL, wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_function("() => Object.keys(localStorage).some((key) => key.includes('auth-token'))", timeout=60000)
            await page.wait_for_function("() => window.ZippeCloudSync?.ready === true && window.ZippeFleetModule && typeof window.runScheduledPayoutClosures === 'function'", timeout=90000)

            pin = page.locator("#adminPinInput")
            if await pin.count() and await pin.is_visible():
                await pin.fill(admin_pin)
                await page.locator("#adminUnlockSubmitBtn").click()
                await page.wait_for_function("() => !document.getElementById('adminUnlockedContent')?.classList.contains('hidden')", timeout=20000)

            await page.evaluate("() => { if (typeof switchView === 'function') switchView('admin'); }")
            result = await page.evaluate("() => window.runScheduledPayoutClosures()")
            log.info("Resultado da conferência: %s", json.dumps(result, ensure_ascii=False))
            if result.get("status") == "incomplete":
                raise RuntimeError(f"Fechamento incompleto para {result.get('period')}: {result.get('missingDrivers')} motorista(s) sem registro confirmado.")
            if result.get("status") not in ("saved", "skipped"):
                raise RuntimeError("O painel retornou um status de fechamento inesperado.")
            if result.get("status") == "saved":
                log.info("Fechamento confirmado no Supabase: %s, %s motorista(s).", result.get("kind"), result.get("activeDrivers"))
            else:
                log.info("Fora da janela de fechamento; nenhuma alteração foi feita.")
        finally:
            await context.close()
            await browser.close()

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception:
        log.exception("Falha na automação de fechamento dos repasses.")
        sys.exit(1)
