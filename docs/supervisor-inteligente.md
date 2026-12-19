# Supervisor Zippê Car — modo gratuito, sem API da OpenAI

## Objetivo
Fiscalizar cada conclusão do workflow do robô, reunir informações técnicas e produzir um diagnóstico inicial sem contratar API de inteligência artificial.

## Funcionamento
1. O evento `workflow_run.completed` inicia o supervisor quando o robô termina.
2. O supervisor consulta metadados, etapas e logs pela API do GitHub.
3. Regras locais identificam padrões como timeout, falha de conexão, respostas HTTP 401/403/429/5xx e interrupções do Playwright.
4. O relatório aparece no resumo da execução do supervisor, com link para a execução original.

## Custo e privacidade
- Não precisa de `OPENAI_API_KEY`, cadastro de cartão ou cobrança da API da OpenAI.
- Não envia logs a serviços externos de IA.
- Usa apenas o `GITHUB_TOKEN` fornecido pelo próprio GitHub Actions para leitura.
- O uso do GitHub Actions continua sujeito aos limites e condições da conta GitHub.

## Segurança e limites
- Permissões somente de leitura: `actions: read` e `contents: read`.
- Não altera painel, `robot.py`, workflows de produção, intervalo, regras de cálculo ou dados.
- Não baixa nem lê CSVs de corridas; coleta somente trechos técnicos dos logs.
- Não inicia novas execuções nem repete importações.
- Não corrige código automaticamente. Entrega diagnóstico e próximos pontos de verificação para revisão humana.
- A análise é baseada em padrões programados; não equivale à interpretação aberta de um modelo de IA e pode não classificar erros novos.

## Ativação
O supervisor está em uma branch separada. Só começa a fiscalizar automaticamente depois de revisado e integrado à branch principal. A validação manual pode ser feita pelo GitHub Actions sem disparar o workflow de importação.
