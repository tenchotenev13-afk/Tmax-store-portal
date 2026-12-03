-- 20261203070733_grafik_sectors_common_down — rollback на 20261203070733_grafik_sectors_common. Изходен файл: grafik-sectors-common-schema-down.sql.

-- Rollback на grafik-sectors-common-schema.sql (общ списък със сектори, 03.12.2026).
-- Връща всеки човек в сектора, от който е слят (grafik_sector_merge), включва отново старите
-- сектори на магазините, трие общите сектори и изключенията и връща store_name NOT NULL.
-- Сухият тест (grafik-sectors-common-dryrun.sql) минава и през това тяло.
--
-- Хора, сложени в общ сектор СЛЕД миграцията (няма ги в дневника): получават стария сектор на
-- своя магазин, слят в същия общ, ако е точно един; иначе — без сектор (NOTICE с броя).
-- Изключенията по магазин (скрит / покритие) и общите сектори, добавени от екрана, се губят.

begin;

do $$
declare n int;
begin
-- >>> ТЯЛО-DOWN
  -- 1) по дневника — само ако човекът още е в същия общ сектор
  update public.grafik_staff st set sector_id = g.old_sector_id
    from public.grafik_sector_merge g
   where g.staff_id = st.id and st.sector_id = g.new_sector_id;

  -- 2) останалите в общ сектор — по стария сектор на магазина, ако е еднозначен
  update public.grafik_staff st set sector_id = o.id
    from public.grafik_sectors c, public.grafik_sectors o
   where st.sector_id = c.id and c.store_name is null
     and o.merged_into = c.id and o.store_name = st.store_name
     and (select count(*) from public.grafik_sectors o2
           where o2.merged_into = c.id and o2.store_name = st.store_name) = 1;
  update public.grafik_staff st set sector_id = null
    from public.grafik_sectors c where st.sector_id = c.id and c.store_name is null;
  get diagnostics n = row_count;
  if n > 0 then raise notice 'rollback: % души остават без сектор (сложени в общ сектор след миграцията)', n; end if;

  -- 3) старите сектори — отново активни
  update public.grafik_sectors set active = true, merged_into = null where merged_into is not null;

  -- 4) таблиците и общите сектори
  drop table public.grafik_sector_merge;
  drop table public.grafik_sector_store;
  delete from public.grafik_sectors where store_name is null;

  -- 5) колоните и индексът — както преди
  drop index public.grafik_sectors_scope_name_uniq;
  create unique index grafik_sectors_store_name_uniq on public.grafik_sectors (store_name, lower(btrim(name)));
  alter table public.grafik_sectors drop column merged_into;
  alter table public.grafik_sectors alter column store_name set not null;
  comment on column public.grafik_sectors.store_name is null;
-- <<< ТЯЛО-DOWN
end $$;

commit;
