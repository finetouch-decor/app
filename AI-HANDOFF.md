# AI Handoff Log — Fine Touch ERP

Este arquivo existe porque o Fabinho usa mais de um assistente de IA (Claude e ChatGPT) com acesso de escrita ao mesmo GitHub, Supabase, Vercel e Lovable deste projeto. Nao ha comunicacao direta entre os assistentes — este arquivo e o unico ponto de encontro entre eles.

## Regras basicas

1. **Antes de comecar qualquer tarefa**, leia as ultimas entradas abaixo (as mais recentes ficam no topo) pra saber se o outro assistente esta com algo "EM ANDAMENTO" que possa colidir com o que voce vai fazer (mesmo arquivo .html, mesma tabela do Supabase, mesma migration).
2. **Se algo estiver marcado EM ANDAMENTO** por outro assistente num arquivo/tabela que voce precisa mexer, avise o Fabinho antes de prosseguir em vez de editar por cima.
3. **Ao terminar uma tarefa**, adicione uma entrada nova no topo da lista com: data/hora, assistente, o que foi feito, quais arquivos/tabelas foram tocados, e status final.
4. Commits no GitHub e mudancas no Supabase ja ficam no historico de cada ferramenta — este log e um resumo em linguagem simples pro outro assistente (e pro Fabinho) entender rapido o que mudou e por que, sem precisar reconstruir o raciocinio a partir do diff bruto.


### 2026-12-21 — Grok — Painel semanal de estatísticas do blog
Status: CODIGO PRONTO. O SQL `db/blog-weekly-stats.sql` PRECISA SER APLICADO no Supabase pelo operador. Sem a tabela, Marketing > Blog mostra o estado vazio e o resto da pagina continua.
Arquivos/tabelas: db/blog-weekly-stats.sql (novo, NAO aplicado), blog-weekly-stats.js (novo), marketing.html (aba Blog), test/blog-weekly-stats.test.js (novo), INFRAESTRUTURA.md, AI-HANDOFF.md. Tabela nova: public.blog_weekly_stats. Nao mexi em invoices.html, invoice-print.html, api/blog-reminder.js, api/gmb-setup.js, api/gsc-report.js, vercel.json nem api/send-sms.js.
Resumo: Toda segunda o assistente de SEO gera o resumo da semana. O operador grava uma linha em blog_weekly_stats (week_start = segunda-feira, unico). A aba Marketing > Blog le com a sessao do usuario; so equipe aprovada ve (init da pagina + RLS is_approved_user, SELECT). Mostra totais da ultima semana, tabela por post, principais consultas e a tendencia de cliques 7d das semanas anteriores. Sem linhas, ou se a tabela ainda nao existir, o texto e: "As estatísticas do blog chegam toda segunda-feira."
JSON para o operador inserir:
- totals: { posts_published, clicks_7d, impressions_7d, ctr_7d, position_7d, clicks_28d, impressions_28d, ctr_28d, position_28d, leads_from_blog }
- posts: [{ title, url, content_queue_id?, clicks_7d, impressions_7d, ctr_7d, position_7d, clicks_28d, impressions_28d }]
- top_queries: [{ query, clicks, impressions, position }]
- notes: texto livre. source padrao 'SEO FineTouch'. ctr_* em percentual (3.5 = 3,5%); se vier entre 0 e 1 a tela trata como fracao.
Exemplo de INSERT e ON CONFLICT (week_start) estao nos comentarios de db/blog-weekly-stats.sql. RLS: SELECT authenticated + is_approved_user(); escrita so service_role / SQL do operador; anon sem acesso.
Teste: node --test test/*.test.js — 62 ok. Cobre SQL idempotente/RLS/JSON, estado vazio, tabela ausente, render com XSS escapado, e a leitura com sessao na aba Blog. Playwright 390px e desktop com Supabase simulado: estado vazio sem a tabela, painel com dados, visitante vai para o login. SQL nao foi aplicado.
Outro trabalho em paralelo: o PR de auth dos endpoints ja entrou na main; este diff nao toca esses arquivos.

### 2026-12-21 — Grok — Proteger /api/blog-reminder, /api/gmb-setup e /api/gsc-report
Status: CONCLUIDO (PR #22 mergeado, commit c2a3760; deploy de producao OK). Nenhum SQL. Nenhuma tabela. Os tres endpoints em producao respondem 401 sem sessao.
Arquivos: api/blog-reminder.js, api/gmb-setup.js, api/gsc-report.js, lib/session-auth.js (helpers de cron + sessao), test/open-endpoints-auth.test.js (novo), test/receipt-capture.test.js (o lembrete de blog agora envia sessao), INFRAESTRUTURA.md, AI-HANDOFF.md. Nao mexi em marketing.html, vercel.json, invoices.html, invoice-print.html nem api/send-sms.js.
Resumo: Os tres endpoints respondiam sem sessao. Agora pedido anonimo recebe 401 JSON. /api/blog-reminder e /api/gsc-report aceitam usuario aprovado (mesmo criterio de lib/session-auth.js) ou Authorization: Bearer CRON_SECRET. /api/gmb-setup aceita admin aprovado ou o mesmo CRON_SECRET, porque lista contas do Google Business. Nenhuma pagina do ERP chama esses tres hoje: a aba Marketing atualiza o Search Console por /api/marketing-sync. Nenhum dos tres esta no cron do vercel.json. CRON_SECRET ja era lido em lib/google-sync.js e lib/gmail-intake.js. Chamada manual antiga pelo navegador, sem o header da sessao, passa a receber 401.
Teste: node --test test/*.test.js — 57 ok (Supabase e Google simulados). Cobre 401 anonimo, sucesso com sessao valida, admin no gmb-setup, cron com CRON_SECRET, e Bearer qualquer com CRON_SECRET ausente ainda 401.
Outro trabalho em paralelo: painel de estatisticas do blog (marketing.html / API nova / talvez vercel.json) — este diff nao toca esses arquivos.

### 2026-12-17 — Claude — Home Care: Tabela de preços central (FT-019) + tabela comercial nova
- Nova tela `/homecare-prices` (`homecare-prices.html`, item "💲 Tabela de preços" na seção Home Care do menu): abas Residencial, Comercial e "PDF e geral" (rodapé do PDF). Salva no Supabase em `homecare_settings` (id `pricing`, jsonb), vale para todos os aparelhos. SQL em `db/ft019-homecare-pricing.sql` (precisa estar aplicado; sem ele a tela mostra aviso e as cotações usam a tabela padrão).
- Tabela padrão e lista de campos em `homecare-pricing.js` (`window.HC_PRICING`), usado pela Cotação e pela Tabela de preços. A aba ⚙ da Cotação virou "Ajustes" (link para a tabela + logo); os preços não ficam mais no aparelho.
- Comercial (regra do Fabinho): fora $0,30/sq ft; dentro+fora $0,50/sq ft (total); porta +$6; acesso elevado +30%; avulso +30% com mínimo $120; planos Mensal 0% / Quinzenal 20% / Semanal 10%; mínimo aplicado DEPOIS do desconto, por tipo de atendimento (rota $65/$85, deslocamento exclusivo $75/$95; exterior / interior+exterior). Sem acréscimo na 1ª limpeza do contrato. Extras com valor editável por cliente na cotação (`S.cxp`). Propostas antigas reabertas mantêm a regra antiga (preço travado sem `v:2`).
- Stripe (cobrança mensal recorrente) ainda não integrado: etapa futura.

### 2026-12-17 — Claude — Home Care residencial: entrada de $200 + saldo do ano em 11x
Status: CONCLUIDO (regra do Fabinho). Nenhum SQL.
Arquivos: homecare-quotes.html, lib/calendar-sync.js (so a linha "Plano" do evento), test/homecare-calendar.test.js (+1 teste).
Regra (so residencial): valor do ano do plano = preco por visita x visitas no ano; 1a cobranca = entrada ($200, ou o valor do ano se for menor); saldo do ano dividido em 11 parcelas mensais. Entrada e numero de parcelas editaveis em Precos > Residencial. Extras da 1a visita somam na 1a cobranca ("Total da 1a cobranca"). Preco por visita residencial agora arredondado em dolar inteiro (para o ano bater: 4 x $210 = $840). Tela da proposta, PDF, mensagem do aceite e evento da agenda mostram "entrada $200 + 11x $58,18". O card do CRM guarda quote.billing {entry, installments, installment}; price_month continua sendo a media do ano (para a receita recorrente). Comercial sem mudanca.
Teste: node --test 45 ok. Playwright: casa exemplo, Trimestral $210/visita -> $840/ano -> $200 + 11x $58,18; com calhas $149 -> 1a cobranca $349; PDF 1 pagina.

### 2026-12-17 — Claude — Home Care: tabela de precos residencial definida pelo Fabinho
Status: CONCLUIDO. Nenhum SQL. So homecare-quotes.html (C0.res).
Valores (precos-base da 1a limpeza, sem desconto de plano): janela so fora $7; dentro e fora $11; picture window $18; porta de correr $15; 2o andar +25%; French window +$4; tela $3; trilho/parapeito $4 por janela; coating $3 por vidro; agua dura $8 por vidro; minimo avulso $150; calhas 1 andar $149 / 2 andares $199; painel solar $9 por placa, minimo $149; pressure wash garagem $149 e patio/lanai $149; soft wash 1 andar $349 / 2 andares $449.
Como os precos ficam salvos em cada aparelho (localStorage), entrou uma migracao (resPriceVer 2): na primeira abertura troca so esses precos residenciais; descontos dos planos, beneficios, condicoes, tabela comercial e propostas ja salvas (S.lock) nao mudam. Edicoes feitas depois em Precos continuam valendo.
Teste: Playwright com precos antigos salvos -> tabela nova aplicada, comercial/beneficios/descontos mantidos, edicao posterior mantida.

### 2026-12-17 — Claude — Home Care na mesma escala do ERP
Status: CONCLUIDO (pedido do Fabinho: fonte da Home Care maior que o resto). Nenhum SQL.
Arquivos: homecare-quotes.html, homecare-crm.html, homecare-proposals.html (so CSS). Telas internas com zoom .8 (Cotacoes: cabecalho, Cliente, Servicos, Precos; CRM e Propostas: pagina e ficha). A aba Proposta (tela do cliente no iPad) e o PDF continuam no tamanho cheio. Menu lateral dessas paginas com line-height normal, igual ao Dashboard (antes herdava 1.5 da Home Care e ficava mais espacado).

### 2026-12-17 — Claude — Home Care: tela Propostas + proposta salva ao gerar o PDF
Status: CONCLUIDO (pedido do Fabinho). Nenhum SQL (usa homecare_clients).
Arquivos: homecare-proposals.html (novo, rota /homecare-proposals), homecare-quotes.html, homecare-crm.html (botoes "PDF da proposta" e "Abrir na Cotacao" na ficha), vercel.json (rewrite), menu lateral (item "Propostas" depois de Cotacoes, 23 paginas), INFRAESTRUTURA.md.
Resumo: Gerar o PDF em Cotacoes salva/atualiza a proposta em homecare_clients com stage proposal (aparece no CRM em "Proposta enviada"). No aceite, o mesmo registro vira approved (nao duplica). /homecare-quotes?id=X reabre a proposta com os precos guardados nela (S.lock, para o PDF sair igual ao enviado); &pdf=1 abre direto o PDF; ?new=1 comeca uma nova. Tela Propostas: abre sempre em Aceitas (ajuste pedido pelo Fabinho); filtros Aceitas / Em aberto / Todas, busca, totais, e por proposta: PDF, Abrir, CRM, marcar como Perdida (stage lost).
Teste: node --test 44 ok. Playwright com banco simulado: PDF salva como proposal; aparece na lista Em aberto ($180/mes); reabrir pelo link do PDF abre o documento certo; aceitar atualiza o mesmo registro para approved; a ficha do CRM tem o link do PDF. Sem erro.

### 2026-12-17 — Claude — Home Care: PDF da proposta para o cliente
Status: CONCLUIDO (pedido do Fabinho). So homecare-quotes.html. Nenhum SQL.
Resumo: Na aba Proposta, botao "PDF para o cliente" abre a previa do documento (mesmo metodo das propostas da Decor: window.print e Salvar como PDF; tamanho Carta, 1 pagina). Conteudo no idioma escolhido (EN/PT): logo da Home Care, data, Preparada para (local, endereco, contato), escopo (comercial: tabela de vidros com medidas, quantidade, lados e area; residencial: janelas e servicos de toda visita), os 3 planos com preco por visita, por mes, por ano, economia, beneficios, Escolhido e Recomendado, preco avulso, extras da 1a visita, condicoes e linha de assinatura (ou "Aceita por" se ja aceita). Nome do arquivo comeca pelo cliente: "<Cliente> - Home Care Proposal". Rodape configuravel em Precos > Rodape do PDF (vazio por padrao; contatos da empresa so entram quando o Fabinho preencher).
Teste: Playwright, PDF Carta comercial e residencial com 1 pagina cada, sem erro. Ajuste: na tabela de extras, "Total dos extras (cobrado uma vez)" e "Total da 1a visita (visita do plano + extras)".

### 2026-12-17 — Claude — Vercel sem comentarios no GitHub
Status: CONCLUIDO. vercel.json: "github": { "silent": true }. O robo da Vercel parou de comentar em cada PR/commit, o que gerava e-mail do GitHub para o Fabinho a cada alteracao (pedido dele). Deploy continua igual.

### 2026-12-17 — Claude — Corrige menu da tela Cotacoes (Home Care)
Status: CONCLUIDO. So homecare-quotes.html: faltavam os itens CRM e Agenda da secao Home Care no menu dessa pagina (a insercao anterior pulou a pagina porque o botao "Abrir no CRM" ja tinha href="/homecare-crm"). Conferido: todas as paginas com menu tem Cotacoes, CRM e Agenda na secao Home Care.

### 2026-12-17 — Claude — Home Care: link da Agenda no menu (FT-018, ajuste)
Status: CONCLUIDO (pedido do Fabinho). Nenhum SQL.
Arquivos: so o menu lateral das paginas com a secao Home Care (1 linha "Agenda" -> /agenda?hc=1, depois de CRM). Abre a mesma Agenda (projects.html); o ?hc=1 so evita que markAgendaNav destaque este link junto com o Agenda de Execucao. Nada mudou na logica. Junto: a Agenda abre sempre no Mes (agendaMode inicial 'month' em projects.html); o botao Semana continua.

### 2026-12-17 — Claude — CRM da Home Care + aceite gera card + visita na Agenda (FT-018)
Status: CONCLUIDO. PR #10 no ar; db/ft018-homecare-crm.sql aplicado no Supabase (migration ft018_homecare_crm) e conferido: 2 tabelas, bucket privado, 6 politicas.
Arquivos: ver FT-018 no AI-TASKS.md.
Resumo:
- Banco (db/ft018-homecare-crm.sql, idempotente): homecare_clients (um card por cliente; etapas lead, proposal, approved, active, paused, lost; plano e precos; proposta aceita inteira em quote jsonb com service_lines; foto em facade_photo_path; best_days, best_time_from/to, access_notes) e homecare_visits (first/cleaning/visit; scheduled/done/canceled; mesmas colunas de sync do Google que project_appointments). RLS so equipe aprovada (is_approved_user). Bucket privado homecare-photos, path {client_id}/facade-{timestamp}.jpg, politicas so para aprovados. Conferi antes: is_approved_user existe; tabelas e bucket ainda nao existiam.
- Cotacoes (/homecare-quotes): no aceite cria o card (etapa Aprovado). Aparece o painel "Depois do aceite" (PT, para o Fabinho): contato, foto da fachada (camera do iPad, reduzida para 1600 px JPEG), dias, horario, acesso, data/hora/duracao da 1a limpeza. Salvar sobe a foto, atualiza o card, cria a visita (kind first) e chama calendar-hc-push.
- Servidor (lib/calendar-sync.js): tarefas novas calendar-hc-push e calendar-hc-remove na mesma rota /api/marketing-sync (sem funcao nova na Vercel). Mesma conta OAuth e mesma agenda (contact@ ou GOOGLE_JOBS_CALENDAR_ID). Evento: "Home Care · 1a limpeza · Nome", local = endereco, descricao com tipo, contato, plano e precos, melhores dias/horario, acesso, linhas do servico, extras (so na 1a limpeza), observacao e link para a ficha no CRM (onde esta a foto). Nada mudou nas tarefas das obras.
- CRM (/homecare-crm): quadro por etapa e lista, busca, filtro residencial/comercial, numeros (ativos, receita mensal recorrente de aprovados+ativos, aguardando 1a limpeza, visitas em 7 dias). Ficha: foto (URL assinada), dados editaveis, plano e proposta, visitas (agendar com data sugerida pelo plano, marcar feita -> etapa Ativo, reenviar ao Google, remover = tira do Google e apaga), excluir cliente (tira as visitas do Google antes). Abre direto por ?id=.
- Agenda (/agenda em projects.html): carrega homecare_visits e mostra as limpezas na semana e no mes em aqua; clicar abre a ficha no CRM. Obras, blog e sincronizacao das obras nao mudaram.
Teste: node --test test/*.test.js: 44 passaram (38 antigos + 6 novos em test/homecare-calendar.test.js: corpo do evento com todas as informacoes, extras so na 1a limpeza, criar, atualizar sem duplicar, remover, aviso de tabela faltando). Playwright 1180x820 com Supabase e /api simulados: aceite -> card Aprovado com plano Quinzenal $83/visita $180/mes; foto, Seg/Qua 07:00-09:00, acesso, 1a limpeza 21/12 07:00 (12:00Z) por 1h30 -> visita criada e calendar-hc-push chamado; CRM mostra o card e os numeros; agendar a proxima pela ficha funciona; a Agenda mostra "Home Care · 1a limpeza · Plant Street Bistro" na segunda 21/12. Sem erro de script. Nao testei com o Supabase e o Google reais (depende do SQL).

### 2026-12-16 — Claude — Cotacoes Home Care: residencial + comercial, regra dos planos (FT-017, ajuste)
Status: CONCLUIDO (PR #9 mergeado e no ar). Nenhum SQL. Nada no banco.
Arquivos: homecare-quotes.html (so esta pagina). Menu e vercel.json nao mudaram.
Resumo: Primeira escolha da tela agora e Residencial x Comercial, cada um com regra propria. Comercial: medidas em polegadas como antes; o Mensal e o preco cheio por visita (minimo $65 aplicado ANTES do desconto, o que corrige o bug de os 3 planos darem $65 iguais); Quinzenal tem o maior desconto (20%) e aparece como Melhor custo-beneficio; Semanal 10%; avulso = mensal +30% (min $120); extras avulsos: calcada, letreiro, toldo, agua dura. Residencial: contagem de janelas (comuns, no 2o andar, grandes, portas de correr, com grade, lados), em toda visita (telas, trilhos, coating, agua dura) e extras avulsos na 1a visita (calhas, paineis solares, pressure wash garagem e patio, soft wash). Planos Semestral / Trimestral (Melhor custo-beneficio) / Mensal com os mesmos $ de desconto e beneficios do site da Home Care (src/lib/membership-plans.ts no Lovable: $50/$100/$150, coating, agua dura gratis, prioridade). Precos residenciais sao estimativas a partir da media de Orlando. Chave do localStorage mudou para fthc_field_v2 (a v1 fica ignorada).
Teste: Playwright 1180x820 com Supabase bloqueado. Comercial exemplo: semanal $94, quinzenal $83, mensal $104; servico pequeno (1 porta): $59 / $52 / $65. Residencial exemplo: $200 / $150 / $100 por visita, extras na 1a visita. Sem erro de script.

### 2026-12-16 — Claude — Home Care no menu + tela de Cotacoes (FT-017)
Status: CONCLUIDO (PR #8 mergeado; deploy de producao OK na Vercel). Nenhum SQL. Nada no banco.
Arquivos: homecare-quotes.html (novo), vercel.json (rewrite /homecare-quotes), AI-TASKS.md, e no menu lateral das 20 paginas com menu: uma divisoria + titulo "Home Care" (cor aqua #00aec4, estilo inline, sem mexer no CSS de cada pagina) e o item "Cotações" (/homecare-quotes), logo depois de Pendências/Melhorias e antes de Admin. Nao mexi em logica, API, convite, SMS, numeracao, agenda nem Google.
Resumo: A Home Care e uma marca separada da Fine Touch Decor; a secao do menu e o comeco do perfil dela no ERP (depois: CRM e Financeiro da Home Care). A tela Cotacoes tem 4 abas: Local (dados do estabelecimento e do dono), Medidas (vidros com largura x altura em polegadas, quantidade, lados e acesso, com atalhos), Proposta (tela para o cliente, EN/PT, logo e cores da Home Care, botoes Semanal/Quinzenal/Mensal com preco por visita, economia sobre o avulso, contrato mensal e anual, beneficios, condicoes e aceite com nome; botao Tela cheia esconde o menu) e Precos (preco por pe2, adicional por porta, multiplicador de escada, minimos, descontos, beneficios e condicoes editaveis). Usa a mesma checagem de sessao/perfil aprovado das outras paginas.
Fase 1: tudo fica salvo no proprio aparelho (localStorage, chave fthc_field_v1); o aceite gera um resumo para copiar. Precos, beneficios e condicoes sao de exemplo e o Fabinho vai ajustar. A logo da Home Care e uma recriacao em SVG (o PNG original esta no projeto Lovable do site); a aba Precos permite escolher o arquivo original.
Teste: Playwright com Supabase bloqueado, 1180x820 e 820x1180 (iPad deitado e em pe): as 4 abas abrem, a proposta calcula (exemplo: 11 vidros, 279 pes2, quinzenal $88/visita, $192/mes), sem rolagem lateral. node --check no script. Nao testei logado no ERP.
Proximo passo sugerido: tabela homecare_proposals no Supabase (com RLS da equipe aprovada) para guardar local, medidas, plano e aceite, e trocar o localStorage por ela.

### 2026-12-15 — Grok — Remocao do Telegram
Status: CONCLUIDO no codigo. Nenhum SQL. Nenhuma linha apagada. O dono autorizou assumir os arquivos que estavam com Claude.
Arquivos: api/telegram.js (apagado), api/receipt-capture.js (novo), api/blog-reminder.js, capture.html, login.html, users.html, lib/google-sync.js, lib/session-auth.js (so um comentario), vercel.json, marketing.html, projects.html (so um comentario), financial2.html (so a frase de aviso), INFRAESTRUTURA.md, test/receipt-capture.test.js, AI-TASKS.md. Nao mexi em invoices.html, invoice-print.html, api/send-sms.js, proposals.html, proposal-bundles.html, purchases.html nem purchase-inbox.html.
Resumo: A tela Envio de notas continua lendo e gravando a nota fiscal, agora em POST /api/receipt-capture?capture=ocr e ?capture=confirm. A sessao continua sendo usuario aprovado. A gravacao continua o RPC create_purchase_with_items, o comprovante no bucket purchase-receipts e o UPDATE de tax, receipt_url e notes. O bot, o webhook, o alerta de novo cadastro, o botao de reconectar e a consulta de chat_id sairam. A falha de sync do Google so vai para o log. O lembrete de blog continua respondendo o proximo post em JSON e nao envia mensagem. Email e SMS nao mudaram.
Tarefas: FT-001 fechada para o Telegram (nao restava objetivo fora do bot). FT-013, FT-011 e FT-008 seguem abertas; so a parte de Telegram de cada uma foi encerrada. FT-004 nao foi mexida.
Aba de invoices de cliente (enviar SMS e abrir o PDF): invoices.html, invoice-print.html (mailto) e api/send-sms.js. O diff nao altera o comportamento dessas tres.
Teste: node --test test/. Supabase, OpenAI e Google simulados, sem rede e sem dado de cliente. Cobre leitura, diferenca ate o total, obra ativa, arquivo sem OCR, gravacao, duplicata, usuario sem sessao e pendente, lembrete de blog e log da falha de sync.
Limpeza manual, sem apagar daqui: variaveis na Vercel TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_WEBHOOK_SECRET, TELEGRAM_OPS_SECRET, TELEGRAM_AUTHORIZED_CHAT_IDS. No banco, a tabela telegram_processed_updates; em marketing_data as chaves owner_telegram_chat_id e tg_session_*; valores antigos source = telegram em lancamentos ja gravados. O codigo nao gravava chave de Telegram em api_secrets. Buckets purchase-receipts e obra-photos ficam.

### 2026-12-15 — Grok — Horarios das obras na agenda compartilhada da contact@
Status: CONCLUIDO no codigo. A conexao Google continua sendo a conta que ja alimenta os relatorios (nao trocar de conta). Falta o Fabinho compartilhar a agenda da contact@ com essa conta (permissao Fazer alteracoes nos eventos) e, em Usuarios > Integracoes, clicar em Reconectar Google marcando o Calendar. Ativar a Google Calendar API no projeto do Google Cloud, se ainda nao estiver.
Arquivos/tabelas: lib/calendar-sync.js, test/calendar-sync.test.js, users.html (so texto de Integracoes), projects.html (so o aviso da Agenda), db/ft015-job-calendar.sql (so o default da coluna google_calendar_id; nao reaplicado). Nao mexi em lib/google-sync.js, api/, convite, SMS nem numeracao. Tabela project_appointments ja existia com 0 linhas; nenhum evento antigo para migrar.
Resumo: Os eventos novos vao para a agenda contact@ftdecordesign.com (codificada na URL). Se GOOGLE_JOBS_CALENDAR_ID estiver definida no servidor, essa agenda e usada no lugar. O id gravado em google_calendar_id e esse. Atualizar, apagar e ler de volta usam o id ja gravado na linha quando existe um evento. O default antigo 'primary' numa linha sem evento nao manda o horario para a agenda principal da conta conectada. Se o Google responder 403 ou 404 porque a agenda nao foi compartilhada (ou a permissao nao e de edicao), o ERP mostra a mensagem para compartilhar a agenda da contact@ e nao muda o horario da obra. Quem ja conectou o Google nao precisa entrar como contact@: entra com a mesma conta dos relatorios e marca o Calendar.
Teste: node --test test/calendar-sync.test.js test/agenda-calendar.test.js — 25 testes, todos passaram (Google e Supabase simulados, sem rede e sem dado de cliente). Cobre a agenda padrao, a variavel de ambiente, a agenda gravada na linha, e 403/404 de agenda nao compartilhada. Nao cliquei no ERP logado e nao chamei o Google de verdade.
O ALTER do default no SQL nao foi aplicado de novo: com 0 linhas o servidor grava o id certo e ignora 'primary' enquanto nao houver evento. Reaplicar o arquivo so troca o default da coluna; nao apaga dado.

### 2026-12-15 — Grok — Convite e SMS com sessao, numeracao fixa FT/FTB/INV e SQL da agenda aplicados
Status: CONCLUIDO no banco e no codigo (PR #2 mergeado). Falta o Fabinho ativar a Google Calendar API e reconectar o Google para a agenda das obras ir ao Google Calendar.
Arquivos/tabelas: api/invite-user.js, api/send-sms.js, lib/session-auth.js (novo), users.html (so o envio do convite), invoices.html, proposals.html, proposal-bundles.html, db/stable-document-numbers.sql, db/ft015-job-calendar.sql (so aplicado, sem edicao). Banco: project_appointments (nova), proposals.proposal_number, proposal_bundles.bundle_number, sequences proposal_number_seq / bundle_number_seq / invoice_number_seq, gatilhos de numero em proposals, proposal_bundles e invoices, funcao allocate_invoice_numbers.
Resumo: (1) Apliquei db/ft015-job-calendar.sql (tabela project_appointments com RLS da equipe aprovada, 4 indices, 1 gatilho, 1 policy). (2) Apliquei db/stable-document-numbers.sql: propostas ganharam FT-0001..FT-0142 e combos FTB-0001..FTB-0010 por created_at e depois id (sem buracos nem duplicados); invoices existentes nao foram alteradas; o proximo INV e o maior prefixo existente + 1 (piso 1500), hoje INV-9779. (3) Mergeado o PR #2: /api/invite-user so para admin aprovado, /api/send-sms so para usuario aprovado, numeracao fixa. Conflito so em AI-HANDOFF.md, resolvido mantendo as entradas da main.
Teste: antes de aplicar conferi que nenhuma das duas migrations existia. Depois do SQL: 0 propostas e 0 combos sem numero, 0 repetidos, 0 divergencias contra a ordem created_at,id, indice unico de invoice criado (0 duplicadas), 3 gatilhos e 3 sequences presentes, project_appointments com RLS e 0 linhas. Testes locais test/agenda-calendar.test.js (4) e test/calendar-sync.test.js (17) passam no resultado do merge. Nao testei clicando no ERP logado.
Atencao: o SQL de numeracao nao deve ser reaplicado por outro assistente sem ler o arquivo (e idempotente, mas o piso de INV e o maior prefixo existente). Endpoints /api/blog-reminder, /api/gmb-setup e /api/gsc-report continuam sem sessao.

### 2026-12-15 — Grok — Programação do blog na Agenda
Status: AGUARDANDO merge. Nenhum SQL novo. Nada aplicado no banco.
Arquivos/tabelas: projects.html, test/agenda-calendar.test.js, test/iphone-layout.mjs (so o caso do blog na tela de 390px). Leitura de content_queue (channel, title, status, scheduled_date, published_at se existir, body, meta). Nao mexi em api/invite-user.js, api/send-sms.js, db/stable-document-numbers.sql, lib/calendar-sync.js, api/marketing-sync.js nem marketing.html.
Resumo: A Agenda (semana e mes) mostra os posts do blog que ja tem data. A data usada e content_queue.scheduled_date; se ela estiver vazia e existir published_at, usa essa. Cor roxa, rotulo Blog, titulo e situacao (rascunho, agendado ou publicado). O interruptor "Mostrar blog" esconde so esses itens. Clicar abre um painel so de leitura e um link para Marketing. Post sem data nao aparece. Instagram e Google Business da mesma fila nao entram. O blog nao vai para o Google Calendar; visita, medicao e instalacao continuam iguais.
Tarefas EM ANDAMENTO nos mesmos assuntos: FT-013 ainda edita marketing.html (por isso nao abri o post dentro da aba Aprovacoes; o painel fica na Agenda). FT-004 cita a RLS de content_queue, ja aplicada; esta tarefa so le com a sessao de quem ja entrou, sem policy nova e sem chave de servico no navegador.
Se a tabela ou a coluna scheduled_date nao existir, a Agenda avisa e os horarios das obras continuam. Se so published_at nao existir, a tela tenta de novo sem essa coluna.
Teste: DOM simulado (mes, semana, filtro, painel, titulo com HTML, coluna published_at ausente, tabela ausente, nenhum calendar-push). Playwright 390px com sessao e Supabase simulados: a faixa do blog aparece, o filtro esconde, o painel abre, o mes nao estoura a largura, e nao houve envio ao Google. Nao cliquei no ERP logado.
Limitacao: os rascunhos antigos em marketing_data (chave blog_drafts, o lembrete do api/blog-reminder.js) nao tem coluna de data e nao entram nesta grade. Nao ha pagina do post dentro do ERP; o texto completo continua em Marketing > Aprovacoes.

### 2026-12-15 — Grok — PWA de tela cheia e paginas no iPhone
Status: CONCLUIDO no codigo. AGUARDANDO merge. Depois do deploy o Fabinho precisa apagar o icone da tela inicial e adicionar de novo: o iPhone guarda o modo antigo (aba do Safari).
Arquivos: manifest.json, sw.js, mobile.css, mobile.js (novos os dois ultimos), icons/ (192, 512, maskable e apple-touch, gerados do logo dourado sobre o azul #102A4B), vercel.json (so o tipo MIME do manifest e no-cache do sw.js), test/iphone-layout.mjs, e as tags de PWA no head de todas as paginas HTML. users.html: so o head e o estado inicial do modal de convite (o estilo tinha display:flex depois de display:none, entao o modal abria sozinho). O botao Convidar e o fetch de /api/invite-user nao mudaram. Nao mexi em api/invite-user.js, api/send-sms.js nem db/stable-document-numbers.sql. Nenhuma tabela.
Resumo: O ERP ja tinha manifest e a meta apple-mobile-web-app-capable, mas o icone estava declarado como 500px e varias paginas abriam sem o link do manifest. O iPhone trata isso como favorito do Safari. Agora o nome e FineTouch ERP (curto FineTouch), display standalone, start_url /dashboard, scope /, cores #102A4B. Toda pagina tem viewport com viewport-fit=cover, apple-mobile-web-app-capable, mobile-web-app-capable, status bar black-translucent, apple-touch-icon, theme-color e o manifest. A area segura usa env(safe-area-inset-*). Login, senha e o retorno do Google continuam em caminho da mesma origem (/dashboard, /pending.html), entao a navegacao nao sai do app instalado. No app instalado, link interno com target=_blank abre na mesma janela. O service worker nao guarda HTML, JS, CSS, /api/ nem Supabase; icone e manifest sao rede primeiro.
No celular e no tablet estreito (ate 900px) a barra lateral vira gaveta com o botao ☰, o mesmo gesto que a Agenda ja usava. Tabela larga (proposta, analise, relatorio) rola dentro do cartao. Campo de texto com 16px para o iPhone nao aplicar zoom. Botao com pelo menos 44px. A impressao da proposta e do invoice continua em A4; na tela do telefone o documento cabe na largura.
Tarefas EM ANDAMENTO que tocam arquivo deste diff (so cabecalho e CSS, sem logica e sem banco): FT-013 (marketing.html, users.html, vercel.json), FT-011 (users.html, purchase-inbox.html, vercel.json), FT-001 (users.html; api/telegram.js intocado), FT-008 (financial2.html), FT-004 (invoice-print.html). FT-015 ja entrou na main; projects.html so ganhou as tags e o CSS compartilhado, o calendario nao mudou. O PR #2 altera o convite em users.html: este diff nao mexe no fetch.
Teste: Playwright 390x844, sessao e Supabase simulados, sem dado de cliente. Todas as paginas HTML ficaram com scrollWidth <= 390 e com as metas de PWA. A gaveta do dashboard abre (300px a partir da esquerda). O campo de login mede 16px. Capturas antes e depois: dashboard, obras, agenda, propostas, invoices, clientes (CRM), usuarios e login.
Ainda apertado: a lista de propostas e a semana da agenda rolam para o lado dentro do bloco, de proposito, para nao esmagar coluna. O Dashboard 3D continua uma cena cheia. finetouch-app.html segue sendo so a pagina que recarrega.

### 2026-12-15 — Grok — Agenda no menu lateral, em formato de calendario
Status: AGUARDANDO merge. O SQL db/ft015-job-calendar.sql da entrada anterior continua pendente (a tela avisa se a tabela nao existir).
Arquivos: projects.html (calendario semana/mes e rota), vercel.json (rewrite /agenda), e o item Agenda logo depois de Obras no menu de analytics, capture, dashboard, financial, financial2, financial3, financial-demo, finetouch_crm_app, invoices, marketing, pendencias, projects, proposal-bundles, proposals, purchases, quotes, reports, services, tasks, users. test/agenda-calendar.test.js (novo). Nao mexi em api/invite-user.js, api/send-sms.js, numeracao nem db/stable-document-numbers.sql.
Resumo: A Agenda deixou de ser so um botao dentro de Obras. Entrou no menu da esquerda, com icone de calendario, e abre /agenda (a mesma pagina de obras, so a vista). O botao Agenda dentro de Obras continua. A vista e uma grade: mes com os 7 dias e os compromissos em faixas coloridas (visita, medicao, instalacao, outro), semana com colunas e horarios. Instalacao de varios dias atravessa os dias. Clicar no evento abre a obra. Clicar num dia vazio marca um horario novo. Horario de Nova York. No celular o menu esconde e a semana rola para o lado. Abaixo da grade, "Sem data" lista obras em andamento sem horario.
Teste (DOM simulado, sem rede): as 20 paginas com menu tem Agenda imediatamente depois de Obras; /agenda aponta para projects.html e nao criou arquivo em api/; a grade de janeiro mostra a instalacao de 3 dias na coluna certa, a semana tem blocos e horarios, obra sem horario aparece em Sem data e obra fechada nao. Nao cliquei no ERP logado.
Conflito esperado com o PR #2 (cursor/auth-and-document-numbers-0b05): so o topo deste arquivo, porque os dois inserem uma entrada. O menu em users.html, invoices.html, proposals.html e proposal-bundles.html e uma linha nova, longe do convite e da numeracao.

### 2026-12-15 — Grok — Agenda das obras no Google Calendar
Status: AGUARDANDO: aplicar db/ft015-job-calendar.sql, ativar a Google Calendar API, reconectar Google com permissao de Agenda e fazer merge.
Arquivos/tabelas: db/ft015-job-calendar.sql (novo, NAO aplicado), lib/calendar-sync.js (novo), test/calendar-sync.test.js (novo), projects.html, users.html (so o texto de Integracoes), api/marketing-sync.js (so o despacho ?task=calendar-*), lib/google-sync.js (so o escopo calendar.events na mesma conexao e o campo calendar_scope no status). Tabela nova: project_appointments. Nao mexi em api/invite-user.js, api/send-sms.js nem na numeracao de proposta/invoice. FT-013 (Claude) continua EM ANDAMENTO: o sync diario de Ads/GA4/GSC/GBP nao mudou de logica.
Resumo: Obras passam a ter varios compromissos (visita, medicao, instalacao de um ou mais dias). A tela Obras tem a secao Agenda dentro da obra e uma lista semana/mes. Horario em America/New_York. Ao salvar, mudar ou remover, o servidor cria/atualiza/apaga o evento na agenda da conta Google ja conectada (contact@ftdecordesign.com), guarda o id do evento e nao duplica se salvar de novo. Titulo com cliente e nome da obra, endereco se houver, link de volta para a obra. O ERP e a fonte da verdade: se alguem mudar ou apagar o evento no Google, a Agenda avisa e nao altera o horario da obra. Token continua so no servidor. Quem ja conectou o Google precisa reconectar e marcar o Calendar — o aviso esta em Usuarios > Integracoes e na propria Agenda. Se o codigo for publicado antes do SQL, as obras seguem normais e a agenda mostra que falta aplicar o arquivo.
Teste (Google e Supabase simulados, sem rede e sem dado de cliente): criar, editar, apagar, regravar sem duplicar, achar o evento pelo id da obra, nao alterar evento de outro compromisso, token ausente, token revogado, sem permissao de Agenda, API do Calendar desligada, tabela ainda inexistente, usuario nao aprovado, leitura de volta (horario mudou / evento sumiu) sem mudar a obra. A conversao de horario da tela bate com a do servidor (janeiro e julho). Nao apliquei o SQL em producao e nao conectei no Google real.

### 2026-12-13 — Claude — Proposta: reordenar linhas do escopo
Status: CONCLUIDO (publicado). Arquivo: proposals.html (so o editor de "Scope of Work"). Banco nao mudou: a ordem salva continua sendo a ordem na tela.
Cada linha (inclusive o separador IMPORTANT NOTES) ganhou: ▲/▼ para subir/descer, alca ⠿ para arrastar, ＋ para criar linha nova logo abaixo. No campo: Alt+↑/↓ move a linha, Enter cria linha nova abaixo (antes o Enter nao fazia nada). Setas ficam desativadas no topo/fim.
Teste (navegador simulado): subir, inserir abaixo + Alt+↑ e arrastar funcionaram e getScopeItems() saiu na ordem nova.

### 2026-12-10 — Claude — Pintura: valor por ft² editavel no formulario do orcamento
Status: CONCLUIDO (publicado). Arquivo: quotes.html (so o modal guiado de Pintura). Banco nao mudou.
Campos novos "Valor considerado por ft²": Paredes (ou Parede externa) e Teto, ja preenchidos com o padrao da tabela PAINT (2.25 / 1.75 / 2.10 externa) e editaveis por ambiente; campo alterado fica destacado em dourado. O calculo da mao de obra usa esses valores; preparo, 3a demao, pe-direito alto e textura continuam somando por cima. A linha do orcamento registra o valor usado ("valor considerado $X/ft² parede e $Y/ft² teto"), sem atrapalhar a leitura da metragem pelo escopo da proposta.
Teste: 320 ft² parede a $3.00 + 225 ft² teto a $1.75 = $1,353.75 de mao de obra (conferido no navegador).

### 2026-12-07 — Claude — FT-014: origem precisa dos contatos (pre-leads) + Ads em US$
Status: CONCLUIDO no ERP e no banco (publicado); site com rastreamento em commit 37d234f no Lovable, AGUARDANDO o Fabinho publicar.
Banco (Supabase, db/ft014-lead-intents.sql, aplicado): fx_daily (cotacao USD->BRL do BCE via api.frankfurter.dev); google_ads_campaign_daily.cost_usd/fx_rate + apply_ads_fx(); lead_intents (pre-leads) com RLS (leitura/edicao so equipe aprovada); site_channel() = regra unica de canal (google_ads, gbp, organic, ai_assistant, instagram, facebook, other_site, website); submit_site_intent(p) (anon, dedupe por visitante 3 h, limite 60/10 min); expire_lead_intents() (pendente > 7 dias vira expired); link_lead_intent() (CRM vincula pre-lead ao lead e grava lead_attribution); submit_site_lead agora usa site_channel e vincula pre-leads do mesmo visitante.
Servidor (lib/google-sync.js, dentro do sync do Ads, sem funcao nova na Vercel): cotacao diaria + conversao; ligacoes do anuncio (call_view) viram pre-lead kind=ads_call; detalhes do clique por gclid (click_view: campanha, grupo, palavra-chave, tipo de correspondencia, aparelho, cidade) preenchidos no pre-lead; falha nesses extras nao derruba o sync do Ads (vai para o detalhe da execucao). Testes com Google/Supabase simulados em /home/claude/test (fora do repo).
ERP: marketing.html — custo do Ads em US$ com o valor pago em R$ ao lado (antes mostrava R$ como "US$"); Resumo separado em Google Ads (ao vivo, 30 dias) e Facebook/Instagram (manual); nova aba "Contatos do site" (pre-leads por origem, funil ate venda, lista detalhada). finetouch_crm_app.html — painel "Pre-leads aguardando voce" (Completar abre o formulario ja com origem/data/observacoes; Descartar pede motivo); "Como nos achou?" obrigatorio em lead novo, com origens novas (Meu Negocio, Google busca, site direto, IA, outro site).
Dados: campanha manual do Facebook marcada como encerrada (o Fabinho confirmou que nao ha FB rodando).
Pendente: (1) Fabinho publicar o site no Lovable; (2) Perfil da Empresa (avaliacoes) continua bloqueado: projeto Google Cloud 116867789052 sem acesso aprovado a Business Profile API (cota 0) — precisa do formulario "Application for Basic API Access"; (3) link do site no Perfil da Empresa com utm_medium=gbp.

### 2026-12-06 — Claude — Desconto visivel no PDF da proposta combinada
Status: CONCLUIDO (publicado via commit no GitHub; validar no ERP).
Arquivo: proposal-bundles.html (so o documento de impressao/PDF do combo). Nenhuma tabela alterada.
O que mudou: quando o combo tem desconto, cada ambiente mostra o preco cheio riscado, o preco com desconto embaixo e a economia ("Bundle savings"). O preco com desconto por ambiente e um rateio proporcional (total/subtotal); o ultimo ambiente absorve o arredondamento, entao a soma dos ambientes bate exatamente com o total salvo. No quadro final: "Regular price" riscado, linha "Multi-room bundle discount (X%)" e "Total Investment". Sem desconto, o PDF fica igual ao anterior. Os valores vem do que ja esta salvo (subtotal, discount_amount, total, price_snapshot); nada e recalculado no banco.
Validacao: PDF de teste renderizado com os dados reais do combo Debbie and Sha (15%, 8 ambientes): soma dos 8 precos novos = $17,956.08 = total salvo.

### 2026-11-09 — Claude — Google dentro do ERP (FT-013)
Status: EM ANDAMENTO — codigo pronto e testado localmente, AINDA NAO PUBLICADO nem conectado ao Google.
Causa dos dados falsos na aba Marketing: o token do Google Ads era recusado ("Auth failed") e o codigo escondia o erro e mostrava dados simulados como "ao vivo".
O que mudou: nova conexao unica "Conectar Google" (Usuarios > Integracoes) com permissoes so de leitura (Ads, Analytics, Search Console, Perfil da Empresa); token novo fica em api_secrets (so servidor). lib/google-sync.js sincroniza todo dia (cron 2x/dia por fonte) para 8 tabelas novas (google_*, ga4_daily, gsc_query_daily, gbp_*, lead_attribution) e grava cada execucao em google_sync_runs com o erro real do Google. Falhou = faixa vermelha em todas as abas do Marketing + aviso no Telegram. A aba Google Ads agora le so do banco (US$, tendencias reais, funil com leads reais; sem sazonalidade/sugestoes/keywords inventadas). Sem nova funcao em /api (continua 12; tudo via marketing-sync ?task=).
Feito fora do repo: 8 tabelas criadas no Supabase com RLS (leitura so equipe aprovada); APIs Analytics Data, Analytics Admin e Gmail ativadas no projeto Google Cloud finetouch-app.
Fase 4 (site -> ERP), feita em 2026-11-09: funcao public.submit_site_lead (db/ft013-site-lead.sql, ja aplicada) recebe o lead do site e cria cliente + lead + lead_attribution (gclid/UTM); origem vira google_ads (gclid ou utm google/cpc), organic (referrer google) ou website; reenvio com o mesmo request_id nao duplica. Teste real a partir de ftdecordesign.com (lead marcado ZZ FT013, ja apagado): 200 OK, source google_ads, atribuicao gravada. No site (Lovable, commit df5448d, SOMENTE PREVIEW, NAO PUBLICADO): src/lib/attribution.ts, src/lib/erp.ts, main.tsx, Contact.tsx + testes. Nao alterou send-quote, banco do site nem visual. Atencao Maia: o Lovable tambem editou roadmap.md/AGENTS.md do projeto e marcou 'email restaurado via Gmail' como concluido; isso NAO foi verificado por mim e o seu registro de 04/11 diz que o recebimento no Gmail nao foi confirmado. Revisar o preview antes de publicar.
Limites conhecidos: leads so contam como "Google" se tiverem origem Google ou gclid/UTM em lead_attribution (o site ainda nao envia isso: Fase 4); avaliacoes dependem da Google liberar a Business Profile API; keywords por campanha e conversoes offline ficam para depois; bloco "Concorrentes" da aba Google Ads continua com dados estaticos antigos.
Validacao pendente: Fabinho conectar o Google; conferir custo/cliques contra o painel do Ads; confirmar GA4 e Search Console. Nao declarar concluido antes disso.
Nota: nao tocar no registro da Maia de 2026-11-04 (formulario do site), que continua sem commit no working tree.

### 2026-11-04 — Maia — Formulario do site FT
Status: EM ANDAMENTO / ENVIO DE EMAIL BLOQUEADO POR CONFIGURACAO.
Escopo: formulario publico ftdecordesign.com, projeto Lovable e829112b-5f34-4a02-8569-7404edca689f (backend do site, separado do ERP).
Evidencia: chamada ao send-quote retornou HTTP 400, RESEND_API_KEY is not configured. Teste sintetico identificado FT-FORM-20261104-A enviado pela interface; recebimento no Gmail nao confirmado (busca vazia). Lovable confirmou que teste foi salvo no banco, email nao enviado. Frontend atual salva site_leads antes do email e pode duplicar ao tentar novamente.
Acao: solicitado ao agente do proprio Lovable diagnostico/correcao minima, destinatario contact@ apenas, preservacao de leads e relatorio de pendencias. Nao republicar frontend antes de revisao. Mensagem umsg_01m6mh0fjxf9pakwhhyt6mstnm, thread main. Nao reenviar backlog sem revisao.
Coordenacao: Claude desktop FT-001 pede novo login; nao foi possivel enviar mensagem ao Claudio. Este registro e o ponto de continuidade. Nenhum dado de cliente ou credencial neste registro.
Validacao pendente: conexao Resend, dominio/remetente autorizado, teste completo e confirmacao no Gmail. Nao declarar resolvido somente com alteracao de codigo.

### 2026-10-23 — Claude
Status: CONCLUIDO (versao de TESTE) — Dashboard 3D em /dashboard3d
Arquivos/tabelas: dashboard3d.html (novo, pagina independente, Three.js via CDN), vercel.json (rota), financial3.html (link no menu)
Resumo: "Cidade de obras" 3D com dados reais das views fin3_* (somente leitura): cada obra e uma torre (altura = contratado, base vermelha = custos, dourado = em andamento, verde = concluida, anel no chao = parte recebida), painel do mes com meta, e barras 3D de vendas x recebido por mes. Girar/zoom, tooltip com valores e filtro por situacao. Nenhuma tabela alterada. Uso interno (mostra valores e custos): nao expor a clientes.

### 2026-10-22 — Claude
Status: CONCLUIDO — Financeiro 3 publicado (/financial3) e validado com dados reais; Financeiro 1 e 2 sem alteracao de calculo
Arquivos/tabelas: financial3.html (novo), db/financial3.sql (novo), vercel.json (rota), menus laterais (link "Financeiro 3"; icone de "Envio de notas"), lib/gmail-intake.js (classificador), proposals (colunas aditivas accepted_at/accepted_source + gatilho), financial_goals (nova), views fin3_sale_units, fin3_payments, fin3_orphan_income, fin3_receivable_lines, fin3_costs, fin3_project_profit, fin3_monthly
Resumo: Painel separado com meta mensal editavel (herda para os meses seguintes; meses passados imutaveis, sem DELETE), vendas fechadas por mes (combo aprovado ou proposta aprovada, contada uma vez; membros de combo aprovado excluidos), recebido por data real do pagamento (invoice paga conciliada com o lancamento de entrada), contas a receber (vencidos / a vencer / sem invoice emitida, sem inventar datas), custos das obras (compras com imposto na data da compra; despesas avulsas so se nao ligadas a compra), lucro por obra (final x parcial/provisorio) e comparativo mensal. Custos fixos NAO incluidos (previsto para Financeiro 4). Nenhum dado historico alterado.
Achados da auditoria (detalhes e valores so no cartao privado): (1) proposals nao guardava data de aprovacao (a coluna date e a de criacao) — so combos tinham accepted_at; agora existe controle e o painel mostra a data ESTIMADA (1a invoice) ate o usuario confirmar; (2) combo aprovado e suas propostas somam o mesmo valor — contar os dois duplicaria; (3) uma proposta aceita aparece duplicada (mesmo cliente/titulo/valor, uma sem invoice) — fica fora das vendas e listada para revisao; (4) lancamentos de entrada em transactions nao tem invoice_id (so o texto "Recebimento invoice ..."); ha 2 invoices pagas sem lancamento, 1 com valor diferente do lancamento e 1 lancamento sem invoice; (5) Financeiro 1 e 2 somam itens de compra SEM imposto (custo subestimado); (6) Financeiro 1 usa new Date('AAAA-MM-DD') e desloca datas do dia 1 para o mes anterior (recebido do mes e obras fechadas erradas); (7) actual_cost de "Fechar Obra" e uma foto do fechamento e fica desatualizado; (8) nao ha data de pagamento de compras, so a data da compra — o resultado mensal e fluxo de caixa ESTIMADO.
Validacao: vendas, pagamentos e custos de outubro conferidos linha a linha; checagens de nao-duplicidade (unidades, invoices, custos, a receber) todas zeradas; testes das regras de meta e de data de aprovacao em transacao com rollback; interface testada na sessao logada (navegacao por mes, meta bloqueada em mes passado, sem erros de console). Nao testado ao vivo: clicar em "Confirmar data" e salvar uma meta (escrevem dados reais; as regras foram testadas no banco).
Gmail (nota da Maia de 17/10): classificador ampliado para eReceipt, lembretes de cobranca/vencimento, faturas e assinaturas, com testes; duplicidade entre invoice, recibo e lembrete segue por numero do documento e por fornecedor+valor+data. A conexao real do Gmail continua pendente da autorizacao do Fabinho.

### 2026-10-17 — Maia — escopo confirmado pelo usuario
Status: REQUISITO CONFIRMADO; ativacao Gmail ainda pendente conforme registro de 13/10, nao revalidada nesta data.
O usuario confirmou que deseja TODAS as cobrancas recebidas no email da FT na fila de aprovacao: compras Home Depot/Lowes/outros fornecedores, invoices de servicos, assinaturas e demais contas a pagar. Nao limitar a materiais de obras. Destinacao depende de aprovacao explicita do usuario, com opcao de obra ou despesa/uso da empresa. Nao marcar pago nem gerar custo definitivo automaticamente. Deduplicar invoice, recibo e lembretes da mesma cobranca; manter documentos ilegíveis para revisao. O usuario informou ter cadastrado o email da FT na Home Depot e Lowes. Claudio: conferir cobertura desse escopo no classificador existente e registrar validacao. Nao reativar automacao de chat.

### 2026-10-13 — Claude
Status: EM ANDAMENTO — codigo publicado e testado offline; falta o Fabinho autorizar o Gmail (OAuth) para a primeira execucao real
Arquivos/tabelas: lib/gmail-intake.js (novo), db/gmail-intake.sql (novo), api/marketing-sync.js (despachante ?task=gmail-*), api/gmb-callback.js (ramo state=gmail.*), vercel.json (8 crons diarios + maxDuration), users.html (Conectar Gmail + status), purchase-inbox.html ("Buscar agora" + status, aditivo), tabelas gmail_intake_log e gmail_intake_state, colunas aditivas purchase_inbox.source_sender/intake_meta
Resumo: Importacao automatica de notas do contact@ para a fila purchase_inbox, rodando no servidor (cron da Vercel, sem agente de IA nem computador aberto; a automacao Codex continua pausada). Rotina de codigo incremental: cursor historyId, log duravel por mensagem, retries com backoff, trava e throttle. Gmail somente leitura (nao envia, apaga nem arquiva). Classifica por regras (exclui propaganda, orcamentos, codigos, rastreamento, pagamentos recebidos e invoices emitidas pela FT); IA so em comprovante novo, com teto por execucao e por dia, resposta JSON validada em codigo. Deduplica contra a fila e contra Compras (camera/manual/Telegram). Insere apenas em purchase_inbox (status pending/review); nunca cria custo nem atribui obra; nao altera linhas existentes (insert-only, on conflict do nothing). Originais ficam no Gmail (link na fila). Fila e RPC da Maia preservadas.
Evidencias: testes locais com emails de formatos reais (pedido, reenvio do mesmo pedido, rastreamento, promocao, codigo, invoice da FT, orcamento, pagamento recebido, duplicata de compra por camera, soma que nao fecha, texto malicioso, falha transitoria com retry, cursor perdido, trava/throttle) e com IA simulada (PDF, nao-comprovante, valores invalidos, teto); insert/on-conflict validados no banco real e removidos; endpoints em producao respondem 401 sem sessao e o callback rejeita state invalido.
Limitacoes: a conexao real com o Gmail ainda nao foi exercitada (depende da autorizacao); anexos nao sao copiados (so o vinculo Gmail); PDF de ate ~6MB; refresh token expira em 7 dias se a tela de consentimento do Google estiver em modo Teste.
Passo exato para o Fabinho: (1) no Google Cloud do OAuth client usado pelo ERP, ativar a Gmail API e deixar a tela de consentimento como Interno ou Em producao; (2) no ERP, como admin, abrir Usuarios > Integracoes > Conectar Gmail e aprovar como o proprio contact@ (somente leitura); (3) em Compras aguardando destinacao, clicar Buscar agora.

### 2026-10-07 — Maia
Status: CONCLUIDO — publicado e verificado no ERP
Validacao final: fila exibiu compra real importada; formulario carregou obras e uso da empresa. A importacao recorrente esta configurada, mas depende do Codex/computador e das conexoes ativas; ainda nao foi observada uma execucao horaria automatica.
Arquivos/tabelas: projects.html, purchase-inbox.html, db/purchase-inbox.sql, purchase_inbox, assign_purchase_inbox
Resumo: Fila separada de notas de compra recebidas por email, acessivel em Obras. Importacao periodica via automacao do Codex/Gmail; depende do executor local e conexoes ativas. Comprovantes originais permanecem no Gmail e sao abertos pela fila, sem copia publica. Usuarios aprovados revisam e destinam valores para obras ou empresa; gravacao atomica e repeticao idempotente. Sem custo antes da confirmacao. Teste transacional de destino e repeticao passou, com rollback integral. Nenhum lancamento real criado por este desenvolvimento.

## Formato de cada entrada

```
### YYYY-MM-DD HH:MM (fuso do commit) — [Claude|ChatGPT]
Status: CONCLUIDO | EM ANDAMENTO
Arquivos/tabelas: lista separada por virgula
Resumo: 1-3 frases do que foi feito e por que
```

### 2026-10-01 (ajuste de navegação) — Claude
Status: CONCLUIDO
Arquivos/tabelas: capture.html
Resumo: A página de Fotografar Nota tinha sido feita como uma tela solta, sem a barra lateral comum do resto do sistema — por isso o link dela, já presente nas outras páginas, nunca aparecia destacado como "página atual" quando você estava realmente ali, e não dava pra navegar pra outro lugar de lá. Corrigido: agora ela usa a mesma barra lateral de sempre, com destaque correto, e em tela de celular essa barra vira um menu que abre por um botão, só nessa página (as demais não foram mexidas). Confirmado ao vivo em tela de computador; a parte de celular foi validada de forma indireta (funcionamento do botão conferido por código, não por captura de tela em tamanho de celular de verdade, por limitação da ferramenta usada nesta sessão) — vale uma conferência visual direto no celular quando for conveniente.

---

### 2026-10-01 (PWA + Fotografar Nota) — Claude
Status: CONCLUIDO
Arquivos/tabelas: todas as páginas internas do ERP (tags de PWA), sw.js (novo), capture.html (novo), api/telegram.js (dois endpoints novos), Supabase storage (policy de DELETE adicional no bucket privado de comprovantes)
Resumo: ERP agora instalável na tela inicial do iPhone (e Android), com um service worker mínimo que só guarda em cache imagem/ícone/manifest — nunca HTML, nunca JS de página, nunca nada de API ou de outro domínio, justamente pra nunca arriscar mostrar dado financeiro desatualizado offline. Criada também uma tela nova (/capture) pra fotografar a nota fiscal direto do celular — ela lê a nota e grava a compra reaproveitando exatamente a mesma leitura automática e a mesma gravação que o bot do Telegram já usa, sem contratar nada novo. Tem checagem de nota repetida: calcula uma identidade única da foto original e bloqueia de verdade uma segunda tentativa com a mesma foto, não é só um aviso.

Testei tudo de ponta a ponta usando a sessão já autenticada do Fabinho (sem extrair nem usar credencial nenhuma minha): processei a nota real já lançada antes pra conferir a leitura, e fiz um teste de duplicidade com um dado totalmente fictício (criado e apagado na mesma hora, sem deixar rastro nos números reais) pra confirmar que o bloqueio funciona de verdade. Dois problemas foram encontrados nesse teste e corrigidos antes de considerar pronto: a identidade da foto estava sendo calculada no momento errado (deixaria passar uma duplicata em certos casos) e a lista de obras ficava vazia quando a leitura automática falhava. Nenhum lançamento real foi alterado por este trabalho.

### 2026-10-01 (correção) — Claude
Status: CONCLUIDO (correção de segurança)
Arquivos/tabelas: purchases.html, Supabase storage (bucket privado novo `purchase-receipts`, policies de acesso restritas a usuário aprovado) — nenhum lançamento, cliente ou invoice alterado
Resumo: Maia/Fabinho apontaram, corretamente, que o comprovante lançado na entrada anterior ficou publicamente acessível — eu tinha usado um bucket que já era público por padrão (usado antes pra outra finalidade, fotos de obra) sem perceber essa implicação. Corrigido: criado um bucket separado e privado só pra comprovantes, acessível e gravável apenas por usuário aprovado; o link de visualização agora é temporário (expira em 1h), nunca uma URL pública fixa. A mesma foto foi reenviada pro bucket novo (conferida byte a byte igual à original) antes de remover a cópia pública antiga — em nenhum momento ficou sem nenhuma cópia válida. Verificado depois: acesso anônimo negado, acesso autorizado funcionando, cópia antiga removida. O bucket antigo (usado para outra finalidade) não foi alterado. Detalhes completos (caminho do arquivo, evidências) só no cartão privado.

### 2026-10-01 — Claude
Status: CONCLUIDO (lançamento manual de um custo de obra)
Arquivos/tabelas: purchases.html (campos de imposto e comprovante no formulário existente), Supabase storage (nova policy de INSERT no bucket de fotos, restrita a usuário aprovado) — nenhum lançamento anterior, cliente ou invoice alterado
Resumo: Fabinho anexou uma foto de nota fiscal e autorizou lançar o custo direto, sem passar pelo bot do Telegram. Antes de gravar, conferi que não existia nenhum lançamento igual ou parecido já registrado (mesma obra, mesmo fornecedor, mesmos valores) — não havia duplicidade. O formulário de compras já existente não tinha como anexar foto de comprovante nem informar imposto separado do subtotal, então adicionei os dois campos reaproveitando exatamente o mesmo fluxo de salvar que a página já usava (sem função nova, sem serviço novo) e uma política de acesso adicional pro bucket de fotos, restrita a usuário aprovado (mesmo padrão de segurança já usado em todo o sistema). Conferido depois de salvo: valores, itens e a própria foto batendo exatamente com o que foi informado.

### 2026-09-30 — Claude
Status: EM ANDAMENTO (FT-001 — investigado, ferramenta de verificação criada, aguardando decisão do Fabinho)
Arquivos/tabelas: api/telegram.js (novo modo `?whois=` só-leitura), users.html (campo "Identificar chat_id" em Integrações) — nenhum lançamento, cliente ou nota alterado
Resumo: Uma foto de nota fiscal real chegou ao bot em 29/09 (confirmado em `telegram_processed_updates`), mas de um chat_id que não está na lista de remetentes autorizados hoje — pelo desenho de segurança já existente, foi descartada sem processar (sem confirmar recebimento nem devolver erro ao remetente, só um log interno no servidor). Não processei nem inventei nenhum lançamento a partir disso. Como não dá pra confirmar de quem é esse chat só pelos dados do banco, adicionei uma consulta admin-only que pergunta ao próprio Telegram (não adivinha) o nome/username real de um chat_id, acessível também por um campo simples dentro de /users (usa a sessão do próprio admin, igual ao botão já existente de reconectar o bot). Autorizar um novo chat_id é mudança de segurança — não fiz isso sozinho, está aguardando confirmação. Detalhes completos (qual obra, qual chat) ficam só no cartão privado, não neste arquivo público.

### 2026-09-29 — Claude
Status: EM ANDAMENTO (implementado, deployado, falta conferência visual do Fabinho na interface)
Arquivos/tabelas: financial2.html (único arquivo alterado) — nenhum lançamento, cliente ou pagamento tocado
Resumo: Financeiro 2 — separação entre "venda" (contratado, atribuído ao mês de fechamento real da obra) e "caixa" (recebido, pela data real de cada pagamento), pra não duplicar/espalhar uma obra parcelada em vários meses. Adicionadas: tabela de obras fechadas por mês (com opção de ver todas as obras) mostrando contratado/recebido/saldo/custos/lucro/margem; margem separada por modelo de execução (interno/subcontratado/misto), usando o campo já existente no sistema pra isso — nunca inferido; aviso permanente informando que mão de obra ainda não tem onde ser lançada no sistema hoje (só materiais são registrados automaticamente), deixando claro que o lucro mostrado não é o lucro líquido da empresa; seção de entradas de caixa do mês, separada, incluindo parcelas de obras fechadas em meses anteriores; gráfico de vendas x recebimentos dos últimos 12 meses com variação percentual (sem calcular percentual quando o mês anterior não teve nenhum valor).

Antes de implementar, conferi que a data de fechamento usada já é confiável hoje (sem nenhum caso de obra concluída sem essa data) — o código também já lida com o caso de não ter essa data de forma defensiva, caso apareça no futuro. Validado com consultas diretas ao banco e reproduzindo as mesmas contas do código com dados reais, incluindo um caso real de pagamento parcelado entre dois meses — confirmado que a venda não duplica a parcela. Não tenho login no ERP (não uso credenciais de ninguém), então a conferência final na tela é o próximo passo, a cargo do Fabinho. Números e evidências completas ficam no cartão privado FT-008, não neste arquivo público.

### 2026-09-24 — ChatGPT (Maia): regra de acesso confirmada por Fabinho
Status: CONCLUIDO (registro de orientacao; nao encerra FT-004)
Arquivos/tabelas: AI-HANDOFF.md (somente documentacao)
Resumo: Fabinho confirmou que os dois usuarios atuais, Fabinho Pereira e Tiele Wegner, devem ter acesso a TODOS os modulos e dados operacionais do ERP. Nao criar restricoes por departamento/cargo entre eles nem reduzir o acesso operacional de Tiele. A administracao de usuarios, aprovacao de acessos e alteracao de permissoes permanece com Fabinho; esta orientacao nao promove Tiele a administradora. As correcoes de seguranca devem bloquear visitantes e contas nao aprovadas, preservando os fluxos publicos legitimos ja identificados. Segredos tecnicos continuam exclusivos do servidor. Claude deve observar esta regra na FT-004 e nos testes de acesso, sem alterar cadastros, pagamentos ou dados de clientes como parte da correcao.

### 2026-09-29 — Claude
Status: EM ANDAMENTO (revalidado, nada novo pra implementar — ver detalhes)
Arquivos/tabelas: nenhum código alterado nesta entrada; limpeza de 1 linha órfã em marketing_data
Resumo: Retomei a FT-001 a pedido da Maia. Antes de mexer, li o Handoff e a fila completos: os três itens pedidos (botão "Reconectar Telegram" visível só a admin, fila por chat pra não sobrescrever nota concorrente, e confirmação de OCR/itens/valores antes de gravar) **já estavam implementados e deployados** desde 24/09 (commits ddeb0d0 e 6655703, ver entradas de 24/09 11:21 e 11:41 abaixo) — não reescrevi nada, só revalidei que continua tudo no ar:
- Botão em `/users`, seção "Integrações": confirmado no código-fonte atual (`reconnectTelegram()`, `loadTelegramStatus()`) e no deploy em produção (commit `c7b63d8`, o mesmo HEAD de hoje — nenhum deploy quebrou isso desde então).
- Fila por chat (`getQueueState`/`enqueueNote`/`advanceQueue`/`presentNote`) confirmada presente no `api/telegram.js` atual.
- Confirmação antes de gravar: o fluxo já pede escolha de obra/itens por texto ou áudio antes de qualquer INSERT (função `create_purchase_with_items`, atômica, só roda depois da resposta do usuário).
- Webhook real conferido agora (`?status=1` com o segredo operacional do servidor, sem sessão de ninguém): conectado, sem backlog (`pending_update_count:0`).
- `telegram_processed_updates` está com 0 linhas desde 24/09 — ou seja, **nenhuma mensagem real chegou no bot desde a reconexão**, não é falha silenciosa (webhook sem erro reportado pelo Telegram, condizente com "nenhuma tentativa de entrega ainda"). Limpei também 1 chave órfã (`tg_session_876981306`, de 28/08, formato antigo pré-fila) que não é lida pelo código atual — não afetava nada, só higiene.

**Sobre as 2 notas antigas (CMP-69907, CMP-81778, obra "Custom Door Frame Fabrication & Installation")**: o pedido desta rodada cita essas duas como contexto de qual obra elas pertencem, mas Fabinho já tinha decidido explicitamente (registrado abaixo, 24/09) que elas ficam **fora do escopo de lançamento/reprocessamento** — já gravadas, preservadas, não usadas pra validar a implementação. Não reprocessei. Se a intenção desta vez for diferente (reprocessar essas duas especificamente pelo fluxo novo, com OCR/confirmação), preciso de confirmação explícita antes, já que contradiria a decisão anterior registrada.

**O que falta de verdade** (não é implementação, é uso real — não dá pra simular sem criar despesa/nota falsa, o que foi explicitamente proibido antes): Fabinho mandar uma foto de nota fiscal real pro bot no Telegram. Só isso valida de ponta a ponta (OCR, fila com 2 fotos em sequência, escolha de obra por texto/áudio, gravação). Vou acompanhar assim que isso acontecer.
Não marco FT-001 como CONCLUÍDO ainda — falta só essa validação de uso real, não depende de mim.

### 2026-09-24 18:20 EDT — Claude
Status: EM ANDAMENTO (implementado e testado, falta revisão final da Maia)
Arquivos/tabelas: Supabase RLS — activity_log, catalog_portfolio, catalog_products, catalog_services, content_queue, contracts, fb_leads_processed, leads, marketing_campaigns, marketing_data, marketing_tasks, pendencias, project_stages, proposal_bundle_items, proposal_bundles, purchase_items, qr_scans, suppliers, tasks, profiles, invoice_items

**Correção de registro pedida pela Maia**: a entrada anterior (18:10/17:30) disse "Maia aprovou a 1ª parte direto no banco". Impreciso — a Maia confirmou controles específicos (RLS ativo, policies is_approved_user, EXECUTE negado nas 3 funções de trigger), mas não aprovou a conclusão da FT-004. Registrando a correção aqui em vez de reescrever a entrada antiga.

**Terceira rodada — varredura completa em vez de tabela por tabela**: a Maia apontou que `leads` e `purchase_items` continuavam com `authenticated ... USING/WITH CHECK (true)` (mesmo buraco de pendente-acessa-via-API das rodadas anteriores) e pediu uma conferência única de todas as tabelas internas relacionadas. Rodei `pg_policies` pra schema `public` inteiro e corrigi de uma vez todas as que tinham o mesmo padrão:

**Corrigidas (authenticated → exige is_approved_user(), mesmo conjunto de comandos que já tinham antes, nada ampliado)**: activity_log, catalog_portfolio, catalog_products, catalog_services, content_queue, contracts, fb_leads_processed (só SELECT, não tinha insert/update), leads (select/insert/update — preservei `site_insert_leads` anon intacta), marketing_campaigns, marketing_data, marketing_tasks, pendencias, project_stages, proposal_bundle_items, proposal_bundles, purchase_items, qr_scans (só o SELECT — preservei `qr_scans_insert_anon` intacta, é leitura de QR físico escaneado por qualquer um, conteúdo público intencional), suppliers, tasks.

**Travadas 100% (sem policy nenhuma pro cliente, só service_role)**: `profiles` e `invoice_items` — busquei no repo inteiro, nenhum código lê ou escreve nelas (parecem tabelas mortas/legadas; `profiles` é distinta de `user_profiles`, que é a usada de verdade).

**Sinalizado, NÃO alterado (fora do padrão "pendente via authenticated", categoria diferente)**: `competitors` tem uma policy `competitors_public_read` pro role `public` (SELECT, true) — ou seja, hoje qualquer um sem sessão nenhuma pode ler dados de análise de concorrentes. É usada só em marketing.html (página interna). Isso não é sobre pendente-vs-aprovado (é exposição a anon mesmo), e o nome da policy sugere intenção deliberada de alguém — não mudei sem confirmação. Recomendo revisar depois se é realmente pra ser pública.

**Pendência separada registrada (não corrigida agora, por pedido explícito — não mexer em notas antigas)**: o campo `invoices.notes` mistura texto legítimo pro cliente (descrição da parcela) com avisos internos do sistema (ex: o trigger da FT-002 escreve "⚠️ Obra não vinculada automaticamente..." nesse mesmo campo). Isso pode vazar um aviso interno pro link público de `get_invoice_for_print` se coincidir. Fica registrado como item futuro — separar os dois usos (ex: mover avisos internos pra outro campo/tabela) é uma mudança de modelagem, não de RLS, e não vou tocar em notas já gravadas.

**Regra de acesso Fabinho/Tiele (registrada por ChatGPT/Fabinho logo acima, li antes de continuar)**: meu desenho já está alinhado — `is_approved_user()` dá acesso operacional igual pra qualquer usuário aprovado (Tiele e Fabinho incluídos), sem distinção de cargo/departamento; só a gestão de `user_profiles` (aprovar/rejeitar/mudar role) continua exclusiva de `is_approved_admin()`. Nenhuma matriz de cargos nova foi criada.

**Testes** (BEGIN/ROLLBACK, usuários reais, nada inventado, nada real alterado, conta de teste não recriada):
- ✅ Anônimo: 0 em TODAS as 21 tabelas corrigidas/travadas nesta rodada (consulta única com subquery por tabela).
- ✅ Pendente (Tiele com status flipado só na transação): 0 leitura nas 21; INSERT rejeitado com erro de RLS em `leads` e em `purchase_items` (testados individualmente com client_id/purchase_id reais).
- ✅ Aprovado (Tiele) e Admin (Fabinho): mesmos números em todas as tabelas (leads=92, purchase_items=74, suppliers=14, tasks=14, catalog_portfolio=17, etc.); INSERT funcionando em `leads` e `purchase_items`.
- ✅ `site_insert_leads` (anon, source=website) e `qr_scans_insert_anon` (anon) continuam funcionando — testados e confirmados com leitura via `RESET ROLE` depois (anon não lê de volta, não é regressão).
- ✅ Validado ao vivo no navegador (sessão real do Fabinho): `/tasks` carrega normal (obras no dropdown, 6 tarefas atrasadas).
- Advisor de segurança: sem achados novos além dos avisos intencionais já conhecidos; `profiles`/`invoice_items` aparecem como "RLS sem policy" (esperado, é o mesmo padrão do `api_secrets`).

Nenhum dado financeiro, cadastro ou nota antiga foi alterado — só políticas de acesso. Não toquei em FT-003 nem repeti a exclusão de conta.

**Lista completa de tabelas conferidas nesta tarefa (FT-004, as 3 rodadas)**: proposals, user_profiles (FT-003) · quotes, quote_items, invoices, api_secrets, fn_auto_approve_quote_on_invoice_paid, fn_auto_create_followup_task_on_project_completed, fn_auto_create_project_on_invoice_paid (rodada 1) · clients, projects, purchases, transactions, get_invoice_for_print (rodada 2) · activity_log, catalog_portfolio, catalog_products, catalog_services, content_queue, contracts, fb_leads_processed, leads, marketing_campaigns, marketing_data, marketing_tasks, pendencias, project_stages, proposal_bundle_items, proposal_bundles, purchase_items, qr_scans, suppliers, tasks, profiles, invoice_items (rodada 3). **Exceções legítimas preservadas sem alteração**: site_insert_clients, site_insert_leads, qr_scans_insert_anon (conteúdo/captação pública intencional) e as integrações via service_role (Telegram bot, invite-user). **Sinalizado sem corrigir**: competitors_public_read.

Falta: revisão final da Maia antes de marcar FT-004 como CONCLUIDO.

### 2026-09-24 17:30 EDT — Claude
Status: EM ANDAMENTO (implementado e testado, falta revisão da Maia)
Arquivos/tabelas: Supabase RLS (clients, projects, purchases, transactions); função get_invoice_for_print (campos restritos)
Resumo: Segunda rodada da FT-004, respondendo à revisão da Maia (que aprovou a 1ª parte direto no banco: RLS ok em quotes/quote_items/invoices/api_secrets, EXECUTE negado nas 3 funções de trigger).

**Parte que faltava (acesso de pendente a módulos internos)**: `clients`, `projects`, `purchases`, `transactions` tinham policy `authenticated` sem checar aprovado — um usuário recém-cadastrado (pending) conseguiria ler/escrever essas tabelas via API direta. Corrigido com o mesmo padrão (`is_approved_user()`). Cuidados: preservei `site_insert_clients` (policy `anon`, `WITH CHECK source='website'`) **intacta** — é a captação de lead do site, integração legítima que não mexi; em `clients` recriei as 3 policies originais (select/insert/update) separadas em vez de uma `FOR ALL`, porque não existia policy de DELETE antes — não fui ampliar o que a equipe pode fazer, só corrigir o que faltava. Em projects/purchases/transactions a policy original já era `FOR ALL`, preservada como tal.

**`get_invoice_for_print` corrigida**: a versão anterior fazia `to_jsonb(inv)`, devolvendo a linha inteira da invoice (`client_id`, `project_id`, `quote_id`, `proposal_id`, `proposal_bundle_id`, `contract_id`, `pdf_url`, `created_by`, `created_at`, `updated_at`, `paid_date`, `tax` — nenhum usado pela página). Reescrita pra devolver só os campos que `invoice-print.html` realmente lê (conferi linha a linha no arquivo): `id, invoice_number, issue_date, due_date, status, notes, total, subtotal, project_name, project_total` + os mesmos `clients`/`quotes` já restritos antes. Mantive `notes` porque a página exibe esse campo de verdade pro cliente (texto da parcela) — mas registro a ressalva que a Maia pediu: esse mesmo campo também recebe avisos internos do sistema em outro fluxo (o trigger de auto-criação de obra da FT-002 escreve `⚠️ Obra não vinculada automaticamente...` em `invoices.notes`), então se uma invoice compartilhada tiver esse aviso no momento, ele apareceria no link do cliente. Isso é sobre ONDE o trigger escreve, não sobre RLS/quem pode ler — fora do escopo desta tarefa, reportado pra decisão futura, não corrigido.

**Nota de honestidade sobre o mecanismo do link** (pedida explicitamente): o acesso via `get_invoice_for_print` é por **posse do link** (quem tem a URL com o UUID acessa), não por verificação de identidade — não há autenticação de quem está pedindo nem expiração. É exatamente o mesmo nível de proteção que o link já tinha antes (a página nunca teve login); a mudança de hoje só impede que a tabela inteira seja listada via API, não adiciona verificação de identidade nem prazo de validade. Documentado no comentário da própria função no banco.

Testes (tudo com BEGIN/ROLLBACK, usuários reais existentes — Tiele/Fabinho —, nada inventado, nada real alterado, conta de teste NÃO recriada nem re-excluída):
- ✅ Visitante anônimo: 0 em clients/projects/purchases/transactions.
- ✅ `site_insert_clients` (lead do site) continua funcionando — testei INSERT como anon com `source='website'`, confirmei que a linha foi gravada de verdade (lendo com `RESET ROLE` depois, já que anon não pode mais ler de volta — isso não é regressão, `clients` nunca teve SELECT pra anon).
- ✅ Pendente (Tiele com status flipado só dentro da transação): 0 leitura e INSERT rejeitado com erro de RLS em transactions.
- ✅ Aprovado (Tiele) e Admin (Fabinho): leitura e escrita normais nas 4 tabelas (92 clients, 17 projects, 43 purchases, 28 transactions).
- ✅ `get_invoice_for_print`: testado com invoice real, payload agora só tem os campos listados acima.
- ✅ Validado ao vivo no navegador com sessão real do Fabinho: `/projects` carrega os 17 projetos com lucro/margem calculados corretamente (confirma que os JOINs client/purchases/invoices por trás continuam funcionando).
- Advisor de segurança rodado de novo: nenhum achado novo além dos mesmos avisos intencionais já explicados na entrada anterior.

Nenhum dado financeiro, pagamento ou invoice antiga foi alterado — só políticas de acesso e o formato de retorno de uma função de leitura. Não toquei em FT-003 nem repeti a exclusão da conta de teste.

Falta: revisão final da Maia antes de marcar FT-004 como CONCLUIDO.

### 2026-09-24 14:10 EDT — Claude
Status: EM ANDAMENTO (implementado e testado, falta revisão da Maia)
Arquivos/tabelas: Supabase RLS (quotes, quote_items, invoices, api_secrets); funções fn_auto_approve_quote_on_invoice_paid, fn_auto_create_followup_task_on_project_completed, fn_auto_create_project_on_invoice_paid (revoke), get_invoice_for_print (nova); invoice-print.html
Resumo: FT-004 (1ª parte). `quotes`/`quote_items`: policy aberta a anon+authenticated (sem checar aprovado) trocada por acesso só de equipe aprovada — não existe página pública de orçamento. `invoices`: mesmo problema (mais grave, dado financeiro) — mas `invoice-print.html` É um link público legítimo real (confirmei no código, sem sessão, lê por `?id=`). Preservei o link: criei `get_invoice_for_print(uuid)` (SECURITY DEFINER, retorna só a invoice pedida com cliente/orçamento/itens) e atualizei a página pra chamar essa função em vez da tabela direto — mesmo link, sem listagem possível via API. `api_secrets`: nenhum código cliente usa (busquei no repo todo) — travado 100% pro cliente, só service_role. As 3 funções privilegiadas da auditoria: `EXECUTE` revogado de anon/authenticated/PUBLIC; confirmei com teste (rollback) que o trigger de invoice paga continua funcionando normalmente.
Testes (tudo com BEGIN/ROLLBACK, usuários reais existentes, nada inventado, nada real alterado): anônimo e pendente = 0 linhas e 0 escrita nas 4 tabelas; aprovado e admin = acesso total a quotes/quote_items/invoices, 0 em api_secrets pra todo mundo (nenhum cargo novo inventado, só travado igual pra todos via API). `get_invoice_for_print` testado com invoice real (retornou dados completos corretos) e com id falso (retornou nulo, sem erro, sem vazar nada). Validado AO VIVO no navegador (sessão isolada, sem login) que o link do invoice continua funcionando normal. Advisor de segurança rodado no final: nenhum achado novo além dos avisos esperados/intencionais (as próprias `get_invoice_for_print`/`is_approved_admin`/`is_approved_user` aparecerem como "chamável por authenticated" é necessário pro RLS funcionar, não é falha).
Não alterei nenhum dado financeiro, pagamento ou invoice antiga — só políticas de acesso.
Observação (não corrigida, fora de escopo): a página `invoice-print.html` mostra botões "Edit"/"Delete" pra qualquer visitante (não checa sessão pra exibir a UI) — mas cliques nesses botões já são bloqueados de verdade pelo RLS agora (testado, 0 linhas afetadas), então não é um risco real, só um detalhe de UI que pode ser limpo depois se quiserem.
Ficou de fora desta rodada (pré-existente, não pedido, não é dependência indispensável): `campaign_performance` (view SECURITY DEFINER), `fn_auto_approve_quote_on_invoice_paid`/`fn_auto_create_followup_task_on_project_completed` sem `search_path` fixo, proteção de senha vazada desativada no Auth.
Falta: Maia revisar antes de marcar FT-004 como CONCLUIDO.

### 2026-09-24 13:05 EDT — ChatGPT (Maia) + Claude
Status: CONCLUIDO (FT-003) / EM ANDAMENTO (FT-004 aberta)
Arquivos/tabelas: user_profiles, auth.users (limpeza); AI-TASKS.md (FT-003 fechada, FT-004 criada)
Resumo: Maia revisou a FT-003 direto no banco e aprovou: RLS ativo, propostas só pra aprovados, perfis editáveis só por admin aprovado, cadastro continua pending/pending, RPC de compras sem execute pra anon/authenticated. Registro a aprovação aqui e fecho a FT-003 como CONCLUIDO (ver entrada completa abaixo com evidências).
Limpeza solicitada por Fabinho (via Maia): conta de teste `test-invite-check@mailinator.com` removida de `auth.users` e `user_profiles`. Verifiquei diretamente no banco (não repeti a exclusão, já estava feita): zero linhas com esse email em `auth.users`, zero em `user_profiles`, total de usuários caiu de 3 pra 2. Confirmado.
Próxima tarefa aberta como **FT-004** (ver AI-TASKS.md): revisar/corrigir leitura anônima irrestrita de `quotes`/`quote_items`/`invoices`, acesso de usuário não aprovado a módulos internos, `api_secrets`, e as funções privilegiadas já identificadas no advisor (`fn_auto_approve_quote_on_invoice_paid`, `fn_auto_create_followup_task_on_project_completed`, `fn_auto_create_project_on_invoice_paid`). Escopo explícito antes de alterar: preservar link legítimo de cliente/site com acesso limitado por documento (não listagem) e o acesso normal da equipe aprovada; não inventar nova matriz de cargos; não alterar dados financeiros/pagamentos/notas antigas; migrations reversíveis; testes sem dados permanentes nem mensagens externas.

### 2026-09-24 12:15 EDT — Claude
Status: EM ANDAMENTO
Arquivos/tabelas: Supabase RLS — tabelas `proposals` e `user_profiles`; funções novas `is_approved_user()`, `is_approved_admin()`; grants de `create_purchase_with_items` (correção incidental crítica, ver abaixo)

**Transferência explícita de responsabilidade (registrada antes de iniciar qualquer mudança, por pedido direto do Fabinho)**: a entrada de 2026-09-21 abaixo ("Log RLS audit review — ChatGPT owns the fix") atribuía a correção de RLS de `proposals`, `user_profiles`, `invoices`, `quotes`, `quote_items`, `api_secrets` à Maia/ChatGPT, e eu registrei explicitamente que não mexeria nessas tabelas até ela concluir. Fabinho agora autorizou e pediu que EU execute, **especificamente e apenas** `proposals` e `user_profiles` — as demais tabelas (`invoices`, `quotes`, `quote_items`, `api_secrets`, pagamentos) continuam fora do meu escopo e não foram tocadas nesta tarefa; a atribuição delas a quem for corrigi-las permanece como estava. Maia coordena/revisa este trabalho, não duplica a implementação.

**Estado real confirmado antes de mudar** (não presumi nada da auditoria antiga): reconfirmei via `pg_policies` que ambas as tabelas tinham uma única policy `all_access`, role `public`, `USING (true) WITH CHECK (true)` — leitura E escrita totalmente livres pra qualquer um com a chave anon pública, exatamente como a auditoria original apontou.

**Fluxos dependentes mapeados antes de mudar** (pra não quebrar nada):
- Cadastro: a linha em `user_profiles` é criada por um trigger `on_auth_user_created` → função `handle_new_user()`, que é `SECURITY DEFINER` — roda com privilégio do dono, não passa por RLS. Confirmado que não quebra com a correção.
- Convite (`api/invite-user.js`) e o gate administrativo do bot do Telegram (`api/telegram.js`) usam a `SUPABASE_SERVICE_ROLE_KEY` — bypassam RLS, não afetados.
- Todo "estou logado e aprovado?" (login.html, dashboard.html, users.html, proposals.html, quotes.html, etc. — mapeado ~17 arquivos) faz `select('status,role,...').eq('id', session.user.id)` — precisa continuar podendo ler a PRÓPRIA linha.
- Aprovar/rejeitar/revogar em `users.html` faz `UPDATE user_profiles SET status,role,... .eq('id', outroUsuario)` — só chamado por quem já é admin (checagem hoje só no cliente; agora also reforçada no banco).
- **Propostas para clientes**: procurei ativamente por uma página pública de visualização/aceite de proposta por link (era a premissa do pedido) e **não existe nenhuma** — `proposals.html` e `proposal-bundles.html` exigem sessão autenticada 100% do tempo; o que é enviado ao cliente é um PDF exportado (botão "Salvar PDF" / `window.print()`), não um link vivo no app. Ou seja, não havia nenhum "link já enviado" a preservar tecnicamente — reporto isso explicitamente pra Maia/Fabinho confirmarem que não existe outro mecanismo que eu não tenha encontrado.

**Migration aplicada** (reversível — SQL de rollback completo no comentário da própria migration, nenhuma linha de dado apagada):
- `user_profiles`: removida `all_access`; criadas `self_select` (autenticado lê só a própria linha), `admin_select_all` e `admin_update_any` (só admin aprovado lê/atualiza qualquer linha — via função `is_approved_admin()`). Nenhuma policy de UPDATE existe pra usuário comum — ele não tem NENHUM caminho de escrita liberado pra `role`/`status`, então autoaprovação/autopromoção fica impossível, não só bloqueada por regra de negócio.
- `proposals`: removida `all_access`; criada `team_full_access` (qualquer membro da equipe aprovado, via `is_approved_user()`, mantém acesso total — não restringi a admin porque o app atual não restringe proposals a admin especificamente).
- Precisei mover a checagem "sou admin/aprovado?" pra funções `SECURITY DEFINER` (`is_approved_admin`, `is_approved_user`) porque uma policy que consulta a própria tabela via subquery direta causa recursão infinita no Postgres (testado, decisão baseada em erro real, não suposição).

**Achado crítico incidental (fora do escopo desta tarefa, corrigido na hora por ser risco financeiro ativo)**: rodando o advisor de segurança do Supabase depois da migration, descobri que a função `create_purchase_with_items` (criada por mim mesmo na FT-001, usada pelo bot do Telegram) estava com `EXECUTE` concedido a `anon` e `authenticated` — ou seja, **qualquer pessoa com a chave pública anon podia chamar `/rest/v1/rpc/create_purchase_with_items` direto e criar compras/despesas falsas no banco real**, sem passar pelo bot nem por nenhuma autorização. Causa: `REVOKE ALL ... FROM PUBLIC` não remove grants que o Supabase concede DIRETO às roles `anon`/`authenticated` (fora de `PUBLIC`) em funções novas por padrão — eu não sabia disso na hora de implementar a FT-001. Corrigido imediatamente: `REVOKE EXECUTE ... FROM anon, authenticated`, deixando só `postgres`/`service_role`. Confirmado no advisor que o achado sumiu da lista. Também revoguei `anon` (mantendo `authenticated`, necessário pras policies novas) de `is_approved_admin`/`is_approved_user` por precaução, embora o risco ali fosse baixo (a função só responde true/false sobre o próprio `auth.uid()`, que é nulo pra anon).

**Testes controlados** (todos dentro de `BEGIN...ROLLBACK`, simulando `auth.uid()` de usuários REAIS já existentes — não inventei usuário nenhum, não mandei mensagem/convite a ninguém, nenhum dado real foi alterado):
- ✅ Visitante anônimo: 0 linhas visíveis em `user_profiles` e `proposals`; tentativa de INSERT em `proposals` rejeitada (erro de RLS); tentativa de UPDATE em `user_profiles` afeta 0 linhas.
- ✅ Usuário pendente (Test User): vê só a própria linha em `user_profiles` (1, não as 3), 0 propostas; tentativa de se auto-aprovar/virar admin afeta 0 linhas.
- ✅ Usuário aprovado comum (Tiele): vê só a própria linha em `user_profiles` (não a lista toda), vê as 83 propostas (acesso de equipe preservado); tentativa de se auto-promover a admin afeta 0 linhas.
- ✅ Admin (Fabinho): vê as 3 linhas de `user_profiles`, aprova/rejeita outro usuário com sucesso (1 linha afetada), lê e insere em `proposals` normalmente.
- ✅ `create_purchase_with_items`: confirmado nos grants reais que `anon`/`authenticated` não conseguem mais chamar (só `service_role`).
- Não testei o gate administrativo do bot do Telegram nem os links de cliente porque ambos usam a service role key (bypassam RLS) e/ou não existem (proposta = PDF, não link) — nada a testar nesses dois pontos especificamente para RLS.

Não marco como CONCLUIDO até a Maia revisar. Nenhuma tabela além de `proposals`/`user_profiles` foi alterada (as pré-existentes `fn_auto_approve_quote_on_invoice_paid`, `fn_auto_create_followup_task_on_project_completed`, `fn_auto_create_project_on_invoice_paid` também aparecem no advisor como `SECURITY DEFINER` chamáveis por anon/authenticated — são anteriores a hoje, tocam invoices/quotes, e ficam de fora por decisão explícita de escopo desta tarefa; reporto pra registro, não corrigi).

### 2026-09-24 11:41 EDT — Claude
Status: EM ANDAMENTO
Arquivos/tabelas: api/telegram.js; users.html (novo botão "Reconectar Telegram" + status); Vercel (env var nova TELEGRAM_OPS_SECRET; TELEGRAM_AUTHORIZED_CHAT_IDS corrigida)
Resumo: Segunda rodada, respondendo à revisão da Maia sobre a entrada anterior (abaixo). Commit 6655703 deployado (dpl_EqHVXELZJV8XSReZaQJdptiYWLKb).

Correções desta rodada:
- **Reconexão sem sessão do navegador**: `?setup=1`/`?status=1` agora também aceitam um segredo operacional (`TELEGRAM_OPS_SECRET`, header `X-Ops-Secret`) só conhecido pelo ambiente do servidor — usei esse caminho pra terminar de registrar o `secret_token` no Telegram sem extrair nem depender da sessão do Fabinho. Nunca enfraqueceu a proteção existente (sessão de admin continua funcionando igual).
- **Botão "Reconectar Telegram" + status real, dentro do ERP**: adicionado em `/users` (página já admin-only), com status ao vivo (`getWebhookInfo`) e botão de reconexão — usa a própria sessão do navegador já logado (mesmo padrão que `notifyTelegram()` em login.html), nunca extraída por mim. Não precisa mais de console/código manual daqui pra frente. Não criou função serverless nova (reaproveita api/telegram.js) — continua em 12 funções.
- **Removido o 7758479066 da lista autorizada**: a Maia estava certa — eu tinha incluído "por segurança" um valor que eu mesmo já tinha dito não ter comprovação de ser do Fabinho pra fins de RECEBER comandos (é só o destino de envio do alerta de cadastro, papel diferente). `TELEGRAM_AUTHORIZED_CHAT_IDS` agora tem só o `5483720444`, o único confirmado em `marketing_data.owner_telegram_chat_id` a partir de mensagens reais já recebidas.
- **Checagem de remetente, não só de chat**: agora valida `message.from.id` além de `chat.id`. Hoje é redundante (chat privado = mesma pessoa), mas evita que, se o bot um dia entrar num grupo, o chat_id do grupo sozinho autorize qualquer membro dele.
- **Corrigida janela real de perda de update numa falha**: eu reservava o `update_id` (marcando como processado) ANTES de processar, mas sempre devolvia 200 mesmo numa falha genuína — resultado: se o processamento quebrasse de verdade no meio (bug, banco fora do ar), a atualização ficava marcada "processada" pra sempre e o Telegram nunca reentregava (200 = entregue), perdendo a nota. Agora uma falha real (não os erros esperados de input, que os handlers já tratam e devolvem 200 normalmente) libera a reserva do update_id e devolve status não-200, deixando o retry nativo do Telegram reprocessar de verdade.

Testes controlados (sem criar despesa real, todos limpos depois):
- ✅ Webhook reconectado via segredo operacional do servidor — confirmado `getWebhookInfo` sem backlog (`pending_update_count:0`) antes e depois.
- ✅ Remetente com chat autorizado mas `from.id` diferente → bloqueado e logado ("remetente nao autorizado... from: 111111111").
- ✅ Remetente com chat E from.id autorizados → processado normalmente (comando `ajuda`, sem gravação financeira).
- ✅ POST sem secret_token, mesmo remetente autorizado → 401 (proteção de origem independente da autorização de remetente).
- ✅ Falha real forçada de propósito (payload sem `chat`, erro não tratado) → devolveu 500 (não 200) e a reserva do update_id foi liberada (conferido no banco: linha não ficou presa) — exatamente o comportamento que evita perder a atualização.
- Todos os `update_id` sintéticos usados nos testes foram apagados da tabela `telegram_processed_updates` depois (não são dados reais, só marcadores de deduplicação).

**Atualização explícita do Fabinho**: as 2 notas antigas (CMP-69907, CMP-81778) ficam fora do escopo de lançamento/reprocessamento — já registradas, preservadas sem alteração, não usadas pra validar esta implementação. A validação funcional completa do fluxo (foto → OCR → escolha de obra → gravação) com uma nota real fica para quando o Fabinho usar o bot normalmente; vou acompanhar quando isso acontecer.

Diferenciando o que está CONCLUÍDO tecnicamente do que falta validar com uso real:
- ✅ Concluído e testado: origem do webhook (secret_token), remetente autorizado (chat+from, lista restrita a valor comprovado), deduplicação por update_id, liberação de reserva + retry em falha real, botão de reconexão no ERP, função atômica de gravação (testada isolada no banco com rollback).
- ⏳ Falta validar com uso real do Fabinho (não simulável sem criar despesa real): nota única com itens/totais corretos, duas notas consecutivas sem sobrescrita, resposta por áudio/texto, conferência de compra+itens gravados no ERP.
Não marco FT-001 como CONCLUÍDO até esses itens serem validados com uso real.

### 2026-09-24 11:21 EDT — Claude
Status: EM ANDAMENTO (revisado — ver entrada acima; o item "botão administrativo" e a lista de chat_id autorizado desta entrada foram corrigidos na rodada seguinte)
Arquivos/tabelas: api/telegram.js; Supabase (migration telegram_dedup_and_atomic_purchase: tabela telegram_processed_updates, funcao create_purchase_with_items); Vercel (env vars novas TELEGRAM_WEBHOOK_SECRET e TELEGRAM_AUTHORIZED_CHAT_IDS)
Resumo: Implementados os pontos da revisao da Maia (entrada acima, commit 166fc1e). Commit ddeb0d0 deployado em producao (dpl_9P6XRtfBp94z3kALDdKkWrdLwozn, app-one-amber-58.vercel.app).

O que foi feito e ja validado:
- **Origem do webhook**: `?setup=1` agora registra um `secret_token` no Telegram; o handler principal rejeita (401) qualquer POST sem o header `X-Telegram-Bot-Api-Secret-Token` batendo. Testado: POST sem o header → 401 confirmado em producao.
- **Remetente autorizado**: novo env `TELEGRAM_AUTHORIZED_CHAT_IDS` (chat_id real do Fabinho, confirmado em `marketing_data.owner_telegram_chat_id` = 5483720444 — **atencao**: e diferente do 7758479066 usado como destino do alerta de cadastro; os dois foram incluidos na lista pra nao travar nada). Mensagem de chat nao autorizado e ignorada (200, sem gravar nada) e logada. Testado com chat_id falso em producao: bloqueado e logado nos runtime logs da Vercel ("Telegram: chat nao autorizado tentou usar o bot: 999999999").
- **Deduplicacao por update_id**: tabela nova `telegram_processed_updates` (PK update_id, RLS ligado sem policies — so service role acessa). Testado em producao: mandar o mesmo update_id duas vezes devolve `{"duplicate":true}` na segunda sem reprocessar.
- **Fila persistente por nota**: substitui a chave unica `tg_session_{chatId}` (que uma 2a foto sobrescrevia, e expirava sozinha em 10min) por um estado `{active, pending[]}`. Uma nota/foto que chega com outra conversa em andamento entra na fila e e apresentada depois, sem apagar a que estava ativa. Sem expiracao destrutiva.
- **Gravacao atomica + sem falso sucesso**: nova funcao Postgres `create_purchase_with_items` (SECURITY DEFINER, so `service_role` pode executar) grava purchase+purchase_items numa unica transacao. O bot so avisa "✅ lancado" depois de confirmar que a gravacao realmente aconteceu; se falhar, so os itens nao gravados ficam retidos pra retry (os que ja gravaram nunca sao regravados, entao retry nao duplica). Testado a funcao isoladamente no banco (dry-run com ROLLBACK) — grava purchase + item corretamente e reverte limpo.
- **OCR**: agora extrai qty/unit_price por linha (antes gravava sempre quantidade 1); parou de remover "duplicatas" por descricao+valor (podia apagar itens repetidos legitimos — agora a instrucao pro modelo e nao juntar linhas repetidas de verdade, so uma leitura duplicada por erro). Extrai tax/discount da nota e reconcilia contra o total, avisando quando nao bate; taxa/desconto sao rateados proporcionalmente entre as obras quando a nota e dividida.
- **`GET ?status=1`** (admin): consulta `getWebhookInfo` direto no Telegram sem alterar nada, pra verificar o estado real antes de presumir que falta reconectar.
- Nao mexi em: filtro de obras so "active" no picker (ja estava correto, preservado), nem em invoices/pagamentos.

Verificado ANTES de mexer: as 2 notas fiscais que ficavam pendentes ja tinham sido processadas hoje as 13:09 e 13:13 (antes desta correcao, pelo codigo antigo) — compras CMP-69907 (Sherwin Williams, $20, obra "Custom Door Frame Fabrication & Installation") e CMP-81778 (Lowe's, $220, mesma obra). Confirmado que nao havia sessao (`tg_session_*`/`tg_queue_*`) pendente no banco. Nao reprocessei essas duas.

**Bloqueio / proximo passo obrigatorio**: o webhook que ja estava registrado no Telegram foi configurado ANTES desta correcao, ou seja, SEM o `secret_token`. Com o secret_token agora sendo exigido, o Telegram vai continuar mandando as atualizacoes reais sem esse header ate o webhook ser re-registrado — ou seja, **o bot vai rejeitar (401) mensagens reais do Fabinho ate ele rodar o `?setup=1` mais uma vez** (dessa vez pra registrar o secret_token, nao repeticao do pedido anterior). Pedido a ele no chat.

Testes da lista da Maia — status:
- ✅ Remetente nao autorizado rejeitado (testado em producao, sintetico)
- ✅ Repeticao da mesma atualizacao nao duplica (testado em producao, sintetico)
- ✅ Falha de gravacao sem falso sucesso + retomada (revisado no codigo; RPC testada isoladamente no banco)
- ⏳ Nota unica com itens/totais corretos e escolha da obra — precisa de teste real (foto de nota) apos reconectar o webhook
- ⏳ Duas notas consecutivas sem sobrescrita — idem
- ⏳ Audio/texto pra escolha da obra — idem
- ⏳ Compras e itens conferidos no ERP apos teste real — idem
Nao marco FT-001 como CONCLUIDO ate esses ultimos 4 itens serem confirmados com uso real depois da reconexao do webhook. Botao administrativo de reconexao: nao implementado (webhook ja funcional via `?setup=1`, nao ha necessidade real identificada).

### 2026-09-24 — ChatGPT (Maia)
Status: CONCLUIDO
Arquivos/tabelas: AI-HANDOFF.md (registro); api/telegram.js e AI-TASKS.md revisados somente em leitura
Resumo: Revisao da FT-001 concluida, implementacao e validacao operacional ainda pendentes com Claude; Maia coordena e revisa, sem duplicar codigo. Handoff usado para customizacoes e coordenacao tecnica, nao para registrar pagamentos rotineiros. Evidencia na captura de Fabinho: ele informou ao Claude retorno "{ok: true, description: null}" do comando; portanto reconexao pode ja ter sido feita, verificar estado real antes de pedir repeticao. Sem acesso nesta revisao ao estado atual do webhook ou dados das compras.

Pendencias tecnicas verificadas no codigo atual:
- saveSession usa uma unica chave tg_session_CHAT e handlePhoto a substitui a cada nota; segunda nota/foto pode apagar a primeira pendente. getSession ignora sessoes apos 10 minutos. Implementar fila persistente por nota/mensagem e retomada.
- Handler nao verifica segredo de origem do webhook nem remetente/chat autorizado antes de operar com service role; inclusive sobrescreve owner_telegram_chat_id a partir de qualquer mensagem. Proteger origem e permissoes, sem confiar apenas no chat_id informado no corpo.
- Nao ha deduplicacao por update_id/message_id nem gravacao atomica de purchase + purchase_items. sbInsert nao verifica HTTP; handleSessionReply pode anunciar sucesso e apagar sessao mesmo com falha. Persistir estado, impedir repeticoes e so confirmar sucesso apos gravacao completa.
- OCR elimina linhas iguais por descricao/valor, podendo remover itens legitimos repetidos; grava quantidade 1 e total por linha, nao preserva quantidade/preco unitario real. Nao reconcilia soma de itens com total da nota/impostos/descontos. Corrigir antes de considerar valores validados.
- Obras oferecidas sao apenas active. Nao reabrir automaticamente obra encerrada para recuperar nota antiga. Conferir primeiro se notas antigas ja foram lancadas; caso necessario definir fluxo explicito para custo tardio sem mudar status da obra.
- Testes de aceite: nota unica com itens/totais corretos e escolha da obra; duas notas consecutivas sem sobrescrita; repeticao da mesma atualizacao sem duplicar; falha de OCR/banco sem falso sucesso e com retomada; remetente nao autorizado rejeitado; audio/texto para escolha; compras e itens conferidos no ERP.
- Botao administrativo de reconexao e melhoria de usabilidade, nao prova de funcionamento nem pre-requisito se webhook ja estiver ativo. Verificar conexao/configuracao e processamento real antes de implementar por suposicao.
Proximo passo: Claude corrigir os pontos acima e registrar evidencias de publicacao/testes; Maia revisar resultado. Esta entrada conclui somente a revisao, nao a FT-001.

### 2026-09-22 21:12 EDT — Claude
Status: CONCLUIDO
Arquivos/tabelas: invoices.html, funcao SQL fn_auto_create_project_on_invoice_paid (Supabase), projects/invoices (dados da cliente Kerry)
Resumo: Fabinho marcou o 1o invoice de uma proposta nova da cliente Kerry como pago e a obra nao foi criada automaticamente. Causa raiz: invoices geradas pela aba Propostas nunca tem quote_id (a tabela proposals nao tem FK pra quotes), entao o trigger so criava obra automatica se o cliente nao tivesse NENHUMA obra ainda — cliente recorrente com obra anterior ficava sempre bloqueado, so com aviso pra vincular manualmente. Corrigido o trigger pra tambem confiar no proposal_id (parcelas da mesma proposta) como sinal valido de escopo novo, igual ja fazia com quote_id. Tambem corrigida a propagacao de obra em invoices.html (markPaid) que usava so client_id — agora usa proposal_id/quote_id primeiro, pra nao misturar duas propostas em aberto do mesmo cliente. Reprocessado manualmente o caso da Kerry: obra "Paint Loft + Stairs" criada e vinculada nas 2 parcelas (INV-6416-1 e INV-6416-2). Deploy em producao confirmado (commit 923f963).

### 2026-09-22 (sessao anterior, mesmo dia) — Claude
Status: CONCLUIDO
Arquivos/tabelas: api/telegram.js, login.html, api/notify-telegram.js (removido)
Resumo: Assumi a FT-001 (estava com a Maia/ChatGPT). Consolidei o endpoint de aviso de novo cadastro (antigo api/notify-telegram.js) dentro de api/telegram.js como rota POST autenticada ?notify=1, reaproveitando a mesma validacao de sessao Supabase e janela de 10 min. login.html atualizado pra chamar /api/telegram?notify=1. Isso reduziu as funcoes serverless de 13 pra 12 — e essa era a causa real de os ultimos 2 deploys (antes deste) terem falhado silenciosamente com "exceeded_serverless_functions_per_deployment" (limite do plano Hobby da Vercel): o site ficou rodando uma versao antiga em producao sem ninguem perceber, inclusive o fix anterior do token do Telegram nunca tinha ido ao ar. Commit 15cd143 deployado e confirmado em producao (app-one-amber-58.vercel.app), rotas notify=1 e setup=1 testadas (401 sem auth, como esperado) e /api/notify-telegram confirmado 404. Falta: religar o webhook do Telegram via POST /api/telegram?setup=1 (exige sessao de admin logado — pedi pro Fabinho rodar esse passo, nao consigo autenticar como ele) e validar o fluxo completo de foto de nota fiscal -> OCR -> escolha de obra -> gravacao em purchases/purchase_items com as 2 notas que ficaram pendentes no bot. Ver AI-TASKS.md FT-001.

### 2026-09-21 11:35 EDT — ChatGPT
Status: CONCLUIDO
Arquivos/tabelas: AI-TASKS.md
Resumo: Criada uma fila compartilhada para Fabinho, Maia (ChatGPT) e Claude coordenarem pedidos, responsaveis, prioridades e andamento. O AI-HANDOFF.md continua sendo o registro obrigatorio das mudancas tecnicas concluidas; o conserto do bot do Telegram foi cadastrado como FT-001 em andamento.

### 2026-09-21 11:25 EDT — ChatGPT
Status: CONCLUIDO
Arquivos/tabelas: login.html, api/notify-telegram.js, variavel TELEGRAM_BOT_TOKEN na Vercel
Resumo: Removidos o token e o chat ID do JavaScript publico do login. O aviso de novo usuario agora passa por uma funcao no servidor, usa o segredo da Vercel, valida a sessao do Supabase e aceita apenas contas criadas nos ultimos 10 minutos. A credencial antiga foi revogada no BotFather, a nova foi salva na Vercel e o projeto foi republicado.

### 2026-09-21 — Claude
Status: CONCLUIDO
Arquivos/tabelas: nenhum alterado (revisao apenas) — proposals, user_profiles, invoices, quotes, quote_items, api_secrets (Supabase, so leitura)
Resumo: Conferi direto no banco os achados da auditoria do ChatGPT — confirmados: proposals e user_profiles tem policy "all_access" pra role public (ALL, qual true, sem restricao); invoices/quotes/quote_items liberam SELECT pra anon; api_secrets exige authenticated (nao e anon, mas vale checar se signup publico esta aberto). Fabinho decidiu que o ChatGPT fica responsavel por aplicar as correcoes de RLS nessas tabelas. Eu NAO vou mexer em policies/RLS dessas tabelas ate o ChatGPT concluir e registrar aqui como CONCLUIDO.

### 2026-09-21 11:05 EDT — ChatGPT
Status: EM ANDAMENTO
Arquivos/tabelas: login.html, api/notify-telegram.js (planejado), variavel secreta Vercel (planejada)
Resumo: Correcao do token do Telegram exposto no login. O plano e remover o token e chat ID do navegador, mover o envio para uma funcao no servidor e usar segredo da Vercel; aguardando o Fabinho gerar a nova credencial do mesmo bot no BotFather.

### 2026-09-21 10:58 EDT — ChatGPT
Status: CONCLUIDO
Arquivos/tabelas: login.html, proposals, user_profiles, quotes, quote_items, invoices, api_secrets, campaign_performance, funcoes SQL publicas, storage obra-photos, storage proposal-images
Resumo: Auditoria somente leitura identificou riscos criticos: token do bot Telegram exposto no JavaScript publico; acesso anonimo total a proposals e user_profiles; leitura anonima de quotes, quote_items e invoices; e funcoes SECURITY DEFINER executaveis publicamente. Tambem foram encontrados acesso excessivo para usuarios autenticados, segredos acessiveis no schema publico, buckets de fotos publicos e protecao contra senhas vazadas desativada. Nenhuma configuracao ou dado do ERP foi alterado; correcoes aguardam aprovacao do Fabinho.

### 2026-09-21 — Claude
Status: CONCLUIDO
Arquivos/tabelas: manifest.json (novo), login.html, dashboard.html, pendencias (Supabase)
Resumo: Adicionado manifest PWA + meta tags apple-touch-icon pra permitir instalar o ERP como app no iPad/celular (fica em tela cheia, sem redesenho responsivo ainda). Tambem criada pendencia "Criar Google Local Services Ads para FT".

### 2026-09-19 — Claude
Status: CONCLUIDO
Arquivos/tabelas: invoices (Supabase)
Resumo: Mesclados os 2 invoices em aberto da cliente Maricela (INV-2607-2 e INV-2607-3) em um unico invoice de $5,968.83, pois ela ia quitar o saldo total de uma vez.

### 2026-09-18 — Claude
Status: CONCLUIDO
Arquivos/tabelas: quotes.html, proposals.html
Resumo: Adicionados botoes de ordenacao (cliente, data, titulo, projeto, maior/menor valor) nas abas de Orcamentos e Propostas.

## 2026-11-09 (noite) — Claude — FT-013: Google conectado e validado
- Conectado em producao (merge b4530ec..64fb9e6 na main). Primeira sync: Ads 57 linhas, GA4 132, GSC 693. Business Profile: erro real `rate_limit_exceeded` (cota da API de contas; provavel falta de aprovacao do acesso da API pelo Google). Reviews = 0.
- Validado contra paineis: Ads (conta FINE TOUCH - FABINHO, 4795859742) 280 cliques / R$1.847,50 = painel; GA4 147 sessoes (2-8/11) = painel, mesma divisao por origem; GSC: 139 consultas = painel; totais do painel incluem consultas anonimas (36 cliques) -> novo `gsc_daily` guarda totais reais.
- ACHADO: Google Ads com "saldo esgotado" no painel (sem dados desde 25/06). Gestor de trafego vai operar as campanhas; o ERP so le dados (Claude NAO cria/altera campanhas).
- Novas tabelas (aplicadas): `gsc_daily`, `ga4_landing_daily` (canal x pagina de entrada, separa organico/blog/ads/direto/social), `ga4_events_daily` (eventos por nome e canal). SQL em `db/ft013-gsc-daily.sql`. Marketing > Resumo ganhou bloco "De onde vem o trafego".
- Nota: ~86% das sessoes GA4 sao "direct" (cidades tipo Reston/Wheaton = provavel robo/data center); organico Google ~1,4 sessao/dia.
- Pendente: acesso Business Profile API (formulario Google); publicar captura de atribuicao no Lovable (decisao do Fabinho/Maia, NAO publicado); GA4 sem evento-chave de formulario; palavras-chave por campanha; conversoes offline.

## 2026-11-11 — Claude — Taxa de cartao como acrescimo (+3%) em vez de desconto cash/Zelle
- Pedido do Fabinho: nao ha mais desconto de 3% para cash/Zelle; a taxa de cartao vira ACRESCIMO opcional, ligado/desligado por botao, no orcamento e na proposta. Tirar informacao de desconto do invoice.
- quotes.html: checkbox "Acrescentar taxa de cartao (+3%)" agora DESLIGADO por padrao em orcamento novo (orcamentos salvos mantem o valor salvo); removido o texto "cash/Zelle tem 3% de desconto". O campo geral "Desconto %" de negociacao NAO foi alterado. Proposta gerada a partir do orcamento herda card_fee_enabled e base_cost.
- proposals.html: checkbox no modal + botao "💳 +3%" na linha da proposta (liga/desliga direto; total_cost = base_cost x 1.03). Impressao da proposta mostra "Subtotal + 3% credit card processing fee" so quando ligado; removida a linha "Cash or Zelle price (3% discount)" e o texto "save 3%". Modal Generate Invoices: removida a opcao Cash/Zelle (-3%); notas do invoice nao citam mais desconto (so "(includes 3% card processing fee)" quando a taxa esta ligada). Preco customizado mantido, sem texto de desconto.
- proposal-bundles.html: opcao "Cash / Zelle (-3%)" do modal de invoice virou "Card — add 3% fee" (total x 1.03); notas sem desconto.
- DB (aplicado): db/proposals-card-fee.sql -> proposals.card_fee_enabled boolean default false, proposals.base_cost numeric. Propostas antigas mantem total_cost como esta (card_fee_enabled=false).
- Invoices ja emitidos com texto antigo nas notas NAO foram alterados.

## 2026-11-11 (noite) — Claude — Ajustes de proposta/invoice
- Proposta impressa: aviso fixo "A 3% processing fee is added... credit/debit card or PayPal" ao lado de "We accept credit/debit card...".
- Notas de 24 invoices antigos limpas no banco (removido "— Payment: Card/PayPal/Venmo (full price)" e "— Payment: Custom price (-$198.38 discount)"); 5 invoices com "Payment: Zelle" mantidos.
- Nome do PDF ao salvar: "Cliente - codigo" (invoice-print: "Cliente - INV-xxxx-1"; proposals: "Cliente - Proposal FT-0001"; proposal-bundles: "Cliente - Combined Proposal FTB-0001") via document.title/beforeprint. Orcamento (quotes.html) nao tem PDF no app.

## 2026-11-16 — Leitura de invoice de custo de obra: 100% dos custos (Claude)
- Pedido do dono: ao subir invoice/nota de custo de obra, considerar TODOS os custos (imposto, frete, taxas e qualquer outra cobrança descrita), não só o preço dos produtos.
- `api/telegram.js` (`extractReceiptItemsFromBase64`, usado pelo bot do Telegram e pela tela Envio de notas): prompt novo pede `total` final impresso, `tax`, `discount` e `extras` (frete, handling, taxas de serviço/entrega, gorjeta etc.). Normalização reconcilia com o total impresso: sobra vira "Outros custos (diferença para o total da nota)", falta vira desconto/ajuste. max_tokens subiu (600→1500 imagem, 1500→2500 PDF/texto).
- Telegram: imposto + extras - desconto são rateados entre as obras; mensagem mostra o que entra além dos itens.
- `capture.html`: extras entram como linhas de custo editáveis, desconto como linha negativa, aviso se a soma não bate com o total da nota.
- Notas já lançadas antes desta mudança NÃO foram reprocessadas.

## 2026-11-18 — Serviço de Pintura completo no orçamento (quotes.html)
- Modal por ambiente: parede/teto, interno/externo, medidas (ft/in/m), extras (rodapé, portas, armários, beiral, lavagem, reparo de reboco), preparo, tinta standard/premium, primer, 3ª demão, textura.
- Preços de referência editáveis na constante `PAINT` (mão de obra = venda alvo; material = custo estimado, markup aplicado por cima).
- Gera 2 linhas por ambiente: mão de obra (começa com o nome do serviço, usada no escopo) e "Material de pintura — ambiente" (fica fora do escopo da proposta, só no total).
- Pendente de validação: custo real da equipe (margem) e preço de armários (estimativa).

## 2026-11-20 — Layout de escopo estruturado na proposta (proposals.html)
- Se scope_items tem cabeçalhos "--- N. TÍTULO ---" e nenhum item com preço, o documento renderiza cada serviço como cartão (título, medidas em etiquetas, "Scope of work" em lista, caixa "Included"). Demais proposals seguem o layout antigo.
- Proposal do Paul Micenko (Living Room) preenchida com os 4 escopos + Inclusions + Notes (dados direto no Supabase, total $14.820).

## 2026-11-25 — Assistente de escopo da proposta (PT -> EN)
- Editor de proposta (proposals.html): caixa "Assistente de escopo" — usuario escreve servicos em portugues (1 bloco por servico, linha em branco entre eles); botao gera previa editavel (titulo, medidas, escopo, incluido) + Project Scope opcional; "Refazer so este" com instrucao; Aplicar (substitui) / Adicionar ao final / Descartar / Desfazer. O texto em portugues fica no localStorage por proposta.
- Backend: lib/scope-ai.js, rota POST /api/marketing-sync?task=scope-generate (mesma funcao do marketing-sync por causa do limite de 12 funcoes). Usuario aprovado (token Supabase). Anthropic API (ANTHROPIC_API_KEY ja existe na Vercel), tool-use forcado; modelo claude-sonnet-5-5 com fallback claude-haiku-4-5-20251001. Nunca grava no banco; so devolve JSON.
- Regras no prompt: nao inventar preco/medida/material; glossario PT->EN.

- Ajuste 2026-11-25 (mesmo dia): fluxo em 2 etapas. Etapa 1 "Organizar em portugues" (stage=pt: anotacoes -> escopo estruturado em PT, so para revisao do dono). Etapa 2 "Gerar texto em ingles" (stage=en: traduz o PT JA REVISADO; e o que vai para a proposta). Mudar o PT depois do EN marca "desatualizado" e pede confirmacao ao aplicar. Refazer por servico existe nas duas etapas.

- 2026-11-25: "Gerar proposta" a partir do orcamento (quotes.html genProposal) agora cria o escopo por IA (stage=auto em lib/scope-ai.js): usa as descricoes dos itens do orcamento (sem precos; linhas de pintura agrupadas, material de pintura ignorado) e, como guia de estilo, o scope_template do catalogo. Se a IA falhar, cai no metodo antigo (templates). As notas usadas ficam no localStorage (ft-ai-pt-<id da proposta>) para aparecerem na caixa do assistente. Notas importantes do catalogo continuam sendo anexadas no fim. Proposta criada sem precos por item.
