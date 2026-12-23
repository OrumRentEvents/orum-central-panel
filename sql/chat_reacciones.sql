-- Chat (dic 2026): reacciones con varios emojis (antes solo 👍).
alter table chat_vistos add column if not exists emoji text not null default '👍';
