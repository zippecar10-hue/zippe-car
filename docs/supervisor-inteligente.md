# Supervisor Inteligente Zippê Car

## Objetivo
Acompanhar cada conclusão do workflow Zippê Car - Robô de Relatórios, reunir informações técnicas da execução e produzir uma triagem que ajude a identificar a causa de falhas.

## Funcionamento
1. O evento workflow_run.completed inicia o supervisor quando o robô termina.
2. O supervisor consulta metadados, etapas e logs da execução pela API do GitHub.
3. A triagem local reconhece padrões como timeout de TCP/proxy e interrupção de contexto do Playwright.
4. Se OPENAI_API_KEY estiver configurada, envia à API da OpenAI somente metadados e trechos de erro filtrados para análise em português.
5. O diagnóstico fica no resumo da execução do supervisor, com link para a execução original.

## Configuração necessária para a análise por IA
No repositório GitHub, em Settings → Secrets and variables → Actions → New repository secret, crie:
- Nome: OPENAI_API_KEY
- Valor: uma chave de API da OpenAI criada pelo titular da conta.

Opcionalmente, em Settings → Secrets and variables → Actions → Variables, defina OPENAI_MODEL. O padrão é gpt-4.1-mini.

A API é cobrada separadamente da assinatura do ChatGPT. Não cole a chave em código, issues, commits ou conversas.

## Segurança e limites da primeira versão
- Permissões GitHub somente de leitura: actions: read e contents: read.
- Não altera painel, robot.py, workflows de produção, intervalo, regras de cálculo ou dados.
- Não baixa nem lê CSVs de corridas; coleta somente trechos técnicos dos logs.
- Não inicia novas execuções nem repete importações.
- Não corrige código automaticamente. Entrega diagnóstico e próximos testes para revisão humana.
- Sem a chave de API, a triagem determinística continua funcionando e informa que a análise por IA está pendente.

## Ativação
O workflow é adicionado em uma branch separada. Só começa a fiscalizar automaticamente depois que a alteração for revisada e integrada à branch principal. A primeira validação pode ser feita manualmente no GitHub Actions, sem disparar o workflow de importação.
