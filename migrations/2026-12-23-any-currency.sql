-- Lets a group keep its balances in any 3-letter currency code (was EUR or PLN only).
-- Run once in the Supabase SQL Editor on an existing project. New projects get this from schema.sql.
-- Safe to run twice.
alter table groups drop constraint if exists groups_base_check;
alter table groups add constraint groups_base_check check (base ~ '^[A-Z]{3}$');
