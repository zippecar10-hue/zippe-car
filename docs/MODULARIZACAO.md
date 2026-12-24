# Modularização gradual do painel Zippê Car

## Objetivo
Separar fisicamente os domínios do painel sem alterar regras de negócio, nomes de funções, IDs do HTML, chamadas do Supabase ou fluxos de autenticação.

## Carregamento
O painel continua sendo uma página estática, sem bundler ou etapa de compilação. O `index.html` carrega os arquivos clássicos em ordem, de forma síncrona. Essa ordem é intencional: os módulos existentes compartilham contratos globais e precisam ser inicializados antes dos módulos que os consomem.

## Mapa dos arquivos
- `00-cloud-sync.js`: ponte com Supabase.
- `01-core.js`: utilitários compartilhados.
- `02-auth-ui.js`: autenticação, segurança, modais e interface administrativa.
- `03-fleet.js`: frota, relatórios e portal do motorista.
- `04-driver-bonus.js`: bonificação dos motoristas.
- `05-annual-analytics.js`: desempenho anual e demanda.
- `06-passenger-loyalty.js`: fidelidade, pontos e resgates dos passageiros.
- `07-inline-handlers.js`: exposição dos handlers usados pelo HTML.
- `08-navigation.js`: navegação entre áreas e subabas.
- `09-robot-panel.js`: área do robô.
- `10-bootstrap.js`: inicialização e atualização dos portais.
- `../css/base.css`: estilos compartilhados.

## Regras para futuras alterações
1. Alterar somente o arquivo do domínio correspondente, sempre que possível.
2. Se um módulo precisar de outro, consumir apenas as funções públicas expostas pelo objeto do módulo; evitar acessar variáveis internas.
3. Manter IDs HTML e handlers inline existentes até que uma migração específica seja testada.
4. Não alterar o contrato de persistência no Supabase sem migração separada e revisão de compatibilidade.
5. Carregar os scripts na ordem declarada no `index.html`; não usar `async` ou `defer` nesta etapa.
6. Antes de publicar, validar sintaxe de todos os scripts, autenticação, portal do motorista, cadastro/pontos do passageiro, painel administrativo, robô e navegação em desktop e celular.

## Escopo desta etapa
Esta etapa apenas moveu o código existente para arquivos separados e atualizou as referências no HTML. Não houve mudança intencional em regras de negócio, dados, permissões ou esquema do Supabase. A validação de execução no navegador ainda é necessária antes de integrar à branch principal.
