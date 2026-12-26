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
5. No mesmo SQL Editor, execute o bloco abaixo, substituindo `SEU_EMAIL`. Ele cria (ou associa) a única casa à sua conta:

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

6. Copie `.env.example` para `.env.local` e defina `APP_OWNER_EMAIL` com o mesmo e-mail da conta criada.

### Obrigatório: Google reCAPTCHA

O login usa **reCAPTCHA v3 (score-based)**, sem checkbox visível. Em [Google reCAPTCHA Admin](https://www.google.com/recaptcha/admin/create), registre um site do tipo **reCAPTCHA v3**, adicione `localhost` para desenvolvimento e o domínio HTTPS do app quando publicar. Copie a **Site Key** e a **Secret Key** desse mesmo cadastro para:

- `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` — chave pública usada pelo navegador para gerar o token da ação `login`.
- `RECAPTCHA_SECRET_KEY` — chave secreta validada somente no servidor; não a publique nem use prefixo `NEXT_PUBLIC_`.

Depois de editar `.env.local`, reinicie o Next.js. Em produção, configure as mesmas variáveis na hospedagem. Antes de autenticar no Supabase, o servidor valida com o Google o token, o hostname, a ação `login` e o score mínimo de `0.5`.

Use uma Site Key e uma Secret Key do mesmo cadastro **v3**. Chaves v2 Checkbox ou Enterprise não são compatíveis com esta integração.

reCAPTCHA é uma verificação anti-robô, **não é autenticação de dois fatores**. O acesso continua protegido pela senha, pela lista de e-mail autorizado e pelo RLS do Supabase.

Por fim, rode `npm install` e `npm run dev`; entre em `http://localhost:3000`.

Se já executou uma versão anterior do schema, execute o novo [`supabase/schema.sql`](./supabase/schema.sql) novamente: ele remove convites e permissões de criação/entrada de famílias. Os dados existentes da casa não são apagados. Mesmo que algum membro antigo ainda conste na tabela, as políticas atuais só autorizam o usuário que criou a casa e está marcado como proprietário.

## Chaves opcionais

- **Gemini / Google AI Studio** — só para gerar dicas por IA. Obtenha uma chave em [aistudio.google.com/apikey](https://aistudio.google.com/apikey) e configure `GEMINI_API_KEY`. Sem ela, o restante do app funciona; a área de IA informa que a integração não está configurada.
- **Smart Life / Tuya Cloud** — integração opcional para importar nomes e status dos aparelhos vinculados à conta Smart Life. Crie um projeto Cloud do tipo **Smart Home**, vincule nele a mesma conta usada no app Smart Life e habilite as APIs de consulta de dispositivos. Configure `TUYA_BASE_URL` com o endpoint/região exibido pelo projeto, `TUYA_ACCESS_ID` e `TUYA_ACCESS_SECRET` com as credenciais do projeto, e `TUYA_USER_ID` com o UID da conta vinculada. As credenciais ficam apenas no servidor; não as coloque em variáveis `NEXT_PUBLIC_*`. Na aba **Casa**, use **Sincronizar agora**. Essa primeira versão é manual e somente leitura; não controla interruptores nem executa sincronização em segundo plano. Confira os limites e a disponibilidade do plano Trial no próprio projeto Tuya antes de usar.
- **Casa inteligente via webhook externo** — só se outro sistema (por exemplo, Home Assistant) for enviar eventos reais. Configure `SUPABASE_SERVICE_ROLE_KEY` e `WEBHOOK_SECRET`. Obtenha a chave `service_role`/secret em **Project Settings → API**. Ela é secreta: nunca use em variável `NEXT_PUBLIC_*`, no navegador ou em repositório. Os botões de simulação dentro do app não precisam dessas duas chaves.
- **Hospedagem/domínio** — não é necessário para usar localmente. Para instalar no iPhone como PWA e acessar fora do computador, publique em uma hospedagem HTTPS (por exemplo, [Vercel](https://vercel.com/)); domínio próprio é opcional. Cadastre as mesmas variáveis de ambiente na hospedagem. No iPhone, abra o endereço HTTPS no Safari e escolha **Compartilhar → Adicionar à Tela de Início**.

## Variáveis de ambiente

| Variável | Necessidade | Uso |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Obrigatória | URL do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Obrigatória | Chave pública Publishable; pode estar no cliente. A variável legada `NEXT_PUBLIC_SUPABASE_ANON_KEY` também é aceita. |
| `APP_OWNER_EMAIL` | Obrigatória | Único e-mail autorizado a entrar no app |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` | Obrigatória | Chave pública reCAPTCHA v3 |
| `RECAPTCHA_SECRET_KEY` | Obrigatória | Chave secreta reCAPTCHA v3; somente no servidor |
| `GEMINI_API_KEY` | Opcional | Dicas de economia com IA |
| `TUYA_BASE_URL` | Opcional | Endpoint/região da Tuya Cloud |
| `TUYA_ACCESS_ID` | Opcional | Access ID do projeto Tuya Cloud |
| `TUYA_ACCESS_SECRET` | Opcional | Access Secret; somente no servidor |
| `TUYA_USER_ID` | Opcional | UID da conta Smart Life vinculada |
| `SUPABASE_SERVICE_ROLE_KEY` | Opcional | Somente para webhook externo no servidor |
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

## Verificações

`npm run lint`, `npm run typecheck` e `npm run build`.
