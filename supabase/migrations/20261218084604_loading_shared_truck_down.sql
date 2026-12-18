-- Rollback на loading_shared_truck (20261218084604). Махва връзките „Общ камион“ — необратимо за данните в колоната.
alter table public.loading_lists drop column shared_truck_list_id;
