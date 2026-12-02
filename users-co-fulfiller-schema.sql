-- users-co-fulfiller-schema.sql
-- Кой от supply в Централен офис е изпълнител на клиентските заявки към ЦО
-- (02.12.2026, сесия co-fulfiller-vnos). Решение на Тенчо 02.12: Отдел внос
-- не обработва заявки — Илияна Китова сигнализира на 24.11, че седмината
-- получават звън / банер / бадж / push за всяка заявка към ЦО.
--
-- users.co_fulfiller boolean NULL, без default:
--   NULL / true → изпълнител (както досега); false → не.
-- Чете се от:
--   - rolesLoadRegional() (shared.js) — дочитането след вход, заедно с
--     is_regional; оттам coMyFulfillerNames() (client-orders.js) → звън,
--     бадж, банер;
--   - pushNewClientOrder() (push.js) — получателите на push при заявка към ЦО.
-- Достъпът до „Клиентски" и „Зареждане" НЕ зависи от колоната.
--
-- Колоната е nullable и кодът само я чете → миграцията може преди кода.
-- Приложена 02.12.2026: миграция 20261202125526 users_co_fulfiller; след нея
-- 105 реда, 0 с непразна стойност; като anon списъкът на push-а = 15 (всички NULL).
-- Записът е през admin-users (service_role) или SQL — anon/authenticated
-- нямат INSERT/UPDATE върху users (20260930075914_users_revoke_anon_writes).
-- Колонен SELECT: users е с изключено RLS и колонни grants
-- (20260824190214_users_column_grants) — без grant заявката с
-- select=…,co_fulfiller пада с 42501 и с нея is_regional в rolesLoadRegional.
-- mirror_reader — като останалите безопасни колони (mirror-reader-all-schema.sql).
--
-- Данните (отделна стъпка, след проверка на схемата) — false за седмината от
-- contacts.category='Отдел внос' (join по email, сверено 02.12.2026), по id:
--   update public.users set co_fulfiller=false
--    where id in ('56218a88-ba15-48fa-b651-f35ba9137f6c',  -- Антония Парушева
--                 '82ad2a9b-782a-4014-bec3-6dbe48dbe861',  -- Елина Пейчева
--                 '996451f4-cbd6-49ec-98ff-f47ee03732d1',  -- Илияна Китова
--                 '83cc118e-255c-45fb-837d-4e7e35d4ae6f',  -- Любка Георгиева
--                 'a61cd348-8158-49d9-a183-c7574db096b1',  -- Мария Енева
--                 '52ab059c-4ac9-4081-85fc-5fc5296ad613',  -- Петя Цонева
--                 'cad0513f-37cf-42f0-9071-0f09dcca574c')  -- Петя Чанева
--      and role='supply'
--   returning id, display_name;   -- точно 7 реда

alter table public.users add column co_fulfiller boolean;

comment on column public.users.co_fulfiller is
  'Изпълнител на клиентските заявки към ЦО (само за supply в ЦО). NULL/true = да, false = не (Отдел внос). 02.12.2026';

grant select (co_fulfiller) on public.users to anon, authenticated, mirror_reader;

-- ROLLBACK
-- revoke select (co_fulfiller) on public.users from anon, authenticated, mirror_reader;
-- alter table public.users drop column co_fulfiller;
-- (Порталът след rollback: rolesLoadRegional() пада с 42501 → co_fulfiller=null
--  и is_regional не се дочита — затова rollback на схемата върви САМО след
--  revert на кода. Данните на седмината се губят с колоната — възстановяват
--  се с update-а горе.)
