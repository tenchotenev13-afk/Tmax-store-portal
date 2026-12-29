-- patna-vehicles-temporary-schema.sql — „Пътна книжка“: временна кола (решения на Тенчо, 29.12.2026,
-- сесия 29-12-patna-druga-kola). Rollback: patna-vehicles-temporary-schema-down.sql.
-- Миграция patna_vehicles_temporary, версия 20261229130848, приложена 29.12.2026 (apply_migration), преди
-- деплоя на patna-api / patna-monthly (repo.ts чете колоната).
-- Проверено след нея: boolean, NOT NULL, default false; новият индекс го има, patna_vehicles_plate_key го няма; 8 коли,
-- временна е само ВРЕМЕННА-2026-08; mirror_reader чете колоната; anon и authenticated — без права.
--
-- * temporary — колата е добавена от човека („+ Друга кола“) и той сам я спира.
-- * Един номер може да е при двама души, при един човек — веднъж. Имейлът е без оглед на
--   регистъра, както в patna_save_day и patna_fill_gap.
-- * Данни: само „ВРЕМЕННА-2026-08“ става временна; B0112TA остава постоянна.
-- * Права: anon / authenticated нямат никакви; SELECT на mirror_reader е върху цялата таблица.
-- * Всичко е в един do блок — минава цялото или нищо.
-- ЗАВАРЕНИ ДАННИ (29.12.2026): 8 реда, без празен имейл, без повторен номер. Масово триене: няма.
do $mig$
declare n integer;
begin
  lock table public.patna_vehicles in access exclusive mode;
  alter table public.patna_vehicles add column temporary boolean not null default false;
  alter table public.patna_vehicles drop constraint patna_vehicles_plate_key;
  create unique index patna_vehicles_owner_plate_key on public.patna_vehicles (lower(user_email), plate);
  update public.patna_vehicles set temporary = true
   where plate = 'ВРЕМЕННА-2026-08' and lower(user_email) = 'ten.tenev@temax.bg';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ВРЕМЕННА-2026-08: очакван 1 ред, намерени %', n; end if;
end
$mig$;
