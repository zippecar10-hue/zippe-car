#!/usr/bin/env python3
"""Fiscalização somente de leitura das execuções do robô Zippê Car, sem API paga."""
from __future__ import annotations
import io
import json
import os
import re
import sys
import urllib.request
import zipfile
from datetime import datetime, timezone

REPO = os.getenv("GITHUB_REPOSITORY", "zippecar10-hue/zippe-car")
RUN_ID = os.getenv("SUPERVISED_RUN_ID", "").strip()
GITHUB_TOKEN = os.getenv("GITHUB_TOKEN", "").strip()
API_ROOT = "https://api.github.com"


def request(url, token, timeout=40):
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {token}",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "zippe-car-supervisor",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read().decode("utf-8", errors="replace")


def request_bytes(url, token):
    req = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {token}", "User-Agent": "zippe-car-supervisor"},
    )
    with urllib.request.urlopen(req, timeout=45) as response:
        return response.read()


def request_json(url, token):
    return json.loads(request(url, token))


def mask_sensitive(value):
    patterns = [
        (r"(?i)(authorization\\s*:\\s*bearer\\s+)\\S+", r"\\1[OCULTO]"),
        (r"(?i)(password|senha|token|secret|api[_-]?key)(\\s*[=:]\\s*)\\S+", r"\\1\\2[OCULTO]"),
        (r"\\b\\d{3}\\.?\\d{3}\\.?\\d{3}-?\\d{2}\\b", "[CPF OCULTO]"),
        (r"\\b\\d{2}\\s?9?\\d{4}-?\\d{4}\\b", "[TELEFONE OCULTO]"),
        (r"[\\w.+-]+@[\\w.-]+\\.[A-Za-z]{2,}", "[EMAIL OCULTO]"),
    ]
    for pattern, replacement in patterns:
        value = re.sub(pattern, replacement, value)
    return value[:1000]


def collect_error_excerpt(log_text):
    keywords = re.compile(
        r"error|exception|traceback|timed out|timeout|connection refused|connection reset|"
        r"execution context was destroyed|proxy|http [45]\\d\\d|não foi possível|falha|erro",
        re.IGNORECASE,
    )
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
    payload = request_json(
        f"{API_ROOT}/repos/{REPO}/actions/workflows/robot.yml/runs?per_page=1", token
    )
    runs = payload.get("workflow_runs", [])
    if not runs:
        raise RuntimeError("Nenhuma execução do workflow robot.yml foi encontrada.")
    return runs[0]


def collect_diagnostics(token, run):
    run_id = run.get("id")
    jobs_payload = request_json(
        f"{API_ROOT}/repos/{REPO}/actions/runs/{run_id}/jobs?per_page=30", token
    )
    jobs = jobs_payload.get("jobs", [])
    failed_jobs = [job for job in jobs if job.get("conclusion") == "failure"]
    excerpts = []
    for job in failed_jobs[:3]:
        try:
            raw_log = request_bytes(
                f"{API_ROOT}/repos/{REPO}/actions/jobs/{job['id']}/logs", token
            )
            try:
                with zipfile.ZipFile(io.BytesIO(raw_log)) as archive:
                    log_text = "\\n".join(
                        archive.read(name).decode("utf-8", errors="replace")
                        for name in archive.namelist()
                        if name.lower().endswith(".txt")
                    )
            except zipfile.BadZipFile:
                log_text = raw_log.decode("utf-8", errors="replace")
            excerpts.extend(collect_error_excerpt(log_text))
        except Exception as exc:
            excerpts.append(
                f"Não foi possível ler os logs do job {job.get('name', '—')}: {type(exc).__name__}"
            )
    return {
        "run_id": run_id,
        "run_number": run.get("run_number"),
        "status": run.get("status"),
        "conclusion": run.get("conclusion"),
        "event": run.get("event"),
        "created_at": run.get("created_at"),
        "updated_at": run.get("updated_at"),
        "html_url": run.get("html_url"),
        "jobs": [
            {
                "name": job.get("name"),
                "status": job.get("status"),
                "conclusion": job.get("conclusion"),
                "failed_steps": [
                    step.get("name")
                    for step in job.get("steps", [])
                    if step.get("conclusion") == "failure"
                ],
            }
            for job in jobs
        ],
        "error_excerpt": excerpts[-35:],
    }


def triage(data):
    conclusion = (data.get("conclusion") or "").lower()
    excerpt = "\\n".join(data.get("error_excerpt", [])).lower()
    if conclusion == "success":
        return (
            "Resultado: execução concluída com sucesso. Nenhuma falha foi identificada "
            "nesta execução; acompanhe duração e etapas nas próximas."
        )
    if any(term in excerpt for term in ("401", "unauthorized", "authentication failed", "login inválido")):
        return (
            "Possível autenticação: os logs indicam resposta 401 ou falha de autenticação. "
            "Conferir a etapa de login e a validade da sessão sem expor credenciais."
        )
    if any(term in excerpt for term in ("403", "forbidden", "access denied")):
        return (
            "Possível bloqueio de acesso: os logs indicam resposta 403 ou acesso negado. "
            "Isso não identifica sozinho se a origem é política do site, sessão ou rede."
        )
    if any(term in excerpt for term in ("429", "rate limit", "too many requests")):
        return (
            "Possível limite de requisições: foi encontrada indicação de HTTP 429. "
            "Verificar frequência e resposta do serviço antes de alterar o agendamento."
        )
    if any(term in excerpt for term in ("proxy", "timed out", "timeout", "connection refused", "connection reset")):
        return (
            "Indício principal: falha de conectividade/rede ou timeout. Separar o teste TCP "
            "do proxy GTI das falhas posteriores de navegação. Isso não prova erro de "
            "usuário/senha nem confirma bloqueio do proxy."
        )
    if "execution context was destroyed" in excerpt or "target closed" in excerpt:
        return (
            "Indício principal: navegação, recarregamento ou fechamento interrompeu o "
            "contexto do navegador. Investigar sincronização e esperas do Playwright."
        )
    if any(term in excerpt for term in ("http 5", "500", "502", "503", "504", "server error")):
        return (
            "Possível instabilidade do servidor remoto: os logs indicam erro HTTP 5xx. "
            "Comparar novas execuções e verificar se o serviço remoto se recupera."
        )
    if not data.get("error_excerpt"):
        return (
            "A execução falhou, mas os trechos técnicos disponíveis não apontam a causa. "
            "Consultar a etapa que falhou e os logs completos antes de propor mudanças."
        )
    return (
        "Falha encontrada nos logs, mas a causa ainda não está classificada. "
        "Cruzar a mensagem técnica com a etapa que falhou e com execuções anteriores."
    )


def write_summary(markdown):
    summary_path = os.getenv("GITHUB_STEP_SUMMARY")
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as target:
            target.write(markdown + "\\n")
    print(markdown)


def main():
    if not GITHUB_TOKEN:
        raise RuntimeError("GITHUB_TOKEN não está disponível para leitura das execuções.")
    run = get_run(GITHUB_TOKEN)
    data = collect_diagnostics(GITHUB_TOKEN, run)
    report = [
        "## Supervisor Zippê Car — análise automática sem API paga",
        "",
        f"- Execução analisada: **#{data.get('run_number')}** (ID {data.get('run_id')})",
        f"- Resultado: **{data.get('conclusion') or data.get('status')}**",
        f"- Evento: **{data.get('event')}**",
        f"- [Abrir execução original no GitHub]({data.get('html_url')})",
        "",
        "### Diagnóstico por regras técnicas",
        triage(data),
        "",
        "### Etapas com falha",
    ]
    failed_steps = [
        f"- {job.get('name')}: {', '.join(job.get('failed_steps') or []) or 'falha no job'}"
        for job in data.get("jobs", [])
        if job.get("conclusion") == "failure"
    ]
    report.extend(failed_steps or ["- Nenhuma etapa marcada como falha."])
    report.extend(["", "### Trechos técnicos filtrados"])
    report.extend([f"- {line}" for line in data.get("error_excerpt", [])] or ["- Nenhum trecho de erro encontrado."])
    report.extend(
        [
            "",
            "### Limites de segurança",
            "- Usa somente a API do GitHub para consultar metadados e logs; não usa API da OpenAI.",
            "- Não envia logs a serviços externos de inteligência artificial.",
            "- Não altera arquivos, workflows, configurações, CSVs ou dados do painel.",
            "- Não dispara novamente o robô e não executa importações.",
            "- O diagnóstico é uma triagem por padrões; hipóteses precisam de confirmação humana.",
            "",
            f"<sub>Relatório gerado em {datetime.now(timezone.utc).isoformat()}.</sub>",
        ]
    )
    write_summary("\\n".join(report))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        write_summary(
            "## Supervisor Zippê Car\\n\\nConsulta não concluída: "
            + type(exc).__name__
            + ": "
            + mask_sensitive(str(exc))
        )
        sys.exit(1)
