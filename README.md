# LarEmDia — uso pessoal

App privado para uma única conta e uma única casa. Não há cadastro público, criação de novas famílias nem convites. O acesso é limitado pelo e-mail `APP_OWNER_EMAIL` no servidor e pelo proprietário registrado no Supabase/RLS.

## O que preciso criar?

### Obrigatório: Supabase

O Supabase fornece banco de dados e login.

1. Crie um projeto em [supabase.com/dashboard](https://supabase.com/dashboard).
2. No **Project Settings → API**, copie a URL do projeto e a chave **Publishable** (ou a chave pública `anon` legada). Preencha no `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (ou a variável legada `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
3. Em **Authentication**, mantenha o provedor de e-mail/senha habilitado e desligue **Allow new users to sign up / Enable Sign-ups**. Crie só a sua conta em **Authentication → Users → Add user**; confirme o e-mail ou marque o usuário como confirmado.
4. Execute [`supabase/schema.sql`](./supabase/schema.sql) no **SQL Editor**.
5. Execute também [`supabase/receipt-import.sql`](./supabase/receipt-import.sql) para habilitar a importação segura de notas, atualizando estoque e despesa em uma única transação.
6. No mesmo SQL Editor, execute o bloco abaixo, substituindo `SEU_EMAIL`. Ele cria (ou associa) a única casa à sua conta:

```sql
do $$
declare
  owner_user_id uuid;
  home_id uuid;
begin
  select id into owner_user_id
  from auth.users
  where lower(email) = lower('SEU_EMAIL')
  limit 1;

  if owner_user_id is null then
    raise exception 'Crie e confirme primeiro seu usuário em Authentication → Users';
  end if;

  select id into home_id
  from public.households
  where created_by = owner_user_id
  limit 1;

  if home_id is null then
    insert into public.households (name, created_by)
    values ('Minha casa', owner_user_id)
    returning id into home_id;
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (home_id, owner_user_id, 'owner')
  on conflict (household_id, user_id) do update set role = 'owner';
end $$;
```

7. Copie `.env.example` para `.env.local` e defina `APP_OWNER_EMAIL` com o mesmo e-mail da conta criada.

### Obrigatório: Google reCAPTCHA

O login usa **reCAPTCHA v3 (score-based)**, sem checkbox visível. Em [Google reCAPTCHA Admin](https://www.google.com/recaptcha/admin/create), registre um site do tipo **reCAPTCHA v3**, adicione `localhost` para desenvolvimento e o domínio HTTPS do app quando publicar. Copie a **Site Key** e a **Secret Key** desse mesmo cadastro para:

- `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` — chave pública usada pelo navegador para gerar o token da ação `login`.
- `RECAPTCHA_SECRET_KEY` — chave secreta validada somente no servidor; não a publique nem use prefixo `NEXT_PUBLIC_`.

Depois de editar `.env.local`, reinicie o Next.js. Em produção, configure as mesmas variáveis na hospedagem. Antes de autenticar no Supabase, o servidor valida com o Google o token, o hostname, a ação `login` e o score mínimo de `0.5`.

Use uma Site Key e uma Secret Key do mesmo cadastro **v3**. Chaves v2 Checkbox ou Enterprise não são compatíveis com esta integração.

reCAPTCHA é uma verificação anti-robô, **não é autenticação de dois fatores**. O acesso continua protegido pela senha, pela lista de e-mail autorizado e pelo RLS do Supabase.

Por fim, rode `npm install` e `npm run dev`; entre em `http://localhost:3000`.

Se já executou uma versão anterior do schema, execute o novo [`supabase/schema.sql`](./supabase/schema.sql) novamente: ele remove convites e permissões de criação/entrada de famílias. Os dados existentes da casa não são apagados. Mesmo que algum membro antigo ainda conste na tabela, as políticas atuais só autorizam o usuário que criou a casa e está marcado como proprietário.

### Perfis financeiros

Na primeira abertura, o app cria os perfis **Eu** e **Esposa**, que podem ser renomeados ou complementados na aba **Financeiro**. Cada receita, despesa e conta pode ser atribuída a um perfil ou marcada como compartilhada. A visão **Família** soma tudo. Os registros antigos permanecem sem perfil e aparecem como **Família**, preservando os totais.

Esses perfis organizam os lançamentos, mas não são contas nem barreiras de privacidade: como o login é compartilhado, qualquer pessoa que use essa conta pode trocar de perfil e consultar os dados.

### Tarefas da casa

A aba **Tarefas** permite registrar título, detalhes e prazo, atribuir a tarefa a um perfil existente ou deixá-la sem responsável, e marcar como concluída ou reabri-la. O perfil **Criado por** também é selecionado na criação: como todos usam o mesmo login, o sistema não consegue inferir automaticamente quem está usando o aparelho. O schema protege a tabela por `household_id` e valida que os perfis escolhidos pertencem à casa.

### Unidades e previsões da despensa

Os novos itens usam categorias padronizadas (`Alimentos`, `Temperos`, `Bebidas`, `Limpeza`, `Lavanderia`, `Higiene pessoal`, `Pet` e `Outros`) e unidades (`un`, `L`, `ml`, `Kg` ou `g`). O schema normaliza categorias e unidades antigas. Cada item pode ser excluído; a confirmação avisa que isso também remove seu histórico de consumo/reposição. Os ajustes rápidos alteram `1 un`, `0,1 L`, `50 ml`, `0,1 Kg` ou `10 g`. Ao registrar saídas e reposições, o app aprende o intervalo médio de consumo. Com pelo menos dois registros de consumo desde a última reposição, a tela pode estimar quantos dias o estoque restante deve durar e destacar itens para planejar a próxima compra. São estimativas, não garantias.

Um ciclo de lava-roupas desconta como dose inicial `100 ml` de sabão líquido e `50 ml` de amaciante (ou equivalentes: `0,1 L` e `0,05 L`; para pó, `60 g` e `50 g`). Use `un` somente para embalagens de dose individual; para frascos e pacotes, cadastre o volume ou peso indicado no rótulo.

Ao pedir uma análise, a Inteligência LarEmDia envia ao Gemini o estoque, as médias registradas e os registros recentes de consumo para sugerir reposições. A pergunta e a resposta ficam juntas no histórico da IA; análises antigas, feitas antes de salvar a pergunta, aparecem como “Pergunta não registrada”. Para isso, configure `GEMINI_API_KEY`. As análises são solicitadas pelo usuário; não há chamadas automáticas contínuas à IA.

Na aba **Despensa → Estoque**, **Fotografar nota** envia a imagem temporariamente ao Gemini para extrair mercado, data, total e itens; a foto não é armazenada pelo app. Se detectar o QR da NFC-e, o app mostra a chave e um link de conferência da SEFAZ-AM. A consulta oficial pode exigir CAPTCHA, então os dados importados vêm da foto, não de uma API pública da SEFAZ. Revise as sugestões de correspondência, unidades e quantidades antes de confirmar; os itens comprados são somados à despensa (não adicionados à lista de compras) e o total é lançado como uma única despesa. Execute `supabase/receipt-import.sql` no SQL Editor depois do schema para habilitar essa gravação atômica.

### Unidades de manutenção e telas maiores

Manutenções por calendário usam `dias`, `meses` ou `anos`; manutenções por uso usam `horas` ou `ciclos`. Ao concluir uma manutenção por calendário, a próxima data é calculada usando o intervalo e a unidade escolhidos. Execute novamente `supabase/schema.sql` para normalizar registros existentes e aplicar a validação dessas opções.

A interface ocupa toda a tela, sem moldura centralizada. A navegação inferior permanece no celular; em telas médias e grandes ela passa para o cabeçalho. O dashboard, as manutenções e a casa inteligente usam grades com mais colunas conforme o espaço disponível.

## Chaves opcionais

- **Gemini / Google AI Studio** — para responder perguntas, analisar estoque/consumo e ler fotos de notas fiscais. Obtenha uma chave em [aistudio.google.com/apikey](https://aistudio.google.com/apikey) e configure `GEMINI_API_KEY`. Sem ela, as previsões locais baseadas no histórico continuam disponíveis, mas não é possível gerar respostas do Gemini nem importar nota por foto.
- **Smart Life / Tuya Cloud** — importa nomes e estados dos dispositivos vinculados. Crie um projeto **Smart Home**, vincule a conta Smart Life e habilite as APIs de consulta. `TUYA_BASE_URL` é o endpoint do data center do projeto; `TUYA_ACCESS_ID`, `TUYA_ACCESS_SECRET` e `TUYA_USER_ID` vêm do projeto/conta vinculada. As chaves ficam somente no servidor. A sincronização é de leitura: os indicadores não enviam comandos físicos. Depois de configurar o agendamento descrito abaixo, o estado atualiza a cada 15 minutos; também é possível sincronizar manualmente. Confira a cota Trial no painel Tuya.
- **Skill privada Alexa** — crie uma skill Custom no [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask), escolha Português (Brasil), importe o modelo completo de [`alexa/interactionModels/custom/pt-BR.json`](./alexa/interactionModels/custom/pt-BR.json) e salve/construa o modelo. Configure o endpoint HTTPS `https://SEU-DOMINIO/api/alexa/skill` e `ALEXA_SKILL_ID` + `SUPABASE_SERVICE_ROLE_KEY` na Vercel; deixe a skill em teste/desenvolvimento na mesma conta Amazon dos Echo. Execute novamente [`supabase/schema.sql`](./supabase/schema.sql) no SQL Editor para criar as funções de servidor de estoque, compra, pagamento e manutenção. A skill atende consultas e alterações por voz em resumo da casa, despensa/compras, financeiro, tarefas, manutenções, perfis e dicas Gemini. Quando um comando combina valores com nomes livres (por exemplo, quantidade e item), a Alexa coleta o valor e depois pergunta o nome em uma segunda fala; isso preserva nomes dinâmicos sem limitar a despensa a uma lista fixa. Após respostas e ações concluídas, a sessão permanece aberta para outro pedido; diga “parar” para encerrá-la. As alterações repetem os dados e exigem “sim” antes de gravar; “não” cancela. Para associar um lançamento a um perfil, diga “para o perfil [nome]”; por padrão, fica compartilhado com a família. A IA também precisa de `GEMINI_API_KEY`. Consulte o tutorial no app em `/tutoriais/alexa`. O endpoint valida assinatura, horário e ID da skill antes de processar cada requisição.
- **Lava-roupas LG ThinQ (somente leitura)** — a integração consulta a API ThinQ Connect e não envia comandos para a máquina. Acesse o [portal LG ThinQ Developer](https://smartsolution.developer.lge.com/en/developer/apiManage/thinq_connect), vincule a mesma conta LG usada no app ThinQ e crie um Personal Access Token com acesso de leitura à lista e ao estado dos aparelhos. Configure `LG_THINQ_ACCESS_TOKEN`, `LG_THINQ_API_KEY`, `LG_THINQ_CLIENT_ID` (UUID estável), `LG_THINQ_COUNTRY_CODE` e `LG_THINQ_API_REGION` no servidor. O API key do cliente é diferente do PAT; consulte o [SDK publicado pela LG](https://github.com/thinq-connect/pythinqconnect/blob/main/thinqconnect/const.py) para obter a chave de cliente. Para conta brasileira, use `BR` e `aic`. O cron do Supabase consulta o estado a cada 15 minutos e processa somente a transição de ciclo ativo para concluído; a primeira consulta grava o estado inicial sem gerar um ciclo falso.
- **Web Push no iPhone** — gere um par VAPID com `npx web-push generate-vapid-keys`. Configure a chave pública em `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, a privada em `VAPID_PRIVATE_KEY` e seu contato em `VAPID_SUBJECT` (por exemplo, `mailto:voce@exemplo.com`). Configure `CRON_SECRET` com um segredo aleatório forte e `SUPABASE_SERVICE_ROLE_KEY` com a chave secreta do Supabase. Guarde todos os valores privados somente na Vercel/servidor.
- **Sincronização e avisos em segundo plano** — no Supabase, crie no Vault os segredos `larem_dia_cron_url` (URL completa `https://SEU-DOMINIO/api/cron/household`) e `larem_dia_cron_secret` (o mesmo `CRON_SECRET` da Vercel). Depois execute [`supabase/automation.sql`](./supabase/automation.sql) no SQL Editor. Isso configura `pg_cron` + `pg_net` a cada 15 minutos, sem deixar o PC ligado. Uma sincronização consulta Tuya e, se configurada, LG ThinQ. O cron também envia uma vez os avisos de contas vencendo amanhã, estoque que acabou de atingir o mínimo e manutenções vencidas/próximas. O `pg_net` mantém a requisição na fila até enviá-la; mantenha o acesso ao banco restrito e use um `CRON_SECRET` exclusivo e forte.
- **Ativação no iPhone** — instale o app pelo Safari com **Compartilhar → Adicionar à Tela de Início**, abra pelo ícone instalado e permita notificações em **Configurações** do app. Web Push em apps adicionados à Tela de Início requer iOS 16.4 ou posterior e permissão explícita.
- **Casa inteligente via webhook externo** — só se outro sistema enviar eventos reais. Configure `SUPABASE_SERVICE_ROLE_KEY` e `WEBHOOK_SECRET`. A chave `service_role` é secreta: nunca use em `NEXT_PUBLIC_*`, no navegador ou em repositório. A aba Casa não tem mais botões de simulação.
- **Hospedagem/domínio** — não é necessário para usar localmente. Para instalar no iPhone como PWA e acessar fora do computador, publique em uma hospedagem HTTPS (por exemplo, [Vercel](https://vercel.com/)); domínio próprio é opcional. Cadastre as mesmas variáveis de ambiente na hospedagem. No iPhone, abra o endereço HTTPS no Safari e escolha **Compartilhar → Adicionar à Tela de Início**.

## Variáveis de ambiente

| Variável | Necessidade | Uso |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Obrigatória | URL do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Obrigatória | Chave pública Publishable; pode estar no cliente. A variável legada `NEXT_PUBLIC_SUPABASE_ANON_KEY` também é aceita. |
| `APP_OWNER_EMAIL` | Obrigatória | Único e-mail autorizado a entrar no app |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` | Obrigatória | Chave pública reCAPTCHA v3 |
| `RECAPTCHA_SECRET_KEY` | Obrigatória | Chave secreta reCAPTCHA v3; somente no servidor |
| `GEMINI_API_KEY` | Opcional | Dicas de economia e leitura de notas fiscais com IA |
| `TUYA_BASE_URL` | Opcional | Endpoint/região da Tuya Cloud |
| `TUYA_ACCESS_ID` | Opcional | Access ID do projeto Tuya Cloud |
| `TUYA_ACCESS_SECRET` | Opcional | Access Secret; somente no servidor |
| `TUYA_USER_ID` | Opcional | UID da conta Smart Life vinculada |
| `ALEXA_SKILL_ID` | Para skill Alexa | ID da skill privada criada no Developer Console |
| `LG_THINQ_ACCESS_TOKEN` | Para LG ThinQ | Personal Access Token; somente no servidor |
| `LG_THINQ_API_KEY` | Para LG ThinQ | Chave do cliente ThinQ Connect; somente no servidor |
| `LG_THINQ_CLIENT_ID` | Para LG ThinQ | UUID estável usado como identificador do cliente |
| `LG_THINQ_COUNTRY_CODE` | Para LG ThinQ | País da conta LG, por exemplo `BR` |
| `LG_THINQ_API_REGION` | Para LG ThinQ | Região do endpoint: `aic`, `eic` ou `kic` |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Para push | Chave pública VAPID; usada pelo navegador |
| `VAPID_PRIVATE_KEY` | Para push | Chave privada VAPID; somente no servidor |
| `VAPID_SUBJECT` | Para push | Contato VAPID, por exemplo `mailto:...` |
| `CRON_SECRET` | Para tarefas em segundo plano | Segredo aleatório exclusivo para a rota de cron |
| `SUPABASE_SERVICE_ROLE_KEY` | Para cron ou webhook | Chave `service_role`; somente no servidor |
| `WEBHOOK_SECRET` | Opcional | Autenticação do webhook externo |

Nunca compartilhe nem publique `.env.local`. A chave pública do Supabase não substitui as políticas RLS; a chave `service_role` deve permanecer estritamente no servidor.

## Webhook opcional de casa inteligente

Envie `POST /api/webhooks/smart-home` com `Authorization: Bearer <WEBHOOK_SECRET>` e JSON:

```json
{
  "household_id": "UUID_DA_CASA",
  "source": "home-assistant",
  "event_type": "ac_usage_hours",
  "payload": { "hours": 10 }
}
```

Eventos aceitos: `washer_cycle_complete`, `ac_usage_hours` (opcional `hours`, padrão 1) e `alexa_add_item` (campo `name`).

## Limites da integração Alexa/LG

A Alexa não oferece um webhook genérico para que outro app leia os anúncios enviados por uma skill de fabricante. A skill privada do LarEmDia atende as áreas domésticas e financeiras, mas não controla os aparelhos; use as skills dos fabricantes para interruptores, tomadas, LEDs e TV. O LarEmDia não captura diretamente o anúncio instantâneo da skill LG: consulta a API ThinQ separadamente, com atraso de até 15 minutos, e não liga nem controla a máquina.

## Verificações

`npm run lint`, `npm run typecheck` e `npm run build`.
