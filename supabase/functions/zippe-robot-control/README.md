# Zippê Car — controle da automação

Esta Edge Function faz a ponte autenticada entre a Área do Robô e o GitHub Actions.

## Comandos
- `{"action":"run_now"}`: solicita execução manual do workflow `robot.yml` na branch `main`.
- `{"action":"pause"}`: desativa o workflow no GitHub Actions.
- `{"action":"resume"}`: reativa o workflow.

**Atenção:** pausar desativa o workflow inteiro, inclusive a execução manual, até a retomada. O cron atual não é alterado.

## Segurança
- Exige JWT válido do Supabase Auth e consulta o usuário com `auth.getUser(token)`.
- Autoriza exclusivamente `zippecar1.0@gmail.com`.
- O token GitHub fica apenas nos secrets da Edge Function.
- O PIN atual do painel é verificado no navegador e não é validação de servidor. Portanto, nesta etapa a autorização efetiva é a sessão Supabase da conta permitida.

## Instalação
No diretório do projeto Supabase:
```bash
supabase secrets set GITHUB_TOKEN=SEU_FINE_GRAINED_TOKEN
supabase functions deploy zippe-robot-control
```
O token GitHub deve ser Fine-grained, limitado ao repositório `zippecar10-hue/zippe-car`, com permissão **Actions: Read and write**. Não colocar token no HTML nem em arquivos públicos.

O ambiente de Edge Functions fornece normalmente `SUPABASE_URL` e `SUPABASE_ANON_KEY`. Se não estiverem presentes, configure esses valores como secrets do projeto.

## Teste
Enviar POST para:
`https://SEU-PROJETO.supabase.co/functions/v1/zippe-robot-control`
com headers `Authorization: Bearer ACCESS_TOKEN_SUPABASE` e `Content-Type: application/json`, e corpo:
`{"action":"run_now"}`.

Troque a ação para `pause` ou `resume` somente em testes controlados.

## Ainda não concluído
- A função não foi implantada no Supabase.
- A interface do painel ainda não chama esta função.
- Manter `DRY_RUN=true` até validar idempotência e obter autorização expressa para importação real.
