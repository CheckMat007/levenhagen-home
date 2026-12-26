create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid)
from cron.job
where jobname = 'larem-dia-household';

select cron.schedule(
  'larem-dia-household',
  '*/15 * * * *',
  $job$
    select net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'larem_dia_cron_url'
      ),
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'larem_dia_cron_secret'
        ),
        'Content-Type',
        'application/json'
      ),
      body := '{}'::jsonb
    );
  $job$
);
