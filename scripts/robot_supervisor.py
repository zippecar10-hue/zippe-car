#!/usr/bin/env python3
"""Diagnóstico somente leitura das execuções do robô Zippê Car."""
from __future__ import annotations
import io, json, os, re, sys, urllib.error, urllib.request, zipfile
from datetime import datetime, timezone

REPO = os.getenv("GITHUB_REPOSITORY", "zippecar10-hue/zippe-car")
RUN_ID = os.getenv("SUPERVISED_RUN_ID", "").strip()
GITHUB_TOKEN = os.getenv("GITHUB_TOKEN", "").strip()
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip()
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "").strip() or "gpt-4.1-mini"
API_ROOT = "https://api.github.com"

def request(url, token, accept="application/vnd.github+json", timeout=40):
    req = urllib.request.Request(url, headers={"Accept": accept, "Authorization": f"Bearer {token}", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "zippe-car-supervisor"})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        raw = response.read()
        return raw.decode("utf-8", errors="replace")

def request_bytes(url, token):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "User-Agent": "zippe-car-supervisor"})
    with urllib.request.urlopen(req, timeout=45) as response:
        return response.read()

def request_json(url, token):
    return json.loads(request(url, token))

def mask_sensitive(value):
    patterns = [
        (r"(?i)(authorization\s*:\s*bearer\s+)\S+", r"\1[REDACTED]"),
        (r"(?i)(password|senha|token|secret|api[_-]?key)(\s*[=:]\s*)\S+", r"\1\2[REDACTED]"),
        (r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b", "[CPF REDACTED]"),
        (r"\b\d{2}\s?9?\d{4}-?\d{4}\b", "[PHONE REDACTED]"),
        (r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[EMAIL REDACTED]"),
    ]
    for pattern, replacement in patterns:
        value = re.sub(pattern, replacement, value)
    return value[:1200]

def collect_error_excerpt(log_text):
    keywords = re.compile(r"error|exception|traceback|timed out|timeout|connection refused|connection reset|execution context was destroyed|proxy|http [45]\d\d|não foi possível|falha|erro", re.IGNORECASE)
    lines = []
    for raw in log_text.splitlines():
        if keywords.search(raw):
            cleaned = mask_sensitive(raw.strip())
            if cleaned and cleaned not in lines:
                lines.append(cleaned)
    return lines[-35:]

def get_run(token):
    if RUN_ID:
        return request_json(f"{API_ROOT}/repos/{REPO}/actions/runs/{RUN_ID}", token)
    payload = request_json(f"{API_ROOT}/repos/{REPO}/actions/workflows/robot.yml/runs?per_page=1", token)
    runs = payload.get("workflow_runs", [])
    if not runs:
        raise RuntimeError("Nenhuma execução do workflow robot.yml foi encontrada.")
    return runs[0]

def collect_diagnostics(token, run):
    run_id = run.get("id")
    jobs_payload = request_json(f"{API_ROOT}/repos/{REPO}/actions/runs/{run_id}/jobs?per_page=30", token)
    jobs = jobs_payload.get("jobs", [])
    failed_jobs = [job for job in jobs if job.get("conclusion") == "failure"]
    excerpts = []
    for job in failed_jobs[:3]:
        try:
            raw_log = request_bytes(f"{API_ROOT}/repos/{REPO}/actions/jobs/{job['id']}/logs", token)
            try:
                with zipfile.ZipFile(io.BytesIO(raw_log)) as archive:
                    log_text = "\n".join(
                        archive.read(name).decode("utf-8", errors="replace")
                        for name in archive.namelist() if name.lower().endswith(".txt")
                    )
            except zipfile.BadZipFile:
                log_text = raw_log.decode("utf-8", errors="replace")
            excerpts.extend(collect_error_excerpt(log_text))
        except Exception as exc:
            excerpts.append(f"Não foi possível ler os logs do job {job.get('name', '—')}: {type(exc).__name__}")
    return {
        "run_id": run_id, "run_number": run.get("run_number"),
        "status": run.get("status"), "conclusion": run.get("conclusion"),
        "event": run.get("event"), "created_at": run.get("created_at"),
        "updated_at": run.get("updated_at"), "html_url": run.get("html_url"),
        "jobs": [{"name": j.get("name"), "status": j.get("status"), "conclusion": j.get("conclusion"),
                  "failed_steps": [s.get("name") for s in j.get("steps", []) if s.get("conclusion") == "failure"]}
                 for j in jobs],
        "error_excerpt": excerpts[-35:],
    }

def triage(data):
    if data.get("conclusion") == "success":
        return "A execução terminou com sucesso. Não há falha a corrigir nesta execução; acompanhe duração e etapas nas próximas execuções."
    excerpt = "\n".join(data.get("error_excerpt", [])).lower()
    if any(term in excerpt for term in ("proxy", "timed out", "timeout", "connection refused", "connection reset")):
        return "Indício principal: falha de conectividade/rede ou timeout. Separar teste TCP do proxy GTI de falhas posteriores de navegação; isso não prova erro de usuário/senha."
    if "execution context was destroyed" in excerpt:
        return "Indício principal: navegação/recarregamento interrompeu o contexto do navegador. Investigar sincronização e espera de carregamento no Playwright."
    if not data.get("error_excerpt"):
        return "A execução falhou, mas os trechos técnicos disponíveis não identificam a causa. Consultar logs completos e etapa que falhou antes de propor alteração."
    return "Falha identificada nos logs. A causa precisa ser confirmada cruzando a etapa com a mensagem técnica e execuções anteriores."

def ask_openai(data, baseline):
    instruction = (
        "Você é o supervisor técnico da automação de relatórios Zippê Car. Analise os metadados e trechos de erro sanitizados. "
        "Diferencie fatos de hipóteses; não invente causas. Não recomende trocar o proxy GTI, usar proxy gratuito, rodar em PC local, "
        "alterar credenciais ou desativar verificações. Não altere código nem execute ações. Preserve painel, regras de cálculo, CSVs e dados. "
        "Responda em português brasileiro com: diagnóstico, evidências, hipótese não comprovada, próximo teste seguro e necessidade de intervenção humana. "
        "Se faltarem dados, diga isso.\n\nTriagem automática: " + baseline + "\n\nDados da execução:\n" +
        json.dumps(data, ensure_ascii=False)
    )
    body = json.dumps({"model": OPENAI_MODEL, "input": instruction, "max_output_tokens": 900}).encode("utf-8")
    req = urllib.request.Request("https://api.openai.com/v1/responses", data=body,
        headers={"Authorization": f"Bearer {OPENAI_API_KEY}", "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as response:
        result = json.loads(response.read().decode("utf-8"))
    if result.get("output_text"):
        return result["output_text"].strip()
    parts = [c.get("text", "") for item in result.get("output", []) for c in item.get("content", []) if c.get("type") == "output_text"]
    return "\n".join(parts).strip() or "A API não retornou texto de diagnóstico."

def write_summary(markdown):
    path = os.getenv("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as target:
            target.write(markdown + "\n")
    print(markdown)

def main():
    if not GITHUB_TOKEN:
        raise RuntimeError("GITHUB_TOKEN não está disponível para leitura das execuções.")
    run = get_run(GITHUB_TOKEN)
    data = collect_diagnostics(GITHUB_TOKEN, run)
    baseline = triage(data)
    report = [
        "## Supervisor Inteligente Zippê Car", "",
        f"- Execução analisada: **#{data.get('run_number')}** (ID {data.get('run_id')})",
        f"- Resultado: **{data.get('conclusion') or data.get('status')}**",
        f"- Evento: {data.get('event')}",
        f"- [Abrir execução no GitHub]({data.get('html_url')})", "",
        "### Triagem técnica", baseline,
    ]
    if OPENAI_API_KEY:
        try:
            report.extend(["", "### Análise da inteligência artificial", ask_openai(data, baseline)])
        except urllib.error.HTTPError as exc:
            report.extend(["", "### Análise da inteligência artificial", f"A API retornou HTTP {exc.code}. A triagem automática continua disponível."])
        except Exception as exc:
            report.extend(["", "### Análise da inteligência artificial", f"Análise por IA indisponível ({type(exc).__name__}). A triagem automática continua disponível."])
    else:
        report.extend(["", "### Análise da inteligência artificial",
            "Pendente: configurar o segredo OPENAI_API_KEY nas configurações do repositório. Não envie a chave pelo chat."])
    report.extend(["", "### Limites de segurança",
        "- Acesso somente de leitura às execuções e logs.",
        "- Não altera arquivos, workflows, configurações, CSVs ou dados do painel.",
        "- Não dispara novamente o robô e não executa importações.",
        "- Recomendações são propostas para revisão humana, não correções aplicadas.",
        "", f"<sub>Gerado em {datetime.now(timezone.utc).isoformat()}.</sub>"])
    write_summary("\n".join(report))

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        write_summary("## Supervisor Inteligente Zippê Car\n\nConsulta não concluída: " + type(exc).__name__ + ": " + mask_sensitive(str(exc)))
        sys.exit(1)
